export type StatusReview = "MENUNGGU" | "DISETUJUI" | "DITOLAK";

export interface OpsiReview {
  label: string;
  teks: string;
  isBenar: boolean;
}

export interface SoalReview {
  id: number;
  pertanyaan: string;
  tingkat: "SD" | "SMP" | "SMA";
  mataPelajaran: string;
  topik: string;
  modulAsal: string;
  tingkatKesulitan: "MUDAH" | "SEDANG" | "SULIT";
  opsi: OpsiReview[];
  pembahasan: string;
  tipsAdaptif?: string;
  aiConfidence: number; // e.g. 96 (%)
  statusReview: StatusReview;
  catatanReviewer?: string;
  tanggalDibuat: string;
  reviewer?: string;
}

export interface RiwayatPengerjaanSiswa {
  id: string;
  idSesi: string;
  tingkat?: "SD" | "SMP" | "SMA";
  tanggal: string;
  mapel: string;
  topik: string;
  mode: string;
  skor: number;
  totalSoal: number;
  totalBenar: number;
  totalSalah: number;
  rincianTopik?: {topik:string;totalSoal:number;totalBenar:number}[];
  terverifikasi?: boolean;
  totalPelanggaran?: number;
  isAutoSubmitPelanggaran?: boolean;
  akurasi: number;
  status: "Lulus" | "Remedial" | "Cukup";
}

export interface SiswaBinaan {
  id: string;
  nama: string;
  kelas: string;
  tingkat: "SD" | "SMP" | "SMA";
  avatarColor: string;
  totalLatihan: number;
  akurasiRataRata: number;
  topikKelemahan: string;
  statusRemedial: "Perlu Remedial" | "Bimbingan" | "Tuntas";
  catatanGuru: string;
  terakhirAktif: string;
  kodeUndanganTerhubung?: string;
  kodeUndanganList?: string[];
  guruPembimbing?: string;
  guruEmail?: string;
  guruId?: string;
  riwayatPengerjaan?: RiwayatPengerjaanSiswa[];
  riwayatTerbatas?: boolean;
}

export interface KodeUndangan {
  id: string;
  kode: string;
  status: "AKTIF" | "DIGUNAKAN" | "KEDALUWARSA" | "DICABUT";
  expiredAt: string;
  dibuatOleh: string;
  guruEmail?: string;
  guruId?: string;
  targetTingkat: "SD" | "SMP" | "SMA" | "SEMUA";
  tipeTiket?: "WALI_KELAS" | "GURU_MAPEL";
  mapelTiket?: string;
  kelasTiket?: string;
  targetBab?: string;
  totalDipakai: number;
}

export interface TopikEvaluasi {
  id: number;
  bagianMateriId: number;
  namaTopik: string;
  mataPelajaran: string;
  tingkat: "SD" | "SMP" | "SMA";
  totalDikerjakan: number;
  totalBenar: number;
  persentaseAkurasi: number;
  statusPenguasaan: "Perlu Remedial" | "Perlu Penguatan" | "Tuntas & Sangat Baik";
  rekomendasiAksi: string;
  tipsPenguatan: string;
}