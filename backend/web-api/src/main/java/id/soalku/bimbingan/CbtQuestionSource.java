package id.soalku.bimbingan;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

import static id.soalku.bimbingan.TimedCbtDtos.*;

/** Resolves browser-local question IDs against authorized, persisted question content. */
final class CbtQuestionSource {
    record Resolved(List<Question> questions, boolean trusted) {}
    private record Candidate(Question question, boolean trusted) {}
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    CbtQuestionSource(JdbcTemplate jdbc, ObjectMapper json) { this.jdbc=jdbc; this.json=json; }

    Resolved resolve(long student, Start request) {
        var candidates = new ArrayList<Candidate>();
        boolean missingGrade=false;
        String level=request.tingkat().name(), subject=request.mapel().strip();
        // The existing dataset is managed outside Flyway. Do not create or modify it here.
        // Missing private dataset table on an installation without the dataset is supported.
        if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT to_regclass(?) IS NOT NULL",Boolean.class,"dataset_soal"))) {
            Integer grade=jdbc.query("SELECT kelas FROM profil_pengguna WHERE pengguna_id=?",(r,n)->grade(r.getString(1)),student)
                    .stream().filter(Objects::nonNull).findFirst().orElse(null);
            // Limit by level and submitted prompts (question IDs are browser-local and cannot be trusted).
            var prompts=request.daftarSoal().stream().map(q->q.pertanyaan().strip()).toArray(String[]::new);
            var rows=jdbc.query("""
                    SELECT payload::text FROM dataset_soal WHERE status='VERIFIED'
                    AND payload->>'level'=? AND btrim(payload->>'question')=ANY(?)
                    """, ps->{ps.setString(1,level);ps.setArray(2,ps.getConnection().createArrayOf("text",prompts));},(r,n)->r.getString(1));
            for(String row:rows) {
                JsonNode item=parse(row);
                if(!subject.equalsIgnoreCase(datasetSubject(item.path("subject").asText())))continue;
                if(grade==null){missingGrade=true;continue;}
                if(!hasGrade(item,grade))continue;
                Candidate candidate=dataset(item,request.tingkat());
                if(candidate!=null)candidates.add(candidate);
            }
        }
        for(String row:jdbc.query("""
                SELECT b.isi::text FROM bank_soal_guru b WHERE b.status_review='DISETUJUI' AND b.tingkat=?
                AND EXISTS(SELECT 1 FROM pengguna p WHERE p.id=b.guru_id AND p.role='MENTOR')
                AND lower(btrim(b.mapel))=lower(?) AND EXISTS (
                  SELECT 1 FROM relasi_bimbingan r JOIN tiket_bimbingan t ON t.id=r.tiket_id
                  WHERE r.siswa_id=? AND t.guru_id=b.guru_id AND NOT t.dicabut AND r.tingkat=b.tingkat
                  AND (t.tipe='WALI_KELAS' OR lower(t.mapel)=lower(b.mapel))
                  AND (t.bab IS NULL OR lower(t.bab)=lower(b.topik)))
                """,(r,n)->r.getString(1),level,subject,student)) {
            JsonNode item=parse(row);
            Candidate candidate=workspace(item,request.tingkat(),item.path("topik").asText(),1,true);
            if(candidate!=null)candidates.add(candidate);
        }
        // Released private exam snapshots are not in the public bank. Only this student's
        // own completed, released attempts can supply remedial questions.
        if(request.mode()==BimbinganDtos.Mode.FOKUS_KELEMAHAN){
            for(String row:jdbc.query("""
                SELECT DISTINCT q.value::text FROM sesi_cbt_berwaktu s
                JOIN ujian_privat e ON e.id=s.ujian_privat_id
                CROSS JOIN LATERAL jsonb_array_elements(s.daftar_soal) q
                WHERE s.siswa_id=? AND s.selesai_at IS NOT NULL AND s.tingkat=?
                  AND lower(btrim(s.mapel))=lower(?) AND e.dirilis_at IS NOT NULL AND e.dirilis_at>=e.tutup_at
                  AND NOT coalesce((s.jawaban -> (q.value->>'id') ->> 'selectedOpsiIndex')::integer=(q.value->>'kunciJawabanIndex')::integer,false)
                """,(r,n)->r.getString(1),student,level,subject)){
                try {
                    Question q=json.readValue(row,Question.class);
                    if(q.tingkat()==request.tingkat()) candidates.add(new Candidate(q,true));
                } catch(com.fasterxml.jackson.core.JsonProcessingException ex){throw invalid("Sumber soal remedial tidak valid.");}
            }
        }
        // Personal modules are student-authored data. Grade the saved version, but never call
        // these sessions trusted results (the student can edit their own study material).
        for(String row:jdbc.query("""
                SELECT isi::text FROM modul_belajar_pribadi WHERE pengguna_id=? AND tingkat=?
                AND lower(btrim(COALESCE(NULLIF(isi->>'mataPelajaran',''),isi->>'judul')))=lower(?)
                """,(r,n)->r.getString(1),student,level,subject)) {
            for(JsonNode section:parse(row).path("bagianMateri")) for(JsonNode item:section.path("generatedSoal")) {
                Candidate candidate=workspace(item,request.tingkat(),section.path("judulBagian").asText(),section.path("id").asLong(),false);
                if(candidate!=null)candidates.add(candidate);
            }
        }
        try{return match(request,candidates);}catch(TimedCbtService.Failure error){
            if(missingGrade)throw new TimedCbtService.Failure(HttpStatus.BAD_REQUEST,"CBT_PROFILE_REQUIRED","Simpan kelas yang sesuai di halaman Profil sebelum mengerjakan soal dataset.");
            throw error;
        }
    }

    private static Resolved match(Start request,List<Candidate> candidates) {
        var selected=new ArrayList<Question>(); boolean trusted=true;
        var prompts=new HashSet<String>();
        for(Question supplied:request.daftarSoal()) {
            if(!prompts.add(supplied.pertanyaan().strip()))throw invalid("Soal berulang dalam sesi CBT.");
            var matches=candidates.stream().filter(c->sameQuestion(supplied,c.question())).toList();
            var trustedMatches=matches.stream().filter(Candidate::trusted).toList();
            if(!trustedMatches.isEmpty()) matches=trustedMatches;
            if(matches.isEmpty())throw invalid("Soal mungkin sudah direvisi, dihapus, atau tidak lagi tersedia untukmu. Pilih ulang sumber latihan yang tersedia.");
            Candidate selectedSource=matches.getFirst(); Question q=selectedSource.question();
            if(matches.stream().anyMatch(c->!c.question().kunciJawabanIndex().equals(q.kunciJawabanIndex()) || !c.question().topik().equalsIgnoreCase(q.topik())))
                throw invalid("Soal memiliki sumber yang tidak konsisten. Pilih soal lain.");
            trusted &= selectedSource.trusted();
            selected.add(new Question(supplied.id(),q.tingkat(),q.bagianMateriId(),q.topik(),q.pertanyaan(),q.opsi(),q.kunciJawabanIndex(),q.pembahasan(),q.kesulitan(),q.tipsAdaptif(),q.jembatanKeledai(),q.insightKelemahan(),q.hasDiagram()));
        }
        return new Resolved(List.copyOf(selected),trusted);
    }
    private static boolean sameQuestion(Question a,Question b) {
        if(!a.pertanyaan().strip().equals(b.pertanyaan().strip())||a.opsi().size()!=b.opsi().size())return false;
        for(int i=0;i<a.opsi().size();i++)if(!a.opsi().get(i).teks().strip().equals(b.opsi().get(i).teks().strip()))return false;
        return true;
    }
    private static Integer grade(String value) {
        if(value==null)return null;
        var m=java.util.regex.Pattern.compile("(?<![0-9])(1[0-2]|[1-9])(?![0-9])").matcher(value);
        return m.find()?Integer.parseInt(m.group(1)):null;
    }
    private static boolean hasGrade(JsonNode node,int grade) {
        var values=node.path("grades");
        if(values.isArray()) { for(var g:values)if(Integer.toString(grade).equals(g.asText()))return true; return false; }
        return Integer.toString(grade).equals(node.path("grade").asText());
    }
    // Match the frontend's established dataset subject aliases, not arbitrary client values.
    private static String datasetSubject(String value) {
        String s=value.strip().toLowerCase(Locale.ROOT);
        if(s.contains("matematika")||s.equals("mtk"))return "Matematika";
        if(s.contains("inggris")||s.contains("english"))return "Bahasa Inggris";
        if(s.contains("indonesia"))return "Bahasa Indonesia";
        if(s.contains("pancasila")||s.contains("ppkn"))return "PPKn";
        if(s.contains("pai")||s.contains("islam")||s.contains("agama"))return "PAI";
        if(s.equals("ipas"))return "IPAS";
        if(s.contains("ipa"))return "IPA";
        if(s.contains("ips"))return "IPS";
        for(String name:List.of("Bahasa Jawa","Bahasa Arab","Fisika","Kimia","Biologi","Ekonomi","Geografi","Sosiologi","Sejarah","Informatika","PJOK","Seni Budaya","Prakarya"))
            if(s.contains(name.toLowerCase(Locale.ROOT)))return name;
        return value.strip();
    }
    private Candidate dataset(JsonNode item,BimbinganDtos.Tingkat level) {
        var options=new ArrayList<Option>(); String answer=item.path("correct_answer").asText().strip().toUpperCase(Locale.ROOT);
        var raw=item.path("options"); String correct=null;
        for(char label='A';label<='E';label++) {
            var v=raw.path(String.valueOf(label)); if(!v.isTextual()||v.asText().isBlank())continue;
            options.add(new Option(String.valueOf(label),v.asText().strip())); if(String.valueOf(label).equals(answer))correct=v.asText().strip();
        }
        if(correct==null||options.size()<3)return null;
        if(level==BimbinganDtos.Tingkat.SD && options.size()>3) {
            final String key=answer;
            var keep=options.stream().filter(o->!o.label().equals(key)).limit(2).map(Option::label).toList();
            options.removeIf(o->!o.label().equals(key)&&!keep.contains(o.label()));
        }
        if(level==BimbinganDtos.Tingkat.SD?options.size()!=3:options.size()<4)return null;
        int index=-1; for(int i=0;i<options.size();i++)if(options.get(i).label().equals(answer))index=i;
        String topic=item.path("chapter").asText(item.path("subject").asText());
        return candidate(level,900,topic,item.path("question").asText(),options,index,item.path("explanation").asText("Pembahasan belum tersedia di sumber."),difficulty(item.path("difficulty").asText()),null,true);
    }
    private Candidate workspace(JsonNode item,BimbinganDtos.Tingkat level,String topic,long section,boolean trusted) {
        var options=new ArrayList<Option>(); int index=-1;
        for(JsonNode o:item.path("opsi")) {
            if(o.path("isBenar").asBoolean()) {if(index>=0)return null;index=options.size();}
            options.add(new Option(o.path("label").asText(),o.path("teks").asText()));
        }
        return candidate(level,section,topic,item.path("pertanyaan").asText(),options,index,item.path("pembahasan").asText(),difficulty(item.path("tingkatKesulitan").asText()),item.path("tipsAdaptif").asText(null),trusted);
    }
    private static Candidate candidate(BimbinganDtos.Tingkat level,long section,String topic,String prompt,List<Option> options,int correct,String explanation,String difficulty,String tips,boolean trusted) {
        if(topic.isBlank()||prompt.isBlank()||correct<0||correct>=options.size()||options.size()<2||options.size()>5||options.stream().anyMatch(o->o.teks().isBlank()))return null;
        var normalized=new ArrayList<Option>(); for(int i=0;i<options.size();i++)normalized.add(new Option(String.valueOf((char)('A'+i)),options.get(i).teks().strip()));
        return new Candidate(new Question(1,level,section,topic.strip(),prompt.strip(),List.copyOf(normalized),correct,explanation.strip(),difficulty,tips,null,null,false),trusted);
    }
    private static String difficulty(String value) {
        var s=value.toUpperCase(Locale.ROOT);return s.contains("MUDAH")?"MUDAH":s.contains("SULIT")?"SULIT":"SEDANG";
    }
    private JsonNode parse(String value) {
        try{return json.readTree(value);}catch(com.fasterxml.jackson.core.JsonProcessingException e){throw new IllegalStateException("Invalid persisted CBT question source",e);}
    }
    private static TimedCbtService.Failure invalid(String msg) {return new TimedCbtService.Failure(HttpStatus.BAD_REQUEST,"CBT_SOURCE_INVALID",msg);}
}
