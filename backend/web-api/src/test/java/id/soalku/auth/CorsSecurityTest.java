package id.soalku.auth;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.junit.jupiter.api.Assertions.*;

class CorsSecurityTest {
    @Test void foreignOriginIsNotAllowedAndBearerApiDoesNotEnableCookies() {
        var config=new SecurityConfiguration(new ApiProtectionProperties()).corsConfigurationSource().getCorsConfiguration(new MockHttpServletRequest("GET","/api/auth/me"));
        assertNotNull(config);
        assertNull(config.checkOrigin("https://unrelated.example"));
        assertEquals("https://soalku26.vercel.app",config.checkOrigin("https://soalku26.vercel.app"));
        assertEquals("http://localhost:5173",config.checkOrigin("http://localhost:5173"));
        assertFalse(Boolean.TRUE.equals(config.getAllowCredentials()));
    }
}
