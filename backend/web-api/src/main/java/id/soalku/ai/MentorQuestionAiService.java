package id.soalku.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class MentorQuestionAiService {
    private final GeminiProperties properties;
    private final HttpClient client;
    private final ObjectMapper json;

    public MentorQuestionAiService(GeminiProperties properties, ObjectMapper json) {
        this.properties = properties;
        this.json = json;
        this.client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    public record GenerateRequest(String pembahasan, String mataPelajaran, String tingkat, String topik, int jumlahSoal) {}

    public record OpsiDto(String label, String teks, boolean isBenar) {}

    public record SoalDto(
            Long id,
            String pertanyaan,
            String tingkatKesulitan,
            List<OpsiDto> opsi,
            String pembahasan,
            String tipsAdaptif
    ) {}

    public record ReviseTargetDto(
            Long id,
            String mataPelajaran,
            String tingkat,
            String topik,
            String pertanyaan,
            String tingkatKesulitan,
            List<OpsiDto> opsi,
            String pembahasan
    ) {}

    public record ReviseRequest(List<ReviseTargetDto> soalTargets, String catatanGuru, String konteksPembahasan) {}

    public record QuestionsResponse(List<SoalDto> soal) {}

    public QuestionsResponse generate(GenerateRequest req) {
        int count = Math.max(1, Math.min(25, req.jumlahSoal() <= 0 ? 5 : req.jumlahSoal()));
        String tingkat = normalizeTingkat(req.tingkat());
        int maxOpts = optionCount(tingkat);
        String labels = optionLabels(maxOpts);
        String topic = (req.topik() == null || req.topik().isBlank()) ? req.mataPelajaran() + " " + tingkat : req.topik().strip();
        String pembahasan = req.pembahasan() == null ? "" : req.pembahasan().strip();
        if (pembahasan.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Pembahasan materi wajib diisi.");
        }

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
                """.formatted(tingkat, req.mataPelajaran(), count, topic, pembahasan.substring(0, Math.min(pembahasan.length(), 12000)), maxOpts, labels, tingkat);

        JsonNode root = callGeminiJson(prompt);
        List<SoalDto> items = parseSoalArray(root.path("soal"), maxOpts);
        if (items.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI tidak mengembalikan soal yang valid.");
        }
        return new QuestionsResponse(items.size() > count ? items.subList(0, count) : items);
    }

    public QuestionsResponse revise(ReviseRequest req) {
        if (req.soalTargets() == null || req.soalTargets().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Pilih minimal 1 soal untuk direvisi.");
        }
        if (req.catatanGuru() == null || req.catatanGuru().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Catatan revisi guru wajib diisi.");
        }

        String tingkat = normalizeTingkat(req.soalTargets().get(0).tingkat());
        int maxOpts = optionCount(tingkat);
        String serializedTargets;
        try {
            serializedTargets = json.writeValueAsString(req.soalTargets());
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Data soal tidak valid.");
        }

        String konteks = (req.konteksPembahasan() == null || req.konteksPembahasan().isBlank())
                ? ""
                : "\nKonteks Pembahasan Guru:\n\"\"\"\n" + req.konteksPembahasan().substring(0, Math.min(req.konteksPembahasan().length(), 6000)) + "\n\"\"\"\n";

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
                """.formatted(req.catatanGuru().strip(), konteks, serializedTargets, req.soalTargets().size(), maxOpts);

        JsonNode root = callGeminiJson(prompt);
        List<SoalDto> items = parseSoalArray(root.path("revisi"), maxOpts);
        if (items.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "AI gagal merevisi soal.");
        }
        return new QuestionsResponse(items);
    }

    private JsonNode callGeminiJson(String prompt) {
        if (!properties.configured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "GEMINI_API_KEY belum dikonfigurasi di server.");
        }

        var models = new LinkedHashSet<String>();
        models.add(properties.model());
        models.add("gemini-2.5-flash");
        models.add("gemini-2.5-flash-lite");

        int lastStatus = 502;
        for (String model : models) {
            try {
                var endpoint = properties.baseUrl().resolve("models/" + model + ":generateContent");
                byte[] payload = json.writeValueAsBytes(Map.of("contents", List.of(Map.of("parts", List.of(Map.of("text", prompt))))));
                var http = HttpRequest.newBuilder(endpoint)
                        .timeout(properties.timeout())
                        .header("Content-Type", "application/json")
                        .header("x-goog-api-key", properties.apiKey())
                        .POST(HttpRequest.BodyPublishers.ofByteArray(payload))
                        .build();

                HttpResponse<byte[]> response = client.send(http, ignored -> new BoundedResponseBody());
                lastStatus = response.statusCode();
                if (lastStatus == 404 || lastStatus == 400) {
                    continue;
                }
                if (lastStatus != 200) {
                    continue;
                }

                JsonNode body = json.readTree(response.body());
                String rawText = body.path("candidates").path(0).path("content").path("parts").path(0).path("text").asText("");
                String cleaned = rawText.replaceAll("(?im)^```json", "").replaceAll("(?im)^```", "").replaceAll("(?im)```$", "").trim();
                int first = cleaned.indexOf('{');
                int last = cleaned.lastIndexOf('}');
                if (first != -1 && last > first) {
                    return json.readTree(cleaned.substring(first, last + 1));
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT, "Permintaan ke AI dibatalkan.");
            } catch (Exception ignored) {
                lastStatus = 502;
            }
        }
        throw new ResponseStatusException(
                lastStatus == 429 ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.BAD_GATEWAY,
                "Gagal menghubungi layanan Gemini AI (HTTP " + lastStatus + ")."
        );
    }

    private List<SoalDto> parseSoalArray(JsonNode arrayNode, int maxOpts) {
        if (!arrayNode.isArray()) return List.of();
        String[] labels = {"A", "B", "C", "D", "E"};
        List<SoalDto> result = new ArrayList<>();
        for (JsonNode node : arrayNode) {
            Long id = node.hasNonNull("id") ? node.get("id").asLong() : null;
            String pertanyaan = node.path("pertanyaan").asText("").trim();
            if (pertanyaan.isEmpty()) continue;

            String diff = node.path("tingkatKesulitan").asText("SEDANG").toUpperCase();
            if (!diff.equals("MUDAH") && !diff.equals("SULIT")) diff = "SEDANG";

            List<OpsiDto> opsiList = new ArrayList<>();
            JsonNode rawOpsi = node.path("opsi");
            if (rawOpsi.isArray()) {
                for (int i = 0; i < Math.min(rawOpsi.size(), maxOpts); i++) {
                    JsonNode o = rawOpsi.get(i);
                    String teks = o.path("teks").asText("").trim();
                    if (!teks.isEmpty()) {
                        opsiList.add(new OpsiDto(labels[opsiList.size()], teks, o.path("isBenar").asBoolean(false)));
                    }
                }
            }
            if (!opsiList.isEmpty() && opsiList.stream().noneMatch(OpsiDto::isBenar)) {
                OpsiDto first = opsiList.get(0);
                opsiList.set(0, new OpsiDto(first.label(), first.teks(), true));
            }
            String pembahasan = node.path("pembahasan").asText("Pembahasan sesuai materi.").trim();
            String tips = node.hasNonNull("tipsAdaptif") ? node.get("tipsAdaptif").asText().trim() : null;
            result.add(new SoalDto(id, pertanyaan, diff, opsiList, pembahasan, tips));
        }
        return result;
    }

    private static String normalizeTingkat(String tingkat) {
        if ("SD".equalsIgnoreCase(tingkat)) return "SD";
        if ("SMA".equalsIgnoreCase(tingkat)) return "SMA";
        return "SMP";
    }

    private static int optionCount(String tingkat) {
        return switch (tingkat) {
            case "SD" -> 3;
            case "SMA" -> 5;
            default -> 4;
        };
    }

    private static String optionLabels(int count) {
        return switch (count) {
            case 3 -> "A, B, C";
            case 5 -> "A, B, C, D, E";
            default -> "A, B, C, D";
        };
    }
}
