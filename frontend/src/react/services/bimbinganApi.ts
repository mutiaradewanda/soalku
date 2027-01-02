import { ApiError, apiFetch, getSessionIdentity } from "./apiClient";
import { KodeUndangan, RiwayatPengerjaanSiswa, SiswaBinaan } from "../types/mentor";
import { summarizeStudentTopics, uniqueResults, type TeacherTopicTotal } from "./learningIntegrity";
import { SesiLatihan } from "../types/quiz";

export type Hasil = { tingkat: SiswaBinaan["tingkat"] } & Pick<RiwayatPengerjaanSiswa, "idSesi" | "tanggal" | "mapel" | "topik" | "mode" | "totalSoal" | "totalBenar" | "skor" | "rincianTopik" | "terverifikasi" | "totalPelanggaran" | "isAutoSubmitPelanggaran">;
type Siswa = Pick<SiswaBinaan, "id" | "nama" | "kelas" | "tingkat"> & { riwayatPengerjaan: Hasil[]; catatanGuru?: string; riwayatTerbatas?: boolean; kodeUndanganTerhubung?: string };
export type Catatan = { guruId: string; namaGuru: string; catatan: string; diperbaruiAt: string };
export const BIMBINGAN_CHANGED = "soalku:bimbingan-changed";
export function notifyBimbinganChanged() { window.dispatchEvent(new Event(BIMBINGAN_CHANGED)); }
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
  notifyBimbinganChanged();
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
  const token = getSessionIdentity();
  if (!token) return;
  const prefix = antreanHasil(ownerId);
  try {
    const keys = Object.keys(localStorage).filter((key) => key.startsWith(prefix));
    for (const key of keys) {
      if (getSessionIdentity() !== token) return;
      const body = localStorage.getItem(key);
      // Preserve legacy unsent results, but do not repeatedly offer unverifiable scores to the server.
      const legacyFlag = `soalku_hasil_legacy:${key}`;
      if (localStorage.getItem(legacyFlag)) continue;
      if (body) {
        try { await kirimHasil(key.slice(prefix.length), body, key); }
        catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            console.warn("Hasil lama tersimpan lokal; tidak dapat diimpor sebagai skor server.");
            localStorage.setItem(legacyFlag,"1");
            continue;
          }
          throw error;
        }
      }
    }
  } catch (error) {
    console.warn("Sinkronisasi hasil CBT yang tertunda belum berhasil.", error);
  }
}

export const bimbinganApi = {
  undangan: () => semuaHalaman<KodeUndangan>("/api/mentor/bimbingan/undangan"),
  evaluasi: () => apiFetch<TeacherTopicTotal[]>("/api/mentor/bimbingan/evaluasi"),
  siswa: (page=0) => apiFetch<Siswa[]>(`/api/mentor/bimbingan/siswa?page=${page}`),
  riwayatGuru: (id:string,page:number) => apiFetch<Hasil[]>(`/api/mentor/bimbingan/siswa/${encodeURIComponent(id)}/riwayat?page=${page}`),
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
  putuskan: (kode: string) => apiFetch<void>(`/api/siswa/bimbingan/guru/${encodeURIComponent(kode)}`, {method:"DELETE"}),
  riwayat: () => semuaHalaman<Hasil>("/api/siswa/bimbingan/hasil"),
  catatan: () => semuaHalaman<Catatan>("/api/siswa/bimbingan/catatan"),
  simpanCatatan: (id: string, catatan: string) => apiFetch<void>(`/api/mentor/bimbingan/siswa/${encodeURIComponent(id)}/catatan`, {method: "PUT", body: JSON.stringify({catatan})}),
  hasil: simpanHasil,
};

export function keRiwayat(rows:Hasil[]):RiwayatPengerjaanSiswa[] {return uniqueResults(rows).map((hasil) => ({
    ...hasil,
    id: hasil.idSesi,
    tanggal: new Date(hasil.tanggal).toLocaleDateString("id-ID"),
    totalSalah: hasil.totalSoal - hasil.totalBenar,
    akurasi: hasil.skor,
    status: hasil.skor >= 70 ? "Lulus" : "Remedial",
  }));}

export function keSiswaBinaan(siswa: Siswa): SiswaBinaan {
  const riwayatPengerjaan=keRiwayat(siswa.riwayatPengerjaan);
  const terakhir = riwayatPengerjaan[0];
  const summary = summarizeStudentTopics(riwayatPengerjaan.map(row => ({...row,tingkat:row.tingkat??siswa.tingkat})));
  return {
    ...siswa,
    riwayatPengerjaan,
    avatarColor: siswa.tingkat === "SD" ? "bg-amber-500" : "bg-[#84A282]",
    totalLatihan: summary.totalLatihan,
    akurasiRataRata: summary.akurasiRataRata,
    topikKelemahan: summary.topikKelemahan,
    statusRemedial: summary.statusRemedial,
    catatanGuru: siswa.catatanGuru ?? "",
    terakhirAktif: terakhir?.tanggal ?? "Terhubung",
  };
}
