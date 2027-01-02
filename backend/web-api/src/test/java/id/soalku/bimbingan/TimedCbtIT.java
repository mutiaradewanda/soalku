package id.soalku.bimbingan;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import id.soalku.auth.JwtService;
import id.soalku.core.Role;
import java.security.SecureRandom;
import java.sql.DriverManager;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class TimedCbtIT {
    private static final String PATH = "/api/latihan/cbt-berwaktu";
    private static final String SCHEMA = "soalku_it_cbt_" + UUID.randomUUID().toString().replace("-", "");
    private static final String QUESTIONS = """
            {
              "tingkat":"SMA","mapel":"Matematika","subjek":"Penjumlahan",
              "daftarSoal":[{
                "id":11,"tingkat":"SMA","bagianMateriId":2,"topik":"Penjumlahan","pertanyaan":"1+1?",
                "opsi":[{"label":"A","teks":"2"},{"label":"B","teks":"3"},{"label":"C","teks":"4"},{"label":"D","teks":"5"}],
                "kunciJawabanIndex":0,"pembahasan":"Dua","kesulitan":"MUDAH"
              }]
            }
            """;

    @Autowired MockMvc http;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtService jwt;
    @Autowired ObjectMapper json;
    @MockitoBean Clock clock;
    private long studentId;
    private long otherStudentId;
    private String student;
    private String otherStudent;
    private String mentor;
    private Instant start;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        byte[] secret = new byte[32];
        new SecureRandom().nextBytes(secret);
        registry.add("spring.datasource.url", TimedCbtIT::database);
        registry.add("spring.datasource.username", () -> System.getenv("SOALKU_TEST_DATABASE_USERNAME"));
        registry.add("spring.datasource.password", () -> System.getenv("SOALKU_TEST_DATABASE_PASSWORD"));
        registry.add("spring.datasource.hikari.schema", () -> SCHEMA);
        registry.add("spring.flyway.default-schema", () -> SCHEMA);
        registry.add("spring.jpa.properties.hibernate.default_schema", () -> SCHEMA);
        registry.add("soalku.jwt.secret", () -> Base64.getEncoder().encodeToString(secret));
    }

    private static String database() {
        String url = System.getenv("SOALKU_TEST_DATABASE_URL");
        if (url == null || !url.matches("jdbc:postgresql://(127\\.0\\.0\\.1|localhost):[0-9]+/[a-z0-9_]+_test")) {
            throw new IllegalStateException("Set SOALKU_TEST_DATABASE_URL to an isolated local test database.");
        }
        return url;
    }

    @AfterAll
    static void cleanup() throws Exception {
        try (var connection = DriverManager.getConnection(database(),
                System.getenv("SOALKU_TEST_DATABASE_USERNAME"), System.getenv("SOALKU_TEST_DATABASE_PASSWORD"));
             var statement = connection.createStatement()) {
            statement.execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        }
    }

    @BeforeEach
    void accounts() {
        start = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        when(clock.instant()).thenReturn(start);
        studentId = account(Role.SISWA);
        student = jwt.issue(studentId, Role.SISWA).accessToken();
        otherStudentId = account(Role.SISWA);
        otherStudent = jwt.issue(otherStudentId, Role.SISWA).accessToken();
        mentor = jwt.issue(account(Role.MENTOR), Role.MENTOR).accessToken();
        // The production dataset is provisioned separately; this tiny fixture is in the isolated test schema only.
        jdbc.execute("CREATE TABLE IF NOT EXISTS dataset_soal(id text PRIMARY KEY,status text NOT NULL,payload jsonb NOT NULL)");
        jdbc.update("""
              INSERT INTO dataset_soal(id,status,payload) VALUES ('fixture','VERIFIED',CAST(? AS jsonb)) ON CONFLICT DO NOTHING
              """, """
              {"level":"SMA","grade":10,"grades":[10],"question":"1+1?","subject":"Matematika","chapter":"Penjumlahan",
               "options":{"A":"2","B":"3","C":"4","D":"5"},"correct_answer":"A","explanation":"Dua","difficulty":"MUDAH"}
              """);
        jdbc.update("INSERT INTO profil_pengguna(pengguna_id,jenis,jenjang,kelas) VALUES (?,'SISWA','SMA','Kelas 10 SMA')",studentId);
    }

    @Test
    void draftAndDeadlineResumeAcrossLoginsAndCompletionIsIdempotent() throws Exception {
        UUID id = UUID.randomUUID();
        JsonNode created = body(write("/" + id, student, QUESTIONS, 200));
        assertEquals(start.plusSeconds(900), Instant.parse(created.path("berakhirAt").asText()));
        assertEquals(-1,created.at("/daftarSoal/0/kunciJawabanIndex").asInt());
        write("/" + id + "/jawaban/11", student, "{\"selectedOpsiIndex\":1}", 204);
        write("/" + id + "/jawaban/11", student, "{\"isRaguRagu\":true}", 204);
        write("/" + id + "/jawaban/11", student, "{\"selectedOpsiIndex\":0}", 204);
        when(clock.instant()).thenReturn(start.plusSeconds(40));
        String otherLogin = jwt.issue(studentId, Role.SISWA).accessToken();
        JsonNode resumed = body(read("/aktif", otherLogin, 200));
        assertEquals(id.toString(), resumed.path("id").asText());
        assertEquals(created.path("berakhirAt"), resumed.path("berakhirAt"));
        assertEquals(0, resumed.at("/jawaban/11/selectedOpsiIndex").asInt(-1));
        assertEquals(true, resumed.at("/jawaban/11/isRaguRagu").asBoolean());
        assertEquals(id.toString(), body(write("/" + UUID.randomUUID(), otherLogin, QUESTIONS, 200)).path("id").asText());

        JsonNode finished = body(write("/" + id + "/selesai", otherLogin, "{}", 200));
        assertEquals(start.plusSeconds(40), Instant.parse(finished.path("selesaiAt").asText()));
        assertEquals(finished, body(write("/" + id + "/selesai", student, "{}", 200)));
        assertEquals(1, jdbc.queryForObject(
                "SELECT count(*) FROM hasil_cbt_browser WHERE siswa_id=? AND id_sesi=? AND total_benar=1",
                Integer.class, studentId, id.toString()));
        read("/aktif", student, 204);
    }

    @Test void violationsSurviveReloadAndRetryAndThirdStrikeFinishesOnce() throws Exception {
        UUID id=UUID.randomUUID();
        write("/"+id,student,QUESTIONS,200);
        String path="/"+id+"/pelanggaran";
        write(path,otherStudent,"{\"totalPelanggaran\":1}",404);
        write(path,student,"{\"totalPelanggaran\":4}",400);
        write(path,student,"{\"totalPelanggaran\":1}",200);
        assertEquals(1,body(read("/"+id,student,200)).path("totalPelanggaran").asInt());
        write(path,student,"{\"totalPelanggaran\":2}",200);
        assertEquals(2,body(write(path,student,"{\"totalPelanggaran\":1}",200)).path("totalPelanggaran").asInt());
        write("/"+id+"/jawaban/11",student,"{\"selectedOpsiIndex\":0}",204);
        var done=body(write(path,student,"{\"totalPelanggaran\":3}",200));
        assertEquals(3,done.path("totalPelanggaran").asInt());
        assertTrue(done.path("isAutoSubmitPelanggaran").asBoolean());
        assertFalse(done.path("selesaiAt").isNull());
        write(path,student,"{\"totalPelanggaran\":3}",200);
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM hasil_cbt_browser WHERE siswa_id=? AND id_sesi=? AND total_benar=1",Integer.class,studentId,id.toString()));
    }

    @Test
    void emptySessionAndUnauthorizedOrExpiredDraftAreRejected() throws Exception {
        UUID id = UUID.randomUUID();
        write("/" + id, student, "{\"tingkat\":\"SMA\",\"mapel\":\"MTK\",\"subjek\":\"SMA\",\"daftarSoal\":[]}", 400);
        write("/" + id, mentor, QUESTIONS, 403);
        write("/" + id, student, QUESTIONS, 200);
        read("/" + id, otherStudent, 404);
        write("/" + id + "/jawaban/11", otherStudent, "{\"selectedOpsiIndex\":0}", 404);
        write("/" + id + "/jawaban/11", student, "{\"selectedOpsiIndex\":4}", 400);
        write("/" + id + "/jawaban/999", student, "{\"selectedOpsiIndex\":0}", 400);
        write("/" + id + "/jawaban/11", student, "{\"selectedOpsiIndex\":0}", 204);
        when(clock.instant()).thenReturn(start.plusSeconds(900));
        assertEquals("CBT_EXPIRED", body(write("/" + id + "/jawaban/11", student,
                "{\"selectedOpsiIndex\":1}", 409)).path("code").asText());
        JsonNode finished = body(write("/" + id + "/selesai", student, "{}", 200));
        assertEquals(0, finished.at("/jawaban/11/selectedOpsiIndex").asInt(-1));
    }

    @Test
    void studentHistoryIsIdempotentAndScopedToAuthenticatedStudent() throws Exception {
        String path = "/api/siswa/bimbingan/hasil";
        String id = UUID.randomUUID().toString();
        String payload = """
                {"tingkat":"SMA","mode":"ACAK","mapel":"Matematika","topik":"Penjumlahan","totalSoal":5,"totalBenar":5}
                """;
        http.perform(put(path+"/"+id).header("Authorization","Bearer "+student)
                .contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isConflict());
        var startPayload=((com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(QUESTIONS)).put("mode","ACAK");
        ((com.fasterxml.jackson.databind.node.ObjectNode)startPayload.path("daftarSoal").get(0)).put("kunciJawabanIndex",1);
        write("/"+id,student,startPayload.toString(),200);
        write("/"+id+"/jawaban/11",student,"{\"selectedOpsiIndex\":0}",204);
        write("/"+id+"/selesai",student,"{}",200);
        for(int i=0;i<2;i++)http.perform(put(path+"/"+id).header("Authorization","Bearer "+student)
                .contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isNoContent());
        JsonNode rows=body(http.perform(get(path).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn());
        assertEquals(1,rows.size());assertEquals(1,rows.get(0).path("totalSoal").asInt());
        assertEquals(1,rows.get(0).path("totalBenar").asInt());assertEquals(true,rows.get(0).path("terverifikasi").asBoolean());
        assertEquals(0, body(http.perform(get(path).header("Authorization", "Bearer " + otherStudent))
                .andExpect(status().isOk()).andReturn()).size());
        http.perform(get(path).header("Authorization", "Bearer " + mentor)).andExpect(status().isForbidden());
    }

    @Test
    void mentorNoteIsVisibleOnlyToConnectedStudentAndCanBeUpdated() throws Exception {
        long mentorId = account(Role.MENTOR);
        String linkedMentor = jwt.issue(mentorId, Role.MENTOR).accessToken();
        UUID ticket = UUID.randomUUID();
        jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe) VALUES (?,?,?,'SMA','WALI_KELAS')",
                ticket, "QA-" + ticket, mentorId);
        jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')", ticket, studentId);
        String path = "/api/mentor/bimbingan/siswa/" + studentId + "/catatan";
        String note = "{\"catatan\":\"Pelajari fungsi kuadrat kembali\"}";
        http.perform(put(path).header("Authorization", "Bearer " + mentor)
                .contentType(MediaType.APPLICATION_JSON).content(note)).andExpect(status().isNotFound());
        http.perform(put(path).header("Authorization", "Bearer " + student)
                .contentType(MediaType.APPLICATION_JSON).content(note)).andExpect(status().isForbidden());
        for (int i = 0; i < 2; i++) {
            http.perform(put(path).header("Authorization", "Bearer " + linkedMentor)
                    .contentType(MediaType.APPLICATION_JSON).content(note)).andExpect(status().isNoContent());
        }
        String readPath = "/api/siswa/bimbingan/catatan";
        JsonNode notes = body(http.perform(get(readPath).header("Authorization", "Bearer " + student))
                .andExpect(status().isOk()).andReturn());
        assertEquals(1, notes.size());
        assertEquals("Pelajari fungsi kuadrat kembali", notes.get(0).path("catatan").asText());
        assertEquals(0, body(http.perform(get(readPath).header("Authorization", "Bearer " + otherStudent))
                .andExpect(status().isOk()).andReturn()).size());
        JsonNode students = body(http.perform(get("/api/mentor/bimbingan/siswa").header("Authorization", "Bearer " + linkedMentor))
                .andExpect(status().isOk()).andReturn());
        assertEquals("Pelajari fungsi kuadrat kembali", students.get(0).path("catatanGuru").asText());
    }

    @Test
    void untimedSessionPersistsAndRemediationResolvesAfterCorrectAnswer() throws Exception {
        BrowserLogin login=loginForStudent();student=login.access();
        var payload = ((com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(QUESTIONS)).put("mode","ACAK").toString();
        UUID first = UUID.randomUUID();
        JsonNode created = body(write("/"+first,student,payload,200));
        assertEquals("ACAK",created.path("mode").asText());
        assertEquals(true,created.path("berakhirAt").isNull());
        when(clock.instant()).thenReturn(start.plusSeconds(3600));
        write("/"+first+"/jawaban/11",student,"{\"selectedOpsiIndex\":1}",401);
        login=refresh(login);student=login.access();
        write("/"+first+"/jawaban/11",student,"{\"selectedOpsiIndex\":1}",204);
        assertEquals(first.toString(),body(read("/aktif",student,200)).path("id").asText());
        write("/"+first+"/selesai",student,"{}",200);
        assertEquals(1,body(read("/kelemahan",student,200)).size());
        // The simulated hour expired the control student's token too. Keep the
        // isolation assertion authenticated, without relaxing the token TTL.
        otherStudent=jwt.issue(otherStudentId,Role.SISWA).accessToken();
        assertEquals(0,body(read("/kelemahan",otherStudent,200)).size());
        UUID second=UUID.randomUUID();
        write("/"+second,student,payload,200);
        write("/"+second+"/jawaban/11",student,"{\"selectedOpsiIndex\":0}",204);
        when(clock.instant()).thenReturn(start.plusSeconds(3601));
        write("/"+second+"/selesai",student,"{}",200);
        assertEquals(0,body(read("/kelemahan",student,200)).size());
    }

    @Test
    void personalProfileAndModuleAreScopedToAccount() throws Exception {
        String profile="{\"identitas\":\"1122334455\",\"jenjang\":\"SMA\",\"kelas\":\"Kelas 11 SMA\"}";
        http.perform(put("/api/auth/me/profile").header("Authorization","Bearer "+student)
            .contentType(MediaType.APPLICATION_JSON).content(profile)).andExpect(status().isOk());
        JsonNode account=body(http.perform(get("/api/auth/me").header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn());
        assertEquals("Kelas 11 SMA",account.at("/profil/kelas").asText());
        String module="{\"id\":1,\"judul\":\"Aljabar\",\"tingkat\":\"SMA\",\"mataPelajaran\":\"Matematika\",\"bagianMateri\":[]}";
        http.perform(put("/api/siswa/modul/1").header("Authorization","Bearer "+student).contentType(MediaType.APPLICATION_JSON).content(module)).andExpect(status().isOk());
        assertEquals(1,body(http.perform(get("/api/siswa/modul").header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).size());
        assertEquals(0,body(http.perform(get("/api/siswa/modul").header("Authorization","Bearer "+otherStudent)).andExpect(status().isOk()).andReturn()).size());
        http.perform(get("/api/siswa/modul").header("Authorization","Bearer "+mentor)).andExpect(status().isForbidden());
    }

    @Test
    void approvedTeacherBankIsRestrictedToConnectedStudentAndReviewIsServerOwned() throws Exception {
        long guruId=account(Role.MENTOR);
        String guru=jwt.issue(guruId,Role.MENTOR).accessToken();
        UUID ticket=UUID.randomUUID();
        jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe,mapel) VALUES (?,?,?,'SMA','GURU_MAPEL','Matematika')",ticket,"QA-"+ticket,guruId);
        jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')",ticket,studentId);
        String question="""
          [{"id":123,"tingkat":"SMA","mataPelajaran":"Matematika","topik":"Aljabar","modulAsal":"Modul","pertanyaan":"1+1?","opsi":[{"label":"A","teks":"2","isBenar":true},{"label":"B","teks":"3","isBenar":false}],"pembahasan":"Dua","tingkatKesulitan":"MUDAH","tanggalDibuat":"2026-12-26","statusReview":"DISETUJUI"}]
          """;
        String path="/api/mentor/bank-soal";
        JsonNode added=body(http.perform(post(path).header("Authorization","Bearer "+guru).contentType(MediaType.APPLICATION_JSON).content(question)).andExpect(status().isOk()).andReturn());
        assertEquals("MENUNGGU",added.get(0).path("statusReview").asText());
        http.perform(post(path+"/review").header("Authorization","Bearer "+mentor).contentType(MediaType.APPLICATION_JSON).content("{\"ids\":[123],\"status\":\"DISETUJUI\"}")).andExpect(status().isNotFound());
        http.perform(post(path+"/review").header("Authorization","Bearer "+guru).contentType(MediaType.APPLICATION_JSON).content("{\"ids\":[123],\"status\":\"DISETUJUI\"}")).andExpect(status().isOk());
        String approved="/api/siswa/bank-soal";
        assertEquals(1,body(http.perform(get(approved).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).size());
        assertEquals(0,body(http.perform(get(approved).header("Authorization","Bearer "+otherStudent)).andExpect(status().isOk()).andReturn()).size());
        jdbc.update("UPDATE tiket_bimbingan SET dicabut=TRUE WHERE id=?",ticket);
        assertEquals(0,body(http.perform(get(approved).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).size());
    }

    @Test
    void teacherChapterScopeReturnsOnlyAuthorizedTopicAndOwnHistoryCountsOneSession() throws Exception {
        jdbc.update("INSERT INTO dataset_soal(id,status,payload) VALUES ('fixture-2','VERIFIED',CAST(? AS jsonb)) ON CONFLICT DO NOTHING", """
           {"level":"SMA","grades":[10],"grade":10,"question":"2x=4?","subject":"Matematika","chapter":"Aljabar",
           "options":{"A":"2","B":"3","C":"4","D":"5"},"correct_answer":"A","explanation":"Dua","difficulty":"MUDAH"}
           """);
        long teacherId=account(Role.MENTOR);String teacher=jwt.issue(teacherId,Role.MENTOR).accessToken();UUID ticket=UUID.randomUUID();
        jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe,mapel,bab) VALUES (?,?,?,'SMA','GURU_MAPEL','Matematika','Aljabar')",ticket,"QA-"+ticket,teacherId);
        jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')",ticket,studentId);
        var payload=(com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(QUESTIONS);
        var questions=(com.fasterxml.jackson.databind.node.ArrayNode)payload.path("daftarSoal");
        var second=((com.fasterxml.jackson.databind.node.ObjectNode)questions.get(0)).deepCopy().put("id",12).put("pertanyaan","2x=4?").put("topik","Aljabar");
        questions.add(second);UUID id=UUID.randomUUID();
        write("/"+id,student,payload.toString(),200);write("/"+id+"/jawaban/11",student,"{\"selectedOpsiIndex\":0}",204);
        when(clock.instant()).thenReturn(start.plusSeconds(60));write("/"+id+"/selesai",student,"{}",200);
        JsonNode own=body(http.perform(get("/api/siswa/bimbingan/hasil").header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn());
        assertEquals(1,own.size());assertEquals(2,own.get(0).path("totalSoal").asInt());assertEquals(2,own.get(0).path("rincianTopik").size());
        JsonNode scoped=body(http.perform(get("/api/mentor/bimbingan/siswa").header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        var report=scoped.at("/0/riwayatPengerjaan/0");assertEquals(1,report.path("totalSoal").asInt());assertEquals(0,report.path("totalBenar").asInt());assertEquals("Aljabar",report.path("topik").asText());
        var aggregate=body(http.perform(get("/api/mentor/bimbingan/evaluasi").header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        assertEquals(1,aggregate.size());assertEquals("Aljabar",aggregate.get(0).path("topik").asText());
        assertEquals(1,aggregate.get(0).path("totalSoal").asLong());assertEquals(0,aggregate.get(0).path("totalBenar").asLong());
        jdbc.update("UPDATE tiket_bimbingan SET dicabut=TRUE WHERE id=?",ticket);
        assertEquals(0,body(http.perform(get("/api/mentor/bimbingan/evaluasi").header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn()).size());
    }

    @Test
    void privateExamIsOneAttemptAndOnlyOwnerCanReleaseAfterClose() throws Exception {
        long teacherId=account(Role.MENTOR);
        String teacher=jwt.issue(teacherId,Role.MENTOR).accessToken();
        UUID ticket=UUID.randomUUID(), exam=UUID.randomUUID();
        jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe,mapel) VALUES (?,?,?,'SMA','GURU_MAPEL','Matematika')",ticket,"QA-"+ticket,teacherId);
        jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')",ticket,studentId);
        String teacherPath="/api/mentor/ujian-privat",studentPath="/api/siswa/ujian-privat";
        var payload=json.createObjectNode().put("id",exam.toString()).put("tingkat","SMA").put("mapel","Matematika")
                .put("topik","Penjumlahan").put("judul","Ujian privat fixture")
                .put("mulaiAt",start.toString()).put("tutupAt",start.plusSeconds(600).toString()).put("durasiMenit",5);
        var privateQuestions=json.readTree(QUESTIONS).get("daftarSoal").deepCopy();
        ((com.fasterxml.jackson.databind.node.ObjectNode) privateQuestions.get(0)).put("pertanyaan","Soal khusus privat: 1 ditambah 1?");
        payload.set("soal",privateQuestions);
        http.perform(post(teacherPath).header("Authorization","Bearer "+student).contentType(MediaType.APPLICATION_JSON).content(payload.toString())).andExpect(status().isForbidden());
        http.perform(post(teacherPath).header("Authorization","Bearer "+teacher).contentType(MediaType.APPLICATION_JSON).content(payload.toString())).andExpect(status().isCreated());
        assertEquals(1,body(http.perform(get(studentPath).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).size());
        assertEquals(0,body(http.perform(get(studentPath).header("Authorization","Bearer "+otherStudent)).andExpect(status().isOk()).andReturn()).size());
        String startPath=studentPath+"/"+exam+"/mulai";
        http.perform(put(startPath).header("Authorization","Bearer "+otherStudent)).andExpect(status().isNotFound());
        JsonNode session=body(http.perform(put(startPath).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn());
        String id=session.path("id").asText();
        assertEquals(-1,session.at("/daftarSoal/0/kunciJawabanIndex").asInt());
        assertEquals(start.plusSeconds(300),Instant.parse(session.path("berakhirAt").asText()));
        assertEquals(id,body(http.perform(put(startPath).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).path("id").asText());
        write("/"+id+"/jawaban/11",student,"{\"selectedOpsiIndex\":1}",204);
        when(clock.instant()).thenReturn(start.plusSeconds(30));
        JsonNode finished=body(write("/"+id+"/selesai",student,"{}",200));
        assertEquals(-1,finished.at("/daftarSoal/0/kunciJawabanIndex").asInt());
        assertEquals(0,body(read("/kelemahan",student,200)).size());
        assertEquals(0,body(http.perform(get("/api/siswa/bimbingan/hasil").header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).size());
        String scorePath=teacherPath+"/"+exam+"/nilai";
        JsonNode scores=body(http.perform(get(scorePath).header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        assertEquals(1,scores.size());assertEquals(0,scores.get(0).path("totalBenar").asInt(-1));
        assertEquals(0,scores.get(0).path("totalPelanggaran").asInt(-1));
        assertFalse(scores.get(0).path("isAutoSubmitPelanggaran").asBoolean(true));
        http.perform(get(scorePath).header("Authorization","Bearer "+mentor)).andExpect(status().isNotFound());
        http.perform(get(scorePath).header("Authorization","Bearer "+student)).andExpect(status().isForbidden());
        JsonNode workbook=body(http.perform(get(scorePath+"/excel").header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        try(var xlsx=new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(Base64.getDecoder().decode(workbook.path("base64").asText())))){
            assertEquals("Nama",xlsx.getSheetAt(0).getRow(0).getCell(0).getStringCellValue());
            assertEquals(0.0,xlsx.getSheetAt(0).getRow(1).getCell(3).getNumericCellValue());
        }
        String release=teacherPath+"/"+exam+"/rilis";
        http.perform(put(release).header("Authorization","Bearer "+mentor)).andExpect(status().isNotFound());
        http.perform(put(release).header("Authorization","Bearer "+teacher)).andExpect(status().isBadRequest());
        when(clock.instant()).thenReturn(start.plusSeconds(601));
        http.perform(put(release).header("Authorization","Bearer "+teacher)).andExpect(status().isOk());
        JsonNode released=body(read("/"+id,student,200));
        assertEquals(true,released.path("kunciDirilis").asBoolean());
        assertEquals(0,released.at("/daftarSoal/0/kunciJawabanIndex").asInt());
        assertEquals(1,body(http.perform(get("/api/siswa/bimbingan/hasil").header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).size());
        var weaknesses=body(read("/kelemahan",student,200));
        assertTrue(weaknesses.size()>0);
        assertEquals(0,body(read("/kelemahan",otherStudent,200)).size());
        var remedial=json.createObjectNode().put("tingkat","SMA").put("mapel","Matematika").put("subjek","Remedial").put("mode","FOKUS_KELEMAHAN");
        remedial.putArray("daftarSoal").add(weaknesses.get(0).get("soal"));
        // The owner can start remediation from the released snapshot, not a different student.
        UUID remediation=UUID.randomUUID();
        write("/"+remediation,otherStudent,remedial.toString(),400);
        var practice=body(write("/"+remediation,student,remedial.toString(),200));
        long qid=practice.at("/daftarSoal/0/id").asLong();
        write("/"+remediation+"/jawaban/"+qid,student,"{\"selectedOpsiIndex\":0}",204);
        write("/"+remediation+"/selesai",student,"{}",200);
        assertEquals(id,body(http.perform(put(startPath).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).path("id").asText());
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM sesi_cbt_berwaktu WHERE siswa_id=? AND ujian_privat_id=?",Integer.class,studentId,exam));
    }

    @Test
    void privateQuestionBankIsOwnerOnlyAndIndependentOfExamSchedule() throws Exception {
        long teacherId=account(Role.MENTOR);
        String teacher=jwt.issue(teacherId,Role.MENTOR).accessToken();
        UUID bank=UUID.randomUUID();
        String path="/api/mentor/ujian-privat/bank";
        var body=json.createObjectNode().put("id",bank.toString()).put("tingkat","SMA")
            .put("mapel","Matematika").put("topik","Penjumlahan").put("judul","Bank fixture");
        body.set("soal",json.readTree(QUESTIONS).get("daftarSoal"));
        http.perform(post(path).header("Authorization","Bearer "+teacher).contentType(MediaType.APPLICATION_JSON).content(body.toString())).andExpect(status().isCreated());
        JsonNode owned=body(http.perform(get(path+"/"+bank).header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        assertEquals(0,owned.at("/soal/0/kunciJawabanIndex").asInt(-1));
        UUID exam=UUID.randomUUID();
        var examBody=body.deepCopy().put("id",exam.toString()).put("mulaiAt",start.toString()).put("tutupAt",start.plusSeconds(600).toString()).put("durasiMenit",5);
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+teacher).contentType(MediaType.APPLICATION_JSON).content(examBody.toString())).andExpect(status().isCreated());
        String snapshot=jdbc.queryForObject("SELECT daftar_soal::text FROM ujian_privat WHERE id=?",String.class,exam);
        body.put("judul","Bank revisi");
        ((com.fasterxml.jackson.databind.node.ObjectNode)body.get("soal").get(0)).put("pertanyaan","Soal bank setelah diedit");
        http.perform(put(path+"/"+bank).header("Authorization","Bearer "+mentor).contentType(MediaType.APPLICATION_JSON).content(body.toString())).andExpect(status().isNotFound());
        http.perform(put(path+"/"+bank).header("Authorization","Bearer "+student).contentType(MediaType.APPLICATION_JSON).content(body.toString())).andExpect(status().isForbidden());
        var edited=body(http.perform(put(path+"/"+bank).header("Authorization","Bearer "+teacher).contentType(MediaType.APPLICATION_JSON).content(body.toString())).andExpect(status().isOk()).andReturn());
        assertEquals("Bank revisi",edited.at("/info/judul").asText());
        assertEquals("Soal bank setelah diedit",edited.at("/soal/0/pertanyaan").asText());
        http.perform(delete(path+"/"+bank).header("Authorization","Bearer "+mentor)).andExpect(status().isNotFound());
        http.perform(delete(path+"/"+bank).header("Authorization","Bearer "+student)).andExpect(status().isForbidden());
        http.perform(delete(path+"/"+bank).header("Authorization","Bearer "+teacher)).andExpect(status().isNoContent());
        http.perform(get(path+"/"+bank).header("Authorization","Bearer "+teacher)).andExpect(status().isNotFound());
        assertEquals(snapshot,jdbc.queryForObject("SELECT daftar_soal::text FROM ujian_privat WHERE id=?",String.class,exam));
        http.perform(get(path+"/"+bank).header("Authorization","Bearer "+mentor)).andExpect(status().isNotFound());
        http.perform(get(path+"/"+bank).header("Authorization","Bearer "+student)).andExpect(status().isForbidden());
    }

    @Test
    void targetedPrivateExamRejectsOtherLinkedStudents() throws Exception {
        long teacherId=account(Role.MENTOR);
        String teacher=jwt.issue(teacherId,Role.MENTOR).accessToken();
        for(long id:new long[]{studentId,otherStudentId}){
            UUID ticket=UUID.randomUUID();
            jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe,mapel) VALUES (?,?,?,'SMA','GURU_MAPEL','Matematika')",ticket,"QA-"+ticket,teacherId);
            jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')",ticket,id);
        }
        UUID exam=UUID.randomUUID();
        var payload=json.createObjectNode().put("id",exam.toString()).put("tingkat","SMA").put("mapel","Matematika")
            .put("topik","Penjumlahan").put("judul","Target fixture").put("mulaiAt",start.toString())
            .put("tutupAt",start.plusSeconds(600).toString()).put("durasiMenit",5);
        payload.set("soal",json.readTree(QUESTIONS).get("daftarSoal"));
        payload.putArray("targetSiswa").add(Long.toString(studentId));
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+teacher).contentType(MediaType.APPLICATION_JSON).content(payload.toString())).andExpect(status().isCreated());
        String path="/api/siswa/ujian-privat";
        assertEquals(1,body(http.perform(get(path).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).size());
        assertEquals(0,body(http.perform(get(path).header("Authorization","Bearer "+otherStudent)).andExpect(status().isOk()).andReturn()).size());
        http.perform(put(path+"/"+exam+"/mulai").header("Authorization","Bearer "+otherStudent)).andExpect(status().isNotFound());
        String report="/api/mentor/ujian-privat/"+exam+"/nilai";
        JsonNode before=body(http.perform(get(report).header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        assertEquals(1,before.size());
        assertEquals(Long.toString(studentId),before.get(0).path("id").asText());
        assertEquals("BELUM_MULAI",before.get(0).path("status").asText());
        assertTrue(before.get(0).path("totalBenar").isNull());
        when(clock.instant()).thenReturn(start.plusSeconds(601));
        JsonNode after=body(http.perform(get(report).header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        assertEquals("TIDAK_HADIR",after.get(0).path("status").asText());
        when(clock.instant()).thenReturn(start);
        UUID classroom=UUID.randomUUID();
        jdbc.update("UPDATE relasi_bimbingan SET kelas='Kelas 11' WHERE siswa_id=?",otherStudentId);
        payload.put("id",classroom.toString()).put("targetKelas","Kelas 10").put("jenis","REMEDIAL");payload.remove("targetSiswa");
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+teacher).contentType(MediaType.APPLICATION_JSON).content(payload.toString())).andExpect(status().isCreated());
        assertEquals(2,body(http.perform(get(path).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).size());
        assertEquals(0,body(http.perform(get(path).header("Authorization","Bearer "+otherStudent)).andExpect(status().isOk()).andReturn()).size());
        http.perform(put(path+"/"+classroom+"/mulai").header("Authorization","Bearer "+otherStudent)).andExpect(status().isNotFound());
    }

    @Test void privatePdfOcrRequiresTeacherRole() throws Exception {
        String path="/api/mentor/soal/ocr";
        http.perform(post(path).contentType(MediaType.APPLICATION_JSON).content("{\"pdfBase64\":\"bm90LXBkZg==\"}")).andExpect(status().isUnauthorized());
        http.perform(post(path).header("Authorization","Bearer "+student).contentType(MediaType.APPLICATION_JSON).content("{\"pdfBase64\":\"bm90LXBkZg==\"}")).andExpect(status().isForbidden());
        http.perform(post(path).header("Authorization","Bearer "+mentor).contentType(MediaType.APPLICATION_JSON).content("{\"pdfBase64\":\"bm90LXBkZg==\"}")).andExpect(status().isBadRequest());
    }

    @Test void retiredAdminNamespaceIsDeniedForEveryAccount() throws Exception {
        String path="/api/admin/verifikasi-guru";
        http.perform(get(path+"/akses").header("Authorization","Bearer "+mentor)).andExpect(status().isForbidden());
        http.perform(get(path).header("Authorization","Bearer "+mentor)).andExpect(status().isForbidden());
        http.perform(get(path).header("Authorization","Bearer "+student)).andExpect(status().isForbidden());
    }

    @Test
    void teacherHistoryPaginatesWithinLinkedStudentScope() throws Exception {
        long teacherId=account(Role.MENTOR);
        String teacher=jwt.issue(teacherId,Role.MENTOR).accessToken();
        UUID ticket=UUID.randomUUID();
        jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe) VALUES (?,?,?,'SMA','WALI_KELAS')",ticket,"QA-"+ticket,teacherId);
        jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')",ticket,studentId);
        for(int i=0;i<51;i++)jdbc.update("INSERT INTO hasil_cbt_browser(siswa_id,id_sesi,tingkat,mode,mapel,topik,total_soal,total_benar,created_at) VALUES (?,?,'SMA','ACAK','Matematika','Penjumlahan',1,1,?)",studentId,"page-"+i,java.sql.Timestamp.from(start.plusSeconds(20+i)));
        String roster="/api/mentor/bimbingan/siswa";
        JsonNode first=body(http.perform(get(roster).header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        assertEquals(50,first.at("/0/riwayatPengerjaan").size());
        assertEquals(true,first.at("/0/riwayatTerbatas").asBoolean());
        String url=roster+"/"+studentId+"/riwayat?page=1";
        JsonNode second=body(http.perform(get(url).header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        assertEquals(1,second.size());
        assertEquals("page-0",second.get(0).path("idSesi").asText());
        http.perform(get(url).header("Authorization","Bearer "+mentor)).andExpect(status().isNotFound());
        http.perform(get(url).header("Authorization","Bearer "+student)).andExpect(status().isForbidden());
    }

    @Test void teacherEvaluationIncludesAllStudentsAndSessionsButNotUnlinkedHistory() throws Exception {
        long teacherId=account(Role.MENTOR);
        String teacher=jwt.issue(teacherId,Role.MENTOR).accessToken();
        for(int i=0;i<51;i++){
            long owner=i==0?studentId:account(Role.SISWA);
            UUID ticket=UUID.randomUUID();
            jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe,mapel) VALUES (?,?,?,'SMA','GURU_MAPEL','Matematika')",ticket,"QA-"+ticket,teacherId);
            jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')",ticket,owner);
            for(int j=0;j<(i==0?51:1);j++){
                jdbc.update("INSERT INTO hasil_cbt_browser(siswa_id,id_sesi,tingkat,mode,mapel,topik,total_soal,total_benar,created_at) VALUES (?,?,'SMA','ACAK','Matematika','Penjumlahan',2,1,?)",owner,"aggregate-"+j,java.sql.Timestamp.from(start.plusSeconds(60+j)));
            }
        }
        jdbc.update("INSERT INTO hasil_cbt_browser(siswa_id,id_sesi,tingkat,mode,mapel,topik,total_soal,total_benar,created_at) VALUES (?,'unlinked','SMA','ACAK','Matematika','Penjumlahan',100,100,?)",otherStudentId,java.sql.Timestamp.from(start.plusSeconds(60)));
        String path="/api/mentor/bimbingan/evaluasi";
        var report=body(http.perform(get(path).header("Authorization","Bearer "+teacher)).andExpect(status().isOk()).andReturn());
        assertEquals(1,report.size());
        assertEquals(202,report.get(0).path("totalSoal").asLong());
        assertEquals(101,report.get(0).path("totalBenar").asLong());
        assertEquals(0,body(http.perform(get(path).header("Authorization","Bearer "+mentor)).andExpect(status().isOk()).andReturn()).size());
        http.perform(get(path).header("Authorization","Bearer "+student)).andExpect(status().isForbidden());
    }

    @Test void twoHourPrivateExamSurvivesMultipleAccessTokenExpiriesAndRestoresTheSameAttempt() throws Exception {
        BrowserLogin login=loginForStudent();student=login.access();
        long teacherId=account(Role.MENTOR);String teacher=jwt.issue(teacherId,Role.MENTOR).accessToken();
        UUID ticket=UUID.randomUUID(),exam=UUID.randomUUID();
        jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe,mapel) VALUES (?,?,?,'SMA','GURU_MAPEL','Matematika')",ticket,"QA-"+ticket,teacherId);
        jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')",ticket,studentId);
        var payload=json.createObjectNode().put("id",exam.toString()).put("tingkat","SMA").put("mapel","Matematika")
                .put("topik","Penjumlahan").put("judul","Ujian panjang fixture").put("mulaiAt",start.toString())
                .put("tutupAt",start.plusSeconds(7500).toString()).put("durasiMenit",120);
        payload.set("soal",json.readTree(QUESTIONS).get("daftarSoal"));
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+teacher).contentType(MediaType.APPLICATION_JSON).content(payload.toString())).andExpect(status().isCreated());
        String begin="/api/siswa/ujian-privat/"+exam+"/mulai";
        var original=body(http.perform(put(begin).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn());
        String id=original.path("id").asText();assertEquals(start.plusSeconds(7200),Instant.parse(original.path("berakhirAt").asText()));
        write("/"+id+"/jawaban/11",student,"{\"selectedOpsiIndex\":0}",204);
        for(int seconds:new int[]{901,3601,7199}) {
            when(clock.instant()).thenReturn(start.plusSeconds(seconds));
            login=refresh(login);student=login.access();
            var resumed=body(read("/aktif",student,200));
            assertEquals(id,resumed.path("id").asText());assertEquals(original.path("berakhirAt"),resumed.path("berakhirAt"));
            assertEquals(0,resumed.at("/jawaban/11/selectedOpsiIndex").asInt(-1));
            assertEquals(-1,resumed.at("/daftarSoal/0/kunciJawabanIndex").asInt());
        }
        var finished=body(write("/"+id+"/selesai",student,"{}",200));assertFalse(finished.path("selesaiAt").isNull());
        assertEquals(id,body(http.perform(put(begin).header("Authorization","Bearer "+student)).andExpect(status().isOk()).andReturn()).path("id").asText());
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM sesi_cbt_berwaktu WHERE siswa_id=? AND ujian_privat_id=?",Integer.class,studentId,exam));
    }

    private record BrowserLogin(String access,jakarta.servlet.http.Cookie cookie) {
        @Override public String toString(){return "BrowserLogin[REDACTED]";}
    }
    private BrowserLogin loginForStudent() throws Exception {
        String password="test-only-refresh-fixture";
        jdbc.update("UPDATE pengguna SET password_hash=? WHERE id=?",new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder(4).encode(password),studentId);
        String email=jdbc.queryForObject("SELECT email FROM pengguna WHERE id=?",String.class,studentId);
        return browserLogin(http.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsBytes(java.util.Map.of("email",email,"password",password,"portal","SMA"))))
                .andExpect(status().isOk()).andReturn());
    }
    private BrowserLogin refresh(BrowserLogin login)throws Exception {
        return browserLogin(http.perform(post("/api/auth/refresh").header("X-Requested-With","SoalKu").header("X-SoalKu-Session",login.cookie().getValue().substring(0,36)).cookie(login.cookie())).andExpect(status().isOk()).andReturn());
    }
    private BrowserLogin browserLogin(MvcResult result)throws Exception {
        String header=result.getResponse().getHeader("Set-Cookie");assertNotNull(header);String first=header.split(";",2)[0];assertTrue(first.startsWith("soalku_refresh="));
        return new BrowserLogin(body(result).path("accessToken").asText(),new jakarta.servlet.http.Cookie("soalku_refresh",first.substring("soalku_refresh=".length())));
    }

    private long account(Role role) {
        return jdbc.queryForObject(
                "INSERT INTO pengguna(nama,email,password_hash,role,jenjang_siswa,guru_verifikasi) VALUES ('CBT test',?,'fixture',?,?,'PENDING') RETURNING id",
                Long.class, UUID.randomUUID() + "@example.test", role.name(), role == Role.SISWA ? "SMA" : null);
    }

    private MvcResult write(String path, String token, String payload, int code) throws Exception {
        return http.perform(put(PATH + path).header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().is(code)).andReturn();
    }

    private MvcResult read(String path, String token, int code) throws Exception {
        return http.perform(get(PATH + path).header("Authorization", "Bearer " + token))
                .andExpect(status().is(code)).andReturn();
    }

    private JsonNode body(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsString());
    }
}
