package id.soalku.ai;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
public class AiProxyController {
    private final AiProxyService proxy;

    public AiProxyController(AiProxyService proxy) {
        this.proxy = proxy;
    }

    public record MentorGenerateRequest(
            @NotBlank @Size(max = 15000) String pembahasan,
            @NotBlank @Size(max = 100) String mataPelajaran,
            @NotBlank @Pattern(regexp = "SD|SMP|SMA") String tingkat,
            @Size(max = 255) String topik,
            @Min(1) @Max(20) int jumlahSoal
    ) { }

    public record ExtractMaterialRequest(
            @NotBlank @Size(max = 255) String title,
            @NotBlank @Pattern(regexp = "SD|SMP|SMA") String tingkat,
            @Size(max = 40000) String textContent,
            @Size(max = 14000000) String pdfBase64
    ) { }

    public record ReviseRequest(
            List<Map<String, Object>> soalTargets,
            @NotBlank @Size(max = 4000) String catatanGuru,
            @Size(max = 15000) String konteksPembahasan
    ) { }

    @PostMapping("/api/mentor/soal/generate")
    @PreAuthorize("hasRole('MENTOR')")
    public ResponseEntity<JsonNode> generateForMentor(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody MentorGenerateRequest req) {
        int maxOpts = "SD".equals(req.tingkat()) ? 3 : "SMA".equals(req.tingkat()) ? 5 : 4;
        String labels = "SD".equals(req.tingkat()) ? "A, B, C"
                : "SMA".equals(req.tingkat()) ? "A, B, C, D, E" : "A, B, C, D";
        String cleanTopic = (req.topik() == null || req.topik().isBlank())
                ? req.mataPelajaran() + " " + req.tingkat()
                : req.topik().strip();

        String prompt = """
                Anda adalah pembuat soal ujian profesional kurikulum Indonesia untuk jenjang %s, mata pelajaran %s.
                Buat tepat %d soal pilihan ganda HANYA berdasarkan pembahasan materi yang diinput guru berikut ini:
                Topik: "%s"
                Pembahasan Guru:
                \"\"\"
                %s
                \"\"\"

                Aturan wajib:
                1. Setiap soal wajib memiliki tepat %d opsi (%s) dan hanya 1 opsi yang isBenar: true.
                2. Tingkat kesulitan bervariasi (MUDAH, SEDANG, SULIT) sesuai jenjang %s.
                3. Sertakan pembahasan singkat yang jelas dan tipsAdaptif.
                4. Kembalikan HANYA JSON valid dengan format:
                {"soal":[{"pertanyaan":"...","tingkatKesulitan":"SEDANG","opsi":[{"label":"A","teks":"...","isBenar":true}],"pembahasan":"...","tipsAdaptif":"..."}]}
                """.formatted(req.tingkat(), req.mataPelajaran(), req.jumlahSoal(), cleanTopic,
                req.pembahasan(), maxOpts, labels, req.tingkat());

        JsonNode result = proxy.generateFromNotes(Long.parseLong(jwt.getSubject()), prompt);
        return ResponseEntity.ok(result);
    }

    @PostMapping("/api/mentor/soal/revise")
    @PreAuthorize("hasRole('MENTOR')")
    public ResponseEntity<JsonNode> reviseForMentor(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody ReviseRequest req) {
        if (req.soalTargets() == null || req.soalTargets().isEmpty()) {
            throw new GenerationFailure(400, "INVALID_REVISE_TARGETS", "Pilih minimal 1 soal untuk direvisi.");
        }
        String firstTingkat = String.valueOf(req.soalTargets().get(0).getOrDefault("tingkat", "SMP"));
        int maxOpts = "SD".equalsIgnoreCase(firstTingkat) ? 3 : "SMA".equalsIgnoreCase(firstTingkat) ? 5 : 4;
        String konteks = (req.konteksPembahasan() == null || req.konteksPembahasan().isBlank())
                ? ""
                : "\nKonteks Pembahasan Guru:\n\"\"\"\n" + req.konteksPembahasan() + "\n\"\"\"\n";
        String prompt = """
                Anda adalah asisten revisi soal ujian kurikulum Indonesia.
                Revisi setiap soal berikut berdasarkan catatan spesifik dari guru agar kualitasnya lebih baik dari versi sebelumnya.

                Catatan Revisi Guru:
                \"\"\"
                %s
                \"\"\"
                %s
                Daftar Soal yang Harus Direvisi:
                %s

                Aturan wajib:
                1. Pertahankan jumlah soal yang sama (%d soal) dan pertahankan "id" masing-masing soal.
                2. Terapkan catatan revisi guru dengan jelas pada pertanyaan, opsi jawaban, dan pembahasan.
                3. Setiap soal memiliki tepat %d opsi dan tepat 1 opsi isBenar: true.
                4. Kembalikan HANYA JSON valid:
                {"revisi":[{"id":123,"pertanyaan":"...","tingkatKesulitan":"SEDANG","opsi":[{"label":"A","teks":"...","isBenar":true}],"pembahasan":"...","tipsAdaptif":"..."}]}
                """.formatted(req.catatanGuru().strip(), konteks, req.soalTargets().toString(), req.soalTargets().size(), maxOpts);

        JsonNode result = proxy.reviseFromNotes(Long.parseLong(jwt.getSubject()), prompt);
        return ResponseEntity.ok(result);
    }

    @PostMapping("/api/ai/extract-materi")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<JsonNode> extractMaterial(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody ExtractMaterialRequest req) {
        int optionCount = "SD".equals(req.tingkat()) ? 3 : "SMA".equals(req.tingkat()) ? 5 : 4;
        String labels = "SD".equals(req.tingkat()) ? "A, B, C"
                : "SMA".equals(req.tingkat()) ? "A, B, C, D, E" : "A, B, C, D";
        String bodyText = (req.textContent() == null) ? "" : req.textContent();

        String prompt = """
                Anda adalah asisten kurikulum Indonesia untuk jenjang %s.
                Analisis materi "%s" berikut ini, lalu hasilkan JSON valid:
                {"isValidKurikulum":true,"alasanPenolakan":"","mapel":"IPA/Matematika/dll","bagianMateri":[{"judulBagian":"...","ringkasanAI":"...","poinKunci":["..."],"generatedSoal":[{"pertanyaan":"...","tingkatKesulitan":"SEDANG","opsi":[{"label":"A","teks":"...","isBenar":true}],"pembahasan":"..."}]}]}
                Aturan:
                - Buat 1-3 bagianMateri terstruktur.
                - Setiap bagian memiliki 2-3 soal pilihan ganda dengan tepat %d opsi (%s) dan 1 jawaban benar (isBenar: true).
                %s
                """.formatted(req.tingkat(), req.title(), optionCount, labels,
                bodyText.isBlank() ? "" : "Teks materi:\n" + bodyText);

        JsonNode result = proxy.extractMaterial(Long.parseLong(jwt.getSubject()), prompt, req.pdfBase64());
        return ResponseEntity.ok(result);
    }
}
