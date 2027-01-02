package id.soalku.bimbingan;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

final class TimedCbtDtos {
    private TimedCbtDtos() {}

    record Start(
            @NotNull BimbinganDtos.Tingkat tingkat,
            @NotBlank @Size(max = 150) String mapel,
            @NotBlank @Size(max = 255) String subjek,
            @NotEmpty @Size(max = 50) List<@NotNull @Valid Question> daftarSoal, BimbinganDtos.Mode mode) {}

    record Option(@NotBlank @Pattern(regexp = "[A-E]") String label,
                  @NotBlank @Size(max = 5000) String teks) {}

    record Question(
            @Positive long id,
            @NotNull BimbinganDtos.Tingkat tingkat,
            long bagianMateriId,
            @NotBlank @Size(max = 1000) String topik,
            @NotBlank @Size(max = 12000) String pertanyaan,
            @NotNull @Size(min = 2, max = 5) List<@NotNull @Valid Option> opsi,
            @NotNull @Min(0) @Max(4) Integer kunciJawabanIndex,
            @Size(max = 12000) String pembahasan,
            @NotBlank @Pattern(regexp = "MUDAH|SEDANG|SULIT") String kesulitan,
            @Size(max = 6000) String tipsAdaptif,
            @Size(max = 6000) String jembatanKeledai,
            @Size(max = 6000) String insightKelemahan,
            Boolean hasDiagram) {}

    record Draft(@Min(0) @Max(4) Integer selectedOpsiIndex, Boolean isRaguRagu) {}

    record Answer(Integer selectedOpsiIndex, boolean isRaguRagu) {}

    record Violation(@Min(1) @Max(3) int totalPelanggaran) {}

    record Finish(boolean isAutoSubmitPelanggaran, @Min(0) @Max(3) int totalPelanggaran) {}

    record Weakness(Question soal, String mapel, int countSalah, Instant lastSalahAt) {}

    record Session(
            UUID id, BimbinganDtos.Tingkat tingkat, String mapel, String subjek, BimbinganDtos.Mode mode,
            List<Question> daftarSoal, Map<Long, Answer> jawaban, Instant mulaiAt,
            Instant berakhirAt, Instant serverTime, Instant selesaiAt,
            int totalPelanggaran, boolean isAutoSubmitPelanggaran, UUID ujianPrivatId, boolean kunciDirilis) {
        Session(UUID id,BimbinganDtos.Tingkat tingkat,String mapel,String subjek,BimbinganDtos.Mode mode,List<Question> daftarSoal,Map<Long,Answer> jawaban,Instant mulaiAt,Instant berakhirAt,Instant serverTime,Instant selesaiAt,int totalPelanggaran,boolean isAutoSubmitPelanggaran){this(id,tingkat,mapel,subjek,mode,daftarSoal,jawaban,mulaiAt,berakhirAt,serverTime,selesaiAt,totalPelanggaran,isAutoSubmitPelanggaran,null,true);}
    }
}
