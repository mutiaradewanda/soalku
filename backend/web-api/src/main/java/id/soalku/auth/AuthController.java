package id.soalku.auth;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpHeaders;
import java.time.Duration;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;

    private final PasswordChangeService passwords;
    private final RefreshSessionService sessions;

    public AuthController(AuthService auth, PasswordChangeService passwords,RefreshSessionService sessions) { this.auth = auth; this.passwords = passwords;this.sessions=sessions; }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public UserResponse register(@Valid @RequestBody RegisterRequest request) { return auth.register(request); }

    @PostMapping("/login")
    public ResponseEntity<TokenResponse> login(@Valid @RequestBody LoginRequest request,
            @CookieValue(name=RefreshSessionService.COOKIE,required=false) String oldCookie) {
        return sessionResponse(auth.login(request,oldCookie));
    }

    @PostMapping("/refresh")
    public ResponseEntity<TokenResponse> refresh(@CookieValue(name=RefreshSessionService.COOKIE,required=false) String cookie,
            @RequestHeader(name="X-Requested-With",required=false) String client,
            @RequestHeader(name="X-SoalKu-Session",required=false) String expectedSid) {
        requireSameOriginClient(client);requireSessionMatch(cookie,expectedSid);return sessionResponse(sessions.refresh(cookie));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@CookieValue(name=RefreshSessionService.COOKIE,required=false) String cookie,
            @RequestHeader(name="X-Requested-With",required=false) String client,
            @RequestHeader(name="X-SoalKu-Session",required=false) String expectedSid) {
        requireSameOriginClient(client);if(cookie!=null&&!cookie.isBlank())requireSessionMatch(cookie,expectedSid);sessions.revoke(cookie);
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE,refreshCookie("",0).toString())
                .header(HttpHeaders.CACHE_CONTROL,"no-store").build();
    }

    private static void requireSameOriginClient(String client) {
        if(!"SoalKu".equals(client))throw new AuthFailure(HttpStatus.FORBIDDEN,"FORBIDDEN","Permintaan sesi tidak diizinkan.");
    }
    private static void requireSessionMatch(String cookie,String expectedSid) {
        var id=RefreshSessionService.parse(cookie);
        if(id==null||!id.toString().equals(expectedSid))throw new AuthFailure(HttpStatus.UNAUTHORIZED,"SESSION_EXPIRED","Sesi browser telah berubah atau berakhir. Masuk kembali.");
    }
    private static ResponseCookie refreshCookie(String value,long seconds) {
        return ResponseCookie.from(RefreshSessionService.COOKIE,value).httpOnly(true).secure(true).sameSite("Strict")
                .path("/api/auth").maxAge(Duration.ofSeconds(seconds)).build();
    }
    private static ResponseEntity<TokenResponse> sessionResponse(RefreshSessionService.Issued session) {
        return ResponseEntity.ok().header(HttpHeaders.SET_COOKIE,refreshCookie(session.refresh(),session.maxAge()).toString())
                .header(HttpHeaders.CACHE_CONTROL,"no-store").body(session.access());
    }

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
