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
import com.fasterxml.jackson.core.type.TypeReference;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import id.soalku.ai.agent.AgentDraftService;
import id.soalku.ai.agent.AgentRunException;
import org.springframework.beans.factory.annotation.Autowired;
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
                  @Size(max=50) List<@Valid @NotNull Question> soal,
                  @Pattern(regexp="UJIAN|LATIHAN|REMEDIAL") String jenis,@Size(max=80) String targetKelas,@Size(max=200) List<@Pattern(regexp="[1-9][0-9]{0,18}") String> targetSiswa,
                  UUID agentDraftId,@Min(1) Integer agentDraftVersion) {
        Create(UUID id,BimbinganDtos.Tingkat tingkat,String mapel,String topik,String judul,Instant mulaiAt,Instant tutupAt,
               int durasiMenit,List<Question> soal,String jenis,String targetKelas,List<String> targetSiswa){
            this(id,tingkat,mapel,topik,judul,mulaiAt,tutupAt,durasiMenit,soal,jenis,targetKelas,targetSiswa,null,null);
        }
    }
    record BankCreate(@NotNull UUID id,@NotNull BimbinganDtos.Tingkat tingkat,@NotBlank @Size(max=150) String mapel,
                      @NotBlank @Size(max=255) String topik,@NotBlank @Size(max=255) String judul,
                      @NotEmpty @Size(max=50) List<@Valid @NotNull Question> soal) {}
    record BankSummary(UUID id,String tingkat,String mapel,String topik,String judul,int jumlahSoal) {}
    record Bank(BankSummary info,List<Question> soal) {}
    record Participant(String id,String nama,String kelas) {}
    record Score(String id,String nama,Integer totalSoal,Integer totalBenar,Instant selesaiAt,String status,int totalPelanggaran,boolean isAutoSubmitPelanggaran) {
        Score(String id,String nama,Integer totalSoal,Integer totalBenar,Instant selesaiAt,String status){this(id,nama,totalSoal,totalBenar,selesaiAt,status,0,false);}
    }
    record Exam(UUID id,String judul,String tingkat,String mapel,String topik,Instant mulaiAt,Instant tutupAt,
                int durasiMenit,int jumlahSoal,boolean kunciDirilis,UUID sesiId,boolean selesai,long jumlahPeserta,long jumlahSelesai,String jenis) {}
    static final String ELIGIBLE="""
        EXISTS (SELECT 1 FROM relasi_bimbingan r JOIN tiket_bimbingan t ON t.id=r.tiket_id JOIN pengguna p ON p.id=t.guru_id
            WHERE r.siswa_id=? AND t.guru_id=e.guru_id AND NOT t.dicabut AND r.tingkat=e.tingkat
              AND p.role='MENTOR'
              AND (t.tipe='WALI_KELAS' OR lower(btrim(t.mapel))=lower(btrim(e.mapel)))
              AND (t.bab IS NULL OR lower(btrim(t.bab))=lower(btrim(e.topik)))
              AND (e.target_kelas IS NULL OR lower(btrim(r.kelas))=lower(btrim(e.target_kelas)))
              AND (e.target_siswa IS NULL OR jsonb_exists(e.target_siswa,r.siswa_id::text)))
        """;
    // Current eligible roster (until closing time), plus every historical attempt.
    // UNION deduplicates students who hold more than one matching ticket.
    private static final String REPORT_ROSTER="""
        SELECT r.siswa_id FROM relasi_bimbingan r JOIN tiket_bimbingan t ON t.id=r.tiket_id
        JOIN pengguna u ON u.id=r.siswa_id AND u.role='SISWA' AND u.jenjang_siswa=e.tingkat
        WHERE t.guru_id=e.guru_id AND NOT t.dicabut AND r.tingkat=e.tingkat
          AND (t.tipe='WALI_KELAS' OR lower(btrim(t.mapel))=lower(btrim(e.mapel)))
          AND (t.bab IS NULL OR lower(btrim(t.bab))=lower(btrim(e.topik)))
          AND (e.target_kelas IS NULL OR lower(btrim(r.kelas))=lower(btrim(e.target_kelas)))
          AND (e.target_siswa IS NULL OR jsonb_exists(e.target_siswa,r.siswa_id::text))
          AND r.created_at<=e.tutup_at
        UNION SELECT s.siswa_id FROM sesi_cbt_berwaktu s WHERE s.ujian_privat_id=e.id
        """;
    private final JdbcTemplate jdbc;private final ObjectMapper json;private final Clock clock;private final AgentDraftService agentDrafts;
    PrivateExamService(JdbcTemplate jdbc,ObjectMapper json,Clock clock){this(jdbc,json,clock,null);}
    @Autowired
    PrivateExamService(JdbcTemplate jdbc,ObjectMapper json,Clock clock,AgentDraftService agentDrafts){this.jdbc=jdbc;this.json=json;this.clock=clock;this.agentDrafts=agentDrafts;}
    @Transactional(timeout=10)
    public Exam create(long guru,Create c){
        if(c.mulaiAt()==null||c.tutupAt()==null)throw invalid("Jadwal ujian wajib diisi.");
        // Recover an acknowledged-or-lost response without requiring the original
        // approval to still be current. This does not schedule a new exam.
        var replay=existingRequest(guru,c);
        if(replay.isPresent())return replay.get();
        var resolved=resolveExamQuestions(guru,c);
        List<Question> resolvedQuestions=resolved.questions();
        var provenance=resolved.provenance();
        validateQuestions(c.tingkat(),c.topik(),resolvedQuestions);
        if(c.mulaiAt()==null||c.tutupAt()==null||!c.tutupAt().isAfter(c.mulaiAt())||!c.tutupAt().isAfter(clock.instant())||java.time.Duration.between(c.mulaiAt(),c.tutupAt()).toMinutes()<c.durasiMenit())throw invalid("Jadwal harus menyediakan waktu yang cukup untuk ujian.");
        String targetClass=c.targetKelas()==null?null:c.targetKelas().strip();
        var targets=c.targetSiswa();
        if(targetClass!=null&&targetClass.isBlank() || targets!=null&&(targets.isEmpty()||new HashSet<>(targets).size()!=targets.size()) || targetClass!=null&&targets!=null)
            throw invalid("Pilih satu jenis target peserta yang valid.");
        if(targetClass!=null||targets!=null){
            var eligible=participants(guru,c.tingkat(),c.mapel(),c.topik());
            if(targetClass!=null&&eligible.stream().noneMatch(p->p.kelas().equalsIgnoreCase(targetClass))
                ||targets!=null&&!eligible.stream().map(Participant::id).collect(java.util.stream.Collectors.toSet()).containsAll(targets))
                throw invalid("Peserta harus terhubung melalui tiket yang sesuai.");
        }
        String questions=encode(resolvedQuestions);
        int inserted=jdbc.update("""
            INSERT INTO ujian_privat(id,guru_id,tingkat,mapel,topik,judul,daftar_soal,mulai_at,tutup_at,durasi_menit,target_kelas,target_siswa,jenis,agent_draft_id,agent_draft_version,agent_draft_hash)
            VALUES (?,?,?,?,?,?,CAST(? AS jsonb),?,?,?,?,CAST(? AS jsonb),?,?,?,?) ON CONFLICT(id) DO NOTHING
            """,c.id(),guru,c.tingkat().name(),c.mapel().strip(),c.topik().strip(),c.judul().strip(),questions,Timestamp.from(c.mulaiAt()),Timestamp.from(c.tutupAt()),c.durasiMenit(),targetClass,targets==null?null:encode(targets),c.jenis()==null?"UJIAN":c.jenis(),
            provenance==null?null:provenance.draftId(),provenance==null?null:provenance.version(),provenance==null?null:provenance.contentHash());
        if(inserted==0)return existingRequest(guru,c).orElseThrow(PrivateExamService::missing);
        var result=owned(guru,c.id());
        org.slf4j.LoggerFactory.getLogger(getClass()).atInfo().addKeyValue("event","exam.created").addKeyValue("exam_id",c.id()).addKeyValue("teacher_id",guru).log("Private exam created");
        return result;
    }
    private java.util.Optional<Exam> existingRequest(long guru,Create c){
        var matched=jdbc.query("""
            SELECT tingkat=? AND mapel=? AND topik=? AND judul=?
                AND mulai_at=? AND tutup_at=? AND durasi_menit=? AND jenis=?
                AND target_kelas IS NOT DISTINCT FROM CAST(? AS varchar)
                AND target_siswa IS NOT DISTINCT FROM CAST(? AS jsonb)
                AND agent_draft_id IS NOT DISTINCT FROM CAST(? AS uuid)
                AND agent_draft_version IS NOT DISTINCT FROM CAST(? AS integer)
                AND ((agent_draft_id IS NOT NULL AND ?) OR (agent_draft_id IS NULL AND daftar_soal=CAST(? AS jsonb))) AS matches
            FROM ujian_privat WHERE id=? AND guru_id=?
            """,(r,n)->r.getBoolean("matches"),c.tingkat().name(),c.mapel().strip(),c.topik().strip(),c.judul().strip(),
                Timestamp.from(c.mulaiAt()),Timestamp.from(c.tutupAt()),c.durasiMenit(),c.jenis()==null?"UJIAN":c.jenis(),
                c.targetKelas()==null?null:c.targetKelas().strip(),c.targetSiswa()==null?null:encode(c.targetSiswa()),
                c.agentDraftId(),c.agentDraftVersion(),c.soal()==null||c.soal().isEmpty(),
                c.soal()==null?null:encode(c.soal()),c.id(),guru);
        if(matched.isEmpty())return java.util.Optional.empty();
        if(!matched.getFirst())throw new TimedCbtService.Failure(HttpStatus.CONFLICT,"EXAM_REQUEST_CONFLICT",
                "ID ujian sudah digunakan dengan data berbeda. Muat ulang daftar sebelum membuat ujian baru.");
        return java.util.Optional.of(owned(guru,c.id()));
    }
    private record ResolvedQuestions(List<Question> questions,AgentDraftService.ApprovedDraftSnapshot provenance) {}
    private ResolvedQuestions resolveExamQuestions(long guru,Create c){
        if(c.agentDraftId()==null&&c.agentDraftVersion()==null){
            if(c.soal()==null||c.soal().isEmpty())throw invalid("Pilih jenjang dan 1–50 soal.");
            return new ResolvedQuestions(c.soal(),null);
        }
        if(c.agentDraftId()==null||c.agentDraftVersion()==null)throw invalid("Jalur agen memerlukan agentDraftId dan agentDraftVersion.");
        if(c.soal()!=null&&!c.soal().isEmpty())throw invalid("Jalur agen mengambil soal langsung dari draf yang disetujui.");
        if(agentDrafts==null)throw new TimedCbtService.Failure(HttpStatus.SERVICE_UNAVAILABLE,"AGENT_UNAVAILABLE","Layanan draf agen belum tersedia.");
        final AgentDraftService.ApprovedDraftSnapshot snapshot;
        try{snapshot=agentDrafts.loadApprovedSnapshot(guru,c.agentDraftId(),c.agentDraftVersion());}
        catch(AgentRunException ex){throw new TimedCbtService.Failure(ex.status(),ex.code(),ex.getMessage());}
        if(!snapshot.level().equals(c.tingkat().name()) || !snapshot.subject().strip().equalsIgnoreCase(c.mapel().strip())
                || !snapshot.topic().strip().equalsIgnoreCase(c.topik().strip()))
            throw invalid("Jenjang, mata pelajaran, dan topik ujian harus sesuai dengan draf agen yang disetujui.");
        var out=new java.util.ArrayList<Question>(snapshot.questions().size());
        for(int i=0;i<snapshot.questions().size();i++){
            var q=snapshot.questions().get(i);
            var opts=new java.util.ArrayList<Option>(q.options().size());
            for(int j=0;j<q.options().size();j++)opts.add(new Option(String.valueOf((char)('A'+j)),q.options().get(j)));
            out.add(new Question(i+1L,c.tingkat(),1L,c.topik().strip(),q.text(),opts,q.answerIndex(),q.explanation(),"SEDANG",null,null,null,false));
        }
        return new ResolvedQuestions(List.copyOf(out),snapshot);
    }
    private String encode(Object value){
        try{return json.writeValueAsString(value);}catch(com.fasterxml.jackson.core.JsonProcessingException e){throw new IllegalArgumentException("Invalid private exam data",e);}
    }
    @Transactional(timeout=10)
    public Bank saveBank(long guru,BankCreate c){
        validateQuestions(c.tingkat(),c.topik(),c.soal());
        jdbc.update("""
            INSERT INTO bank_soal_privat(id,guru_id,tingkat,mapel,topik,judul,daftar_soal)
            VALUES (?,?,?,?,?,?,CAST(? AS jsonb)) ON CONFLICT(id) DO NOTHING
            """,c.id(),guru,c.tingkat().name(),c.mapel().strip(),c.topik().strip(),c.judul().strip(),encode(c.soal()));
        return bank(guru,c.id());
    }
    @Transactional(timeout=10)
    public Bank updateBank(long guru,UUID id,BankCreate c){
        if(!id.equals(c.id()))throw invalid("ID bank tidak sesuai.");
        validateQuestions(c.tingkat(),c.topik(),c.soal());
        if(jdbc.update("""
            UPDATE bank_soal_privat SET tingkat=?,mapel=?,topik=?,judul=?,daftar_soal=CAST(? AS jsonb)
            WHERE id=? AND guru_id=?
            """,c.tingkat().name(),c.mapel().strip(),c.topik().strip(),c.judul().strip(),encode(c.soal()),id,guru)==0)throw missing();
        return bank(guru,id);
    }
    @Transactional(timeout=10)
    public void deleteBank(long guru,UUID id){
        if(jdbc.update("DELETE FROM bank_soal_privat WHERE id=? AND guru_id=?",id,guru)==0)throw missing();
    }
    private BankSummary bankRow(ResultSet r)throws SQLException{
        return new BankSummary(r.getObject("id",UUID.class),r.getString("tingkat"),r.getString("mapel"),r.getString("topik"),r.getString("judul"),r.getInt("jumlah_soal"));
    }
    List<BankSummary> banks(long guru,int page){
        return jdbc.query("""
            SELECT id,tingkat,mapel,topik,judul,jsonb_array_length(daftar_soal) AS jumlah_soal
            FROM bank_soal_privat WHERE guru_id=? ORDER BY created_at DESC,id LIMIT 50 OFFSET ?
            """,(r,n)->bankRow(r),guru,offset(page));
    }
    Bank bank(long guru,UUID id){
        return jdbc.query("""
            SELECT *,jsonb_array_length(daftar_soal) AS jumlah_soal FROM bank_soal_privat WHERE guru_id=? AND id=?
            """,(r,n)->{
                try{return new Bank(bankRow(r),json.readValue(r.getString("daftar_soal"),new TypeReference<List<Question>>(){}));}
                catch(com.fasterxml.jackson.core.JsonProcessingException e){throw new SQLException("Invalid stored bank",e);}
            },guru,id).stream().findFirst().orElseThrow(PrivateExamService::missing);
    }
    List<Participant> participants(long guru,BimbinganDtos.Tingkat tingkat,String mapel,String topik){
        return jdbc.query("""
            SELECT DISTINCT p.id,p.nama,r.kelas FROM relasi_bimbingan r
            JOIN tiket_bimbingan t ON t.id=r.tiket_id
            JOIN pengguna p ON p.id=r.siswa_id AND p.role='SISWA' AND p.jenjang_siswa=r.tingkat
            WHERE t.guru_id=? AND NOT t.dicabut AND r.tingkat=?
            AND (t.tipe='WALI_KELAS' OR lower(btrim(t.mapel))=lower(btrim(?)))
            AND (t.bab IS NULL OR lower(btrim(t.bab))=lower(btrim(?)))
            ORDER BY p.nama,p.id,r.kelas
            """,(r,n)->new Participant(r.getString("id"),r.getString("nama"),r.getString("kelas")),guru,tingkat.name(),mapel,topik);
    }
    List<Score> scores(long guru,UUID exam,int page){
        owned(guru,exam);
        return jdbc.query("""
            SELECT p.id,p.nama,s.selesai_at,h.total_soal,h.total_benar,
                COALESCE(s.total_pelanggaran,0) AS total_pelanggaran,
                COALESCE(s.auto_submit_pelanggaran,FALSE) AS auto_submit_pelanggaran,
                CASE WHEN s.selesai_at IS NOT NULL THEN 'SELESAI'
                     WHEN s.id IS NOT NULL AND s.berakhir_at<=? THEN 'MENUNGGU_PENILAIAN'
                     WHEN s.id IS NOT NULL THEN 'MENGERJAKAN'
                     WHEN e.tutup_at<=? THEN 'TIDAK_HADIR' ELSE 'BELUM_MULAI' END AS status
            FROM ujian_privat e CROSS JOIN LATERAL ("""+REPORT_ROSTER+"""
            ) roster
            JOIN pengguna p ON p.id=roster.siswa_id
            LEFT JOIN sesi_cbt_berwaktu s ON s.ujian_privat_id=e.id AND s.siswa_id=p.id
            LEFT JOIN hasil_cbt_browser h ON h.siswa_id=p.id AND h.id_sesi=s.id::text AND s.selesai_at IS NOT NULL
            WHERE e.id=? AND e.guru_id=? ORDER BY p.nama,p.id LIMIT 50 OFFSET ?
            """,(r,n)->new Score(r.getString("id"),r.getString("nama"),r.getObject("total_soal",Integer.class),r.getObject("total_benar",Integer.class),r.getTimestamp("selesai_at")==null?null:r.getTimestamp("selesai_at").toInstant(),r.getString("status"),r.getInt("total_pelanggaran"),r.getBoolean("auto_submit_pelanggaran")),Timestamp.from(clock.instant()),Timestamp.from(clock.instant()),exam,guru,offset(page));
    }
    record Export(String nama,String base64) {}
    Export excel(long guru,UUID exam){
        owned(guru,exam);
        try(var workbook=new org.apache.poi.xssf.usermodel.XSSFWorkbook();var output=new java.io.ByteArrayOutputStream()){
            var sheet=workbook.createSheet("Nilai");
            var header=sheet.createRow(0);
            String[] titles={"Nama","Benar","Jumlah soal","Nilai","Status","Pelanggaran"};
            for(int i=0;i<titles.length;i++)header.createCell(i).setCellValue(titles[i]);
            int index=1;
            for(int page=0;page<41;page++){
                var batch=scores(guru,exam,page);
                for(var s:batch){
                    if(index>2000)throw invalid("Ekspor maksimal 2000 peserta. Hubungi pengelola untuk laporan lebih besar.");
                    var row=sheet.createRow(index++);
                    row.createCell(0).setCellValue(s.nama());
                    if(s.totalBenar()!=null)row.createCell(1).setCellValue(s.totalBenar());
                    if(s.totalSoal()!=null&&s.totalSoal()>0){
                        row.createCell(2).setCellValue(s.totalSoal());
                        if(s.totalBenar()!=null)row.createCell(3).setCellValue(Math.round(100.0*s.totalBenar()/s.totalSoal()));
                    }
                    row.createCell(4).setCellValue(s.status().replace('_',' '));
                    row.createCell(5).setCellValue(s.totalPelanggaran()+"/3"+(s.isAutoSubmitPelanggaran()?" (Auto-submit)":""));
                }
                if(batch.size()<50)break;
            }
            sheet.setColumnWidth(0,40*256);for(int i=1;i<6;i++)sheet.setColumnWidth(i,20*256);
            workbook.write(output);
            return new Export("nilai-"+exam+".xlsx",java.util.Base64.getEncoder().encodeToString(output.toByteArray()));
        }catch(java.io.IOException e){throw new IllegalStateException("Gagal membuat laporan Excel",e);}
    }
    static void validateQuestions(BimbinganDtos.Tingkat level,String topic,List<Question> questions){
        if(level==BimbinganDtos.Tingkat.SEMUA||questions==null||questions.isEmpty()||questions.size()>50)throw invalid("Pilih jenjang dan 1–50 soal.");
        var ids=new HashSet<Long>();var prompts=new HashSet<String>();
        for(var q:questions){if(q.opsi().stream().map(o->o.label()).distinct().count()!=q.opsi().size()||q.opsi().stream().map(o->o.teks().strip().toLowerCase(Locale.ROOT)).distinct().count()!=q.opsi().size())throw invalid("Opsi jawaban harus unik.");if(q.tingkat()!=level||!q.topik().strip().equalsIgnoreCase(topic.strip())||q.kunciJawabanIndex()==null||q.kunciJawabanIndex()<0||q.kunciJawabanIndex()>=q.opsi().size()||!ids.add(q.id())||!prompts.add(q.pertanyaan().strip().toLowerCase(Locale.ROOT)))throw invalid("Soal ujian berulang atau tidak sesuai topik, jenjang, dan opsi.");}
    }
    private static final String TEACHER_ROWS="""
        SELECT e.*,NULL::uuid AS sesi_id,FALSE AS selesai, jsonb_array_length(e.daftar_soal) AS jumlah_soal,
          (SELECT count(*) FROM ("""+REPORT_ROSTER+"""
            ) roster) AS peserta,
          (SELECT count(*) FROM sesi_cbt_berwaktu s WHERE s.ujian_privat_id=e.id AND s.selesai_at IS NOT NULL) AS selesai_count
        FROM ujian_privat e WHERE e.guru_id=?
        """;
    List<Exam> teacher(long guru,int page){return jdbc.query(TEACHER_ROWS+" ORDER BY e.created_at DESC,e.id LIMIT 50 OFFSET ?",this::row,guru,offset(page));}
    private Exam owned(long guru,UUID id){return jdbc.query(TEACHER_ROWS+" AND e.id=?",this::row,guru,id).stream().findFirst().orElseThrow(PrivateExamService::missing);}
    List<Exam> student(long student,int page){return jdbc.query("""
        SELECT e.id,e.judul,e.tingkat,e.mapel,e.topik,e.jenis,e.mulai_at,e.tutup_at,e.durasi_menit,e.dirilis_at,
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
    private Exam row(ResultSet r,int n)throws SQLException{return new Exam(r.getObject("id",UUID.class),r.getString("judul"),r.getString("tingkat"),r.getString("mapel"),r.getString("topik"),r.getTimestamp("mulai_at").toInstant(),r.getTimestamp("tutup_at").toInstant(),r.getInt("durasi_menit"),r.getInt("jumlah_soal"),r.getTimestamp("dirilis_at")!=null,r.getObject("sesi_id",UUID.class),r.getBoolean("selesai"),r.getLong("peserta"),r.getLong("selesai_count"),r.getString("jenis"));}
    private static long offset(int page){if(page<0||page>10000)throw invalid("Halaman tidak valid.");return page*50L;}
    static TimedCbtService.Failure invalid(String message){return new TimedCbtService.Failure(HttpStatus.BAD_REQUEST,"EXAM_INVALID",message);}
    static TimedCbtService.Failure missing(){return new TimedCbtService.Failure(HttpStatus.NOT_FOUND,"EXAM_NOT_FOUND","Ujian tidak tersedia.");}
}
