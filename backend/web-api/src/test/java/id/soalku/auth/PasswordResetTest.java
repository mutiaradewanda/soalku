package id.soalku.auth;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PasswordResetTest {
    @Test void resetCannotBeEnabledWithoutExplicitFlagAndCredentials() {
        var config=new PasswordResetProperties();assertFalse(config.available());
        config.setEnabled(true);assertFalse(config.available());
        config.setApiKey("test-only");config.setFrom("reset@example.test");assertTrue(config.available());
        config.setEnabled(false);assertFalse(config.available());
    }
    @Test void tokensAreOpaqueRandomAndStoredAsDigest() {
        String a=PasswordResetService.newToken(),b=PasswordResetService.newToken();
        assertTrue(a.matches("[A-Za-z0-9_-]{43}"));assertNotEquals(a,b);
        String digest=PasswordResetService.digest(a);assertEquals(64,digest.length());assertNotEquals(a,digest);assertEquals(digest,PasswordResetService.digest(a));
    }
    @Test void mailContainsOnlyTheIntendedRecipientAndFragmentLink() {
        String token=PasswordResetService.newToken();
        var payload=ResendPasswordResetMailer.payload("SoalKu <reset@example.test>","receiver@example.test","https://soalku26.vercel.app/reset-password#token="+token);
        assertEquals(java.util.List.of("receiver@example.test"),payload.get("to"));
        assertTrue(payload.get("text").toString().contains("#token="+token));
        assertFalse(payload.toString().contains("?token="));
    }
    @Test void syntheticIdentitiesCannotReceiveEmailRecovery() {
        assertFalse(PasswordResetService.canDeliver("123@siswa.soalku.id"));
        assertFalse(PasswordResetService.canDeliver("123@guru.soalku.id"));
        assertFalse(PasswordResetService.canDeliver("qa@example.test"));
        assertFalse(PasswordResetService.canDeliver("qa@example.com"));
        assertTrue(PasswordResetService.canDeliver("siswa@school.edu"));
    }
}
