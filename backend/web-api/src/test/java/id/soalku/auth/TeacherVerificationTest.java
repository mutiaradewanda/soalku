package id.soalku.auth;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class TeacherVerificationTest {
    @Test void onlyReviewedAndGrandfatheredTeachersHaveOperationalAuthority() {
        assertTrue(TeacherAccess.allowed("VERIFIED"));
        assertTrue(TeacherAccess.allowed("LEGACY"));
        assertFalse(TeacherAccess.allowed("PENDING"));
        assertFalse(TeacherAccess.allowed("REJECTED"));
        assertFalse(TeacherAccess.allowed(null));
    }
}
