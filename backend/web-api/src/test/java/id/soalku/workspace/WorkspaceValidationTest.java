package id.soalku.workspace;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class WorkspaceValidationTest {
    private final ObjectMapper json = new ObjectMapper();
    @Test void questionMustHaveExactlyOneCorrectOptionAndDistinctLabels() throws Exception {
        var bad = json.readTree("""
                {"id":1,"pertanyaan":"2+2?","opsi":[{"label":"A","teks":"4","isBenar":true},{"label":"A","teks":"5","isBenar":true}],"tingkatKesulitan":"MUDAH"}
                """);
        assertThrows(ResponseStatusException.class, () -> WorkspaceValidation.question(bad));
        var good = json.readTree("""
                {"id":1,"pertanyaan":"2+2?","opsi":[{"label":"A","teks":"4","isBenar":true},{"label":"B","teks":"5","isBenar":false}],"tingkatKesulitan":"MUDAH"}
                """);
        assertDoesNotThrow(() -> WorkspaceValidation.question(good));
    }
}
