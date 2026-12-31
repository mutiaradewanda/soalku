package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.ObjectMapper;
import id.soalku.auth.JwtService;
import id.soalku.core.Role;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.sql.DriverManager;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import static id.soalku.ai.agent.AgentDtos.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Task C integration proof: owner isolation, role enforcement, approval gate on PrivateExamService, and concurrent review safety. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AgentApprovalIT {
    private static final String SCHEMA = "soalku_it_agent_c_" + UUID.randomUUID().toString().replace("-", "");
    private static final Target TARGET = new Target("SMA", "Biologi", "Fotosintesis", 1);

    @Autowired MockMvc http;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtService jwt;
    @Autowired ObjectMapper json;
    @Autowired AgentRunRepository repo;

    private long ownerId;
    private long otherMentorId;
    private long studentId;
    private String ownerToken;
    private String otherMentorToken;
    private String studentToken;
    private UUID runId;
    private UUID draftId;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        byte[] secret = new byte[32];
        new SecureRandom().nextBytes(secret);
        registry.add("spring.datasource.url", AgentApprovalIT::database);
        registry.add("spring.datasource.username", () -> System.getenv("SOALKU_TEST_DATABASE_USERNAME"));
        registry.add("spring.datasource.password", () -> System.getenv("SOALKU_TEST_DATABASE_PASSWORD"));
        registry.add("spring.datasource.hikari.schema", () -> SCHEMA);
        registry.add("spring.flyway.default-schema", () -> SCHEMA);
        registry.add("spring.jpa.properties.hibernate.default_schema", () -> SCHEMA);
        registry.add("soalku.jwt.secret", () -> Base64.getEncoder().encodeToString(secret));
        registry.add("soalku.agent.enabled", () -> "true");
    }

    private static String database() {
        String url = System.getenv("SOALKU_TEST_DATABASE_URL");
        assertNotNull(url, "SOALKU_TEST_DATABASE_URL is required");
        assertTrue(url.matches("jdbc:postgresql://(?:127\\.0\\.0\\.1|localhost):[0-9]+/soalku(?:_[a-z0-9]+)*_test(?:\\?.*)?"),
                "Only local fixture DB allowed");
        return url;
    }

    @AfterAll
    static void dropSchema() throws Exception {
        try (var c = DriverManager.getConnection(database(), System.getenv("SOALKU_TEST_DATABASE_USERNAME"),
                System.getenv("SOALKU_TEST_DATABASE_PASSWORD")); var s = c.createStatement()) {
            s.execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        }
    }

    @BeforeEach
    void setup() {
        jdbc.execute("TRUNCATE TABLE agent_step, agent_draft, agent_extraction, agent_run, agent_source, ujian_privat, pengguna RESTART IDENTITY CASCADE");
        ownerId = jdbc.queryForObject("INSERT INTO pengguna(nama,email,password_hash,role) VALUES('Guru A','a-c@example.test','fixture','MENTOR') RETURNING id", Long.class);
        otherMentorId = jdbc.queryForObject("INSERT INTO pengguna(nama,email,password_hash,role) VALUES('Guru B','b-c@example.test','fixture','MENTOR') RETURNING id", Long.class);
        studentId = jdbc.queryForObject("INSERT INTO pengguna(nama,email,password_hash,role,jenjang_siswa) VALUES('Siswa C','s-c@example.test','fixture','SISWA','SMA') RETURNING id", Long.class);
        ownerToken = jwt.issue(ownerId, Role.MENTOR).accessToken();
        otherMentorToken = jwt.issue(otherMentorId, Role.MENTOR).accessToken();
        studentToken = jwt.issue(studentId, Role.SISWA).accessToken();

        byte[] bytes = "Klorofil menyerap cahaya matahari untuk fotosintesis.".getBytes(StandardCharsets.UTF_8);
        UUID sourceId = repo.reserveSource(ownerId, "materi.txt", "TEXT", bytes.length,
                AgentRunRepository.hash(bytes), 0, "DB", bytes).info().id();
        runId = repo.start(ownerId, sourceId, TARGET, "gemini-3.1-flash-lite", "idem-" + UUID.randomUUID()).id();
        var claim = repo.claim("gemini-3.1-flash-lite").orElseThrow();
        var q = new Question("Apa fungsi klorofil?", List.of("Menyerap cahaya", "Menyimpan air", "Menghasilkan nitrogen", "Membentuk akar", "Menyerap garam"),
                0, "Klorofil menyerap cahaya matahari.", "section-1", "Klorofil menyerap cahaya matahari", "SMA", "Biologi", "Fotosintesis");
        draftId = UUID.randomUUID();
        var draft = new Draft(draftId, 1, List.of(q));
        var evidence = new Evidence(repo.source(ownerId, sourceId).source(), UUID.randomUUID(), "LOCAL",
                List.of(new Section("section-1", "Materi", "Klorofil menyerap cahaya matahari untuk fotosintesis.")),
                List.of(new ValidatedVersion(draft, List.of())));
        repo.savePending(claim, draft, evidence);
    }

    private String schedulePayload(UUID dId, int version, List<Object> rawQuestions) throws Exception {
        var now = Instant.now();
        var body = new LinkedHashMap<String, Object>();
        body.put("id", UUID.randomUUID());
        body.put("tingkat", "SMA");
        body.put("mapel", "Biologi");
        body.put("topik", "Fotosintesis");
        body.put("judul", "Ujian Agen Fotosintesis");
        body.put("mulaiAt", now.plusSeconds(60));
        body.put("tutupAt", now.plusSeconds(3600));
        body.put("durasiMenit", 15);
        body.put("jenis", "UJIAN");
        body.put("agentDraftId", dId);
        body.put("agentDraftVersion", version);
        if (rawQuestions != null) {
            body.put("soal", rawQuestions);
        }
        return json.writeValueAsString(body);
    }

    @Test
    void ownerApproveCurrentVersionSucceeds() throws Exception {
        http.perform(post("/api/mentor/agent/runs/" + runId + "/review")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"decision":"APPROVE","version":1,"note":"Siap diujikan"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.run.state").value("APPROVED"))
                .andExpect(jsonPath("$.draft.status").value("APPROVED"));

        http.perform(get("/api/mentor/agent/drafts/approved")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].draftId").value(draftId.toString()));

        http.perform(post("/api/mentor/ujian-privat")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(schedulePayload(draftId, 1, null)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.jumlahSoal").value(1));
    }

    @Test
    void otherMentorCannotReadOrApprove() throws Exception {
        http.perform(get("/api/mentor/agent/runs/" + runId)
                        .header("Authorization", "Bearer " + otherMentorToken))
                .andExpect(status().isNotFound());

        http.perform(post("/api/mentor/agent/runs/" + runId + "/review")
                        .header("Authorization", "Bearer " + otherMentorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"decision":"APPROVE","version":1}
                                """))
                .andExpect(status().isNotFound());

        http.perform(post("/api/mentor/agent/runs/" + runId + "/review")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"decision":"APPROVE","version":1}
                                """))
                .andExpect(status().isOk());

        http.perform(post("/api/mentor/ujian-privat")
                        .header("Authorization", "Bearer " + otherMentorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(schedulePayload(draftId, 1, null)))
                .andExpect(status().isNotFound());
    }

    @Test
    void studentCannotReview() throws Exception {
        http.perform(post("/api/mentor/agent/runs/" + runId + "/review")
                        .header("Authorization", "Bearer " + studentToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"decision":"APPROVE","version":1}
                                """))
                .andExpect(status().isForbidden());
    }

    @Test
    void pendingAndRejectedDraftCannotSchedule() throws Exception {
        http.perform(post("/api/mentor/ujian-privat")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(schedulePayload(draftId, 1, null)))
                .andExpect(status().isConflict());

        http.perform(post("/api/mentor/agent/runs/" + runId + "/review")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"decision":"REJECT","version":1,"note":"Perlu perbaikan"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.run.state").value("REJECTED"));

        http.perform(get("/api/mentor/agent/drafts/approved")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        http.perform(post("/api/mentor/ujian-privat")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(schedulePayload(draftId, 1, null)))
                .andExpect(status().isConflict());
    }

    @Test
    void editedVersionInvalidatesApproval() throws Exception {
        http.perform(post("/api/mentor/agent/runs/" + runId + "/review")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"decision":"APPROVE","version":1}
                                """))
                .andExpect(status().isOk());

        http.perform(post("/api/mentor/agent/runs/" + runId + "/review")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "decision":"EDIT",
                                  "version":1,
                                  "note":"Revisi redaksi",
                                  "questions":[{
                                    "text":"Apa fungsi utama klorofil?",
                                    "options":["Menyerap cahaya","Menyimpan air","Menghasilkan nitrogen","Membentuk akar","Menyerap garam"],
                                    "answerIndex":0,
                                    "explanation":"Klorofil menyerap cahaya matahari.",
                                    "sectionId":"section-1",
                                    "sourceQuote":"Klorofil menyerap cahaya matahari",
                                    "level":"SMA",
                                    "subject":"Biologi",
                                    "topic":"Fotosintesis"
                                  }]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.run.state").value("WAITING_REVIEW"))
                .andExpect(jsonPath("$.run.currentVersion").value(2));

        http.perform(post("/api/mentor/ujian-privat")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(schedulePayload(draftId, 1, null)))
                .andExpect(status().isConflict());

        http.perform(post("/api/mentor/ujian-privat")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(schedulePayload(draftId, 2, null)))
                .andExpect(status().isConflict());
    }

    @Test
    void concurrentReviewHasOneWinner() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        Callable<Integer> task = () -> {
            ready.countDown();
            go.await(5, TimeUnit.SECONDS);
            return http.perform(post("/api/mentor/agent/runs/" + runId + "/review")
                            .header("Authorization", "Bearer " + ownerToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"decision":"APPROVE","version":1}
                                    """))
                    .andReturn().getResponse().getStatus();
        };
        Future<Integer> f1 = pool.submit(task);
        Future<Integer> f2 = pool.submit(task);
        assertTrue(ready.await(5, TimeUnit.SECONDS));
        go.countDown();
        List<Integer> statuses = List.of(f1.get(10, TimeUnit.SECONDS), f2.get(10, TimeUnit.SECONDS));
        pool.shutdownNow();
        assertTrue(statuses.contains(200), "Expected one 200 OK, got " + statuses);
        assertTrue(statuses.contains(409), "Expected one 409 Conflict, got " + statuses);
    }
}
