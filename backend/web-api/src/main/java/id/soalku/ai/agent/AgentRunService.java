package id.soalku.ai.agent;

import id.soalku.ai.GeminiProperties;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import static id.soalku.ai.agent.AgentDtos.*;
import static id.soalku.ai.agent.AgentRunDtos.*;

@Service
class AgentRunService {
    private final AgentRunRepository repository;
    private final AgentSourceService sources;
    private final AgentDraftService drafts;
    private final GeminiProperties gemini;
    private final boolean enabled;
    AgentRunService(AgentRunRepository repository,AgentSourceService sources,AgentDraftService drafts,GeminiProperties gemini,
                    @Value("${soalku.agent.enabled:false}") boolean enabled){
        this.repository=repository;this.sources=sources;this.drafts=drafts;this.gemini=gemini;this.enabled=enabled;
    }
    SourceInfo upload(long owner,String filename,byte[] bytes){
        if(!enabled)throw AgentRunException.unavailable();
        return sources.upload(owner,filename,bytes);
    }
    SourceReservation reserveCloud(long owner,SourceUploadRequest req){
        if(!enabled)throw AgentRunException.unavailable();
        return sources.reserveCloud(owner,req);
    }
    SourceInfo finalizeCloud(long owner,UUID id){
        if(!enabled)throw AgentRunException.unavailable();
        return sources.finalizeCloud(owner,id);
    }
    void deleteSource(long owner,UUID id){ repository.deleteUnusedSource(owner,id); }
    List<SourceInfo> sources(long owner){return repository.sources(owner);}
    RunSummary start(long owner,String key,StartRequest req){
        if(!enabled||!gemini.configured())throw AgentRunException.unavailable();
        if(key==null||!key.matches("[A-Za-z0-9._:-]{1,100}")||req==null||req.sourceId()==null||req.jumlahSoal()==null||!Boolean.TRUE.equals(req.consent()))
            throw AgentRunException.bad("INVALID_RUN","Isi sumber, tujuan, jumlah soal, persetujuan pemrosesan AI, dan Idempotency-Key.");
        Target target;
        try{target=new Target(req.jenjang(),req.mapel(),req.topik(),req.jumlahSoal());}
        catch(IllegalArgumentException ex){throw AgentRunException.bad("INVALID_TARGET","Jenjang, mapel, topik, atau jumlah soal tidak valid.");}
        return repository.start(owner,req.sourceId(),target,gemini.model(),key,Boolean.TRUE.equals(req.ocrConsent()));
    }
    List<RunSummary> runs(long owner,int page){
        if(page<0||page>1000)throw AgentRunException.bad("INVALID_PAGE","Halaman tidak valid.");
        return repository.runs(owner,page);
    }
    RunView view(long owner,UUID run){return repository.view(owner,run);}
    RunSummary cancel(long owner,UUID run){return repository.cancel(owner,run);}
    RunView review(long owner,UUID run,ReviewRequest req){
        if(req!=null&&req.questions()!=null&&req.questions().size()>10)throw AgentRunException.bad("INVALID_REVIEW","Maksimal 10 soal per draf.");
        return repository.review(owner,run,req);
    }
    AgentDraftService.ApprovedDraftSummary approvedDraft(long owner,UUID id,int version){return drafts.getApproved(owner,id,version);}
    List<AgentDraftService.ApprovedDraftSummary> approvedDrafts(long owner,int page){
        return drafts.listApproved(owner,page);
    }
}
