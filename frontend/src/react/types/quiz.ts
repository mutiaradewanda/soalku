export type ModeLatihan = "ACAK" | "BERWAKTU" | "FOKUS_KELEMAHAN";

export interface OpsiQuiz {
  label: "A" | "B" | "C" | "D" | "E";
  teks: string;
}

export interface SoalQuiz {
  id: number;
  tingkat: "SD" | "SMP" | "SMA";
  kelas?: string;
  mapel?: string;
  bagianMateriId: number;
  topik: string;
  pertanyaan: string;
  opsi: OpsiQuiz[];
  kunciJawabanIndex: number; // 0=A, 1=B, 2=C, 3=D, 4=E
  pembahasan: string;
  kesulitan: "MUDAH" | "SEDANG" | "SULIT";
  tipsAdaptif?: string;
  jembatanKeledai?: string;
  insightKelemahan?: string;
  hasDiagram?: boolean;
}

export interface JawabanUser {
  soalId: number;
  selectedOpsiIndex: number | null;
  isRaguRagu: boolean;
  waktuPengerjaanDetik?: number;
}

export interface SesiLatihan {
  syncId?: string;
  ujianPrivatId?: string | null;
  kunciDirilis?: boolean;
  serverBacked?: boolean;
  ownerId?: string;
  idSesi: string; // e.g. #CBT-BIO-8824
  mode: ModeLatihan;
  tingkat: "SD" | "SMP" | "SMA";
  mapel: string;
  subjek: string;
  waktuDetikSisa: number;
  totalDetik: number;
  daftarSoal: SoalQuiz[];
  jawabanMap: Record<number, JawabanUser>;
  status: "BERLANGSUNG" | "SELESAI";
  skor: number; // 0 - 100
  totalBenar: number;
  totalSalah: number;
  totalRagu: number;
  totalDijawab: number;
  streakBenar: number;
  xpDidapat: number;
  waktuMulai: number;
  waktuBerakhir?: number;
  selisihWaktuServer?: number;
  waktuSelesai?: number;
  totalPelanggaran?: number;
  isAutoSubmitPelanggaran?: boolean;
}
