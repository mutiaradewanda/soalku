package id.soalku.auth;

import java.util.UUID;
import java.util.Base64;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RefreshSessionControllerTest {
    private final RefreshSessionService sessions=mock(RefreshSessionService.class);
    private final AuthController controller=new AuthController(mock(AuthService.class),mock(PasswordChangeService.class),sessions,mock(AvatarService.class),new com.fasterxml.jackson.databind.ObjectMapper());
    private static String cookie(UUID id){return id+"."+Base64.getUrlEncoder().withoutPadding().encodeToString(new byte[32]);}
    @Test void missingClientHeaderOrWrongExpectedSessionCannotRotateOrRevokeAnotherAccount() {
        UUID id=UUID.randomUUID();String value=cookie(id);
        assertEquals(403,assertThrows(AuthFailure.class,()->controller.refresh(value,null,id.toString())).status().value());
        assertEquals(401,assertThrows(AuthFailure.class,()->controller.refresh(value,"SoalKu",UUID.randomUUID().toString())).status().value());
        assertEquals(401,assertThrows(AuthFailure.class,()->controller.logout(value,"SoalKu",UUID.randomUUID().toString())).status().value());
        verifyNoInteractions(sessions);
    }
    @Test void renewedSecretIsOnlyInSecureHttpOnlyCookieAndLogoutExpiresCookie() {
        UUID id=UUID.randomUUID();String old=cookie(id), next=id+"."+"a".repeat(43);
        when(sessions.refresh(old)).thenReturn(new RefreshSessionService.Issued(new TokenResponse("jwt-fixture","Bearer",900),next,3600));
        var renewed=controller.refresh(old,"SoalKu",id.toString());
        assertEquals("jwt-fixture",renewed.getBody().accessToken());
        String header=renewed.getHeaders().getFirst(HttpHeaders.SET_COOKIE);assertNotNull(header);
        assertTrue(header.contains("HttpOnly")&&header.contains("Secure")&&header.contains("SameSite=Strict")&&header.contains("Path=/api/auth"));
        assertEquals("no-store",renewed.getHeaders().getFirst(HttpHeaders.CACHE_CONTROL));
        var logout=controller.logout(next,"SoalKu",id.toString());assertEquals(204,logout.getStatusCode().value());
        assertTrue(logout.getHeaders().getFirst(HttpHeaders.SET_COOKIE).contains("Max-Age=0"));verify(sessions).revoke(next);
    }
}
