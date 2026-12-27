package id.soalku.auth;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;

    private final PasswordChangeService passwords;

    public AuthController(AuthService auth, PasswordChangeService passwords) { this.auth = auth; this.passwords = passwords; }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public UserResponse register(@Valid @RequestBody RegisterRequest request) { return auth.register(request); }

    @PostMapping("/login")
    public TokenResponse login(@Valid @RequestBody LoginRequest request) { return auth.login(request); }

    @PutMapping("/me/profile")
    public UserResponse saveProfile(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ProfileService.Profile profile) { return auth.saveProfile(Long.parseLong(jwt.getSubject()), profile); }

    @PutMapping("/me/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody ChangePasswordRequest request) {
        passwords.change(Long.parseLong(jwt.getSubject()),AccountTokenValidator.version(jwt),request);
    }

    @GetMapping("/me")
    public UserResponse me(@AuthenticationPrincipal Jwt jwt) { return auth.me(Long.parseLong(jwt.getSubject())); }
}
