package id.soalku.auth;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

final class TeacherAccess {
    private final JdbcTemplate jdbc;
    TeacherAccess(JdbcTemplate jdbc) {this.jdbc=jdbc;}
    static boolean allowed(String state){return "LEGACY".equals(state)||"VERIFIED".equals(state);}
    List<GrantedAuthority> authorities(Jwt jwt){
        if("SISWA".equals(jwt.getClaimAsString("role")))return List.of(new SimpleGrantedAuthority("ROLE_SISWA"));
        String state=jdbc.query("SELECT guru_verifikasi FROM pengguna WHERE id=? AND role='MENTOR'",(rs,n)->rs.getString(1),Long.parseLong(jwt.getSubject())).stream().findFirst().orElse(null);
        return List.of(new SimpleGrantedAuthority(allowed(state)?"ROLE_MENTOR":"ROLE_MENTOR_PENDING"));
    }
}
