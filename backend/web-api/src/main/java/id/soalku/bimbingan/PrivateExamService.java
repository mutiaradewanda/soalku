package id.soalku.bimbingan;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Clock;
import java.time.Instant;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static id.soalku.bimbingan.TimedCbtDtos.*;

@Service
class PrivateExamService {
    record Create(@NotNull UUID id,@NotNull BimbinganDtos.Tingkat tingkat,@NotBlank @Size(max=150) String mapel,
                  @NotBlank @Size(max=255) String topik,@NotBlank @Size(max=255) String judul,
                  @NotNull Instant mulaiAt,@NotNull Instant tutupAt,@Min(5) @Max(120) int durasiMenit,
                  @NotEmpty @Size(max=50) List<@Valid @NotNull Question> soal) {}
    record Exam(UUID id,String judul,String tingkat,String mapel,String topik,Instant mulaiAt,Instant tutupAt,
                int durasiMenit,int jumlahSoal,boolean kunciDirilis,UUID sesiId,boolean selesai,long jumlahPeserta,long jumlahSelesai) {}
    static final String ELIGIBLE="""
        EXISTS (SELECT 1 FROM relasi_bimbingan r JOIN tiket_bimbingan t ON t.id=r.tiket_id JOIN pengguna p ON p.id=t.guru_id
            WHERE r.siswa_id=? AND t.guru_id=e.guru_id AND NOT t.dicabut AND r.tingkat=e.tingkat
              AND p.role='MENTOR' AND p.guru_verifikasi IN ('LEGACY','VERIFIED')
              AND (t.tipe='WALI_KELAS' OR lower(btrim(t.mapel))=lower(btrim(e.mapel)))
              AND (t.bab IS NULL OR lower(btrim(t.bab))=lower(btrim(e.topik))))
        """;
    private final JdbcTemplate jdbc;private final ObjectMapper json;private final Clock clock;
    PrivateExamService(JdbcTemplate jdbc,ObjectMapper json,Clock clock){this.jdbc=jdbc;this.json=json;this.clock=clock;}
    @Transactional(timeout=10)
    public Exam create(long guru,Create c){
        validateQuestions(c.tingkat(),c.topik(),c.soal());
        if(c.mulaiAt()==null||c.tutupAt()==null||!c.tutupAt().isAfter(c.mulaiAt())||!c.tutupAt().isAfter(clock.instant())||java.time.Duration.between(c.mulaiAt(),c.tutupAt()).toMinutes()<c.durasiMenit())throw invalid("Jadwal harus menyediakan waktu yang cukup untuk ujian.");
        String questions;
        try{questions=json.writeValueAsString(c.soal());}catch(com.fasterxml.jackson.core.JsonProcessingException e){throw new IllegalArgumentException("Invalid private exam data",e);}
        jdbc.update("""
            INSERT INTO ujian_privat(id,guru_id,tingkat,mapel,topik,judul,daftar_soal,mulai_at,tutup_at,durasi_menit)
            VALUES (?,?,?,?,?,?,CAST(? AS jsonb),?,?,?) ON CONFLICT(id) DO NOTHING
            """,c.id(),guru,c.tingkat().name(),c.mapel().strip(),c.topik().strip(),c.judul().strip(),questions,Timestamp.from(c.mulaiAt()),Timestamp.from(c.tutupAt()),c.durasiMenit());
        var result=owned(guru,c.id());
        org.slf4j.LoggerFactory.getLogger(getClass()).atInfo().addKeyValue("event","exam.created").addKeyValue("exam_id",c.id()).addKeyValue("teacher_id",guru).log("Private exam created");
        return result;
    }
    static void validateQuestions(BimbinganDtos.Tingkat level,String topic,List<Question> questions){
        if(level==BimbinganDtos.Tingkat.SEMUA||questions==null||questions.isEmpty()||questions.size()>50)throw invalid("Pilih jenjang dan 1–50 soal.");
        var ids=new HashSet<Long>();var prompts=new HashSet<String>();
        for(var q:questions){if(q.opsi().stream().map(o->o.label()).distinct().count()!=q.opsi().size()||q.opsi().stream().map(o->o.teks().strip().toLowerCase(Locale.ROOT)).distinct().count()!=q.opsi().size())throw invalid("Opsi jawaban harus unik.");if(q.tingkat()!=level||!q.topik().strip().equalsIgnoreCase(topic.strip())||q.kunciJawabanIndex()==null||q.kunciJawabanIndex()<0||q.kunciJawabanIndex()>=q.opsi().size()||!ids.add(q.id())||!prompts.add(q.pertanyaan().strip().toLowerCase(Locale.ROOT)))throw invalid("Soal ujian berulang atau tidak sesuai topik, jenjang, dan opsi.");}
    }
    private static final String TEACHER_ROWS="""
        SELECT e.*,NULL::uuid AS sesi_id,FALSE AS selesai, jsonb_array_length(e.daftar_soal) AS jumlah_soal,
          (SELECT count(*) FROM sesi_cbt_berwaktu s WHERE s.ujian_privat_id=e.id) AS peserta,
          (SELECT count(*) FROM sesi_cbt_berwaktu s WHERE s.ujian_privat_id=e.id AND (s.selesai_at IS NOT NULL OR s.berakhir_at<=CURRENT_TIMESTAMP)) AS selesai_count
        FROM ujian_privat e WHERE e.guru_id=?
        """;
    List<Exam> teacher(long guru,int page){return jdbc.query(TEACHER_ROWS+" ORDER BY e.created_at DESC,e.id LIMIT 50 OFFSET ?",this::row,guru,offset(page));}
    private Exam owned(long guru,UUID id){return jdbc.query(TEACHER_ROWS+" AND e.id=?",this::row,guru,id).stream().findFirst().orElseThrow(PrivateExamService::missing);}
    List<Exam> student(long student,int page){return jdbc.query("""
        SELECT e.id,e.judul,e.tingkat,e.mapel,e.topik,e.mulai_at,e.tutup_at,e.durasi_menit,e.dirilis_at,
            jsonb_array_length(e.daftar_soal) AS jumlah_soal,s.id AS sesi_id,s.selesai_at IS NOT NULL AS selesai,0 AS peserta,0 AS selesai_count
          FROM ujian_privat e JOIN pengguna u ON u.id=? AND u.role='SISWA' AND u.jenjang_siswa=e.tingkat
          LEFT JOIN sesi_cbt_berwaktu s ON s.ujian_privat_id=e.id AND s.siswa_id=u.id
        WHERE s.id IS NOT NULL OR
        """+ELIGIBLE+" ORDER BY e.tutup_at DESC,e.id LIMIT 50 OFFSET ?",this::row,student,student,offset(page));}
    @Transactional(timeout=5)
    public Exam release(long guru,UUID id){
        var exam=owned(guru,id);
        if(exam.kunciDirilis())return exam;
        if(clock.instant().isBefore(exam.tutupAt()))throw invalid("Kunci hanya dapat dirilis setelah periode ujian ditutup.");
        jdbc.update("UPDATE ujian_privat SET dirilis_at=? WHERE guru_id=? AND id=? AND dirilis_at IS NULL AND tutup_at<=?",Timestamp.from(clock.instant()),guru,id,Timestamp.from(clock.instant()));
        return owned(guru,id);
    }
    private Exam row(ResultSet r,int n)throws SQLException{return new Exam(r.getObject("id",UUID.class),r.getString("judul"),r.getString("tingkat"),r.getString("mapel"),r.getString("topik"),r.getTimestamp("mulai_at").toInstant(),r.getTimestamp("tutup_at").toInstant(),r.getInt("durasi_menit"),r.getInt("jumlah_soal"),r.getTimestamp("dirilis_at")!=null,r.getObject("sesi_id",UUID.class),r.getBoolean("selesai"),r.getLong("peserta"),r.getLong("selesai_count"));}
    private static long offset(int page){if(page<0||page>10000)throw invalid("Halaman tidak valid.");return page*50L;}
    static TimedCbtService.Failure invalid(String message){return new TimedCbtService.Failure(HttpStatus.BAD_REQUEST,"EXAM_INVALID",message);}
    static TimedCbtService.Failure missing(){return new TimedCbtService.Failure(HttpStatus.NOT_FOUND,"EXAM_NOT_FOUND","Ujian tidak tersedia.");}
}
