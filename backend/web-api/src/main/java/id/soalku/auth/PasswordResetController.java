package id.soalku.auth;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth/password-reset")
class PasswordResetController {
    private final PasswordResetService service;
    PasswordResetController(PasswordResetService service){this.service=service;}
    record Request(@NotBlank @Email @Size(max=254) String email) {}
    record Confirm(@NotBlank @Size(max=128) String token,@NotBlank @Size(min=8,max=72) String password){@Override public String toString(){return "Confirm[redacted]";}}
    @GetMapping("/status") Map<String,Boolean> status(){return Map.of("enabled",service.available());}
    @PostMapping("/request") @ResponseStatus(HttpStatus.ACCEPTED) Map<String,String> request(@Valid @RequestBody Request request){service.request(request.email());return Map.of("message","Jika alamat telah diverifikasi dan dapat menerima email, tautan reset akan dikirim.");}
    @PostMapping("/confirm") @ResponseStatus(HttpStatus.NO_CONTENT) void confirm(@Valid @RequestBody Confirm request){service.confirm(request.token(),request.password());}
}
