package id.soalku.bimbingan;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import static id.soalku.bimbingan.TimedCbtDtos.*;
import static org.junit.jupiter.api.Assertions.*;

class TimedCbtControllerTest {
    private final UUID id = UUID.randomUUID();
    private final Instant now = Instant.parse("2026-12-27T00:00:00Z");
    private final Jwt student = Jwt.withTokenValue("fixture").header("alg", "HS256").subject("42").build();
    private Session session(Instant finished) {
        return new Session(id, BimbinganDtos.Tingkat.SMA,"Matematika","Aljabar",BimbinganDtos.Mode.BERWAKTU,
                List.of(new Question(1,BimbinganDtos.Tingkat.SMA,1,"Aljabar","1+1?",
                        List.of(new Option("A","2"),new Option("B","3")),0,"Dua","MUDAH","Jawab 2","Dua","Dua",false)),
                Map.of(),now,now.plusSeconds(900),now,finished,0,false);
    }
    private TimedCbtController controller(Session session) {
        return new TimedCbtController(new TimedCbtService(null,null,null,null,null) {
            @Override public Optional<Session> active(long owner) { return Optional.of(session); }
            @Override public Session get(long owner,UUID id) { return session; }
            @Override public Session start(long owner,UUID id,Start request) { return session; }
            @Override public Session violation(long owner,UUID id,Violation request) { return session; }
            @Override public Session finish(long owner,UUID id,Finish request) { return session; }
        });
    }
    @Test void activeTimedExamDoesNotDiscloseAnswerOrHints() {
        var test = controller(session(null));
        for(var response:List.of(test.active(student),test.get(student,id),test.start(student,id,null),test.violation(student,id,new Violation(1)))) {
            var question=response.getBody().daftarSoal().getFirst();
            assertEquals(-1,question.kunciJawabanIndex());
            assertNull(question.pembahasan());
            assertNull(question.tipsAdaptif());
            assertNull(question.jembatanKeledai());
            assertNull(question.insightKelemahan());
            assertEquals("1+1?",question.pertanyaan());
            assertEquals(2,question.opsi().size());
        }
    }
    @Test void completedExamDisclosesCanonicalAnswerForReview() {
        var question=controller(session(now)).finish(student,id,new Finish(false,0)).getBody().daftarSoal().getFirst();
        assertEquals(0,question.kunciJawabanIndex()); assertEquals("Dua",question.pembahasan());
    }
}
