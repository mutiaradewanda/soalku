package id.soalku.auth;

import java.util.List;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

/** The JWT decoder has already checked the live database account and role. */
final class TeacherAccess {
    List<GrantedAuthority> authorities(Jwt jwt){
        String role=jwt.getClaimAsString("role");
        if("SISWA".equals(role)||"MENTOR".equals(role))
            return List.of(new SimpleGrantedAuthority("ROLE_"+role));
        return List.of();
    }
}
