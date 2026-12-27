package id.soalku.auth;

import id.soalku.core.Role;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class RefreshSessionService {
    static final String COOKIE = "soalku_refresh";
    // Outlast the gateway's 55-second and browser's 60-second timeout so a lost response can retry.
    static final Duration IDLE = Duration.ofHours(12), ABSOLUTE = Duration.ofHours(24), RETRY_GRACE = Duration.ofSeconds(90);
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private final JdbcTemplate jdbc;
    private final JwtService jwt;
    private final Clock clock;
    private final SecretKey key;

    record Issued(TokenResponse access, String refresh, long maxAge) {
        @Override public String toString(){return "Issued[credentials=REDACTED]";}
    }
    private record Session(UUID id, long user, String role, long version, String digest, String previous,
                           Instant rotated, Instant expires, Instant absolute, boolean revoked,
                           String currentRole,long currentVersion) {
        @Override public String toString(){return "Session[credentials=REDACTED]";}
    }
    RefreshSessionService(JdbcTemplate jdbc, JwtService jwt, Clock clock, SecretKey key) {
        this.jdbc=jdbc;this.jwt=jwt;this.clock=clock;this.key=key;
    }

    @Transactional(timeout=10)
    public Issued create(long user,Role role,long version,String oldCookie) {
        Instant now=clock.instant();
        // An explicit successful login replaces the browser's earlier session, if present.
        revoke(oldCookie);
        jdbc.update("DELETE FROM sesi_autentikasi WHERE pengguna_id=? AND expires_at<=?",user,Timestamp.from(now));
        UUID id=UUID.randomUUID(); byte[] secret=new byte[32];RANDOM.nextBytes(secret);
        String value=id+"."+B64.encodeToString(secret);Instant expiry=now.plus(IDLE), absolute=now.plus(ABSOLUTE);
        jdbc.update("""
            INSERT INTO sesi_autentikasi(id,pengguna_id,role,token_version,token_digest,created_at,expires_at,absolute_expires_at)
            VALUES (?,?,?,?,?,?,?,?)
            """,id,user,role.name(),version,digest(value),Timestamp.from(now),Timestamp.from(expiry),Timestamp.from(absolute));
        return issued(user,role,version,id,value,expiry,now);
    }

    @Transactional(timeout=10)
    public Issued refresh(String value) {
        UUID id=parse(value); if(id==null)throw invalid();
        var row=locked(id);Instant now=clock.instant();
        if(row==null||row.revoked||!now.isBefore(row.expires)||row.version!=row.currentVersion||!row.role.equals(row.currentRole))throw invalid();
        String hash=digest(value);String next;Instant expiry=row.expires;
        if(matches(row.digest,hash)) {
            // Keep one successor throughout the short retry window, even if a second tab already has it.
            if(row.rotated!=null && now.isBefore(row.rotated.plus(RETRY_GRACE)))next=value;
            else {
                next=rotate(value);expiry=min(now.plus(IDLE),row.absolute);
                jdbc.update("UPDATE sesi_autentikasi SET previous_digest=token_digest,token_digest=?,rotated_at=?,expires_at=? WHERE id=?",
                        digest(next),Timestamp.from(now),Timestamp.from(expiry),id);
            }
        } else if(row.rotated!=null && now.isBefore(row.rotated.plus(RETRY_GRACE)) && matches(row.previous,hash)) {
            // Idempotent retry/concurrent tabs: derive the exact successor without storing the raw secret.
            next=rotate(value);if(!matches(row.digest,digest(next)))throw invalid();
        } else throw invalid();
        LoggerFactory.getLogger(getClass()).atInfo().addKeyValue("event","auth.session_refreshed").addKeyValue("user_id",row.user).log("Access renewed");
        return issued(row.user,Role.valueOf(row.role),row.version,id,next,expiry,now);
    }

    @Transactional(timeout=10)
    public void revoke(String value) {
        UUID id=parse(value);if(id==null)return;
        var row=locked(id);Instant now=clock.instant();
        if(row==null||row.revoked)return;
        String hash=digest(value);
        if(matches(row.digest,hash)||(row.rotated!=null && now.isBefore(row.rotated.plus(RETRY_GRACE)) && matches(row.previous,hash))) {
            jdbc.update("UPDATE sesi_autentikasi SET revoked_at=? WHERE id=? AND revoked_at IS NULL",Timestamp.from(now),id);
            LoggerFactory.getLogger(getClass()).atInfo().addKeyValue("event","auth.session_revoked").addKeyValue("user_id",row.user).log("Browser session revoked");
        }
    }

    private Session locked(UUID id) {
        return jdbc.query("""
            SELECT s.pengguna_id,s.role,s.token_version,s.token_digest,s.previous_digest,s.rotated_at,s.expires_at,s.absolute_expires_at,s.revoked_at,
                   p.role AS current_role,p.token_version AS current_version
            FROM sesi_autentikasi s JOIN pengguna p ON p.id=s.pengguna_id WHERE s.id=? FOR UPDATE OF s
            """,(r,n)->new Session(id,r.getLong(1),r.getString(2),r.getLong(3),r.getString(4),r.getString(5),
                r.getTimestamp(6)==null?null:r.getTimestamp(6).toInstant(),r.getTimestamp(7).toInstant(),r.getTimestamp(8).toInstant(),r.getTimestamp(9)!=null,
                r.getString(10),r.getLong(11)),id).stream().findFirst().orElse(null);
    }
    private Issued issued(long user,Role role,long version,UUID id,String refresh,Instant expiry,Instant now) {
        return new Issued(jwt.issue(user,role,version,id),refresh,Math.max(1,Duration.between(now,expiry).toSeconds()));
    }
    static UUID parse(String value) {
        if(value==null||!value.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.[A-Za-z0-9_-]{43}"))return null;
        return UUID.fromString(value.substring(0,36));
    }
    static String digest(String value) {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.US_ASCII)));}
        catch(java.security.GeneralSecurityException ex){throw new IllegalStateException("SHA-256 unavailable",ex);}
    }
    private String rotate(String value) {
        try {
            var mac=Mac.getInstance("HmacSHA256");mac.init(key);
            return value.substring(0,37)+B64.encodeToString(mac.doFinal(("soalku-refresh-v1:"+value).getBytes(StandardCharsets.US_ASCII)));
        }catch(java.security.GeneralSecurityException ex){throw new IllegalStateException("Refresh rotation unavailable",ex);}
    }
    private static boolean matches(String expected,String actual) {
        return expected!=null&&MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII),actual.getBytes(StandardCharsets.US_ASCII));
    }
    private static Instant min(Instant a,Instant b){return a.isBefore(b)?a:b;}
    private static AuthFailure invalid(){return new AuthFailure(HttpStatus.UNAUTHORIZED,"SESSION_EXPIRED","Sesi masuk telah berakhir. Masuk kembali untuk melanjutkan.");}
}
