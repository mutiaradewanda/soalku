package id.soalku.auth;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.Locale;
import java.util.UUID;
import id.soalku.core.Role;
import id.soalku.persistence.auth.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {
    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private final PenggunaRepository users;
    private final KodeUndanganRepository invitations;
    private final PasswordEncoder passwords;
    private final RefreshSessionService sessions;
    private final Clock clock;
    private final String dummyHash;
    private final ProfileService profiles;
    private final AvatarService avatars;
    private final RequestThrottle throttle;
    private final ApiProtectionProperties protection;

    public AuthService(PenggunaRepository users, KodeUndanganRepository invitations,
                       PasswordEncoder passwords, RefreshSessionService sessions, Clock clock, ProfileService profiles,AvatarService avatars,RequestThrottle throttle,ApiProtectionProperties protection) {
        this.users = users;
        this.invitations = invitations;
        this.passwords = passwords;
        this.sessions = sessions;
        this.clock = clock;
        this.profiles = profiles;
        this.avatars = avatars;
        this.throttle=throttle;this.protection=protection;
        this.dummyHash = passwords.encode(UUID.randomUUID().toString());
    }

    @Transactional(timeout = 15)
    public UserResponse register(RegisterRequest request) {
        checkPasswordLength(request.password());
        String email = normalizeEmail(request.email());
        if (users.findByNormalizedEmail(email).isPresent()) {
            throw new AuthFailure(HttpStatus.CONFLICT, "EMAIL_REGISTERED", "Email sudah terdaftar.");
        }
        if ((request.role() == Role.SISWA) != (request.jenjangSiswa() != null)) {
            throw new AuthFailure(HttpStatus.BAD_REQUEST, "INVALID_STUDENT_LEVEL",
                    "Jenjang SD, SMP, atau SMA wajib diisi untuk akun siswa.");
        }
        if (request.role() == Role.SISWA && request.kodeUndangan() != null && !request.kodeUndangan().isBlank()) {
            throw new AuthFailure(HttpStatus.BAD_REQUEST, "UNEXPECTED_INVITATION", "Pendaftaran Siswa tidak memakai kode undangan.");
        }

        // Hash before taking the invitation lock, keeping the critical section short.
        String hash = passwords.encode(request.password());
        KodeUndanganEntity invitation = null;
        if (request.role() == Role.MENTOR && request.kodeUndangan() != null && !request.kodeUndangan().isBlank()) {
            invitation = invitations.findForRegistration(request.kodeUndangan().strip()).orElseThrow(AuthService::invalidInvitation);
            boolean mentorIssuer = users.findById(invitation.getDibuatOleh())
                    .map(user -> user.getRole() == Role.MENTOR && TeacherAccess.allowed(user.getGuruVerifikasi())).orElse(false);
            if (!mentorIssuer || !invitation.isUsableAt(clock.instant())) throw invalidInvitation();
        }

        var user = users.saveAndFlush(new PenggunaEntity(request.nama().strip(), email, hash,
                request.role(), request.jenjangSiswa()));
        if (invitation != null) invitation.markUsed();
        log.atInfo().addKeyValue("event", "auth.register").addKeyValue("user_id", user.getId())
                .addKeyValue("role", user.getRole()).log("Registration succeeded");
        return UserResponse.from(user, request.profil() == null ? null : profiles.save(user, request.profil()), null);
    }

    @Transactional(timeout=15)
    public RefreshSessionService.Issued login(LoginRequest request,String oldCookie) {
        checkPasswordLength(request.password());
        String identity=normalizeEmail(request.email());
        if(!throttle.acquire("login-identity:"+request.portal()+":"+identity,protection.getLoginPerIdentityMinute(),60))
            throw new AuthFailure(HttpStatus.TOO_MANY_REQUESTS,"RATE_LIMITED","Terlalu banyak percobaan masuk. Coba lagi dalam satu menit.");
        var user = users.findByNormalizedEmail(identity);
        if(user.isEmpty() && !request.email().contains("@")) {
            Long id=profiles.findIdentity(request.email().strip(),request.portal()==LoginRequest.Portal.GURU?Role.MENTOR:Role.SISWA);
            if(id!=null) user=users.findById(id);
            else user=users.findByNormalizedEmail(normalizeEmail(request.email())+(request.portal()==LoginRequest.Portal.GURU?"@guru.soalku.id":"@siswa.soalku.id"));
        }
        boolean matches = passwords.matches(request.password(), user.map(PenggunaEntity::getPasswordHash).orElse(dummyHash));
        if (user.isEmpty() || !matches) {
            throw new AuthFailure(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Email atau password salah.");
        }
        var account = user.orElseThrow();
        var portal = portalOf(account);
        if (portal != request.portal()) {
            throw new AuthFailure(HttpStatus.FORBIDDEN, "PORTAL_MISMATCH",
                    "Akun ini terdaftar di portal " + portal.label + ". Pilih portal tersebut untuk masuk.");
        }
        var response = sessions.create(account.getId(), account.getRole(), account.getTokenVersion(),oldCookie);
        log.atInfo().addKeyValue("event", "auth.login").addKeyValue("user_id", account.getId()).log("Login succeeded");
        return response;
    }

    @Transactional(readOnly = true)
    public UserResponse me(long userId) {
        var user = users.findById(userId).orElseThrow(() ->
                new AuthFailure(HttpStatus.UNAUTHORIZED, "INVALID_ACCOUNT", "Akun tidak tersedia."));
        portalOf(user);
        log.atDebug().addKeyValue("event", "auth.me").addKeyValue("user_id", userId).log("Account identity read");
        return UserResponse.from(user, profiles.get(userId), avatars.get(userId));
    }

    @Transactional
    public UserResponse saveProfile(long userId, ProfileService.Profile profile) {
        var user=users.findById(userId).orElseThrow(()->new AuthFailure(HttpStatus.UNAUTHORIZED,"INVALID_ACCOUNT","Akun tidak tersedia."));
        portalOf(user);
        var saved=profiles.save(user, profile);
        return UserResponse.from(user,saved,avatars.get(userId));
    }

    private static String normalizeEmail(String email) { return email.strip().toLowerCase(Locale.ROOT); }

    private static LoginRequest.Portal portalOf(PenggunaEntity account) {
        if (account.getRole() == Role.MENTOR) return LoginRequest.Portal.GURU;
        if (account.getJenjangSiswa() == null) {
            throw new AuthFailure(HttpStatus.CONFLICT, "STUDENT_LEVEL_REQUIRED",
                    "Jenjang akun lama ini belum tercatat. Hubungi pengelola SoalKu untuk menetapkan jenjang akun.");
        }
        return LoginRequest.Portal.valueOf(account.getJenjangSiswa().name());
    }

    private static void checkPasswordLength(String password) {
        if (password.getBytes(StandardCharsets.UTF_8).length > 72)
            throw new AuthFailure(HttpStatus.BAD_REQUEST, "INVALID_PASSWORD_LENGTH", "Password maksimal 72 byte UTF-8.");
    }

    private static AuthFailure invalidInvitation() {
        return new AuthFailure(HttpStatus.BAD_REQUEST, "INVALID_INVITATION", "Kode undangan tidak valid atau sudah kedaluwarsa.");
    }
}
