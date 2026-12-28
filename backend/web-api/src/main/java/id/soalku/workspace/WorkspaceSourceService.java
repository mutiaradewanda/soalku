package id.soalku.workspace;

import com.fasterxml.jackson.databind.JsonNode;
import id.soalku.extraction.DocumentExtractor;
import id.soalku.material.MaterialStorage;
import java.io.IOException;
import java.security.MessageDigest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class WorkspaceSourceService {
    private final JdbcTemplate jdbc;
    private final MaterialStorage storage;
    private final DocumentExtractor extractor;
    private final TransactionTemplate tx;
    @org.springframework.beans.factory.annotation.Value("${soalku.storage.max-owner-bytes:104857600}")
    private long maxOwnerBytes;
    record Source(UUID id,String name,int size,String hash,String key,String status) {}
    record Reservation(UUID id,String uploadUrl) {}
    record SourceInfo(UUID id,String name,int size) {}
    WorkspaceSourceService(JdbcTemplate jdbc,MaterialStorage storage,DocumentExtractor extractor,PlatformTransactionManager manager) {
        this.jdbc=jdbc;this.storage=storage;this.extractor=extractor;this.tx=new TransactionTemplate(manager);
    }
    private Source row(ResultSet r,int n)throws SQLException {
        return new Source(r.getObject("id",UUID.class),r.getString("nama_file"),r.getInt("ukuran"),r.getString("sha256").trim(),r.getString("object_key"),r.getString("status"));
    }
    private static ResponseStatusException unavailable() { return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Penyimpanan berkas privat belum tersedia. Coba kembali nanti."); }
    private static ResponseStatusException missing() { return new ResponseStatusException(HttpStatus.NOT_FOUND,"Berkas materi tidak ditemukan."); }
    private static ResponseStatusException conflict() { return new ResponseStatusException(HttpStatus.CONFLICT,"Berkas materi sudah ditetapkan atau unggahan kedaluwarsa."); }
    void lockOwner(long owner) {
        if(jdbc.query("SELECT id FROM pengguna WHERE id=? AND role='SISWA' FOR UPDATE",(r,n)->r.getLong(1),owner).isEmpty()) throw missing();
    }
    Reservation reserve(long owner,long moduleId,String name,int size,String hash) {
        if(!"SUPABASE".equals(storage.provider())) throw unavailable();
        if(moduleId<=0||moduleId>9007199254740991L||name==null||name.isBlank()||name.length()>255||!name.matches("[^/\\\\\\p{Cntrl}]+")||
                !name.toLowerCase(Locale.ROOT).matches(".+\\.(pdf|docx)")||size<1||size>DocumentExtractor.MAX_BYTES||
                hash==null||!hash.matches("[a-f0-9]{64}")) throw WorkspaceValidation.bad("Berkas PDF/DOCX atau ukuran tidak valid.");
        UUID id=UUID.randomUUID();String ext=name.toLowerCase(Locale.ROOT).endsWith(".pdf")?"pdf":"docx";
        String key="workspace/"+owner+"/"+moduleId+"/"+id+"/original."+ext;
        tx.executeWithoutResult(status->{
            lockOwner(owner);
            if(jdbc.queryForObject("SELECT count(*) FROM modul_berkas_sumber WHERE pengguna_id=? AND status='PENDING' AND expires_at>now()",Integer.class,owner)>=5)
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Terlalu banyak unggahan belum selesai. Coba kembali nanti.");
            long reserved=jdbc.queryForObject("SELECT coalesce(sum(ukuran),0) FROM modul_berkas_sumber WHERE pengguna_id=?",Long.class,owner);
            if(reserved+size>maxOwnerBytes) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,
                    "Kuota berkas materi pribadi penuh. Hapus modul yang tidak diperlukan dan tunggu pembersihan penyimpanan.");
            if(jdbc.queryForObject("SELECT count(*) FROM modul_belajar_pribadi WHERE pengguna_id=? AND id=? AND sumber_berkas_id IS NOT NULL",Integer.class,owner,moduleId)>0)
                throw conflict();
            jdbc.update("""
                INSERT INTO modul_berkas_sumber(id,pengguna_id,modul_id,nama_file,ukuran,sha256,object_key,status,expires_at)
                VALUES (?,?,?,?,?,?,?,'PENDING',now()+interval '2 hours 10 minutes')
                """,id,owner,moduleId,name,size,hash,key);
        });
        try { return new Reservation(id,storage.signedUpload(key)); }
        catch(IOException failure) {
            // Signing might have succeeded without a response; expiry cleanup remains authoritative.
            throw unavailable();
        }
    }
    UUID requested(JsonNode body) {
        if(body==null||!body.isObject()||!body.hasNonNull("sourceFile")) return null;
        var id=body.path("sourceFile").path("id");
        if(!id.isTextual()) throw WorkspaceValidation.bad("ID berkas tidak valid.");
        try { return UUID.fromString(id.asText()); }
        catch(IllegalArgumentException failure) { throw WorkspaceValidation.bad("ID berkas tidak valid."); }
    }
    Source find(long owner,long moduleId,UUID id,boolean lock) {
        if(id==null) return null;
        return jdbc.query("""
                SELECT * FROM modul_berkas_sumber WHERE pengguna_id=? AND modul_id=? AND id=?
                """+(lock?" FOR UPDATE":""),this::row,owner,moduleId,id).stream().findFirst().orElseThrow(WorkspaceSourceService::missing);
    }
    /** Before a transaction, confirm the private object is immutable and exactly the submitted bytes. */
    UUID verify(long owner,long moduleId,JsonNode body) {
        UUID id=requested(body);
        if(id==null) return null;
        Source source=find(owner,moduleId,id,false);
        if(source.status().equals("ATTACHED")) return id;
        if(!source.status().equals("PENDING")) throw conflict();
        try {
            byte[] bytes=storage.read("SUPABASE",source.key(),source.size());
            if(bytes.length!=source.size()||!HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)).equals(source.hash()))
                throw WorkspaceValidation.bad("Isi berkas unggahan tidak sesuai.");
            extractor.extract(source.name(),bytes);
            return id;
        } catch(MaterialStorage.AssetTooLarge failure) { throw WorkspaceValidation.bad("Ukuran sumber berkas berbeda."); }
        catch(IOException failure) { throw unavailable(); }
        catch(java.security.NoSuchAlgorithmException failure) { throw new IllegalStateException(failure); }
    }
    SourceInfo attach(long owner,long moduleId,UUID requested,UUID current) {
        if(current!=null) {
            if(requested!=null&&!current.equals(requested)) throw conflict();
            Source source=find(owner,moduleId,current,true);
            if(!source.status().equals("ATTACHED")) throw conflict();
            return new SourceInfo(source.id(),source.name(),source.size());
        }
        if(requested==null) return null;
        Source source=find(owner,moduleId,requested,true);
        if(!source.status().equals("PENDING")||jdbc.update("""
            UPDATE modul_berkas_sumber SET status='ATTACHED'
            WHERE id=? AND status='PENDING' AND expires_at>now()
            """,requested)!=1) throw conflict();
        return new SourceInfo(source.id(),source.name(),source.size());
    }
    String download(long owner,long moduleId) {
        Source source=jdbc.query("""
            SELECT s.* FROM modul_belajar_pribadi m JOIN modul_berkas_sumber s ON s.id=m.sumber_berkas_id
            WHERE m.pengguna_id=? AND m.id=? AND s.pengguna_id=m.pengguna_id AND s.status='ATTACHED'
            """,this::row,owner,moduleId).stream().findFirst().orElseThrow(WorkspaceSourceService::missing);
        try { return storage.signedDownload(source.key())+"&download="+java.net.URLEncoder.encode(source.name(),java.nio.charset.StandardCharsets.UTF_8); }
        catch(IOException failure) { throw unavailable(); }
    }
    void markDeleted(UUID id) {
        if(id!=null) jdbc.update("UPDATE modul_berkas_sumber SET status='DELETE_PENDING' WHERE id=? AND status='ATTACHED'",id);
    }
    @Scheduled(initialDelayString="${soalku.storage.cleanup-delay-ms:60000}",fixedDelayString="${soalku.storage.cleanup-delay-ms:60000}")
    void cleanExpired() {
        if(!"SUPABASE".equals(storage.provider())) return;
        // After the 2h signed upload token expires, no browser can recreate a deleted object.
        // Never delete attached objects. Account deletions orphan the ledger intentionally for cleanup.
        var ready=tx.execute(status->{
            jdbc.update("""
                UPDATE modul_berkas_sumber s SET status='DELETE_PENDING'
                WHERE expires_at<now() AND (status='PENDING' OR (status='ATTACHED' AND NOT EXISTS
                    (SELECT 1 FROM modul_belajar_pribadi m WHERE m.sumber_berkas_id=s.id)))
                """);
            var batch=jdbc.query("""
                SELECT * FROM modul_berkas_sumber WHERE status='DELETE_PENDING' AND expires_at<now() AND cleanup_after<=now()
                ORDER BY cleanup_after,expires_at,id LIMIT 3 FOR UPDATE SKIP LOCKED
                """,this::row);
            for(Source source:batch) jdbc.update("UPDATE modul_berkas_sumber SET cleanup_after=now()+interval '15 minutes' WHERE id=?",source.id());
            return batch;
        });
        for(Source source:ready) try {
            storage.deleteCloudObject(source.key());
            jdbc.update("DELETE FROM modul_berkas_sumber WHERE id=? AND status='DELETE_PENDING'",source.id());
        } catch(IOException failure) {
            LoggerFactory.getLogger(WorkspaceSourceService.class).warn("Private material cleanup deferred");
        }
    }
}
