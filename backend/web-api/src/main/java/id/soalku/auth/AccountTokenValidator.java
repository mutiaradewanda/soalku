package id.soalku.auth;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import java.time.Clock;
import java.sql.Timestamp;
import java.util.UUID;

/** Check live account state without loading password hashes. No cache: revocation applies across instances. */
final class AccountTokenValidator implements OAuth2TokenValidator<Jwt> {
    record State(String role, long version) {}
    private final JdbcTemplate jdbc;
    private final Clock clock;
    AccountTokenValidator(JdbcTemplate jdbc) { this(jdbc,Clock.systemUTC()); }
    AccountTokenValidator(JdbcTemplate jdbc,Clock clock) { this.jdbc=jdbc;this.clock=clock; }
    static long version(Jwt jwt) {
        Object raw=jwt.getClaims().get("ver");
        // Existing V10 tokens can finish their short TTL until a password change revokes version zero.
        if(raw==null)return 0;
        if(raw instanceof Long n)return n;
        if(raw instanceof Integer n)return n.longValue();
        return -1;
    }
    @Override public OAuth2TokenValidatorResult validate(Jwt jwt) {
        long id, version=version(jwt);
        try {id=Long.parseLong(jwt.getSubject());}
        catch (NumberFormatException e) {return invalid();}
        if(id<=0||version<0)return invalid();
        Object rawSid=jwt.getClaims().get("sid");
        java.util.List<State> states;
        if(rawSid==null) states=jdbc.query("SELECT role,token_version FROM pengguna WHERE id=?",
                (rs,n)->new State(rs.getString(1),rs.getLong(2)),id);
        else {
            if(!(rawSid instanceof String text))return invalid();
            UUID sid;try{sid=UUID.fromString(text);if(!sid.toString().equals(text))return invalid();}catch(IllegalArgumentException ex){return invalid();}
            states=jdbc.query("""
                SELECT p.role,p.token_version FROM pengguna p JOIN sesi_autentikasi s ON s.pengguna_id=p.id
                WHERE p.id=? AND s.id=? AND s.revoked_at IS NULL AND s.expires_at>? AND s.token_version=p.token_version AND s.role=p.role
                """,(rs,n)->new State(rs.getString(1),rs.getLong(2)),id,sid,Timestamp.from(clock.instant()));
        }
        boolean valid=states.stream()
                .anyMatch(s->s.version()==version&&s.role().equals(jwt.getClaimAsString("role")));
        return valid?OAuth2TokenValidatorResult.success():invalid();
    }
    private static OAuth2TokenValidatorResult invalid() {
        return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token","Account session is no longer valid",null));
    }
}
