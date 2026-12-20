import { apiFetch, getToken } from "./apiClient";
import { KodeUndangan, RiwayatPengerjaanSiswa, SiswaBinaan } from "../types/mentor";
import { SesiLatihan } from "../types/quiz";

type Hasil = Pick<RiwayatPengerjaanSiswa, "idSesi" | "tanggal" | "mapel" | "topik" | "mode" | "totalSoal" | "totalBenar" | "skor">;
type Siswa = Pick<SiswaBinaan, "id" | "nama" | "kelas" | "tingkat"> & { riwayatPengerjaan: Hasil[] };
type BuatTiket = Pick<KodeUndangan, "targetTingkat" | "tipeTiket" | "mapelTiket" | "kelasTiket" | "targetBab"> & { requestId: string };

async function semuaHalaman<T>(endpoint: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 0; ; page++) {
    const batch = await apiFetch<T[]>(`${endpoint}?page=${page}`);
    items.push(...batch);
    if (batch.length < 50) return items;
  }
}

function antreanHasil(ownerId: string) {
  return `soalku_hasil_tertunda:${ownerId}:`;
}

async function kirimHasil(id: string, body: string, storageKey: string) {
  await apiFetch<void>(`/api/siswa/bimbingan/hasil/${encodeURIComponent(id)}`, {
    method: "PUT",
    body,
  });
  try {
    localStorage.removeItem(storageKey);
  } catch (error) {
    console.warn("Gagal membersihkan hasil CBT dari antrean browser.", error);
  }
}

async function simpanHasil(id: string, ownerId: string, sesi: SesiLatihan) {
  const body = JSON.stringify({
    tingkat: sesi.tingkat,
    mode: sesi.mode,
    mapel: (sesi.mapel.trim() || "Latihan").slice(0, 150),
    topik: (sesi.daftarSoal[0]?.topik?.trim() || sesi.subjek.trim() || "Latihan").slice(0, 255),
    totalSoal: sesi.daftarSoal.length,
    totalBenar: sesi.totalBenar,
  });
  const storageKey = antreanHasil(ownerId) + id;
  try {
    localStorage.setItem(storageKey, body);
  } catch (error) {
    console.warn("Gagal menyimpan cadangan hasil CBT di browser.", error);
  }
  await kirimHasil(id, body, storageKey);
}

export async function kirimHasilTertunda(ownerId: string) {
  const token = getToken();
  if (!token) return;
  const prefix = antreanHasil(ownerId);
  try {
    const keys = Object.keys(localStorage).filter((key) => key.startsWith(prefix));
    for (const key of keys) {
      if (getToken() !== token) return;
      const body = localStorage.getItem(key);
      if (body) await kirimHasil(key.slice(prefix.length), body, key);
    }
  } catch (error) {
    console.warn("Sinkronisasi hasil CBT yang tertunda belum berhasil.", error);
  }
}

export const bimbinganApi = {
  undangan: () => semuaHalaman<KodeUndangan>("/api/mentor/bimbingan/undangan"),
  siswa: () => semuaHalaman<Siswa>("/api/mentor/bimbingan/siswa"),
  guru: () => semuaHalaman<KodeUndangan>("/api/siswa/bimbingan/guru"),
  buat: (body: BuatTiket) => apiFetch<KodeUndangan>("/api/mentor/bimbingan/undangan", {
    method: "POST",
    body: JSON.stringify(body),
  }),
  cabut: (id: string) => apiFetch<void>(`/api/mentor/bimbingan/undangan/${encodeURIComponent(id)}`, {
    method: "DELETE",
  }),
  hubungkan: (kode: string, tingkat: SiswaBinaan["tingkat"], kelas: string) =>
    apiFetch<KodeUndangan>("/api/siswa/bimbingan/hubungkan", {
      method: "POST",
      body: JSON.stringify({ kode, tingkat, kelas }),
    }),
  hasil: simpanHasil,
};

export function keSiswaBinaan(siswa: Siswa): SiswaBinaan {
  const riwayatPengerjaan: RiwayatPengerjaanSiswa[] = siswa.riwayatPengerjaan.map((hasil) => ({
    ...hasil,
    id: hasil.idSesi,
    tanggal: new Date(hasil.tanggal).toLocaleDateString("id-ID"),
    totalSalah: hasil.totalSoal - hasil.totalBenar,
    akurasi: hasil.skor,
    status: hasil.skor >= 70 ? "Lulus" : "Remedial",
  }));
  const terakhir = riwayatPengerjaan[0];
  const totalSoal = riwayatPengerjaan.reduce((sum, hasil) => sum + hasil.totalSoal, 0);
  const totalBenar = riwayatPengerjaan.reduce((sum, hasil) => sum + hasil.totalBenar, 0);
  return {
    ...siswa,
    riwayatPengerjaan,
    avatarColor: siswa.tingkat === "SD" ? "bg-amber-500" : "bg-[#84A282]",
    totalLatihan: riwayatPengerjaan.length,
    akurasiRataRata: totalSoal ? Math.round(100 * totalBenar / totalSoal) : 0,
    topikKelemahan: riwayatPengerjaan.find((hasil) => hasil.skor < 70)?.topik ?? "Belum ada topik remedial",
    statusRemedial: !terakhir ? "Bimbingan" : terakhir.skor >= 70 ? "Tuntas" : "Perlu Remedial",
    catatanGuru: "",
    terakhirAktif: terakhir?.tanggal ?? "Terhubung",
  };
}
