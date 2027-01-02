package id.soalku.bimbingan;

import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

final class BimbinganDtos {
    enum Tingkat { SD, SMP, SMA, SEMUA }
    enum Tipe { WALI_KELAS, GURU_MAPEL }
    enum Mode { ACAK, BERWAKTU, FOKUS_KELEMAHAN }

    record Buat(@NotNull Tingkat targetTingkat, @NotNull Tipe tipeTiket,
                @Size(max = 150) String mapelTiket, @Size(max = 80) String kelasTiket,
                @Size(max = 255) String targetBab, UUID requestId) {}

    record Hubungkan(@NotBlank @Size(max = 50) String kode, @NotNull Tingkat tingkat,
                     @NotBlank @Size(max = 80) String kelas) {}

    record SimpanHasil(@NotNull Tingkat tingkat, @NotNull Mode mode,
                      @NotBlank @Size(max = 150) String mapel, @NotBlank @Size(max = 255) String topik,
                      @NotNull @Min(1) @Max(1000) Integer totalSoal, @NotNull @Min(0) Integer totalBenar) {}

    record Tiket(UUID id, String kode, String status, Instant expiredAt, String dibuatOleh,
                 String guruEmail, String guruId, String targetTingkat, String tipeTiket,
                 String mapelTiket, String kelasTiket, String targetBab, int totalDipakai) {}

    record EvaluasiTopik(String tingkat, String mapel, String topik, long totalSoal, long totalBenar) {}

    record RincianTopik(String topik, int totalSoal, int totalBenar) {}

    record Hasil(String idSesi, Instant tanggal, String tingkat, String mapel, String topik, String mode,
                 int totalSoal, int totalBenar, int skor, List<RincianTopik> rincianTopik, boolean terverifikasi,
                 int totalPelanggaran, boolean isAutoSubmitPelanggaran) {
        Hasil(String idSesi, Instant tanggal, String tingkat, String mapel, String topik, String mode,
              int totalSoal, int totalBenar, int skor, List<RincianTopik> rincianTopik, boolean terverifikasi) {
            this(idSesi, tanggal, tingkat, mapel, topik, mode, totalSoal, totalBenar, skor, rincianTopik, terverifikasi, 0, false);
        }
    }

    record Siswa(String id, String nama, String tingkat, String kelas, String catatanGuru,
                 List<Hasil> riwayatPengerjaan, boolean riwayatTerbatas, String kodeUndanganTerhubung) {
        Siswa(String id, String nama, String tingkat, String kelas, String catatanGuru,
              List<Hasil> riwayatPengerjaan, boolean riwayatTerbatas) {
            this(id, nama, tingkat, kelas, catatanGuru, riwayatPengerjaan, riwayatTerbatas, null);
        }
    }

    record SimpanCatatan(@NotNull @Size(max = 4000) String catatan) {}
    record Catatan(String guruId, String namaGuru, String catatan, Instant diperbaruiAt) {}
}
