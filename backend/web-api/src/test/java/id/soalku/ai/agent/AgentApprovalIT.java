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
import java.time.Duration;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.mock.web.MockMultipartFile;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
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
    @Autowired AgentWorker worker;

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
        // Explicit local-only fixture key allows POST start but scheduled real HTTP is never invoked.
        registry.add("soalku.gemini.api-key", () -> "fixture-only-not-a-real-key");
        registry.add("soalku.gemini.model", () -> "gemini-3.1-flash-lite");
        registry.add("soalku.gemini.base-url", () -> "http://127.0.0.1:9/v1beta/");
        registry.add("soalku.agent.poll-ms", () -> "3600000");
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
        // Keep account IDs unique across tests: the in-memory throttle is shared
        // by the Spring context and keyed by authenticated user ID, not DB rows.
        jdbc.execute("TRUNCATE TABLE agent_step, agent_draft, agent_extraction, agent_run, agent_source, ujian_privat, pengguna CONTINUE IDENTITY CASCADE");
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
        assertEquals(1, jdbc.queryForObject("""
            SELECT count(*) FROM ujian_privat e JOIN agent_draft d
            ON e.agent_draft_id=d.id AND e.agent_draft_version=d.version AND e.agent_draft_hash=d.content_hash AND e.guru_id=d.guru_id
            WHERE e.guru_id=? AND d.id=? AND d.version=1
            """, Integer.class, ownerId, draftId));
        String exact="/api/mentor/agent/drafts/approved/"+draftId+"?version=1";
        http.perform(get(exact).header("Authorization","Bearer "+ownerToken))
            .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));
        http.perform(get(exact).header("Authorization","Bearer "+otherMentorToken)).andExpect(status().isNotFound());
        http.perform(get(exact).header("Authorization","Bearer "+studentToken)).andExpect(status().isForbidden());
        var relabeled=(ObjectNode)json.readTree(schedulePayload(draftId,1,null));
        relabeled.put("topik","Genetika");
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+ownerToken)
            .contentType(MediaType.APPLICATION_JSON).content(relabeled.toString())).andExpect(status().isBadRequest());
        relabeled.put("topik","Fotosintesis").put("mapel","Kimia");
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+ownerToken)
            .contentType(MediaType.APPLICATION_JSON).content(relabeled.toString())).andExpect(status().isBadRequest());
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM ujian_privat",Integer.class));
    }

    @Test
    void uploadedTextToWorkerApprovalPrivateCbtAndScores() throws Exception {
        String text="Klorofil menyerap cahaya matahari. Fotosintesis menghasilkan glukosa.";
        var file=new MockMultipartFile("file","dummy.txt","text/plain",text.getBytes(StandardCharsets.UTF_8));
        var source=json.readTree(http.perform(multipart("/api/mentor/agent/sources").file(file)
            .header("Authorization","Bearer "+ownerToken)).andExpect(status().isCreated())
            .andExpect(jsonPath("$.status").value("READY")).andReturn().getResponse().getContentAsString());
        String sourceId=source.path("id").asText();
        var request=json.createObjectNode().put("sourceId",sourceId).put("jenjang","SMA").put("mapel","Biologi")
            .put("topik","Fotosintesis").put("jumlahSoal",1).put("consent",true);
        String idem="test-e2e-"+UUID.randomUUID();
        var started=json.readTree(http.perform(post("/api/mentor/agent/runs").header("Authorization","Bearer "+ownerToken)
            .header("Idempotency-Key",idem).contentType(MediaType.APPLICATION_JSON).content(request.toString()))
            .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString());
        UUID targetRun=UUID.fromString(started.path("id").asText());
        http.perform(post("/api/mentor/agent/runs").header("Authorization","Bearer "+ownerToken)
            .header("Idempotency-Key",idem).contentType(MediaType.APPLICATION_JSON).content(request.toString()))
            .andExpect(status().isAccepted()).andExpect(jsonPath("$.id").value(targetRun.toString()));
        var client=mock(AgentGeminiClient.class);
        var counter=new java.util.concurrent.atomic.AtomicInteger();
        when(client.next(anyList(),anyList(),any(Duration.class))).thenAnswer(invocation->{
            List<JsonNode> history=invocation.getArgument(0);
            var result=history.getLast().at("/parts/0/functionResponse/response");
            var call=switch(counter.getAndIncrement()){
                case 0 -> AgentOrchestratorTest.call("read_source",Map.of("sourceId",sourceId));
                case 1 -> AgentOrchestratorTest.call("extract_text",Map.of("sourceId",sourceId,"mode","LOCAL"));
                case 2 -> AgentOrchestratorTest.call("generate_draft",Map.of("extractionId",result.path("extractionId").asText(),"target",1));
                case 3 -> AgentOrchestratorTest.call("validate_draft",Map.of("draftId",result.path("draftId").asText()));
                case 4 -> AgentOrchestratorTest.call("save_pending",Map.of("draftId",result.path("draftId").asText(),"version",1));
                default -> throw new AssertionError("Unexpected tool call");
            };
            return AgentOrchestratorTest.turn(call);
        });
        var question=new Question("Apa fungsi klorofil?",List.of("Menyerap cahaya","Menyimpan air","Menghasilkan nitrogen","Membentuk akar","Menyerap garam"),
            0,"Klorofil menyerap cahaya matahari.","section-1","Klorofil menyerap cahaya matahari","SMA","Biologi","Fotosintesis");
        when(client.structured(anyString(),isNull(),any(Duration.class))).thenReturn(json.valueToTree(Map.of("questions",List.of(question))));
        var claim=repo.claim("gemini-3.1-flash-lite").orElseThrow();
        assertEquals(targetRun,claim.run().id());
        worker.process(claim,client);
        var pending=repo.view(ownerId,targetRun);
        assertEquals("WAITING_REVIEW",pending.run().state());
        assertEquals(5,pending.steps().size());
        assertEquals(5,counter.get());
        UUID pkg=pending.draft().id();
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+ownerToken)
            .contentType(MediaType.APPLICATION_JSON).content(schedulePayload(pkg,1,null))).andExpect(status().isConflict());
        http.perform(post("/api/mentor/agent/runs/"+targetRun+"/review").header("Authorization","Bearer "+ownerToken)
            .contentType(MediaType.APPLICATION_JSON).content("""
            {"decision":"APPROVE","version":1}
            """)).andExpect(status().isOk());
        UUID ticket=UUID.randomUUID();
        jdbc.update("INSERT INTO tiket_bimbingan(id,kode,guru_id,tingkat,tipe,mapel) VALUES (?,?,?,'SMA','GURU_MAPEL','Biologi')",ticket,"QA-"+ticket,ownerId);
        jdbc.update("INSERT INTO relasi_bimbingan(tiket_id,siswa_id,tingkat,kelas) VALUES (?,?,'SMA','Kelas 10')",ticket,studentId);
        var schedule=(ObjectNode)json.readTree(schedulePayload(pkg,1,null));
        schedule.put("mulaiAt",Instant.now().minusSeconds(1).toString());
        String exam=schedule.path("id").asText();
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+ownerToken).contentType(MediaType.APPLICATION_JSON)
            .content(schedule.toString())).andExpect(status().isCreated());
        assertEquals(pending.draft().hash(),jdbc.queryForObject("SELECT agent_draft_hash FROM ujian_privat WHERE id=?",
            String.class,UUID.fromString(exam)));
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+ownerToken)
            .contentType(MediaType.APPLICATION_JSON).content(schedule.toString())).andExpect(status().isCreated())
            .andExpect(jsonPath("$.id").value(exam));
        var changed=schedule.deepCopy().put("judul","Berbeda");
        http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+ownerToken)
            .contentType(MediaType.APPLICATION_JSON).content(changed.toString())).andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("EXAM_REQUEST_CONFLICT"));
        String begin="/api/siswa/ujian-privat/"+exam+"/mulai";
        var session=json.readTree(http.perform(put(begin).header("Authorization","Bearer "+studentToken))
            .andExpect(status().isOk()).andExpect(jsonPath("$.daftarSoal[0].kunciJawabanIndex").value(-1))
            .andReturn().getResponse().getContentAsString());
        String sessionId=session.path("id").asText();
        String cbt="/api/latihan/cbt/"+sessionId;
        http.perform(put(cbt+"/jawaban/1").header("Authorization","Bearer "+studentToken).contentType(MediaType.APPLICATION_JSON)
            .content("""
            {"selectedOpsiIndex":0}
            """)).andExpect(status().isNoContent());
        http.perform(put(cbt+"/selesai").header("Authorization","Bearer "+studentToken).contentType(MediaType.APPLICATION_JSON)
            .content("{}")).andExpect(status().isOk()).andExpect(jsonPath("$.daftarSoal[0].kunciJawabanIndex").value(-1));
        http.perform(put(begin).header("Authorization","Bearer "+studentToken)).andExpect(status().isOk())
            .andExpect(jsonPath("$.id").value(sessionId));
        http.perform(get("/api/mentor/ujian-privat/"+exam+"/nilai").header("Authorization","Bearer "+ownerToken))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].totalBenar").value(1));
        assertEquals(1,jdbc.queryForObject("SELECT count(*) FROM sesi_cbt_berwaktu WHERE ujian_privat_id=?",
            Integer.class,UUID.fromString(exam)));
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
    void schedulingAndEditSerializeOnTheRun() throws Exception {
        http.perform(post("/api/mentor/agent/runs/"+runId+"/review")
            .header("Authorization","Bearer "+ownerToken).contentType(MediaType.APPLICATION_JSON)
            .content("""
                {"decision":"APPROVE","version":1}
                """)).andExpect(status().isOk());
        var old=repo.view(ownerId,runId).draft();
        var edit=json.createObjectNode().put("decision","EDIT").put("version",1);
        edit.set("questions",json.valueToTree(old.questions()));
        String schedule=schedulePayload(draftId,1,null);
        CountDownLatch ready=new CountDownLatch(2), go=new CountDownLatch(1);
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            var scheduled=pool.submit(()->{
                ready.countDown(); assertTrue(go.await(5,TimeUnit.SECONDS));
                return http.perform(post("/api/mentor/ujian-privat").header("Authorization","Bearer "+ownerToken)
                    .contentType(MediaType.APPLICATION_JSON).content(schedule)).andReturn().getResponse().getStatus();
            });
            var edited=pool.submit(()->{
                ready.countDown(); assertTrue(go.await(5,TimeUnit.SECONDS));
                return http.perform(post("/api/mentor/agent/runs/"+runId+"/review").header("Authorization","Bearer "+ownerToken)
                    .contentType(MediaType.APPLICATION_JSON).content(edit.toString())).andReturn().getResponse().getStatus();
            });
            assertTrue(ready.await(5,TimeUnit.SECONDS));go.countDown();
            int publish=scheduled.get(15,TimeUnit.SECONDS);
            assertEquals(200,edited.get(15,TimeUnit.SECONDS));
            assertTrue(publish==201||publish==409,"Schedule response "+publish);
            assertEquals(2,repo.view(ownerId,runId).draft().version());
            assertEquals("WAITING_REVIEW",repo.view(ownerId,runId).run().state());
            assertEquals(publish==201?1:0,jdbc.queryForObject("""
                SELECT count(*) FROM ujian_privat WHERE agent_draft_id=? AND agent_draft_version=1 AND agent_draft_hash=?
                """,Integer.class,draftId,old.hash()));
        } finally { pool.shutdownNow(); }
    }

    @Test
    void reviewThrottleStillLimitsRepeatedRequestsFromSameAccount() throws Exception {
        String path="/api/mentor/agent/runs/"+runId+"/review";
        String body="""
            {"decision":"APPROVE","version":1}
            """;
        for(int attempt=1;attempt<=12;attempt++){
            http.perform(post(path).header("Authorization","Bearer "+ownerToken)
                .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().is(attempt==1?200:409));
        }
        http.perform(post(path).header("Authorization","Bearer "+ownerToken)
            .contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().string("Retry-After","60"))
            .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
        assertEquals("APPROVED",repo.view(ownerId,runId).run().state());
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
        try {
            Future<Integer> f1 = pool.submit(task);
            Future<Integer> f2 = pool.submit(task);
            assertTrue(ready.await(5, TimeUnit.SECONDS));
            go.countDown();
            List<Integer> statuses = List.of(f1.get(10, TimeUnit.SECONDS), f2.get(10, TimeUnit.SECONDS));
            assertTrue(statuses.contains(200), "Expected one 200 OK, got " + statuses);
            assertTrue(statuses.contains(409), "Expected one 409 Conflict, got " + statuses);
        } finally { pool.shutdownNow(); }
    }
}
