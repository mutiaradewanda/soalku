package id.soalku.auth;

import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import static org.junit.jupiter.api.Assertions.*;

class TeacherVerificationTest {
    @Test void registeredTeacherReceivesNormalTeacherAuthorityWithoutVerificationLookup() {
        var jwt=Jwt.withTokenValue("fixture").header("alg","HS256").subject("12").claim("role","MENTOR").build();
        assertEquals("ROLE_MENTOR",new TeacherAccess().authorities(jwt).getFirst().getAuthority());
    }
    @Test void studentDoesNotReceiveTeacherAuthority() {
        var jwt=Jwt.withTokenValue("fixture").header("alg","HS256").subject("13").claim("role","SISWA").build();
        assertEquals("ROLE_SISWA",new TeacherAccess().authorities(jwt).getFirst().getAuthority());
    }
}
