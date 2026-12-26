package id.soalku.bimbingan;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

import static id.soalku.bimbingan.BimbinganDtos.*;
import static org.junit.jupiter.api.Assertions.*;

class BimbinganControllerTest {
    // A recording service double: tests the controller without DB or JVM instrumentation.
    static class RecordingService extends BimbinganService {
        final List<String> calls = new ArrayList<>();
        RecordingService() { super(null); }
        @Override public void hasil(long siswa, String sesi, SimpanHasil request) { calls.add("hasil:" + siswa); }
        @Override public List<Hasil> riwayat(long siswa, int page) {
            calls.add("riwayat:" + siswa + ":" + page); return List.of();
        }
        @Override public List<Catatan> catatan(long siswa, int page) {
            calls.add("catatan:" + siswa + ":" + page); return List.of();
        }
        @Override public void simpanCatatan(long guru, long siswa, String catatan) {
            calls.add("simpan:" + guru + ":" + siswa + ":" + catatan);
        }
    }
    private final RecordingService service = new RecordingService();
    private final BimbinganController controller = new BimbinganController(service);
    private final Jwt jwt = Jwt.withTokenValue("test-token").header("alg", "HS256").subject("42").build();

    @Test void timedResultsCannotBeSubmittedThroughBrowserSummaryEndpoint() {
        var payload = new SimpanHasil(Tingkat.SMA, Mode.BERWAKTU, "Matematika", "Fungsi", 5, 5);
        var failure = assertThrows(ResponseStatusException.class, () -> controller.hasil(jwt, "sesi-test", payload));
        assertEquals(HttpStatus.BAD_REQUEST, failure.getStatusCode());
        assertTrue(service.calls.isEmpty());
    }
    @Test void studentHistoryAndNotesUseAuthenticatedIdentity() {
        assertEquals(List.of(), controller.riwayat(jwt, 2));
        assertEquals(List.of(), controller.catatan(jwt, 0));
        assertEquals(List.of("riwayat:42:2", "catatan:42:0"), service.calls);
    }
    @Test void noteWriteUsesAuthenticatedMentorAndExplicitStudent() {
        controller.simpanCatatan(jwt, 100L, new SimpanCatatan("Pelajari kembali"));
        assertEquals(List.of("simpan:42:100:Pelajari kembali"), service.calls);
    }
}
