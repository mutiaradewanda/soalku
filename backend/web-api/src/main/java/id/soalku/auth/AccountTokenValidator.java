package id.soalku.auth;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;

/** Check live account state without loading password hashes. No cache: revocation applies across instances. */
final class AccountTokenValidator implements OAuth2TokenValidator<Jwt> {
    record State(String role, long version) {}
    private final JdbcTemplate jdbc;
    AccountTokenValidator(JdbcTemplate jdbc) { this.jdbc=jdbc; }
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
        boolean valid=jdbc.query("SELECT role,token_version FROM pengguna WHERE id=?",
                (rs,n)->new State(rs.getString(1),rs.getLong(2)),id).stream()
                .anyMatch(s->s.version()==version&&s.role().equals(jwt.getClaimAsString("role")));
        return valid?OAuth2TokenValidatorResult.success():invalid();
    }
    private static OAuth2TokenValidatorResult invalid() {
        return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token","Account session is no longer valid",null));
    }
}
