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
                "opsi":[{"label":"A","teks":"2"},{"label":"B","teks":"3"}],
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
        otherStudent = jwt.issue(account(Role.SISWA), Role.SISWA).accessToken();
        mentor = jwt.issue(account(Role.MENTOR), Role.MENTOR).accessToken();
    }

    @Test
    void draftAndDeadlineResumeAcrossLoginsAndCompletionIsIdempotent() throws Exception {
        UUID id = UUID.randomUUID();
        JsonNode created = body(write("/" + id, student, QUESTIONS, 200));
        assertEquals(start.plusSeconds(900), Instant.parse(created.path("berakhirAt").asText()));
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
                {"tingkat":"SMA","mode":"ACAK","mapel":"Matematika","topik":"Fungsi Kuadrat","totalSoal":5,"totalBenar":1}
                """;
        for (int i = 0; i < 2; i++) {
            http.perform(put(path + "/" + id).header("Authorization", "Bearer " + student)
                    .contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isNoContent());
        }
        JsonNode rows = body(http.perform(get(path).header("Authorization", "Bearer " + student))
                .andExpect(status().isOk()).andReturn());
        assertEquals(1, rows.size());
        assertEquals(5, rows.get(0).path("totalSoal").asInt());
        assertEquals(1, rows.get(0).path("totalBenar").asInt());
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
        var payload = ((com.fasterxml.jackson.databind.node.ObjectNode)json.readTree(QUESTIONS)).put("mode","ACAK").toString();
        UUID first = UUID.randomUUID();
        JsonNode created = body(write("/"+first,student,payload,200));
        assertEquals("ACAK",created.path("mode").asText());
        assertEquals(true,created.path("berakhirAt").isNull());
        when(clock.instant()).thenReturn(start.plusSeconds(3600));
        write("/"+first+"/jawaban/11",student,"{\"selectedOpsiIndex\":1}",204);
        assertEquals(first.toString(),body(read("/aktif",student,200)).path("id").asText());
        write("/"+first+"/selesai",student,"{}",200);
        assertEquals(1,body(read("/kelemahan",student,200)).size());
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

    private long account(Role role) {
        return jdbc.queryForObject(
                "INSERT INTO pengguna(nama,email,password_hash,role,jenjang_siswa) VALUES ('CBT test',?,'fixture',?,?) RETURNING id",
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
