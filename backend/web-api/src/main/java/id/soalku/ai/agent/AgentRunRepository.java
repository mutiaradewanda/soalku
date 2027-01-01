package id.soalku.ai.agent;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import id.soalku.ai.agent.AgentDtos.Source;
import id.soalku.ai.agent.AgentDtos.Target;
import id.soalku.ai.agent.AgentDtos.RunContext;
import id.soalku.ai.agent.AgentDtos.Question;
import id.soalku.ai.agent.AgentDtos.Issue;
import id.soalku.ai.agent.AgentDtos.Section;
import id.soalku.ai.agent.AgentDtos.Step;
import id.soalku.ai.agent.AgentDtos.Draft;
import id.soalku.ai.agent.AgentDtos.Evidence;
import id.soalku.ai.agent.AgentDtos.State;
import id.soalku.ai.agent.AgentDtos.ValidatedVersion;
import id.soalku.ai.agent.AgentRunDtos.SourceInfo;
import id.soalku.ai.agent.AgentRunDtos.RunSummary;
import id.soalku.ai.agent.AgentRunDtos.StepView;
import id.soalku.ai.agent.AgentRunDtos.DraftView;
import id.soalku.ai.agent.AgentRunDtos.RunView;
import id.soalku.ai.agent.AgentRunDtos.VersionSummary;
import id.soalku.ai.agent.AgentRunDtos.ExtractionView;
import id.soalku.ai.agent.AgentRunDtos.ReviewRequest;

/** PostgreSQL owns the queue, attempt lease, idempotency and current draft pointer. */
@Repository
class AgentRunRepository {
    private static final long SOURCE_LOCK=76017001L, RUN_LOCK=76017002L;
    private static final long OWNER_BYTES=50L*1024*1024, GLOBAL_BYTES=200L*1024*1024;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final ObjectMapper json;
    private static final TypeReference<List<Question>> QUESTIONS=new TypeReference<>(){};
    private static final TypeReference<List<Issue>> ISSUES=new TypeReference<>(){};
    private static final TypeReference<List<Section>> SECTIONS=new TypeReference<>(){};

    record SourceRow(SourceInfo info,long owner,String provider,String objectKey) {
        Source source(){return new Source(info.id().toString(),owner,info.filename(),info.sizeBytes(),info.pages(),info.sha256());}
        @Override public String toString(){return "SourceRow[redacted]";}
    }
    record Claim(RunSummary run,long owner,UUID lease,Instant leaseUntil,boolean ocrConsent) {
        int attempt(){return run.attempt();}
        RunContext context(){return new RunContext(run.id(),owner,run.sourceId().toString(),run.target(),ocrConsent);}
    }
    private record RunRow(RunSummary summary,long owner,UUID lease,Instant leaseUntil,boolean ocrConsent) {}
    private record StoredDraft(DraftView view,UUID extractionId) {}
    AgentRunRepository(JdbcTemplate jdbc,PlatformTransactionManager manager,ObjectMapper json){
        this.jdbc=jdbc;this.tx=new TransactionTemplate(manager);this.tx.setTimeout(8);this.json=json;
    }
    private void lockTeacher(long owner){
        if(jdbc.query("SELECT id FROM pengguna WHERE id=? AND role='MENTOR' FOR UPDATE",(r,n)->r.getLong(1),owner).isEmpty())
            throw AgentRunException.missing();
    }
    private void globalLock(long lock){jdbc.queryForList("SELECT pg_advisory_xact_lock(?)",lock);}
    SourceRow reserveSource(long owner,String filename,String kind,int size,String sha,int pages,String provider,byte[] text){
        return tx.execute(status->{
            globalLock(SOURCE_LOCK);lockTeacher(owner);
            var existing=jdbc.query("SELECT * FROM agent_source WHERE guru_id=? AND sha256=? AND kind=? AND archived_at IS NULL",this::sourceRow,owner,sha,kind);
            if(!existing.isEmpty()){
                var old=existing.getFirst();
                if(old.info().status().equals("DELETE_PENDING"))throw AgentRunException.conflict("SOURCE_CLEANUP","Sumber sedang dibersihkan. Coba kembali nanti.");
                if(old.info().sizeBytes()!=size||(old.info().pages()!=pages&&old.info().status().equals("READY")&&pages!=0)||!old.provider().equals(provider))
                    throw AgentRunException.conflict("SOURCE_CONFLICT","Sumber telah terdaftar dengan konfigurasi berbeda.");
                return old;
            }
            long ownerBytes=jdbc.queryForObject("SELECT coalesce(sum(CASE WHEN status IN ('UPLOADING','DELETE_PENDING') THEN 26214400 ELSE size_bytes END),0) FROM agent_source WHERE guru_id=? AND archived_at IS NULL",Long.class,owner);
            long total=jdbc.queryForObject("SELECT coalesce(sum(CASE WHEN status IN ('UPLOADING','DELETE_PENDING') THEN 26214400 ELSE size_bytes END),0) FROM agent_source WHERE archived_at IS NULL",Long.class);
            long count=jdbc.queryForObject("SELECT count(*) FROM agent_source WHERE guru_id=? AND archived_at IS NULL",Long.class,owner);
            long reservedBytes=kind.equals("TEXT")?size:26214400;
            if(ownerBytes+reservedBytes>OWNER_BYTES||total+reservedBytes>GLOBAL_BYTES||count>=50) throw AgentRunException.limited();
            UUID id=UUID.randomUUID();boolean inline=kind.equals("TEXT");
            String key=inline?null:"agent/"+owner+"/"+id+"/original."+kind.toLowerCase(Locale.ROOT);
            return jdbc.queryForObject("""
                INSERT INTO agent_source(id,guru_id,filename,kind,size_bytes,sha256,pages,provider,object_key,text_payload,status,ready_at,upload_expires_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,CASE WHEN ? THEN clock_timestamp() ELSE NULL END,CASE WHEN ? THEN NULL ELSE clock_timestamp()+interval '2 hours 10 minutes' END) RETURNING *
                """,this::sourceRow,id,owner,filename,kind,size,sha,pages,provider,key,text,inline?"READY":"UPLOADING",inline,inline);
        });
    }
    SourceRow renewUpload(long owner,UUID id){
        return tx.execute(s->{
            lockTeacher(owner);
            jdbc.update("""
                UPDATE agent_source SET upload_expires_at=clock_timestamp()+interval '2 hours 10 minutes'
                WHERE id=? AND guru_id=? AND status='UPLOADING'
                """,id,owner);
            var row=reservedSource(owner,id);
            if(row.info().status().equals("DELETE_PENDING"))throw AgentRunException.conflict("SOURCE_CLEANUP","Sumber sedang dibersihkan.");
            return row;
        });
    }
    /** Explicit owner request; preserve historical metadata and extracted evidence. */
    void deleteUnusedSource(long owner,UUID id){
        tx.executeWithoutResult(s->{
            lockTeacher(owner);
            var row=reservedSource(owner,id);
            if(jdbc.queryForObject("SELECT count(*) FROM agent_run WHERE source_id=? AND guru_id=? AND state IN ('QUEUED','RUNNING')",Long.class,id,owner)>0)
                throw AgentRunException.conflict("SOURCE_IN_USE","Materi masih dipakai agen aktif.");
            if(row.provider().equals("DB")){
                if(jdbc.queryForObject("SELECT count(*) FROM agent_run WHERE source_id=?",Long.class,id)>0)
                    jdbc.update("UPDATE agent_source SET text_payload=NULL,archived_at=clock_timestamp() WHERE id=? AND guru_id=?",id,owner);
                else jdbc.update("DELETE FROM agent_source WHERE id=? AND guru_id=?",id,owner);
            }
            else jdbc.update("UPDATE agent_source SET status='DELETE_PENDING',cleanup_after=clock_timestamp() WHERE id=? AND guru_id=?",id,owner);
        });
    }
    Optional<SourceRow> claimSourceCleanup(){
        return tx.execute(s->jdbc.query("""
            WITH next AS (
              SELECT id FROM agent_source s WHERE status IN ('UPLOADING','DELETE_PENDING') AND archived_at IS NULL
                AND upload_expires_at<=clock_timestamp() AND cleanup_after<=clock_timestamp()
                AND NOT EXISTS(SELECT 1 FROM agent_run r WHERE r.source_id=s.id AND r.state IN ('QUEUED','RUNNING'))
              ORDER BY cleanup_after,created_at LIMIT 1 FOR UPDATE SKIP LOCKED
            ) UPDATE agent_source s SET status='DELETE_PENDING',cleanup_after=clock_timestamp()+interval '15 minutes'
              FROM next WHERE s.id=next.id RETURNING s.*
            """,this::sourceRow).stream().findFirst());
    }
    void cleanedSource(SourceRow row){
        tx.executeWithoutResult(s->{
            if(jdbc.update("DELETE FROM agent_source WHERE id=? AND guru_id=? AND status='DELETE_PENDING' AND NOT EXISTS(SELECT 1 FROM agent_run WHERE source_id=?)",
                    row.info().id(),row.owner(),row.info().id())==0)
                jdbc.update("UPDATE agent_source SET archived_at=clock_timestamp() WHERE id=? AND guru_id=? AND status='DELETE_PENDING' AND archived_at IS NULL",row.info().id(),row.owner());
        });
    }
    SourceRow readySource(long owner,UUID id,int pages){
        return tx.execute(s->{
            lockTeacher(owner);
            jdbc.update("UPDATE agent_source SET status='READY',pages=?,ready_at=clock_timestamp() WHERE id=? AND guru_id=? AND status='UPLOADING'",pages,id,owner);
            return source(owner,id);
        });
    }
    SourceRow reservedSource(long owner,UUID id){
        return jdbc.query("""
            SELECT s.* FROM agent_source s JOIN pengguna p ON p.id=s.guru_id AND p.role='MENTOR'
            WHERE s.guru_id=? AND s.id=? AND s.archived_at IS NULL
            """,this::sourceRow,owner,id).stream().findFirst().orElseThrow(AgentRunException::missing);
    }
    SourceRow source(long owner,UUID id){
        return jdbc.query("""
            SELECT s.* FROM agent_source s JOIN pengguna p ON p.id=s.guru_id AND p.role='MENTOR'
            WHERE s.guru_id=? AND s.id=? AND s.status='READY' AND s.archived_at IS NULL
            """,this::sourceRow,owner,id).stream().findFirst().orElseThrow(AgentRunException::missing);
    }
    List<SourceInfo> sources(long owner){
        return jdbc.query("SELECT * FROM agent_source WHERE guru_id=? AND archived_at IS NULL ORDER BY created_at DESC,id LIMIT 50",this::sourceRow,owner)
            .stream().map(SourceRow::info).toList();
    }
    byte[] text(long owner,UUID id,int maximum){
        return jdbc.query("""
            SELECT s.text_payload FROM agent_source s JOIN pengguna p ON p.id=s.guru_id AND p.role='MENTOR'
            WHERE s.guru_id=? AND s.id=? AND s.status='READY' AND s.archived_at IS NULL AND s.provider='DB' AND s.size_bytes<=?
            """,(r,n)->r.getBytes(1),owner,id,maximum).stream().findFirst().orElseThrow(AgentRunException::missing);
    }
    RunSummary start(long owner,UUID source,Target target,String model,String key){return start(owner,source,target,model,key,false);}
    RunSummary start(long owner,UUID source,Target target,String model,String key,boolean ocrConsent){
        return tx.execute(s->{
            globalLock(RUN_LOCK);lockTeacher(owner);
            var existing=jdbc.query("SELECT * FROM agent_run WHERE guru_id=? AND idempotency_key=?",this::runRow,owner,key);
            if(!existing.isEmpty()){
                var old=existing.getFirst().summary();
                if(!old.sourceId().equals(source)||!old.target().equals(target)||existing.getFirst().ocrConsent()!=ocrConsent)
                    throw AgentRunException.conflict("IDEMPOTENCY_CONFLICT","Kunci yang sama sudah digunakan dengan tujuan berbeda.");
                return old;
            }
            source(owner,source);
            reap(owner);
            if(jdbc.queryForObject("SELECT count(*) FROM agent_run WHERE guru_id=? AND state IN ('QUEUED','RUNNING')",Long.class,owner)>0)
                throw AgentRunException.conflict("RUN_ACTIVE","Masih ada satu proses agen aktif.");
            if(jdbc.queryForObject("SELECT count(*) FROM agent_run WHERE guru_id=? AND created_at>clock_timestamp()-interval '24 hours'",Long.class,owner)>=10
                    ||jdbc.queryForObject("SELECT count(*) FROM agent_run WHERE created_at>clock_timestamp()-interval '24 hours'",Long.class)>=50)
                throw AgentRunException.limited();
            return Objects.requireNonNull(jdbc.queryForObject("""
                INSERT INTO agent_run(id,guru_id,source_id,target_json,model,state,deadline,idempotency_key,consent_scope,consented_at)
                VALUES (?,?,?,?::jsonb,?,'QUEUED',clock_timestamp()+interval '15 minutes',?,?,clock_timestamp()) RETURNING *
                """,this::runRow,UUID.randomUUID(),owner,source,encode(target),model,key,ocrConsent?"TEXT_AND_PDF":"TEXT")).summary();
        });
    }
    List<RunSummary> runs(long owner,int page){
        return jdbc.query("SELECT * FROM agent_run WHERE guru_id=? ORDER BY created_at DESC,id LIMIT 20 OFFSET ?",this::runRow,owner,page*20L)
                .stream().map(RunRow::summary).toList();
    }
    RunView view(long owner,UUID id){
        var row=owned(owner,id,false);
        var steps=jdbc.query("""
            SELECT s.* FROM agent_step s JOIN agent_run r ON r.id=s.run_id WHERE r.id=? AND r.guru_id=?
            ORDER BY s.attempt,s.ordinal
            """,(r,n)->new StepView(r.getInt("attempt"),r.getInt("ordinal"),r.getString("tool_name"),r.getString("outcome"),r.getLong("duration_ms"),instant(r,"created_at"),r.getString("detail")),id,owner);
        var current=row.summary().currentVersion();
        DraftView draft=current==null?null:storedDraft(owner,id,current).view();
        var versions=jdbc.query("""
            SELECT version,status,content_hash,jsonb_array_length(content) AS questions,jsonb_array_length(validation) AS issues,review_decision
            FROM agent_draft WHERE run_id=? AND guru_id=? ORDER BY version
            """,(r,n)->new VersionSummary(r.getInt("version"),r.getString("status"),r.getString("content_hash"),r.getInt("questions"),r.getInt("issues"),r.getString("review_decision")),id,owner);
        var extraction=jdbc.query("SELECT mode,source_sha256,sections FROM agent_extraction WHERE run_id=? AND guru_id=?",
                (r,n)->new ExtractionView(r.getString("mode"),r.getString("source_sha256"),decode(r.getString("sections"),SECTIONS)),id,owner).stream().findFirst().orElse(null);
        return new RunView(row.summary(),steps,draft,versions,extraction);
    }
    RunSummary cancel(long owner,UUID id){
        return tx.execute(s->{
            var row=owned(owner,id,true);
            if(row.summary().state().equals("CANCELED"))return row.summary();
            if(!Set.of("QUEUED","RUNNING").contains(row.summary().state()))
                throw AgentRunException.conflict("RUN_NOT_ACTIVE","Proses sudah selesai. Gunakan review untuk menolak draf.");
            return Objects.requireNonNull(jdbc.queryForObject("""
                UPDATE agent_run SET state='CANCELED',error_code='CANCELED',lease_token=NULL,lease_until=NULL,updated_at=clock_timestamp()
                WHERE id=? AND guru_id=? RETURNING *
                """,this::runRow,id,owner)).summary();
        });
    }
    private void reap(Long owner){
        String filter=owner==null?"":" AND guru_id=?";
        String sql="""
            UPDATE agent_run SET state='FAILED',error_code=CASE WHEN deadline<=clock_timestamp() THEN 'DEADLINE' ELSE 'LEASE_EXHAUSTED' END,
                lease_token=NULL,lease_until=NULL,updated_at=clock_timestamp()
            WHERE state IN ('QUEUED','RUNNING') AND (deadline<=clock_timestamp()
                OR (state='RUNNING' AND attempt>=2 AND lease_until<=clock_timestamp()))
            """+filter;
        if(owner==null)jdbc.update(sql);else jdbc.update(sql,owner);
    }
    void reapExpired(){tx.executeWithoutResult(s->reap(null));}
    Optional<Claim> claim(String model){
        return tx.execute(s->{
            reap(null);
            var rows=jdbc.query("""
                WITH next AS (
                  SELECT r.id FROM agent_run r JOIN pengguna p ON p.id=r.guru_id AND p.role='MENTOR'
                  WHERE r.model=? AND r.deadline>clock_timestamp() AND r.attempt<2
                    AND (r.state='QUEUED' OR (r.state='RUNNING' AND r.lease_until<=clock_timestamp()))
                  ORDER BY r.created_at,r.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED
                )
                UPDATE agent_run r SET state='RUNNING',attempt=r.attempt+1,lease_token=?,
                  deadline=CASE WHEN r.attempt=0 THEN clock_timestamp()+interval '5 minutes' ELSE r.deadline END,
                  lease_until=least(CASE WHEN r.attempt=0 THEN clock_timestamp()+interval '5 minutes' ELSE r.deadline END,clock_timestamp()+interval '75 seconds'),updated_at=clock_timestamp()
                FROM next WHERE r.id=next.id RETURNING r.*
                """,this::runRow,model,UUID.randomUUID());
            return rows.stream().findFirst().map(r->new Claim(r.summary(),r.owner(),r.lease(),r.leaseUntil(),r.ocrConsent()));
        });
    }
    boolean heartbeat(Claim claim){
        return jdbc.update("""
            UPDATE agent_run r SET lease_until=least(deadline,clock_timestamp()+interval '75 seconds'),updated_at=clock_timestamp()
            WHERE r.id=? AND guru_id=? AND state='RUNNING' AND lease_token=? AND attempt=?
              AND deadline>clock_timestamp() AND lease_until>clock_timestamp()
              AND EXISTS(SELECT 1 FROM pengguna p WHERE p.id=r.guru_id AND p.role='MENTOR')
            """,claim.run().id(),claim.owner(),claim.lease(),claim.attempt())==1;
    }
    private RunRow fenced(Claim claim){
        return jdbc.query("""
            SELECT r.* FROM agent_run r JOIN pengguna p ON p.id=r.guru_id AND p.role='MENTOR'
            WHERE r.id=? AND r.guru_id=? AND r.state='RUNNING' AND r.lease_token=? AND r.attempt=?
              AND r.deadline>clock_timestamp() AND r.lease_until>clock_timestamp() FOR UPDATE OF r
            """,this::runRow,claim.run().id(),claim.owner(),claim.lease(),claim.attempt())
            .stream().findFirst().orElseThrow(()->new AgentFailure("LEASE_LOST",false));
    }
    void consume(Claim claim,String kind){
        String column,code;int max;
        switch(kind){
            case "TOOL" -> {column="tool_calls_used";code="TOOL_LIMIT";max=12;}
            case "REVISION" -> {column="revisions_used";code="REVISION_LIMIT";max=2;}
            case "RETRY" -> {column="retries_used";code="RETRY_LIMIT";max=2;}
            default -> throw new IllegalArgumentException("Unknown budget");
        }
        tx.executeWithoutResult(s->{
            fenced(claim);
            if(jdbc.update("UPDATE agent_run SET "+column+"="+column+"+1 WHERE id=? AND "+column+"<?",claim.run().id(),max)!=1)
                throw new AgentFailure(code,false);
        });
    }
    void recordStep(Claim claim,Step step){
        // save_pending is written atomically by savePending; a failed save is logged only while fenced.
        if(step.tool().equals("save_pending")&&step.outcome().equals("OK"))return;
        tx.executeWithoutResult(s->{fenced(claim);insertStep(claim,step);});
    }
    private void insertStep(Claim claim,Step step){
        int inserted=jdbc.update("""
            INSERT INTO agent_step(run_id,attempt,ordinal,call_id,tool_name,outcome,duration_ms,detail)
            VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(run_id,attempt,ordinal) DO NOTHING
            """,claim.run().id(),claim.attempt(),step.ordinal(),claim.attempt()+":"+step.ordinal(),step.tool(),step.outcome(),step.durationMillis(),step.detail());
        if(inserted==0){
            var same=jdbc.queryForObject("""
                SELECT count(*) FROM agent_step WHERE run_id=? AND attempt=? AND ordinal=? AND tool_name=? AND outcome=? AND duration_ms=? AND detail IS NOT DISTINCT FROM ?
                """,Integer.class,claim.run().id(),claim.attempt(),step.ordinal(),step.tool(),step.outcome(),step.durationMillis(),step.detail());
            if(same==null||same!=1) throw new AgentFailure("STEP_CONFLICT",false);
        }
    }
    void savePending(Claim claim,Draft draft,Evidence evidence){
        long start=System.nanoTime();
        tx.executeWithoutResult(s->{
            var current=owned(claim.owner(),claim.run().id(),true);
            if(current.summary().state().equals("WAITING_REVIEW")){
                var stored=storedDraft(claim.owner(),claim.run().id(),current.summary().currentVersion()).view();
                if(stored.id().equals(draft.id())&&stored.version()==draft.version()&&stored.hash().equals(hashQuestions(draft.questions())))return;
                throw new AgentFailure("DRAFT_CONFLICT",false);
            }
            fenced(claim);
            var actual=source(claim.owner(),claim.run().sourceId()).source();
            if(!actual.equals(evidence.source())||evidence.versions().isEmpty()||evidence.versions().size()>3
                    || !evidence.versions().getLast().draft().equals(draft)
                    || !AgentToolRegistry.validate(claim.run().target(),evidence.sections(),draft.questions()).isEmpty())
                throw new AgentFailure("DRAFT_NOT_VALIDATED",false);
            jdbc.update("""
                INSERT INTO agent_extraction(id,run_id,guru_id,source_sha256,mode,sections) VALUES (?,?,?,?,?,?::jsonb)
                """,evidence.extractionId(),claim.run().id(),claim.owner(),actual.sha256(),evidence.mode(),encode(evidence.sections()));
            int version=0;
            for(var item:evidence.versions()){
                var d=item.draft();
                if(!d.id().equals(draft.id())||d.version()!=++version
                        || !AgentToolRegistry.validate(claim.run().target(),evidence.sections(),d.questions()).equals(item.issues()))
                    throw new AgentFailure("DRAFT_NOT_VALIDATED",false);
                String state=d.equals(draft)?"WAITING_REVIEW":item.issues().isEmpty()?"SUPERSEDED":"INVALID";
                insertDraft(claim.run().id(),claim.owner(),evidence.extractionId(),d,item.issues(),state,null);
            }
            int ordinal=jdbc.queryForObject("SELECT coalesce(max(ordinal),0)+1 FROM agent_step WHERE run_id=? AND attempt=?",Integer.class,claim.run().id(),claim.attempt());
            insertStep(claim,new Step(ordinal,"save_pending","OK",Duration.ofNanos(System.nanoTime()-start).toMillis(),"Menunggu tinjauan; versi "+draft.version()));
            int updated=jdbc.update("""
                UPDATE agent_run SET state='WAITING_REVIEW',current_version=?,lease_token=NULL,lease_until=NULL,error_code=NULL,updated_at=clock_timestamp()
                WHERE id=? AND guru_id=? AND lease_token=? AND state='RUNNING' AND lease_until>clock_timestamp() AND deadline>clock_timestamp()
                """,draft.version(),claim.run().id(),claim.owner(),claim.lease());
            if(updated!=1)throw new AgentFailure("LEASE_LOST",false);
        });
    }
    void finish(Claim claim,State state,String code){
        if(state==State.WAITING_REVIEW)return; // committed by save_pending
        jdbc.update("""
            UPDATE agent_run SET state=?,error_code=?,lease_token=NULL,lease_until=NULL,updated_at=clock_timestamp()
            WHERE id=? AND guru_id=? AND state='RUNNING' AND lease_token=? AND attempt=?
              AND lease_until>clock_timestamp() AND deadline>clock_timestamp()
            """,state.name(),code,claim.run().id(),claim.owner(),claim.lease(),claim.attempt());
    }
    RunView review(long owner,UUID id,ReviewRequest req){
        return tx.execute(s->{
            var run=owned(owner,id,true).summary();
            if(req==null||req.version()==null||req.decision()==null||!Set.of("APPROVE","REJECT","EDIT").contains(req.decision())
                    ||req.note()!=null&&req.note().length()>500) throw AgentRunException.bad("INVALID_REVIEW","Periksa keputusan, versi dan catatan.");
            if(run.currentVersion()==null||!run.currentVersion().equals(req.version()))
                throw AgentRunException.conflict("VERSION_CONFLICT","Versi draf sudah berubah.");
            var old=storedDraft(owner,id,run.currentVersion());
            var sections=jdbc.query("""
                SELECT sections::text FROM agent_extraction WHERE id=? AND run_id=? AND guru_id=?
                """,(r,n)->decode(r.getString(1),SECTIONS),old.extractionId(),id,owner).stream().findFirst().orElseThrow(AgentRunException::missing);
            if(!hashQuestions(old.view().questions()).equals(old.view().hash())
                    || !AgentToolRegistry.validate(run.target(),sections,old.view().questions()).isEmpty())
                throw AgentRunException.conflict("DRAFT_INVALID","Draf tidak dapat diverifikasi.");
            if(req.decision().equals("EDIT")){
                if(!Set.of("WAITING_REVIEW","APPROVED","REJECTED").contains(run.state())||run.currentVersion()>=100)
                    throw AgentRunException.conflict("REVIEW_NOT_ALLOWED","Draf tidak dapat diedit.");
                List<Question> questions;
                try { questions=AgentToolRegistry.checkedQuestions(req.questions()); }
                catch(AgentFailure ex){throw AgentRunException.bad("DRAFT_INVALID","Ukuran atau struktur perubahan soal tidak valid.");}
                if(!AgentToolRegistry.validate(run.target(),sections,questions).isEmpty())
                    throw AgentRunException.bad("DRAFT_INVALID","Perubahan soal belum memenuhi struktur atau referensi sumber.");
                var edited=new Draft(old.view().id(),run.currentVersion()+1,questions);
                jdbc.update("UPDATE agent_draft SET status='SUPERSEDED' WHERE run_id=? AND guru_id=? AND version=?",id,owner,run.currentVersion());
                insertDraft(id,owner,old.extractionId(),edited,List.of(),"WAITING_REVIEW",req.note());
                jdbc.update("UPDATE agent_run SET state='WAITING_REVIEW',current_version=?,updated_at=clock_timestamp() WHERE id=? AND guru_id=?",edited.version(),id,owner);
            } else {
                if(req.questions()!=null)throw AgentRunException.bad("INVALID_REVIEW","Gunakan EDIT untuk mengubah soal.");
                if(!run.state().equals("WAITING_REVIEW"))throw AgentRunException.conflict("REVIEW_NOT_ALLOWED","Versi ini sudah ditinjau.");
                String state=req.decision().equals("APPROVE")?"APPROVED":"REJECTED";
                jdbc.update("UPDATE agent_draft SET status=?,review_decision=?,reviewed_by=?,reviewed_at=clock_timestamp(),review_note=? WHERE run_id=? AND guru_id=? AND version=?",
                        state,state,owner,req.note(),id,owner,run.currentVersion());
                jdbc.update("UPDATE agent_run SET state=?,updated_at=clock_timestamp() WHERE id=? AND guru_id=?",state,id,owner);
            }
            return view(owner,id);
        });
    }
    private void insertDraft(UUID run,long owner,UUID extraction,Draft draft,List<Issue> issues,String status,String note){
        jdbc.update("""
            INSERT INTO agent_draft(id,run_id,guru_id,extraction_id,version,content,content_hash,validation,status,edit_note)
            VALUES (?,?,?,?,?,?::jsonb,?,?::jsonb,?,?)
            """,draft.id(),run,owner,extraction,draft.version(),encode(draft.questions()),hashQuestions(draft.questions()),encode(issues),status,note);
    }
    private StoredDraft storedDraft(long owner,UUID run,int version){
        return jdbc.query("SELECT * FROM agent_draft WHERE run_id=? AND guru_id=? AND version=?",
            (r,n)->new StoredDraft(new DraftView(r.getObject("id",UUID.class),r.getInt("version"),r.getString("status"),r.getString("content_hash"),
                decode(r.getString("content"),QUESTIONS),decode(r.getString("validation"),ISSUES),instant(r,"reviewed_at"),r.getString("review_decision"),r.getString("review_note"),r.getString("edit_note")),
                r.getObject("extraction_id",UUID.class)),run,owner,version).stream().findFirst().orElseThrow(AgentRunException::missing);
    }
    private RunRow owned(long owner,UUID id,boolean lock){
        return jdbc.query("SELECT * FROM agent_run WHERE id=? AND guru_id=?"+(lock?" FOR UPDATE":""),this::runRow,id,owner)
                .stream().findFirst().orElseThrow(AgentRunException::missing);
    }
    private SourceRow sourceRow(ResultSet r,int n)throws SQLException{
        return new SourceRow(new SourceInfo(r.getObject("id",UUID.class),r.getString("filename"),r.getString("kind"),
                r.getInt("size_bytes"),r.getInt("pages"),r.getString("sha256"),r.getString("status"),instant(r,"created_at")),
                r.getLong("guru_id"),r.getString("provider"),r.getString("object_key"));
    }
    private RunRow runRow(ResultSet r,int n)throws SQLException{
        Target target=decode(r.getString("target_json"),new TypeReference<Target>(){});
        return new RunRow(new RunSummary(r.getObject("id",UUID.class),r.getObject("source_id",UUID.class),target,r.getString("state"),
                r.getString("model"),r.getInt("attempt"),r.getObject("current_version",Integer.class),r.getString("error_code"),
                instant(r,"deadline"),instant(r,"created_at"),instant(r,"updated_at")),
                r.getLong("guru_id"),r.getObject("lease_token",UUID.class),instant(r,"lease_until"),"TEXT_AND_PDF".equals(r.getString("consent_scope")));
    }
    private static Instant instant(ResultSet r,String name)throws SQLException{
        var value=r.getObject(name,OffsetDateTime.class);return value==null?null:value.toInstant();
    }
    private String hashQuestions(List<Question> questions){return hash(encode(questions).getBytes(StandardCharsets.UTF_8));}
    static String hash(byte[] bytes){
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}
        catch(java.security.NoSuchAlgorithmException ex){throw new IllegalStateException("SHA-256 unavailable");}
    }
    private String encode(Object value){
        try{return json.writeValueAsString(value);}catch(com.fasterxml.jackson.core.JsonProcessingException ex){throw new AgentFailure("SERIALIZATION_FAILED",false);}
    }
    private <T>T decode(String value,TypeReference<T> type){
        try{return json.readValue(value,type);}catch(com.fasterxml.jackson.core.JsonProcessingException ex){throw new AgentFailure("STORED_DATA_INVALID",false);}
    }
}
