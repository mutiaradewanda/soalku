package id.soalku.bimbingan;

import id.soalku.auth.ApiErrors.ErrorBody;
import jakarta.validation.Valid;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import static id.soalku.bimbingan.TimedCbtDtos.*;

@RestController
@RequestMapping({"/api/latihan/cbt-berwaktu", "/api/latihan/cbt"})
@PreAuthorize("hasRole('SISWA')")
class TimedCbtController {
    private static final Logger log = LoggerFactory.getLogger(TimedCbtController.class);
    private final TimedCbtService sessions;

    TimedCbtController(TimedCbtService sessions) {
        this.sessions = sessions;
    }

    @PutMapping("/{id}")
    ResponseEntity<Session> start(@AuthenticationPrincipal Jwt student, @PathVariable UUID id,
                                  @Valid @RequestBody Start request) {
        return response(sessions.start(studentId(student), id, request));
    }

    @GetMapping("/aktif")
    ResponseEntity<Session> active(@AuthenticationPrincipal Jwt student) {
        return sessions.active(studentId(student)).map(TimedCbtController::response)
                .orElseGet(() -> ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build());
    }

    @GetMapping("/terakhir")
    ResponseEntity<Session> latest(@AuthenticationPrincipal Jwt student) {
        return sessions.latest(studentId(student)).map(TimedCbtController::response).orElseGet(() -> ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build());
    }

    @GetMapping("/kelemahan")
    java.util.List<Weakness> weaknesses(@AuthenticationPrincipal Jwt student) { return sessions.weaknesses(studentId(student)); }

    @GetMapping("/{id}")
    ResponseEntity<Session> get(@AuthenticationPrincipal Jwt student, @PathVariable UUID id) {
        return response(sessions.get(studentId(student), id));
    }

    @PutMapping("/{id}/jawaban/{question}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void draft(@AuthenticationPrincipal Jwt student, @PathVariable UUID id, @PathVariable long question,
               @Valid @RequestBody Draft request) {
        sessions.draft(studentId(student), id, question, request);
    }

    @PutMapping("/{id}/pelanggaran")
    ResponseEntity<Session> violation(@AuthenticationPrincipal Jwt student, @PathVariable UUID id,
                                      @Valid @RequestBody Violation request) {
        return response(sessions.violation(studentId(student), id, request));
    }

    @PutMapping("/{id}/selesai")
    ResponseEntity<Session> finish(@AuthenticationPrincipal Jwt student, @PathVariable UUID id,
                                   @Valid @RequestBody Finish request) {
        return response(sessions.finish(studentId(student), id, request));
    }

    @ExceptionHandler(TimedCbtService.Failure.class)
    ResponseEntity<ErrorBody> rejected(TimedCbtService.Failure error) {
        log.atInfo().addKeyValue("event", "cbt.rejected").addKeyValue("code", error.code)
                .addKeyValue("status", error.status.value()).log("CBT request rejected");
        return ResponseEntity.status(error.status).cacheControl(CacheControl.noStore())
                .body(new ErrorBody(error.code, error.getMessage()));
    }

    static Session visibleSession(Session session) {
        if ((session.selesaiAt()==null && session.mode()==BimbinganDtos.Mode.BERWAKTU)||(session.ujianPrivatId()!=null&&!session.kunciDirilis())) {
            var questions=session.daftarSoal().stream().map(q->new Question(q.id(),q.tingkat(),q.bagianMateriId(),q.topik(),q.pertanyaan(),q.opsi(),-1,null,q.kesulitan(),null,null,null,q.hasDiagram())).toList();
            session=new Session(session.id(),session.tingkat(),session.mapel(),session.subjek(),session.mode(),questions,session.jawaban(),session.mulaiAt(),session.berakhirAt(),session.serverTime(),session.selesaiAt(),session.totalPelanggaran(),session.isAutoSubmitPelanggaran(),session.ujianPrivatId(),session.kunciDirilis());
        }
        return session;
    }

    static ResponseEntity<Session> response(Session session) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(visibleSession(session));
    }

    private static long studentId(Jwt jwt) {
        return Long.parseLong(jwt.getSubject());
    }
}
