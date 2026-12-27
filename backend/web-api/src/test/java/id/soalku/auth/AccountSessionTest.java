package id.soalku.auth;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import java.time.Clock;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;

class AccountSessionTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final PasswordChangeService passwords = new PasswordChangeService(jdbc, encoder, new RequestThrottle(Clock.systemUTC()));
    private static Jwt token(long version, String role) {
        return Jwt.withTokenValue("fixture").header("alg", "HS256").subject("9").claim("role", role).claim("ver", version).build();
    }
    @Test void changedPasswordRevokesEarlierJwtAndRejectsRoleMismatch() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq(9L))).thenReturn(List.of(new AccountTokenValidator.State("SISWA", 2L)));
        var validator = new AccountTokenValidator(jdbc);
        assertTrue(validator.validate(token(1, "SISWA")).hasErrors());
        assertFalse(validator.validate(token(2, "SISWA")).hasErrors());
        assertTrue(validator.validate(token(2, "MENTOR")).hasErrors());
    }
    @Test void aRevokedSessionCannotUseAStillValidAccessToken() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq(9L))).thenReturn(List.of(new AccountTokenValidator.State("SISWA", 2L)));
        var jwt = Jwt.withTokenValue("fixture").header("alg", "HS256").subject("9")
                .claim("role", "SISWA").claim("ver", 2L).claim("sid", "9df9627e-5464-4814-8fca-1ca7ba917afb").build();
        // The account exists, but its browser session is revoked (no active DB row).
        assertTrue(new AccountTokenValidator(jdbc).validate(jwt).hasErrors());
    }
    @Test void removedAccountAndInvalidVersionFailClosed() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq(9L))).thenReturn(List.of());
        var validator = new AccountTokenValidator(jdbc);
        assertTrue(validator.validate(token(0,"SISWA")).hasErrors());
        assertTrue(validator.validate(token(-1,"SISWA")).hasErrors());
    }
    @Test void changeRequiresCurrentPasswordAndAtomicVersionIncrement() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq(9L))).thenReturn(List.of(new PasswordChangeService.State("old-hash", 1L)));
        when(encoder.matches("wrong-pass", "old-hash")).thenReturn(false);
        assertEquals("PASSWORD_INCORRECT",assertThrows(AuthFailure.class,()->passwords.change(9L,1L,new ChangePasswordRequest("wrong-pass","new-good-password"))).code());
        verify(jdbc,never()).update(anyString(),any(),any(),any(),any());
        when(encoder.matches("old-pass","old-hash")).thenReturn(true);
        when(encoder.encode("new-good-password")).thenReturn("new-hash");
        when(jdbc.update(anyString(),eq("new-hash"),eq(9L),eq(1L),eq("old-hash"))).thenReturn(1);
        passwords.change(9L,1L,new ChangePasswordRequest("old-pass","new-good-password"));
        verify(jdbc).update(contains("token_version=token_version+1"),eq("new-hash"),eq(9L),eq(1L),eq("old-hash"));
    }
    @Test void staleConcurrentRequestCannotOverwritePassword() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq(9L))).thenReturn(List.of(new PasswordChangeService.State("hash",2L)));
        assertEquals("SESSION_CHANGED",assertThrows(AuthFailure.class,()->passwords.change(9L,1L,new ChangePasswordRequest("old-pass","new-good-password"))).code());
        verifyNoInteractions(encoder);
    }
}
