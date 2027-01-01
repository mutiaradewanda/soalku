package id.soalku.auth;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth/email-verification")
class EmailVerificationController {
    private final PasswordResetService service;
    EmailVerificationController(PasswordResetService service){this.service=service;}
    record Confirm(@NotBlank @Size(max=128) String token){@Override public String toString(){return "Confirm[redacted]";}}
    @GetMapping ResponseEntity<Map<String,Boolean>> status(@AuthenticationPrincipal Jwt jwt){
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("enabled",service.available(),"verified",service.verified(Long.parseLong(jwt.getSubject()))));
    }
    @PostMapping("/request") @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String,String> request(@AuthenticationPrincipal Jwt jwt){service.requestVerification(Long.parseLong(jwt.getSubject()),AccountTokenValidator.version(jwt));return Map.of("message","Jika email dapat menerima pesan, kode verifikasi akan dikirim.");}
    @PostMapping("/confirm") @ResponseStatus(HttpStatus.NO_CONTENT)
    void confirm(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Confirm body){
        service.confirmVerification(Long.parseLong(jwt.getSubject()),AccountTokenValidator.version(jwt),body.token());
    }
}
