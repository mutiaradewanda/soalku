package id.soalku.auth;

import java.nio.charset.StandardCharsets;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class PasswordChangeService {
    record State(String hash, long version) {}
    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;
    private final RequestThrottle throttle;
    PasswordChangeService(JdbcTemplate jdbc, PasswordEncoder encoder, RequestThrottle throttle) {
        this.jdbc=jdbc;this.encoder=encoder;this.throttle=throttle;
    }
    @Transactional(timeout=15)
    public void change(long id,long version,ChangePasswordRequest request) {
        if(!throttle.acquire("password-change:"+id,5,60))
            throw new AuthFailure(HttpStatus.TOO_MANY_REQUESTS,"RATE_LIMITED","Coba kembali dalam satu menit.");
        validate(request.currentPassword(),false);validate(request.newPassword(),true);
        var state=jdbc.query("SELECT password_hash,token_version FROM pengguna WHERE id=?",(rs,n)->new State(rs.getString(1),rs.getLong(2)),id).stream().findFirst().orElseThrow(PasswordChangeService::stale);
        if(state.version()!=version)throw stale();
        if(!encoder.matches(request.currentPassword(),state.hash()))throw new AuthFailure(HttpStatus.BAD_REQUEST,"PASSWORD_INCORRECT","Password saat ini salah.");
        if(request.currentPassword().equals(request.newPassword()))throw new AuthFailure(HttpStatus.BAD_REQUEST,"PASSWORD_UNCHANGED","Gunakan password baru yang berbeda.");
        String hash=encoder.encode(request.newPassword());
        if(jdbc.update("UPDATE pengguna SET password_hash=?,token_version=token_version+1 WHERE id=? AND token_version=? AND password_hash=?",hash,id,version,state.hash())!=1)throw stale();
        LoggerFactory.getLogger(PasswordChangeService.class).atInfo().addKeyValue("event","auth.password_changed").addKeyValue("user_id",id).log("Password updated; previous sessions revoked");
    }
    static void validate(String password,boolean newPassword) {
        if(password==null||password.isBlank()||password.getBytes(StandardCharsets.UTF_8).length>72||(newPassword&&password.length()<8))
            throw new AuthFailure(HttpStatus.BAD_REQUEST,"INVALID_PASSWORD_LENGTH","Password baru minimal 8 karakter dan maksimal 72 byte UTF-8.");
    }
    static AuthFailure stale() {return new AuthFailure(HttpStatus.CONFLICT,"SESSION_CHANGED","Sesi telah berubah. Masuk kembali.");}
}
