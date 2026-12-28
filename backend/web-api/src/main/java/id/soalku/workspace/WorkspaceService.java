package id.soalku.workspace;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static id.soalku.workspace.WorkspaceValidation.*;

@Service
class WorkspaceService {
    private static final Logger log=LoggerFactory.getLogger(WorkspaceService.class);
    private static final int PAGE=50;
    private final JdbcTemplate jdbc;private final ObjectMapper json;private final WorkspaceSourceService sources;
    WorkspaceService(JdbcTemplate jdbc,ObjectMapper json,WorkspaceSourceService sources){this.jdbc=jdbc;this.json=json;this.sources=sources;}
    private JsonNode parse(String value)throws SQLException{try{return json.readTree(value);}catch(Exception e){throw new SQLException("Invalid stored workspace artifact",e);}}
    private long offset(int page){if(page<0)throw bad("Halaman tidak valid.");return (long)page*PAGE;}
    private String studentLevel(long owner){return jdbc.query("SELECT jenjang_siswa FROM pengguna WHERE id=? AND role='SISWA' AND jenjang_siswa IS NOT NULL",(r,n)->r.getString(1),owner).stream().findFirst().orElseThrow(()->bad("Jenjang siswa belum tersedia."));}
    List<JsonNode> modules(long owner,int page){
        return jdbc.query("""
            SELECT m.isi,s.id AS source_id,s.nama_file,s.ukuran FROM modul_belajar_pribadi m
            LEFT JOIN modul_berkas_sumber s ON s.id=m.sumber_berkas_id AND s.status='ATTACHED'
            WHERE m.pengguna_id=? ORDER BY m.created_at DESC,m.id DESC LIMIT ? OFFSET ?
            """,(r,n)->{
                ObjectNode node=(ObjectNode)parse(r.getString("isi"));node.remove("sourceFile");
                UUID source=r.getObject("source_id",UUID.class);
                if(source!=null) node.set("sourceFile",json.valueToTree(new WorkspaceSourceService.SourceInfo(source,r.getString("nama_file"),r.getInt("ukuran"))));
                return node;
            },owner,PAGE,offset(page));
    }
    void validateModule(long owner,long id,JsonNode body){module(body,id,studentLevel(owner));}
    @Transactional public JsonNode saveModule(long owner,long id,JsonNode body,UUID verified){
        sources.lockOwner(owner);
        String level=studentLevel(owner);module(body,id,level);
        UUID current=jdbc.query("SELECT sumber_berkas_id FROM modul_belajar_pribadi WHERE pengguna_id=? AND id=?",(r,n)->r.getObject(1,UUID.class),owner,id)
                .stream().filter(java.util.Objects::nonNull).findFirst().orElse(null);
        // A raw client-supplied ID is not sufficient: controller verified the uploaded file first.
        var source=sources.attach(owner,id,verified,current);
        ObjectNode content=((ObjectNode)body).deepCopy();content.remove("sourceFile");
        jdbc.update("""
           INSERT INTO modul_belajar_pribadi(pengguna_id,id,tingkat,isi,sumber_berkas_id) VALUES (?,?,?,CAST(? AS jsonb),?)
           ON CONFLICT(pengguna_id,id) DO UPDATE SET isi=EXCLUDED.isi,sumber_berkas_id=EXCLUDED.sumber_berkas_id,updated_at=CURRENT_TIMESTAMP
           """,owner,id,level,content.toString(),source==null?null:source.id());
        if(source!=null) content.set("sourceFile",json.valueToTree(source));
        log.atInfo().addKeyValue("event","workspace.module_saved").addKeyValue("owner",owner).addKeyValue("id",id).log("Private module saved");return content;
    }
    @Transactional public void deleteModule(long owner,long id){
        sources.lockOwner(owner);
        UUID current=jdbc.query("SELECT sumber_berkas_id FROM modul_belajar_pribadi WHERE pengguna_id=? AND id=?",(r,n)->r.getObject(1,UUID.class),owner,id)
                .stream().filter(java.util.Objects::nonNull).findFirst().orElse(null);
        jdbc.update("DELETE FROM modul_belajar_pribadi WHERE pengguna_id=? AND id=?",owner,id);sources.markDeleted(current);
    }
    private static final String BANK="SELECT b.*,p.nama FROM bank_soal_guru b JOIN pengguna p ON p.id=b.guru_id ";
    private JsonNode bankRow(ResultSet r,int row)throws SQLException{ObjectNode value=(ObjectNode)parse(r.getString("isi"));value.put("statusReview",r.getString("status_review"));String note=r.getString("catatan_reviewer");if(note!=null)value.put("catatanReviewer",note);else value.remove("catatanReviewer");if(!"MENUNGGU".equals(r.getString("status_review")))value.put("reviewer",r.getString("nama"));else value.remove("reviewer");return value;}
    List<JsonNode> bank(long owner,int page){return jdbc.query(BANK+"WHERE b.guru_id=? ORDER BY b.created_at DESC,b.id DESC LIMIT ? OFFSET ?",this::bankRow,owner,PAGE,offset(page));}
    private JsonNode getQuestion(long owner,long id){return jdbc.query(BANK+"WHERE b.guru_id=? AND b.id=?",this::bankRow,owner,id).stream().findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Soal tidak ditemukan."));}
    @Transactional public List<JsonNode> addBank(long owner,List<JsonNode> questions){
        if(questions==null||questions.isEmpty()||questions.size()>50)throw bad("Batas 1–50 soal per batch.");var ids=new HashSet<Long>();var saved=new ArrayList<JsonNode>();
        for(var q:questions){bankQuestion(q);long id=id(q);if(!ids.add(id))throw bad("ID soal berulang.");ObjectNode content=((ObjectNode)q).deepCopy();content.remove(List.of("statusReview","reviewer","catatanReviewer"));
            jdbc.update("INSERT INTO bank_soal_guru(guru_id,id,tingkat,mapel,topik,isi) VALUES (?,?,?,?,?,CAST(? AS jsonb)) ON CONFLICT(guru_id,id) DO NOTHING",owner,id,level(q),text(q,"mataPelajaran",150),text(q,"topik",255),content.toString());saved.add(getQuestion(owner,id));}
        log.atInfo().addKeyValue("event","workspace.bank_saved").addKeyValue("owner",owner).addKeyValue("count",saved.size()).log("Teacher bank batch saved");return saved;
    }
    @Transactional public JsonNode editBank(long owner,long id,JsonNode q){bankQuestion(q);if(id(q)!=id)throw bad("ID soal tidak sesuai.");ObjectNode content=((ObjectNode)q).deepCopy();content.remove(List.of("statusReview","reviewer","catatanReviewer"));
        // Editing reviewed content requires review again; status is never supplied by the client.
        int rows=jdbc.update("""
            UPDATE bank_soal_guru SET tingkat=?,mapel=?,topik=?,isi=CAST(? AS jsonb),status_review='MENUNGGU',catatan_reviewer=NULL,direview_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE guru_id=? AND id=?
            """,level(q),text(q,"mataPelajaran",150),text(q,"topik",255),content.toString(),owner,id);
        if(rows==0)throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Soal tidak ditemukan.");return getQuestion(owner,id);
    }
    @Transactional public List<JsonNode> decide(long owner,List<Long> ids,String status,String note){if(ids==null||ids.isEmpty()||ids.size()>500||!List.of("DISETUJUI","DITOLAK").contains(status)|| (note!=null&&note.length()>4000))throw bad("Keputusan review tidak valid.");if("DITOLAK".equals(status)&&(note==null||note.isBlank()))throw bad("Isi alasan penolakan.");var result=new ArrayList<JsonNode>();
        for(Long id:new java.util.LinkedHashSet<>(ids)){if(id==null||id<=0)throw bad("ID soal tidak valid.");int rows=jdbc.update("UPDATE bank_soal_guru SET status_review=?,catatan_reviewer=?,direview_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE guru_id=? AND id=?",status,"DITOLAK".equals(status)?note:null,owner,id);if(rows==0)throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Soal tidak ditemukan.");result.add(getQuestion(owner,id));}return result;}
    void clearBank(long owner){jdbc.update("DELETE FROM bank_soal_guru WHERE guru_id=?",owner);}
    List<JsonNode> approved(long student,int page){return jdbc.query(BANK+"""
        WHERE b.status_review='DISETUJUI' AND EXISTS(SELECT 1 FROM pengguna p WHERE p.id=b.guru_id AND p.role='MENTOR' AND p.guru_verifikasi IN ('VERIFIED','LEGACY')) AND EXISTS(SELECT 1 FROM relasi_bimbingan r JOIN tiket_bimbingan t ON t.id=r.tiket_id
             WHERE r.siswa_id=? AND t.guru_id=b.guru_id AND NOT t.dicabut AND r.tingkat=b.tingkat
              AND (t.tipe='WALI_KELAS' OR lower(t.mapel)=lower(b.mapel)) AND (t.bab IS NULL OR lower(t.bab)=lower(b.topik)))
        ORDER BY b.created_at DESC,b.guru_id,b.id DESC LIMIT ? OFFSET ?
        """,this::bankRow,student,PAGE,offset(page));}
}
