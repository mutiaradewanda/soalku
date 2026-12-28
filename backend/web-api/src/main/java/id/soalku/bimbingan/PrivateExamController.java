package id.soalku.bimbingan;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import id.soalku.auth.ApiErrors.ErrorBody;

@RestController
@RequestMapping("/api")
class PrivateExamController {
    private final PrivateExamService exams;private final TimedCbtService sessions;
    PrivateExamController(PrivateExamService exams,TimedCbtService sessions){this.exams=exams;this.sessions=sessions;}
    @GetMapping("/mentor/ujian-privat") @PreAuthorize("hasRole('MENTOR')") List<PrivateExamService.Exam> teacher(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0") int page){return exams.teacher(id(jwt),page);}
    @PostMapping("/mentor/ujian-privat") @PreAuthorize("hasRole('MENTOR')") @ResponseStatus(HttpStatus.CREATED) PrivateExamService.Exam create(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody PrivateExamService.Create body){return exams.create(id(jwt),body);}
    @GetMapping("/mentor/ujian-privat/bank") @PreAuthorize("hasRole('MENTOR')") List<PrivateExamService.BankSummary> banks(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0") int page){return exams.banks(id(jwt),page);}
    @PostMapping("/mentor/ujian-privat/bank") @PreAuthorize("hasRole('MENTOR')") @ResponseStatus(HttpStatus.CREATED) PrivateExamService.Bank saveBank(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody PrivateExamService.BankCreate body){return exams.saveBank(id(jwt),body);}
    @GetMapping("/mentor/ujian-privat/bank/{bank}") @PreAuthorize("hasRole('MENTOR')") PrivateExamService.Bank bank(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID bank){return exams.bank(id(jwt),bank);}
    @PutMapping("/mentor/ujian-privat/bank/{bank}") @PreAuthorize("hasRole('MENTOR')") PrivateExamService.Bank updateBank(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID bank,@Valid @RequestBody PrivateExamService.BankCreate body){return exams.updateBank(id(jwt),bank,body);}
    @DeleteMapping("/mentor/ujian-privat/bank/{bank}") @PreAuthorize("hasRole('MENTOR')") @ResponseStatus(HttpStatus.NO_CONTENT) void deleteBank(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID bank){exams.deleteBank(id(jwt),bank);}
    @GetMapping("/mentor/ujian-privat/peserta") @PreAuthorize("hasRole('MENTOR')") List<PrivateExamService.Participant> participants(@AuthenticationPrincipal Jwt jwt,@RequestParam BimbinganDtos.Tingkat tingkat,@RequestParam String mapel,@RequestParam String topik){return exams.participants(id(jwt),tingkat,mapel,topik);}
    @GetMapping("/mentor/ujian-privat/{exam}/nilai") @PreAuthorize("hasRole('MENTOR')") List<PrivateExamService.Score> scores(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exam,@RequestParam(defaultValue="0") int page){return exams.scores(id(jwt),exam,page);}
    @GetMapping("/mentor/ujian-privat/{exam}/nilai/excel") @PreAuthorize("hasRole('MENTOR')") PrivateExamService.Export excel(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exam){return exams.excel(id(jwt),exam);}
    @PutMapping("/mentor/ujian-privat/{exam}/rilis") @PreAuthorize("hasRole('MENTOR')") PrivateExamService.Exam release(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exam){return exams.release(id(jwt),exam);}
    @GetMapping("/siswa/ujian-privat") @PreAuthorize("hasRole('SISWA')") List<PrivateExamService.Exam> student(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0") int page){return exams.student(id(jwt),page);}
    @PutMapping("/siswa/ujian-privat/{exam}/mulai") @PreAuthorize("hasRole('SISWA')") ResponseEntity<TimedCbtDtos.Session> start(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID exam){return TimedCbtController.response(sessions.startPrivate(id(jwt),exam));}
    @ExceptionHandler(TimedCbtService.Failure.class) ResponseEntity<ErrorBody> rejected(TimedCbtService.Failure e){return ResponseEntity.status(e.status).body(new ErrorBody(e.code,e.getMessage()));}
    private static long id(Jwt jwt){return Long.parseLong(jwt.getSubject());}
}
