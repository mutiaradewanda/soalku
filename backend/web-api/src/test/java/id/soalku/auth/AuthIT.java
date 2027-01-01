package id.soalku.auth;

import java.sql.DriverManager;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@org.springframework.test.context.ActiveProfiles("test")
@AutoConfigureMockMvc
@Import({AuthIT.MentorProbe.class, AuthIT.MentorFilterProbe.class})
@ExtendWith(OutputCaptureExtension.class)
class AuthIT {
    private static final String SCHEMA = "soalku_it_auth_" + UUID.randomUUID().toString().replace("-", "");
    private static final byte[] SECRET = new byte[32];
    private static final String PASSWORD = "Test-passphrase-123";
    static { new SecureRandom().nextBytes(SECRET); }

    @org.springframework.test.context.bean.override.mockito.MockitoBean ResendPasswordResetMailer resetMailer;
    @Autowired PasswordResetProperties resetProperties;
    private final MockMvc http;
    private final ObjectMapper json;
    private final JdbcTemplate jdbc;

    @Autowired
    AuthIT(MockMvc http, ObjectMapper json, JdbcTemplate jdbc) {
        this.http = http;
        this.json = json;
        this.jdbc = jdbc;
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", AuthIT::databaseUrl);
        properties.add("spring.datasource.username", AuthIT::databaseUser);
        properties.add("spring.datasource.password", AuthIT::databasePassword);
        properties.add("spring.datasource.hikari.schema", () -> SCHEMA);
        properties.add("spring.flyway.default-schema", () -> SCHEMA);
        properties.add("spring.jpa.properties.hibernate.default_schema", () -> SCHEMA);
        properties.add("soalku.jwt.secret", () -> Base64.getEncoder().encodeToString(SECRET));
        properties.add("soalku.jwt.issuer", () -> "soalku");
        properties.add("soalku.jwt.ttl", () -> "15m");
    }

    @BeforeEach
    void clearAccounts() {
        MentorFilterProbe.calls.set(0);
        jdbc.update("DELETE FROM " + SCHEMA + ".kode_undangan");
        jdbc.update("DELETE FROM " + SCHEMA + ".pengguna");
    }

    @Test
    void invalidInvitationCannotCreateMentor() throws Exception {
        assertEquals(400, register("mentor@example.test", "MENTOR", "not-a-valid-code"));
        assertEquals(0, count("pengguna"));
    }

    @Test
    void expiredInvitationRemainsUnusedAndCannotCreateMentor() throws Exception {
        invite("expired", "AKTIF", Instant.now().minusSeconds(60));
        assertEquals(400, register("mentor@example.test", "MENTOR", "expired"));
        assertEquals(1, count("pengguna"));
        assertEquals("AKTIF", jdbc.queryForObject("SELECT status FROM " + SCHEMA + ".kode_undangan WHERE kode='expired'", String.class));
    }

    @Test
    void optionalInvitationAllowsRegistrationButRevokedAndUsedCodesAreRejected() throws Exception {
        assertEquals(201, register("a@example.test", "MENTOR", ""));
        invite("revoked", "DICABUT", Instant.now().plusSeconds(3600));
        invite("used", "DIGUNAKAN", Instant.now().plusSeconds(3600));
        assertEquals(400, register("b@example.test", "MENTOR", "revoked"));
        assertEquals(400, register("c@example.test", "MENTOR", "used"));
        assertEquals(2, count("pengguna"));
    }

    @Test
    void studentCanRegisterLoginAndReadOnlyTheirOwnIdentity() throws Exception {
        assertEquals(201, register("Student@Example.test", "SISWA", null));
        String hash = jdbc.queryForObject("SELECT password_hash FROM " + SCHEMA + ".pengguna", String.class);
        assertNotEquals(PASSWORD, hash);
        assertTrue(new BCryptPasswordEncoder().matches(PASSWORD, hash));
        String token = login("student@example.test");
        SignedJWT signed = SignedJWT.parse(token);
        assertTrue(signed.verify(new MACVerifier(SECRET)));
        assertEquals("SISWA", signed.getJWTClaimsSet().getStringClaim("role"));
        assertEquals("soalku", signed.getJWTClaimsSet().getIssuer());
        assertNotNull(signed.getJWTClaimsSet().getExpirationTime());
        var response = http.perform(get("/api/auth/me").header("Authorization", "Bearer " + token)).andReturn().getResponse();
        assertEquals(200, response.getStatus());
        JsonNode account = json.readTree(response.getContentAsString());
        assertEquals("student@example.test", account.path("email").asText());
        assertFalse(response.getContentAsString().contains("password"));
        assertEquals(403, http.perform(get("/__test/mentor").header("Authorization", "Bearer " + token)).andReturn().getResponse().getStatus());
    }

    @Test
    void profileAvatarPersistsAcrossLoginsAndIsPrivateToEachAccount() throws Exception {
        assertEquals(201, register("avatar-student@example.test", "SISWA", null));
        assertEquals(201, register("mentor-avatar@example.test", "MENTOR", null));
        String student = login("avatar-student@example.test");
        String mentor = login("mentor-avatar@example.test");
        String first = AvatarServiceTest.jpeg(20, 40, java.awt.Color.RED);
        String second = AvatarServiceTest.jpeg(40, 20, java.awt.Color.BLUE);

        http.perform(put("/api/auth/me/avatar").contentType("application/json").content(json.writeValueAsBytes(Map.of("dataUrl",first))))
                .andExpect(status().isUnauthorized());
        assertTrue(readAvatar(student).isNull());
        assertTrue(readAvatar(mentor).isNull());
        String savedStudent = saveAvatar(student, first);
        String savedMentor = saveAvatar(mentor, second); // Pending teacher may edit own profile.
        assertNotEquals(savedStudent, savedMentor);
        assertEquals(2, count("foto_profil"));
        assertEquals(savedStudent, readAvatar(login("avatar-student@example.test")).asText());
        assertEquals(savedMentor, readAvatar(mentor).asText());
        http.perform(put("/api/auth/me/avatar").header("Authorization","Bearer "+student).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("dataUrl",second,"legacyImport",true)))).andExpect(status().isConflict());
        assertEquals(savedStudent, readAvatar(student).asText());

        http.perform(put("/api/auth/me/avatar").header("Authorization","Bearer "+student).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("dataUrl","data:image/jpeg;base64,invalid")))).andExpect(status().isBadRequest());
        assertEquals(savedStudent, readAvatar(student).asText());
        http.perform(put("/api/auth/me/avatar").header("Authorization","Bearer "+student).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("dataUrl", first, "padding", "x".repeat(100_000))))).andExpect(status().isPayloadTooLarge());
        assertEquals(savedStudent, readAvatar(student).asText());
        String replaced = saveAvatar(student, second);
        assertEquals(replaced, readAvatar(student).asText());
        assertEquals(2, count("foto_profil"));
        assertEquals(savedMentor, readAvatar(mentor).asText());

        for(int retry=0;retry<2;retry++) http.perform(delete("/api/auth/me/avatar").header("Authorization","Bearer "+student))
                .andExpect(status().isNoContent());
        assertTrue(readAvatar(student).isNull());
        assertEquals(savedMentor, readAvatar(mentor).asText());
        assertEquals(1,count("foto_profil"));
        http.perform(put("/api/auth/me/avatar").header("Authorization","Bearer "+student).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("dataUrl",first,"legacyImport",true)))).andExpect(status().isOk());
        assertEquals(2,count("foto_profil"));
        http.perform(delete("/api/auth/me/avatar").header("Authorization","Bearer "+student)).andExpect(status().isNoContent());
        jdbc.update("DELETE FROM pengguna WHERE email='mentor-avatar@example.test'");
        assertEquals(0,count("foto_profil"));
    }

    private JsonNode readAvatar(String token) throws Exception {
        var response = http.perform(get("/api/auth/me").header("Authorization","Bearer "+token))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertTrue(response.getHeader("Cache-Control").contains("no-store"));
        return json.readTree(response.getContentAsByteArray()).path("avatarDataUrl");
    }

    private String saveAvatar(String token, String dataUrl) throws Exception {
        var response = http.perform(put("/api/auth/me/avatar").header("Authorization","Bearer "+token)
                .contentType("application/json").content(json.writeValueAsBytes(Map.of("dataUrl",dataUrl))))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertTrue(response.getHeader("Cache-Control").contains("no-store"));
        String saved = json.readTree(response.getContentAsByteArray()).path("avatarDataUrl").asText();
        assertTrue(saved.startsWith("data:image/jpeg;base64,"));
        return saved;
    }

    @Test
    void smaAccountCanOnlySignInThroughItsRegisteredPortal() throws Exception {
        String email = "student-sma@example.test";
        assertEquals(201, postJson("/api/auth/register", Map.of("nama", "Siswa SMA", "email", email,
                "password", PASSWORD, "role", "SISWA", "jenjangSiswa", "SMA")));

        for (String wrongPortal : java.util.List.of("SD", "SMP", "GURU")) {
            var response = loginResponse(email, wrongPortal);
            assertEquals(403, response.getStatus());
            JsonNode body = json.readTree(response.getContentAsByteArray());
            assertEquals("PORTAL_MISMATCH", body.path("code").asText());
            assertFalse(body.has("accessToken"));
        }

        String token = login(email, "SMA");
        var profile = http.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse();
        assertEquals(200, profile.getStatus());
        assertEquals("SMA", json.readTree(profile.getContentAsByteArray()).path("jenjangSiswa").asText());
    }

    @Test
    void aLegacyStudentCannotChooseTheirLevelAtLogin() throws Exception {
        String email = "legacy@example.test";
        jdbc.update("INSERT INTO pengguna(nama,email,password_hash,role) VALUES ('Siswa Lama',?,?,'SISWA')",
                email, new BCryptPasswordEncoder(4).encode(PASSWORD));
        var response = loginResponse(email, "SMA");
        assertEquals(409, response.getStatus());
        JsonNode body = json.readTree(response.getContentAsByteArray());
        assertEquals("STUDENT_LEVEL_REQUIRED", body.path("code").asText());
        assertFalse(body.has("accessToken"));
    }

    @Test
    void mentorRegistrationConsumesCodeOnceAndJwtGrantsMentorAuthority() throws Exception {
        invite("single-use", "AKTIF", Instant.now().plusSeconds(3600));
        assertEquals(201, register("mentor@example.test", "MENTOR", "single-use"));
        assertEquals(400, register("other@example.test", "MENTOR", "single-use"));
        assertEquals("DIGUNAKAN", jdbc.queryForObject("SELECT status FROM " + SCHEMA + ".kode_undangan WHERE kode='single-use'", String.class));
        String token = login("mentor@example.test");
        assertEquals("MENTOR", SignedJWT.parse(token).getJWTClaimsSet().getStringClaim("role"));
        assertEquals(200, http.perform(get("/__test/mentor").header("Authorization", "Bearer " + token)).andReturn().getResponse().getStatus());
    }

    @Test
    void duplicateEmailDoesNotConsumeAnInvitation() throws Exception {
        assertEquals(201, register("same@example.test", "SISWA", null));
        invite("retry", "AKTIF", Instant.now().plusSeconds(3600));
        assertEquals(409, register("SAME@example.test", "MENTOR", "retry"));
        assertEquals("AKTIF", jdbc.queryForObject("SELECT status FROM " + SCHEMA + ".kode_undangan WHERE kode='retry'", String.class));
    }

    @Test
    void concurrentRegistrationsCannotShareAnInvitation() throws Exception {
        invite("racing", "AKTIF", Instant.now().plusSeconds(3600));
        var barrier = new CyclicBarrier(2);
        try (var workers = Executors.newFixedThreadPool(2)) {
            Callable<Integer> first = () -> { barrier.await(10, TimeUnit.SECONDS); return register("first@example.test", "MENTOR", "racing"); };
            Callable<Integer> second = () -> { barrier.await(10, TimeUnit.SECONDS); return register("second@example.test", "MENTOR", "racing"); };
            var a = workers.submit(first);
            var b = workers.submit(second);
            var statuses = java.util.List.of(a.get(20, TimeUnit.SECONDS), b.get(20, TimeUnit.SECONDS));
            assertEquals(1, statuses.stream().filter(s -> s == 201).count());
            assertEquals(1, statuses.stream().filter(s -> s == 400).count());
            assertEquals(2, count("pengguna")); // seeded inviter plus exactly one registered Mentor
        }
    }

    @Test
    void wrongPasswordUnknownEmailAndMissingTokenReturn401() throws Exception {
        assertEquals(201, register("student@example.test", "SISWA", null));
        assertEquals(401, postJson("/api/auth/login", Map.of("email", "student@example.test", "password", "wrong-password", "portal", "SMP")));
        assertEquals(401, postJson("/api/auth/login", Map.of("email", "unknown@example.test", "password", PASSWORD, "portal", "SMP")));
        assertEquals(401, http.perform(get("/api/auth/me")).andReturn().getResponse().getStatus());
    }

    @Test
    void studentRegistrationAndLoginRequireLevelAndPortal() throws Exception {
        String email = "required-level@example.test";
        assertEquals(400, postJson("/api/auth/register", Map.of("nama", "Siswa", "email", email,
                "password", PASSWORD, "role", "SISWA")));
        assertEquals(201, register(email, "SISWA", null));
        assertEquals(400, postJson("/api/auth/login", Map.of("email", email, "password", PASSWORD)));
    }

    @Test
    void forgedExpiredAndInvalidRoleTokensAreRejected() throws Exception {
        assertEquals(401, http.perform(get("/api/auth/me").header("Authorization", "Bearer invalid.token.value")).andReturn().getResponse().getStatus());
        var original = SignedJWT.parse(signedToken("SISWA", Instant.now().plusSeconds(300)));
        var forged = new SignedJWT(original.getHeader(), original.getJWTClaimsSet());
        byte[] wrongKey = SECRET.clone();
        wrongKey[0] ^= 1;
        forged.sign(new MACSigner(wrongKey));
        assertEquals(401, http.perform(get("/api/auth/me").header("Authorization", "Bearer " + forged.serialize())).andReturn().getResponse().getStatus());
        assertEquals(401, http.perform(get("/api/auth/me").header("Authorization", "Bearer " + signedToken("SISWA", Instant.now().minusSeconds(120)))).andReturn().getResponse().getStatus());
        assertEquals(401, http.perform(get("/api/auth/me").header("Authorization", "Bearer " + signedToken("ADMIN", Instant.now().plusSeconds(300)))).andReturn().getResponse().getStatus());
        assertEquals(401, http.perform(get("/api/auth/me").header("Authorization", "Bearer " + signedToken(null, Instant.now().plusSeconds(300)))).andReturn().getResponse().getStatus());
    }

    @Test
    void invalidRoleMassAssignmentAndOversizedBcryptPasswordReturn400() throws Exception {
        assertEquals(400, register("a@example.test", "ADMIN", null));
        assertEquals(400, postJson("/api/auth/register", Map.of("nama", "A", "email", "b@example.test", "password", PASSWORD, "role", "SISWA", "passwordHash", "injected")));
        assertEquals(400, postJson("/api/auth/register", Map.of("nama", "A", "email", "c@example.test", "password", "é".repeat(40), "role", "SISWA", "jenjangSiswa", "SMP")));
        assertEquals(0, count("pengguna"));
    }

    @Test
    void healthChecksDatabaseWithoutRevealingDetails() throws Exception {
        var response = http.perform(get("/actuator/health")).andReturn().getResponse();
        assertEquals(200, response.getStatus());
        assertEquals("UP", json.readTree(response.getContentAsString()).path("status").asText());
        assertFalse(response.getContentAsString().contains("jdbc:"));
    }

    @Test
    void siswaJwtGets403BeforeUnannotatedMentorControllerRuns() throws Exception {
        assertEquals(201, register("student-guard@example.test", "SISWA", null));
        String token = login("student-guard@example.test");
        for (String path : mentorPaths()) {
            for (var request : java.util.List.of(get(path), post(path))) {
                var response = http.perform(request.header("Authorization", "Bearer " + token))
                        .andReturn().getResponse();
                assertEquals(403, response.getStatus(), "SISWA must be denied before controller execution");
                assertEquals("FORBIDDEN", json.readTree(response.getContentAsString()).path("code").asText());
                assertNotNull(response.getHeader("X-Request-ID"));
            }
        }
        assertEquals(0, MentorFilterProbe.calls.get(), "Denied requests must not execute business handlers");
    }

    @Test
    void mentorJwtCanReachUnannotatedMentorController() throws Exception {
        assertEquals(201, register("mentor-guard@example.test", "MENTOR", null));
        String token = login("mentor-guard@example.test");
        for (String path : mentorPaths()) {
            for (var request : java.util.List.of(get(path), post(path))) {
                assertEquals(200, http.perform(request.header("Authorization", "Bearer " + token))
                        .andReturn().getResponse().getStatus());
            }
        }
        assertEquals(6, MentorFilterProbe.calls.get());
    }

    @Test
    void missingOrExpiredJwtGets401BeforeMentorControllerRuns() throws Exception {
        for (String path : mentorPaths()) {
            assertEquals(401, http.perform(get(path)).andReturn().getResponse().getStatus());
            assertEquals(401, http.perform(post(path)).andReturn().getResponse().getStatus());
        }
        String expired = signedToken("MENTOR", Instant.now().minusSeconds(120));
        assertEquals(401, http.perform(get("/api/mentor").header("Authorization", "Bearer " + expired))
                .andReturn().getResponse().getStatus());
        assertEquals(0, MentorFilterProbe.calls.get());
    }

    private static java.util.List<String> mentorPaths() {
        return java.util.List.of("/api/mentor", "/api/mentor/review-guard-probe", "/api/mentor/review-guard-probe/nested");
    }

    @Test
    void successRejectionAndMalformedRequestsHaveCorrelatedCompletionLogs(CapturedOutput output) throws Exception {
        String previousMdc = org.slf4j.MDC.get("request_id");
        var success = http.perform(get("/actuator/health").header("X-Request-ID", "invalid request id"))
                .andReturn().getResponse();
        assertEquals(200, success.getStatus());
        String generated = success.getHeader("X-Request-ID");
        assertNotNull(generated);
        assertDoesNotThrow(() -> UUID.fromString(generated));
        var rejected = http.perform(get("/api/auth/me").header("X-Request-ID", "request-unauthorized"))
                .andReturn().getResponse();
        assertEquals(401, rejected.getStatus());
        var malformed = http.perform(post("/api/auth/register").header("X-Request-ID", "request-malformed")
                .contentType("application/json").content("{\"password\":\"do-not-log-this-password\","))
                .andReturn().getResponse();
        assertEquals(400, malformed.getStatus());
        assertEquals("request-unauthorized", rejected.getHeader("X-Request-ID"));
        assertEquals("request-malformed", malformed.getHeader("X-Request-ID"));
        assertEquals(previousMdc, org.slf4j.MDC.get("request_id"));
        var expected = Map.of(generated, 200, "request-unauthorized", 401, "request-malformed", 400);
        var actual = new java.util.HashMap<String, Integer>();
        for (String line : output.getOut().lines().filter(value -> value.startsWith("{")).toList()) {
            JsonNode event = json.readTree(line);
            if ("http.request.completed".equals(event.path("event").asText())) {
                String id = event.path("request_id").asText();
                if (expected.containsKey(id)) {
                    assertTrue(event.path("duration_ms").isNumber());
                    assertTrue(event.path("duration_ms").asLong() >= 0);
                    assertFalse(event.path("path").asText().isBlank());
                    actual.put(id, event.path("status").asInt());
                }
            }
        }
        assertEquals(expected, actual);
        assertFalse(output.getAll().contains("do-not-log-this-password"));
        assertFalse(output.getAll().contains("invalid request id"));
    }

    private int register(String email, String role, String code) throws Exception {
        var body = new java.util.HashMap<String, Object>();
        body.put("nama", "Pengguna Test"); body.put("email", email); body.put("password", PASSWORD); body.put("role", role);
        if ("SISWA".equals(role)) body.put("jenjangSiswa", "SMP");
        if (code != null) body.put("kodeUndangan", code);
        return postJson("/api/auth/register", body);
    }

    @Test
    void passwordChangeRevokesAllPreviousTokensAndRejectsOldPassword() throws Exception {
        String email="change@example.test", newPassword="test-only-new-password-2026";
        assertEquals(201,register(email,"SISWA",null));
        String token=login(email), other=login(email);
        String endpoint="/api/auth/me/password";
        http.perform(put(endpoint).header("Authorization","Bearer "+token).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("currentPassword","wrong-password","newPassword",newPassword))))
                .andExpect(status().isBadRequest());
        http.perform(put(endpoint).header("Authorization","Bearer "+token).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("currentPassword",PASSWORD,"newPassword",newPassword))))
                .andExpect(status().isNoContent());
        for(String old:java.util.List.of(token,other))http.perform(get("/api/auth/me").header("Authorization","Bearer "+old)).andExpect(status().isUnauthorized());
        assertEquals(401,loginResponse(email,"SMP").getStatus());
        var newLogin=http.perform(post("/api/auth/login").contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("email",email,"password",newPassword,"portal","SMP"))))
                .andExpect(status().isOk()).andReturn().getResponse();
        String newToken=json.readTree(newLogin.getContentAsByteArray()).path("accessToken").asText();
        http.perform(get("/api/auth/me").header("Authorization","Bearer "+newToken)).andExpect(status().isOk());
    }

    @Test void refreshRotatesOnlyTheCookieAndLogoutRevokesTheAccessToken() throws Exception {
        String email="refresh@example.test";
        assertEquals(201,register(email,"SISWA",null));
        var login=loginResponse(email,"SMP");assertEquals(200,login.getStatus());
        String header=login.getHeader("Set-Cookie");assertNotNull(header);
        assertTrue(header.contains("HttpOnly") && header.contains("Secure") && header.contains("SameSite=Strict"));
        var cookie=refreshCookie(login);
        assertFalse(login.getContentAsString().contains(cookie.getValue()));
        String first=json.readTree(login.getContentAsByteArray()).path("accessToken").asText();
        http.perform(post("/api/auth/refresh").cookie(cookie)).andExpect(status().isForbidden());
        http.perform(get("/api/auth/me").cookie(cookie)).andExpect(status().isUnauthorized());
        http.perform(post("/api/auth/refresh").cookie(cookie).header("X-Requested-With","SoalKu").header("X-SoalKu-Session",UUID.randomUUID().toString())).andExpect(status().isUnauthorized());
        var rotated=http.perform(post("/api/auth/refresh").cookie(cookie).header("X-Requested-With","SoalKu").header("X-SoalKu-Session",cookie.getValue().substring(0,36)))
                .andExpect(status().isOk()).andReturn().getResponse();
        var next=refreshCookie(rotated);assertFalse(cookie.getValue().equals(next.getValue()));
        String renewed=json.readTree(rotated.getContentAsByteArray()).path("accessToken").asText();
        assertEquals(SignedJWT.parse(first).getJWTClaimsSet().getStringClaim("sid"),SignedJWT.parse(renewed).getJWTClaimsSet().getStringClaim("sid"));
        // Retry of a lost rotation response returns the same successor, not a second rotation.
        var retry=http.perform(post("/api/auth/refresh").cookie(cookie).header("X-Requested-With","SoalKu").header("X-SoalKu-Session",cookie.getValue().substring(0,36)))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertTrue(next.getValue().equals(refreshCookie(retry).getValue()));
        http.perform(get("/api/auth/me").header("Authorization","Bearer "+renewed)).andExpect(status().isOk());
        http.perform(post("/api/auth/logout").cookie(next).header("X-Requested-With","SoalKu").header("X-SoalKu-Session",next.getValue().substring(0,36))).andExpect(status().isNoContent());
        http.perform(get("/api/auth/me").header("Authorization","Bearer "+renewed)).andExpect(status().isUnauthorized());
        http.perform(post("/api/auth/refresh").cookie(next).header("X-Requested-With","SoalKu").header("X-SoalKu-Session",next.getValue().substring(0,36))).andExpect(status().isUnauthorized());
    }

    @Test void passwordChangeAlsoRevokesRefreshCredentials() throws Exception {
        String email="session-password@example.test";assertEquals(201,register(email,"SISWA",null));
        var login=loginResponse(email,"SMP");String token=json.readTree(login.getContentAsByteArray()).path("accessToken").asText();
        http.perform(put("/api/auth/me/password").header("Authorization","Bearer "+token).contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("currentPassword",PASSWORD,"newPassword","different-test-password"))))
                .andExpect(status().isNoContent());
        http.perform(post("/api/auth/refresh").header("X-Requested-With","SoalKu").header("X-SoalKu-Session",refreshCookie(login).getValue().substring(0,36)).cookie(refreshCookie(login))).andExpect(status().isUnauthorized());
    }
    @Test void emailResetConsumesOneTimeTokenAndRevokesSessions() throws Exception {
        String email="reset-recovery-fixture@school.edu";
        assertEquals(201,register(email,"SISWA",null));
        var login=loginResponse(email,"SMP");
        String old=json.readTree(login.getContentAsByteArray()).path("accessToken").asText();
        var cookie=refreshCookie(login);
        resetProperties.setApiKey("fixture-not-real");resetProperties.setFrom("reset@example.test");resetProperties.setEnabled(true);
        try{
            assertTrue(jdbc.queryForObject("SELECT relrowsecurity FROM pg_class WHERE oid='email_verification'::regclass",Boolean.class));
            assertFalse(json.readTree(http.perform(get("/api/auth/email-verification").header("Authorization","Bearer "+old)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("verified").asBoolean());
            org.mockito.Mockito.when(resetMailer.sendVerification(org.mockito.ArgumentMatchers.eq(email),org.mockito.ArgumentMatchers.anyString())).thenReturn(200);
            http.perform(post("/api/auth/email-verification/request").header("Authorization","Bearer "+old)).andExpect(status().isAccepted());
            var code=org.mockito.ArgumentCaptor.forClass(String.class);
            org.mockito.Mockito.verify(resetMailer,org.mockito.Mockito.timeout(5000)).sendVerification(org.mockito.ArgumentMatchers.eq(email),code.capture());
            byte[] verification=json.writeValueAsBytes(Map.of("token",code.getValue()));
            http.perform(post("/api/auth/email-verification/confirm").contentType("application/json").content(verification)).andExpect(status().isUnauthorized());
            http.perform(post("/api/auth/email-verification/confirm").header("Authorization","Bearer "+old).contentType("application/json").content(verification)).andExpect(status().isNoContent());
            http.perform(post("/api/auth/email-verification/confirm").header("Authorization","Bearer "+old).contentType("application/json").content(verification)).andExpect(status().isBadRequest());
            org.mockito.Mockito.when(resetMailer.send(org.mockito.ArgumentMatchers.eq(email),org.mockito.ArgumentMatchers.anyString())).thenReturn(200);
            var generic=http.perform(post("/api/auth/password-reset/request").contentType("application/json").content(json.writeValueAsBytes(Map.of("email",email)))).andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
            var unknown=http.perform(post("/api/auth/password-reset/request").contentType("application/json").content(json.writeValueAsBytes(Map.of("email","nonexistent-reset@school.edu")))).andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
            assertEquals(generic,unknown);
            var link=org.mockito.ArgumentCaptor.forClass(String.class);
            org.mockito.Mockito.verify(resetMailer,org.mockito.Mockito.timeout(5000)).send(org.mockito.ArgumentMatchers.eq(email),link.capture());
            String token=link.getValue().split("#token=",2)[1];
            String expired=PasswordResetService.newToken();
            jdbc.update("INSERT INTO reset_password(token_digest,pengguna_id,token_version,created_at,expires_at) SELECT ?,id,token_version,CURRENT_TIMESTAMP-INTERVAL '2 hours',CURRENT_TIMESTAMP-INTERVAL '1 hour' FROM pengguna WHERE email=?",PasswordResetService.digest(expired),email);
            http.perform(post("/api/auth/password-reset/confirm").contentType("application/json").content(json.writeValueAsBytes(Map.of("token",expired,"password","recovered-passphrase-456")))).andExpect(status().isBadRequest());
            String stored=jdbc.queryForObject("SELECT token_digest FROM reset_password WHERE pengguna_id=(SELECT id FROM pengguna WHERE email=?) AND expires_at>CURRENT_TIMESTAMP",String.class,email);
            assertEquals(PasswordResetService.digest(token),stored);
            byte[] body=json.writeValueAsBytes(Map.of("token",token,"password","recovered-passphrase-456"));
            http.perform(post("/api/auth/password-reset/confirm").contentType("application/json").content(body)).andExpect(status().isNoContent());
            http.perform(post("/api/auth/password-reset/confirm").contentType("application/json").content(body)).andExpect(status().isBadRequest());
            http.perform(get("/api/auth/me").header("Authorization","Bearer "+old)).andExpect(status().isUnauthorized());
            http.perform(post("/api/auth/refresh").header("X-Requested-With","SoalKu").header("X-SoalKu-Session",cookie.getValue().substring(0,36)).cookie(cookie)).andExpect(status().isUnauthorized());
            assertEquals(401,loginResponse(email,"SMP").getStatus());
            http.perform(post("/api/auth/login").contentType("application/json").content(json.writeValueAsBytes(Map.of("email",email,"password","recovered-passphrase-456","portal","SMP")))).andExpect(status().isOk());
        }finally{resetProperties.setEnabled(false);resetProperties.setApiKey("");resetProperties.setFrom("");}
    }
    @Test void disabledEmailRecoveryFailsClosed() throws Exception {
        resetProperties.setEnabled(false);
        assertFalse(json.readTree(http.perform(get("/api/auth/password-reset/status")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("enabled").asBoolean());
        http.perform(post("/api/auth/password-reset/request").contentType("application/json").content("{\"email\":\"qa@example.test\"}")).andExpect(status().isServiceUnavailable());
    }
    private static jakarta.servlet.http.Cookie refreshCookie(org.springframework.mock.web.MockHttpServletResponse response) {
        String header=response.getHeader("Set-Cookie");assertNotNull(header);String first=header.split(";",2)[0];
        assertTrue(first.startsWith("soalku_refresh="));return new jakarta.servlet.http.Cookie("soalku_refresh",first.substring("soalku_refresh=".length()));
    }

    private int postJson(String path, Object body) throws Exception {
        return http.perform(post(path).contentType("application/json").content(json.writeValueAsBytes(body))).andReturn().getResponse().getStatus();
    }

    private String login(String email) throws Exception {
        return login(email, email.startsWith("mentor") ? "GURU" : "SMP");
    }

    private org.springframework.mock.web.MockHttpServletResponse loginResponse(String email, String portal) throws Exception {
        return http.perform(post("/api/auth/login").contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("email", email, "password", PASSWORD, "portal", portal))))
                .andReturn().getResponse();
    }

    private String login(String email, String portal) throws Exception {
        var response = loginResponse(email, portal);
        assertEquals(200, response.getStatus());
        JsonNode body = json.readTree(response.getContentAsString());
        assertEquals("Bearer", body.path("tokenType").asText());
        assertTrue(body.path("expiresIn").asLong() > 0);
        return body.path("accessToken").asText();
    }

    private void invite(String code, String status, Instant expires) {
        jdbc.update("INSERT INTO " + SCHEMA + ".pengguna(nama,email,password_hash,role,guru_verifikasi) VALUES ('Seed Mentor','seed@example.test','test-only-hash','MENTOR','LEGACY') ON CONFLICT DO NOTHING");
        jdbc.update("INSERT INTO " + SCHEMA + ".kode_undangan(kode,dibuat_oleh,status,created_at,expired_at) SELECT ?,id,?,?,? FROM " + SCHEMA + ".pengguna WHERE email='seed@example.test'",
                code, status, java.sql.Timestamp.from(Instant.now().minusSeconds(86400)), java.sql.Timestamp.from(expires));
    }

    private long count(String table) { return jdbc.queryForObject("SELECT count(*) FROM " + SCHEMA + "." + table, Long.class); }

    private String signedToken(String role, Instant expiry) throws Exception {
        var claims = new JWTClaimsSet.Builder().subject("1").issuer("soalku").audience("soalku-api")
                .issueTime(Date.from(expiry.minusSeconds(300))).expirationTime(Date.from(expiry)).claim("role", role).build();
        var jwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), claims);
        jwt.sign(new MACSigner(SECRET));
        return jwt.serialize();
    }

    private static String databaseUrl() {
        String value = System.getenv("SOALKU_TEST_DATABASE_URL");
        if (value == null || !value.matches("jdbc:postgresql://(127\\.0\\.0\\.1|localhost):[0-9]+/[a-z0-9_]+_test"))
            throw new IllegalStateException("Set SOALKU_TEST_DATABASE_URL to a local *_test database");
        return value;
    }
    private static String databaseUser() { return System.getenv().getOrDefault("SOALKU_TEST_DATABASE_USERNAME", "soalku_test"); }
    private static String databasePassword() { return System.getenv().getOrDefault("SOALKU_TEST_DATABASE_PASSWORD", ""); }

    @AfterAll
    static void removeTestSchema() throws Exception {
        try (var connection = DriverManager.getConnection(databaseUrl(), databaseUser(), databasePassword());
             var statement = connection.createStatement()) {
            statement.execute("DROP SCHEMA IF EXISTS " + SCHEMA + " CASCADE");
        }
    }

    @RestController
    static class MentorProbe {
        @GetMapping("/__test/mentor")
        @PreAuthorize("hasRole('MENTOR')")
        String mentorOnly() { return "mentor-authorized"; }
    }

    // Intentionally no @PreAuthorize: these fixtures test the request filter itself.
    @RestController
    static class MentorFilterProbe {
        private static final java.util.concurrent.atomic.AtomicInteger calls = new java.util.concurrent.atomic.AtomicInteger();

        @GetMapping({"/api/mentor", "/api/mentor/review-guard-probe", "/api/mentor/review-guard-probe/nested"})
        String getMentorResource() { calls.incrementAndGet(); return "mentor-filter-authorized"; }

        @PostMapping({"/api/mentor", "/api/mentor/review-guard-probe", "/api/mentor/review-guard-probe/nested"})
        String changeMentorResource() { calls.incrementAndGet(); return "mentor-filter-authorized"; }
    }
}
