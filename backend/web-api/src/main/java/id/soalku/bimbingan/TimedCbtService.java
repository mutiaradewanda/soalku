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
            SELECT s.*, (SELECT e.dirilis_at IS NOT NULL FROM ujian_privat e WHERE e.id=s.ujian_privat_id) AS exam_released FROM sesi_cbt_berwaktu s WHERE s.siswa_id=?
            AND EXISTS (SELECT 1 FROM pengguna p WHERE p.id=s.siswa_id AND p.role='SISWA')
            """;
    private static final String BY_ID = OWNED_SESSIONS + " AND s.id=?";

    private final JdbcTemplate jdbc;
    private final PenggunaRepository users;
    private final BimbinganService mentoring;
    private final ObjectMapper json;
    private final Clock clock;
    private final CbtQuestionSource questionSource;

    TimedCbtService(JdbcTemplate jdbc, PenggunaRepository users, BimbinganService mentoring,
                    ObjectMapper json, Clock clock) {
        this.jdbc = jdbc;
        this.users = users;
        this.mentoring = mentoring;
        this.json = json;
        this.clock = clock;
        this.questionSource = new CbtQuestionSource(jdbc,json);
    }

    @Transactional(timeout = 5)
    public Session start(long student, UUID id, Start request) {
        var account = users.lockForSessionStart(student).filter(user -> user.getRole() == Role.SISWA).orElseThrow(() -> new Failure(HttpStatus.FORBIDDEN, "FORBIDDEN", "Akun siswa aktif diperlukan."));
        if (account.getJenjangSiswa() == null || !account.getJenjangSiswa().name().equals(request.tingkat().name())) throw invalid("Jenjang sesi tidak sesuai akun siswa.");
        var mode = request.mode() == null ? BimbinganDtos.Mode.BERWAKTU : request.mode();
        var previous = jdbc.query(BY_ID + " FOR UPDATE", this::read, student, id).stream().findFirst();
        if(previous.isPresent()) {
            if(expired(previous.get())) complete(student,previous.get(),new Finish(false,0));
            return find(student,id,false);
        }
        var existing=active(student);
        if(existing.isPresent()) return existing.get();

        var ids = new HashSet<Long>();
        for (Question question : request.daftarSoal()) {
            if (!ids.add(question.id()) || question.tingkat() != request.tingkat()
                    || question.kunciJawabanIndex() >= question.opsi().size()) {
                throw invalid("Daftar soal CBT tidak valid.");
            }
        }
        if (request.tingkat() == BimbinganDtos.Tingkat.SEMUA) throw invalid("Pilih jenjang siswa.");
        var resolved = questionSource.resolve(student, request);
        Instant now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        jdbc.update("""
                INSERT INTO sesi_cbt_berwaktu(siswa_id,id,tingkat,mapel,subjek,daftar_soal,created_at,berakhir_at,mode,sumber_tepercaya)
                VALUES (?,?,?,?,?,CAST(? AS jsonb),?,?,?,?)
                """, student, id, request.tingkat().name(), request.mapel().strip(), request.subjek().strip(),
                encode(resolved.questions()), Timestamp.from(now), mode == BimbinganDtos.Mode.BERWAKTU ? Timestamp.from(now.plus(DURATION)) : null, mode.name(), resolved.trusted());
        log.atInfo().addKeyValue("event", "cbt.started").addKeyValue("session_id", id)
                .addKeyValue("student_id", student).log("Timed CBT session started");
        return find(student,id,false);
    }

    private record PrivateSource(String tingkat,String mapel,String judul,String questions,Instant start,Instant close,int minutes) {}

    @Transactional(timeout=10)
    public Session startPrivate(long student,UUID exam) {
        var account=users.lockForSessionStart(student).filter(u->u.getRole()==Role.SISWA).orElseThrow(PrivateExamService::missing);
        // One attempt per pupil/exam, including completed attempts. Retries resume the same attempt.
        var old=jdbc.query(OWNED_SESSIONS+" AND s.ujian_privat_id=? FOR UPDATE",this::read,student,exam).stream().findFirst();
        if(old.isPresent()) {var session=old.get();if(expired(session)){complete(student,session,new Finish(false,0));return find(student,session.id(),false);}return session;}
        if(active(student).isPresent())throw new Failure(HttpStatus.CONFLICT,"CBT_ACTIVE","Selesaikan sesi latihan aktif sebelum membuka ujian privat.");
        var source=jdbc.query("SELECT e.tingkat,e.mapel,e.judul,e.daftar_soal::text,e.mulai_at,e.tutup_at,e.durasi_menit FROM ujian_privat e WHERE e.id=? AND e.dirilis_at IS NULL AND "+PrivateExamService.ELIGIBLE,
              (r,n)->new PrivateSource(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getTimestamp(5).toInstant(),r.getTimestamp(6).toInstant(),r.getInt(7)),exam,student).stream().findFirst().orElseThrow(PrivateExamService::missing);
        Instant now=clock.instant().truncatedTo(ChronoUnit.MICROS);
        if(account.getJenjangSiswa()==null||!account.getJenjangSiswa().name().equals(source.tingkat())||now.isBefore(source.start())||!now.isBefore(source.close()))throw PrivateExamService.invalid("Ujian belum dibuka, sudah ditutup, atau jenjang tidak sesuai.");
        Instant deadline=now.plus(Duration.ofMinutes(source.minutes()));if(deadline.isAfter(source.close()))deadline=source.close();
        UUID id=UUID.randomUUID();
        jdbc.update("""
            INSERT INTO sesi_cbt_berwaktu(siswa_id,id,tingkat,mapel,subjek,daftar_soal,created_at,berakhir_at,mode,sumber_tepercaya,ujian_privat_id)
            VALUES (?,?,?,?,?,CAST(? AS jsonb),?,?,'BERWAKTU',TRUE,?)
            """,student,id,source.tingkat(),source.mapel(),source.judul(),source.questions(),Timestamp.from(now),Timestamp.from(deadline),exam);
        log.atInfo().addKeyValue("event","exam.started").addKeyValue("exam_id",exam).addKeyValue("student_id",student).log("Private exam attempt started");
        return find(student,id,false);
    }

    @Transactional(timeout = 5)
    public Optional<Session> active(long student) {
        // Same account -> session lock order as start; serializes expiry and new sessions.
        users.lockForSessionStart(student);
        var current=jdbc.query(OWNED_SESSIONS + " AND s.selesai_at IS NULL FOR UPDATE",this::read,student).stream().findFirst();
        if(current.isPresent() && expired(current.get())) {
            complete(student,current.get(),new Finish(false,0));
            return Optional.empty();
        }
        return current;
    }

    @Transactional(timeout = 5)
    public Optional<Session> latest(long student) {
        active(student);
        return jdbc.query(OWNED_SESSIONS + " AND s.selesai_at IS NOT NULL ORDER BY s.selesai_at DESC,s.id DESC LIMIT 1",this::read,student).stream().findFirst();
    }

    @Transactional(timeout = 5)
    public Session get(long student, UUID id) {
        users.lockForSessionStart(student);
        Session session=find(student,id,true);
        if(expired(session)) {complete(student,session,new Finish(false,0));return find(student,id,false);}
        return session;
    }

    private boolean expired(Session session) {
        return session.selesaiAt()==null && session.berakhirAt()!=null && !clock.instant().isBefore(session.berakhirAt());
    }

    List<Long> expiredOwners() {
        return jdbc.query("""
                SELECT siswa_id FROM sesi_cbt_berwaktu WHERE selesai_at IS NULL AND berakhir_at<=?
                ORDER BY berakhir_at LIMIT 25
                """,(r,n)->r.getLong(1),Timestamp.from(clock.instant()));
    }

    @Transactional(timeout = 5)
    public void draft(long student, UUID id, long questionId, Draft change) {
        Session session = find(student, id, true);
        if (session.selesaiAt() != null) {
            throw new Failure(HttpStatus.CONFLICT, "CBT_FINISHED", "Sesi CBT sudah dikumpulkan.");
        }
        if (session.berakhirAt()!=null && !clock.instant().isBefore(session.berakhirAt())) {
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

    // Cumulative strikes are monotonic: retries and late requests cannot erase a recorded strike.
    @Transactional(timeout = 5)
    public Session violation(long student, UUID id, Violation request) {
        users.lockForSessionStart(student);
        Session session = find(student, id, true);
        if (session.mode()!=BimbinganDtos.Mode.BERWAKTU) throw invalid("Pelanggaran hanya berlaku pada CBT berwaktu.");
        if (session.selesaiAt()!=null) return session;
        if (expired(session)) {
            complete(student,session,new Finish(false,0));
        } else if (request.totalPelanggaran()>=3) {
            complete(student,session,new Finish(true,request.totalPelanggaran()));
        } else if (request.totalPelanggaran()>session.totalPelanggaran()) {
            jdbc.update("UPDATE sesi_cbt_berwaktu SET total_pelanggaran=? WHERE siswa_id=? AND id=?",
                    request.totalPelanggaran(),student,id);
        }
        return find(student,id,false);
    }

    @Transactional(timeout = 5)
    public Session finish(long student, UUID id, Finish request) {
        users.lockForSessionStart(student);
        Session session = find(student, id, true);
        if (session.selesaiAt() != null) return session;
        complete(student,session,request);
        return find(student,id,false);
    }

    private void complete(long student,Session session,Finish request) {
        UUID id=session.id();
        Instant now=clock.instant();
        boolean expired=expired(session);
        Instant finishedAt=expired?session.berakhirAt():now;
        int correct = 0;
        for (Question question : session.daftarSoal()) {
            Answer answer = session.jawaban().get(question.id());
            if (answer != null && question.kunciJawabanIndex().equals(answer.selectedOpsiIndex())) correct++;
        }
        String topic = session.daftarSoal().stream().map(q->q.topik().strip().toLowerCase(java.util.Locale.ROOT)).distinct().count()>1
                ? "Beberapa topik" : session.daftarSoal().getFirst().topik().strip();
        int topicLength = topic.codePointCount(0, topic.length());
        if (topicLength > 255) topic = topic.substring(0, topic.offsetByCodePoints(0, 255));
        mentoring.hasilServer(student, id.toString(), new BimbinganDtos.SimpanHasil(session.tingkat(),
                session.mode(), session.mapel(), topic, session.daftarSoal().size(), correct),finishedAt);
        int strikes=session.mode()==BimbinganDtos.Mode.BERWAKTU
                ? Math.max(session.totalPelanggaran(),expired?0:request.totalPelanggaran()) : 0;
        jdbc.update("""
                UPDATE sesi_cbt_berwaktu SET selesai_at=?, total_pelanggaran=?, auto_submit_pelanggaran=?
                WHERE siswa_id=? AND id=?
                """, Timestamp.from(finishedAt), strikes,
                session.mode()==BimbinganDtos.Mode.BERWAKTU && !expired && strikes>=3, student, id);
        log.atInfo().addKeyValue("event", "cbt.finished").addKeyValue("session_id", id)
                .addKeyValue("student_id", student).log("Timed CBT session finished");
    }

    public List<Weakness> weaknesses(long student) {
        return jdbc.query("""
            WITH attempts AS (
                SELECT q.value AS soal,s.mapel,s.tingkat,s.selesai_at,s.id,
                       COALESCE((s.jawaban -> (q.value->>'id') ->> 'selectedOpsiIndex')::integer = (q.value->>'kunciJawabanIndex')::integer,FALSE) AS benar,
                       lower(btrim(q.value->>'pertanyaan')) AS prompt
                FROM sesi_cbt_berwaktu s CROSS JOIN LATERAL jsonb_array_elements(s.daftar_soal) q
                WHERE s.siswa_id=? AND s.selesai_at IS NOT NULL AND (s.ujian_privat_id IS NULL OR EXISTS (
                    SELECT 1 FROM ujian_privat e WHERE e.id=s.ujian_privat_id
                    AND e.dirilis_at IS NOT NULL AND e.dirilis_at >= e.tutup_at
                ))
            ), ranked AS (
                SELECT *,row_number() OVER(PARTITION BY tingkat,lower(mapel),prompt ORDER BY selesai_at DESC,id DESC) AS rn,
                    count(*) FILTER(WHERE NOT benar) OVER(PARTITION BY tingkat,lower(mapel),prompt) AS salah
                FROM attempts
            ) SELECT soal,mapel,salah,selesai_at FROM ranked WHERE rn=1 AND NOT benar ORDER BY selesai_at DESC LIMIT 500
            """,(r,n)->{try{return new Weakness(json.readValue(r.getString("soal"),Question.class),r.getString("mapel"),r.getInt("salah"),r.getTimestamp("selesai_at").toInstant());}catch(JsonProcessingException e){throw new SQLException("Invalid stored remedial question",e);}},student);
    }

    private Session find(long student, UUID id, boolean lock) {
        return jdbc.query(lock ? BY_ID + " FOR UPDATE" : BY_ID, this::read, student, id)
                .stream().findFirst().orElseThrow(() -> new Failure(
                        HttpStatus.NOT_FOUND, "CBT_NOT_FOUND", "Sesi CBT tidak ditemukan."));
    }

    private Session read(ResultSet row, int ignored) throws SQLException {
        try {
            Timestamp finished = row.getTimestamp("selesai_at");
            Timestamp deadline = row.getTimestamp("berakhir_at");
            return new Session(row.getObject("id", UUID.class), BimbinganDtos.Tingkat.valueOf(row.getString("tingkat")),
                    row.getString("mapel"), row.getString("subjek"), BimbinganDtos.Mode.valueOf(row.getString("mode")), json.readValue(row.getString("daftar_soal"), QUESTIONS),
                    json.readValue(row.getString("jawaban"), ANSWERS), row.getTimestamp("created_at").toInstant(),
                    deadline == null ? null : deadline.toInstant(), clock.instant(),
                    finished == null ? null : finished.toInstant(), row.getInt("total_pelanggaran"),
                    row.getBoolean("auto_submit_pelanggaran"),row.getObject("ujian_privat_id",UUID.class),row.getObject("ujian_privat_id",UUID.class)==null||row.getBoolean("exam_released"));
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
