package id.soalku.ai.agent;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static id.soalku.ai.agent.AgentDtos.*;

/**
 * Provides isolated, owner-scoped access to teacher-owned agent drafts.
 * Only APPROVED current drafts verified by content hash may be scheduled into private exams.
 */
@Service
public class AgentDraftService {
    public record ApprovedDraftSummary(UUID draftId, int version, UUID runId, String level, String subject,
                                       String topic, int questionCount, Instant reviewedAt) {}
    public record ApprovedDraftSnapshot(UUID draftId, int version, UUID runId, String level, String subject,
                                        String topic, String contentHash, List<Question> questions) {}

    private static final TypeReference<List<Question>> QUESTIONS = new TypeReference<>() {};
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public AgentDraftService(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    private static final String APPROVED_ROWS = """
        SELECT d.id, d.version, d.run_id, r.target_json::text AS target_json,
               jsonb_array_length(d.content) AS question_count, d.reviewed_at
        FROM agent_draft d
        JOIN agent_run r ON r.id = d.run_id AND r.guru_id = d.guru_id
        WHERE d.guru_id = ? AND d.status = 'APPROVED'
          AND r.state = 'APPROVED' AND r.current_version = d.version
        """;

    private ApprovedDraftSummary summary(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
        Target target = decode(rs.getString("target_json"), new TypeReference<Target>() {});
        OffsetDateTime reviewed = rs.getObject("reviewed_at", OffsetDateTime.class);
        return new ApprovedDraftSummary(rs.getObject("id", UUID.class), rs.getInt("version"),
            rs.getObject("run_id", UUID.class), target.level(), target.subject(), target.topic(),
            rs.getInt("question_count"), reviewed == null ? null : reviewed.toInstant());
    }

    public List<ApprovedDraftSummary> listApproved(long guruId, int page) {
        if (page < 0 || page > 1000) throw AgentRunException.bad("INVALID_PAGE", "Halaman tidak valid.");
        return jdbc.query(APPROVED_ROWS + " ORDER BY d.reviewed_at DESC, d.id LIMIT 50 OFFSET ?", this::summary, guruId, page * 50L);
    }

    public ApprovedDraftSummary getApproved(long guruId, UUID draftId, int version) {
        if (version < 1 || version > 100) throw AgentRunException.bad("INVALID_DRAFT", "Versi draf tidak valid.");
        return jdbc.query(APPROVED_ROWS + " AND d.id = ? AND d.version = ?", this::summary,
            guruId, draftId, version).stream().findFirst().orElseThrow(AgentRunException::missing);
    }

    @org.springframework.transaction.annotation.Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public ApprovedDraftSnapshot loadApprovedSnapshot(long guruId, UUID draftId, int version) {
        if (draftId == null || version < 1) {
            throw AgentRunException.bad("INVALID_DRAFT", "ID draf dan versi agen wajib diisi.");
        }
        // Schedule and review serialize on the same run row. Take the lock before
        // reading the current draft (a new statement sees any committed review).
        if (jdbc.query("""
            SELECT r.id FROM agent_run r
            JOIN agent_draft d ON d.run_id = r.id AND d.guru_id = r.guru_id
            WHERE d.id = ? AND d.version = ? AND d.guru_id = ?
            FOR UPDATE OF r
            """, (rs, n) -> rs.getObject(1, UUID.class), draftId, version, guruId).isEmpty()) {
            throw AgentRunException.missing();
        }
        record Row(UUID runId, String runState, Integer currentVersion, String draftStatus,
                   String contentHash, String targetJson, String contentJson) {}
        Row row = jdbc.query("""
            SELECT d.run_id, r.state AS run_state, r.current_version, d.status AS draft_status,
                   d.content_hash, r.target_json::text AS target_json, d.content::text AS content_json
            FROM agent_draft d
            JOIN agent_run r ON r.id = d.run_id AND r.guru_id = d.guru_id
            WHERE d.id = ? AND d.version = ? AND d.guru_id = ?
            """, (rs, rowNum) -> new Row(
                rs.getObject("run_id", UUID.class),
                rs.getString("run_state"),
                rs.getObject("current_version", Integer.class),
                rs.getString("draft_status"),
                rs.getString("content_hash"),
                rs.getString("target_json"),
                rs.getString("content_json")
            ), draftId, version, guruId).stream().findFirst().orElseThrow(AgentRunException::missing);

        if (!"APPROVED".equals(row.draftStatus()) || !"APPROVED".equals(row.runState())
                || row.currentVersion() == null || !row.currentVersion().equals(version)) {
            throw AgentRunException.conflict("DRAFT_NOT_APPROVED", "Hanya draf agen berstatus APPROVED yang dapat dijadwalkan.");
        }
        List<Question> questions = decode(row.contentJson(), QUESTIONS);
        String computedHash = AgentRunRepository.hash(encode(questions).getBytes(StandardCharsets.UTF_8));
        if (!computedHash.equals(row.contentHash())) {
            throw AgentRunException.conflict("DRAFT_INVALID", "Integritas hash draf agen tidak valid.");
        }
        Target target = decode(row.targetJson(), new TypeReference<Target>() {});
        return new ApprovedDraftSnapshot(draftId, version, row.runId(), target.level(), target.subject(), target.topic(), computedHash, questions);
    }

    private String encode(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
            throw new AgentFailure("SERIALIZATION_FAILED", false);
        }
    }

    private <T> T decode(String value, TypeReference<T> type) {
        try {
            return json.readValue(value, type);
        } catch (com.fasterxml.jackson.core.JsonProcessingException ex) {
            throw new AgentFailure("STORED_DATA_INVALID", false);
        }
    }
}
