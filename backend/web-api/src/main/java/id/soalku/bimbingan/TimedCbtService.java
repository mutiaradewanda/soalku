package id.soalku.bimbingan;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import id.soalku.core.Role;
import id.soalku.persistence.auth.PenggunaRepository;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import static id.soalku.bimbingan.TimedCbtDtos.*;

@Service
class TimedCbtService {
    private static final Logger log = LoggerFactory.getLogger(TimedCbtService.class);
    private static final Duration DURATION = Duration.ofMinutes(15);
    private static final TypeReference<List<Question>> QUESTIONS = new TypeReference<>() {};
    private static final TypeReference<Map<Long, Answer>> ANSWERS = new TypeReference<>() {};
    private static final String OWNED_SESSIONS = """
            SELECT s.* FROM sesi_cbt_berwaktu s WHERE s.siswa_id=?
            AND EXISTS (SELECT 1 FROM pengguna p WHERE p.id=s.siswa_id AND p.role='SISWA')
            """;
    private static final String BY_ID = OWNED_SESSIONS + " AND s.id=?";

    private final JdbcTemplate jdbc;
    private final PenggunaRepository users;
    private final BimbinganService mentoring;
    private final ObjectMapper json;
    private final Clock clock;

    TimedCbtService(JdbcTemplate jdbc, PenggunaRepository users, BimbinganService mentoring,
                    ObjectMapper json, Clock clock) {
        this.jdbc = jdbc;
        this.users = users;
        this.mentoring = mentoring;
        this.json = json;
        this.clock = clock;
    }

    @Transactional(timeout = 5)
    public Session start(long student, UUID id, Start request) {
        if (users.lockForSessionStart(student).filter(user -> user.getRole() == Role.SISWA).isEmpty()) {
            throw new Failure(HttpStatus.FORBIDDEN, "FORBIDDEN", "Akun siswa aktif diperlukan.");
        }
        var existing = jdbc.query(BY_ID, this::read, student, id).stream().findFirst().or(() -> active(student));
        if (existing.isPresent()) return existing.get();

        var ids = new HashSet<Long>();
        for (Question question : request.daftarSoal()) {
            if (!ids.add(question.id()) || question.tingkat() != request.tingkat()
                    || question.kunciJawabanIndex() >= question.opsi().size()) {
                throw invalid("Daftar soal CBT tidak valid.");
            }
        }
        if (request.tingkat() == BimbinganDtos.Tingkat.SEMUA) throw invalid("Pilih jenjang siswa.");
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        jdbc.update("""
                INSERT INTO sesi_cbt_berwaktu(siswa_id,id,tingkat,mapel,subjek,daftar_soal,created_at,berakhir_at)
                VALUES (?,?,?,?,?,CAST(? AS jsonb),?,?)
                """, student, id, request.tingkat().name(), request.mapel().strip(), request.subjek().strip(),
                encode(request.daftarSoal()), Timestamp.from(now), Timestamp.from(now.plus(DURATION)));
        log.atInfo().addKeyValue("event", "cbt.started").addKeyValue("session_id", id)
                .addKeyValue("student_id", student).log("Timed CBT session started");
        return get(student, id);
    }

    public Optional<Session> active(long student) {
        return jdbc.query(OWNED_SESSIONS + " AND s.selesai_at IS NULL",
                this::read, student).stream().findFirst();
    }

    public Session get(long student, UUID id) {
        return find(student, id, false);
    }

    @Transactional(timeout = 5)
    public void draft(long student, UUID id, long questionId, Draft change) {
        Session session = find(student, id, true);
        if (session.selesaiAt() != null) {
            throw new Failure(HttpStatus.CONFLICT, "CBT_FINISHED", "Sesi CBT sudah dikumpulkan.");
        }
        if (!clock.instant().isBefore(session.berakhirAt())) {
            throw new Failure(HttpStatus.CONFLICT, "CBT_EXPIRED", "Waktu pengerjaan CBT telah berakhir.");
        }

        Question question = session.daftarSoal().stream().filter(item -> item.id() == questionId)
                .findFirst().orElseThrow(() -> invalid("Soal tidak ada di sesi ini."));
        Answer previous = session.jawaban().getOrDefault(questionId, new Answer(null, false));
        Integer choice = change.selectedOpsiIndex() == null ? previous.selectedOpsiIndex() : change.selectedOpsiIndex();
        if (choice != null && choice >= question.opsi().size()) throw invalid("Opsi jawaban tidak valid.");
        boolean unsure = change.isRaguRagu() == null ? previous.isRaguRagu() : change.isRaguRagu();
        jdbc.update("""
                UPDATE sesi_cbt_berwaktu
                SET jawaban = jsonb_set(jawaban, ARRAY[?]::text[], CAST(? AS jsonb))
                WHERE siswa_id=? AND id=?
                """, Long.toString(questionId), encode(new Answer(choice, unsure)), student, id);
        log.atDebug().addKeyValue("event", "cbt.draft_saved").addKeyValue("session_id", id)
                .addKeyValue("student_id", student).log("Timed CBT draft saved");
    }

    @Transactional(timeout = 5)
    public Session finish(long student, UUID id, Finish request) {
        Session session = find(student, id, true);
        if (session.selesaiAt() != null) return session;

        int correct = 0;
        for (Question question : session.daftarSoal()) {
            Answer answer = session.jawaban().get(question.id());
            if (answer != null && question.kunciJawabanIndex().equals(answer.selectedOpsiIndex())) correct++;
        }
        String topic = session.daftarSoal().getFirst().topik().strip();
        int topicLength = topic.codePointCount(0, topic.length());
        if (topicLength > 255) topic = topic.substring(0, topic.offsetByCodePoints(0, 255));
        mentoring.hasil(student, id.toString(), new BimbinganDtos.SimpanHasil(session.tingkat(),
                BimbinganDtos.Mode.BERWAKTU, session.mapel(), topic, session.daftarSoal().size(), correct));
        jdbc.update("""
                UPDATE sesi_cbt_berwaktu SET selesai_at=?, total_pelanggaran=?, auto_submit_pelanggaran=?
                WHERE siswa_id=? AND id=?
                """, Timestamp.from(clock.instant()), request.totalPelanggaran(),
                request.isAutoSubmitPelanggaran(), student, id);
        log.atInfo().addKeyValue("event", "cbt.finished").addKeyValue("session_id", id)
                .addKeyValue("student_id", student).log("Timed CBT session finished");
        return get(student, id);
    }

    private Session find(long student, UUID id, boolean lock) {
        return jdbc.query(lock ? BY_ID + " FOR UPDATE" : BY_ID, this::read, student, id)
                .stream().findFirst().orElseThrow(() -> new Failure(
                        HttpStatus.NOT_FOUND, "CBT_NOT_FOUND", "Sesi CBT tidak ditemukan."));
    }

    private Session read(ResultSet row, int ignored) throws SQLException {
        try {
            Timestamp finished = row.getTimestamp("selesai_at");
            return new Session(row.getObject("id", UUID.class), BimbinganDtos.Tingkat.valueOf(row.getString("tingkat")),
                    row.getString("mapel"), row.getString("subjek"), json.readValue(row.getString("daftar_soal"), QUESTIONS),
                    json.readValue(row.getString("jawaban"), ANSWERS), row.getTimestamp("created_at").toInstant(),
                    row.getTimestamp("berakhir_at").toInstant(), clock.instant(),
                    finished == null ? null : finished.toInstant(), row.getInt("total_pelanggaran"),
                    row.getBoolean("auto_submit_pelanggaran"));
        } catch (JsonProcessingException error) {
            throw new SQLException("Unable to read stored CBT session.", error);
        }
    }

    private String encode(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("Unable to encode CBT session data.", error);
        }
    }

    private static Failure invalid(String message) {
        return new Failure(HttpStatus.BAD_REQUEST, "CBT_INVALID", message);
    }

    static final class Failure extends RuntimeException {
        final HttpStatus status;
        final String code;

        Failure(HttpStatus status, String code, String message) {
            super(message);
            this.status = status;
            this.code = code;
        }
    }
}
