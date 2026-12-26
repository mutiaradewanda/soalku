import React, { createContext, useContext, useState, useEffect, useMemo } from "react";
import { useAuth } from "./AuthContext";
import { ApiError } from "../services/apiClient";
import { aggregateTopics } from "../services/learningIntegrity";
import { bimbinganApi, keSiswaBinaan, BIMBINGAN_CHANGED, notifyBimbinganChanged } from "../services/bimbinganApi";

const isBackendUnavailable = (error: unknown): boolean => {
  if (error instanceof ApiError) {
    return [0, 404, 405, 502, 503, 504].includes(error.status);
  }
  return true;
};

const LOCAL_TIKET_KEY = "soalku_local_tiket_guru";

const loadLocalTiketList = (): KodeUndangan[] => {
  try {
    const raw = localStorage.getItem(LOCAL_TIKET_KEY);
    const list: KodeUndangan[] = raw ? JSON.parse(raw) : [];
    return list.map((t) => ({
      ...t,
      expiredAt:
        t.expiredAt && !Number.isNaN(Date.parse(t.expiredAt))
          ? t.expiredAt
          : new Date(Date.now() + 7 * 86400 * 1000).toISOString(),
    }));
  } catch {
    return [];
  }
};

const saveLocalTiketList = (list: KodeUndangan[]) => {
  try {
    localStorage.setItem(LOCAL_TIKET_KEY, JSON.stringify(list));
  } catch { }
};
import {
  SoalReview,
  SiswaBinaan,
  KodeUndangan,
  TopikEvaluasi,
  StatusReview,
} from "../types/mentor";

interface MentorContextType {
  soalList: SoalReview[];
  siswaList: SiswaBinaan[];
  kodeUndanganList: KodeUndangan[];
  siswaBinaanServer: SiswaBinaan[];
  guruTerhubung: KodeUndangan[];
  bimbinganError: string | null;
  topikEvaluasiList: TopikEvaluasi[];

  // Soal Review Actions
  addGeneratedSoalBatch: (items: SoalReview[]) => void;
  replaceRevisedSoal: (revisedItems: SoalReview[]) => void;
  approveSoal: (soalId: number, reviewer?: string) => void;
  rejectSoal: (soalId: number, alasan: string, reviewer?: string) => void;
  editSoal: (soalId: number, updatedData: Partial<SoalReview>) => void;
  bulkApproveSoal: (soalIds: number[], reviewer?: string) => void;
  bulkRejectSoal: (soalIds: number[], alasan: string, reviewer?: string) => void;
  resetBankSoal: () => void;

  // Siswa Binaan Actions
  updateCatatanSiswa: (siswaId: string, catatan: string) => Promise<void>;
  updateStatusRemedial: (siswaId: string, status: "Perlu Remedial" | "Bimbingan" | "Tuntas") => void;
  catatHasilRemedial: (
    siswaNama: string,
    topikNama: string,
    skor: number
  ) => { isLulus: boolean; message: string };
  catatAktivitasSiswa: (
    siswaNama: string,
    sesi: {
      idSesi: string;
      tingkat: "SD" | "SMP" | "SMA";
      mapel: string;
      mode: string;
      skor: number;
      totalBenar: number;
      totalSalah: number;
      totalSoal: number;
      topik?: string;
    }
  ) => void;
  getSiswaByNama: (nama: string) => SiswaBinaan | undefined;

  // Kode Undangan Actions
  createKodeUndangan: (request: Parameters<typeof bimbinganApi.buat>[0]) => Promise<KodeUndangan>;
  deleteKodeUndangan: (id: string) => Promise<void>;
  salinKodeUndangan: (kode: string) => Promise<boolean>;
  redeemKodeUndangan: (kode: string, tingkat: SiswaBinaan["tingkat"]) => Promise<KodeUndangan>;
  removeConnectedGuru: (kode: string) => void;

  // Helper getters
  getPendingCount: () => number;
  getApprovedCount: () => number;
  getRejectedCount: () => number;
}

const STORAGE_KEY_SOAL = "soalku_bank_soal_review";
const STORAGE_KEY_SISWA = "soalku_siswa_binaan";
const STORAGE_KEY_TOPIK = "soalku_mentor_topik_evaluasi";

const INITIAL_SOAL_LIST: SoalReview[] = [];
const INITIAL_SISWA_LIST: SiswaBinaan[] = [];
const INITIAL_TOPIK_EVALUASI: TopikEvaluasi[] = [];

const MentorContext = createContext<MentorContextType | undefined>(undefined);

function simpanKoneksiLokal(tiket: KodeUndangan[]) {
  const koneksi = tiket.map((item) => ({ ...item, guru: item.dibuatOleh }));
  localStorage.setItem("soalku_connected_teachers", JSON.stringify(koneksi));
  if (koneksi.length) {
    localStorage.setItem("soalku_connected_teacher", JSON.stringify(koneksi[0]));
  } else {
    localStorage.removeItem("soalku_connected_teacher");
  }
}

export const MentorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [soalList, setSoalList] = useState<SoalReview[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SOAL);
      if (saved) {
        const parsed: SoalReview[] = JSON.parse(saved);
        // Hapus soal mock/dummy bawaan
        return parsed.filter((s) => ![7, 9, 12, 13, 14, 15, 16, 17, 18].includes(s.id));
      }
      return INITIAL_SOAL_LIST;
    } catch {
      return INITIAL_SOAL_LIST;
    }
  });

  const [siswaList, setSiswaList] = useState<SiswaBinaan[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SISWA);
      if (saved) {
        const parsed: SiswaBinaan[] = JSON.parse(saved);
        const dummyNames = [
          "arya pratama",
          "mutiara dewanda",
          "dzaky ahsanal",
          "raffi azzaky",
          "mohammad thoriq",
          "adit pratama",
        ];
        return parsed.filter((s) => {
          if (["sis-1", "sis-2", "sis-3", "sis-4", "sis-5", "sis-6"].includes(s.id)) return false;
          if (
            dummyNames.includes(s.nama.toLowerCase().trim()) &&
            (!s.kodeUndanganTerhubung || s.kodeUndanganTerhubung === "GURU-SMP-2026" || s.kodeUndanganTerhubung === "GURU-SD-2026")
          ) {
            return false;
          }
          return true;
        });
      }
      return INITIAL_SISWA_LIST;
    } catch {
      return INITIAL_SISWA_LIST;
    }
  });

  const { user } = useAuth();
  const [bimbingan, setBimbingan] = useState<{
    owner: string;
    kodeUndangan: KodeUndangan[];
    siswa: SiswaBinaan[];
    guru: KodeUndangan[];
    offline?: boolean;
    currentStudent?: SiswaBinaan;
  } | null>(null);
  const [bimbinganError, setBimbinganError] = useState<string | null>(null);
  const aktif = bimbingan?.owner === user?.id ? bimbingan : null;
  const kodeUndanganList = aktif?.kodeUndangan ?? [];
  const guruTerhubung = aktif?.guru ?? [];

  const siswaBinaanServer = useMemo(() => {
    if (!user || user.role !== "guru") return [];
    const baseList = aktif?.offline
      ? siswaList.filter((s) => {
        const teacherCodes = new Set(kodeUndanganList.map((k) => k.kode.toUpperCase()));
        const studentCodes = [
          ...(s.kodeUndanganList || []),
          ...(s.kodeUndanganTerhubung ? [s.kodeUndanganTerhubung] : []),
        ].map((c) => c.toUpperCase());
        const matchesTicket = studentCodes.some((c) => teacherCodes.has(c));
        const matchesTeacher =
          (s.guruId && s.guruId === user.id) ||
          (s.guruEmail && (user as any).email && s.guruEmail.toLowerCase() === (user as any).email.toLowerCase()) ||
          (s.guruPembimbing && s.guruPembimbing.toLowerCase().trim() === user.name.toLowerCase().trim());
        let matchesLocalConn = false;
        try {
          const raw = localStorage.getItem("soalku_connected_teachers");
          if (raw) {
            const conns: any[] = JSON.parse(raw);
            matchesLocalConn = conns.some((c) => {
              if (!c?.kode || !teacherCodes.has(String(c.kode).toUpperCase())) return false;
              if (c.studentName) {
                return (
                  s.nama.toLowerCase().trim() === String(c.studentName).toLowerCase().trim() ||
                  s.nama.toLowerCase().includes(String(c.studentName).toLowerCase().trim())
                );
              }
              return !c.targetTingkat || c.targetTingkat === "SEMUA" || c.targetTingkat === s.tingkat;
            });
          }
        } catch { }
        return matchesTicket || matchesTeacher || matchesLocalConn;
      })
      : (aktif?.siswa ?? []);
    return baseList;
  }, [aktif, user, siswaList, kodeUndanganList]);

  useEffect(() => {
    let active = true;
    let sequence = 0;
    setBimbinganError(null);

    if (!user) return;
    const refresh = async () => {
      const request = ++sequence;
      try {
        const result = user.role === "guru"
          ? await Promise.all([bimbinganApi.undangan(), bimbinganApi.siswa()]).then(([kodeUndangan, siswa]) => ({owner: user.id, kodeUndangan, siswa: siswa.map(keSiswaBinaan), guru: [] as KodeUndangan[]}))
          : await Promise.all([bimbinganApi.guru(), bimbinganApi.riwayat(), bimbinganApi.catatan()]).then(([guru, riwayatPengerjaan, notes]) => {
              const tingkat = user.role.toUpperCase() as SiswaBinaan["tingkat"];
              const currentStudent = keSiswaBinaan({id: user.id, nama: user.name, kelas: user.grade, tingkat, riwayatPengerjaan,
                catatanGuru: notes.map(note => `${note.namaGuru}: ${note.catatan}`).join("\n\n")});
              return {owner: user.id, kodeUndangan: [], siswa: [], guru, currentStudent: {...currentStudent,
                guruPembimbing: guru[0]?.dibuatOleh, kodeUndanganList: guru.map(item => item.kode)}};
            });
        if (active && request === sequence) {
          setBimbingan(result);
          if (user.role !== "guru") simpanKoneksiLokal(result.guru);
          setBimbinganError(null);
        }
      } catch (error) {
        if (active && request === sequence) {
          if (isBackendUnavailable(error) && user.token.startsWith("local_token_")) {
            setBimbinganError(null);
            if (user.role === "guru") {
              const localTickets = loadLocalTiketList().filter(
                (k) =>
                  k.guruId === user.id ||
                  ((user as any).email && k.guruEmail?.toLowerCase() === (user as any).email.toLowerCase()) ||
                  k.dibuatOleh?.toLowerCase().trim() === user.name.toLowerCase().trim()
              );
              setBimbingan({ owner: user.id, kodeUndangan: localTickets, siswa: [], guru: [], offline: true });
            } else {
              try {
                const raw = localStorage.getItem("soalku_connected_teachers");
                const localConns: any[] = raw ? JSON.parse(raw) : [];
                const seenCodes = new Set<string>();
                let hasWaliKelas = false;
                const seenMapelGuru = new Set<string>();
                const dedupedConns = localConns.filter((c) => {
                  const codeKey = String(c?.kode || "").toUpperCase();
                  if (!codeKey || seenCodes.has(codeKey)) return false;
                  if (c.tipeTiket === "WALI_KELAS") {
                    if (hasWaliKelas) return false;
                    hasWaliKelas = true;
                  } else if (c.tipeTiket === "GURU_MAPEL") {
                    const mgKey = `${String(c.guru || "").toLowerCase().trim()}::${String(c.mapelTiket || "").toLowerCase().trim()}`;
                    if (seenMapelGuru.has(mgKey)) return false;
                    seenMapelGuru.add(mgKey);
                  }
                  seenCodes.add(codeKey);
                  return true;
                });
                if (dedupedConns.length !== localConns.length) {
                  localStorage.setItem("soalku_connected_teachers", JSON.stringify(dedupedConns));
                }
                const localGuru: KodeUndangan[] = dedupedConns.map((c, idx) => ({
                  id: `local-${c.kode}-${idx}`,
                  kode: c.kode,
                  dibuatOleh: c.guru || "Guru Pembimbing",
                  guruEmail: c.guruEmail,
                  guruId: c.guruId,
                  targetTingkat: c.targetTingkat || "SEMUA",
                  tipeTiket: c.tipeTiket,
                  mapelTiket: c.mapelTiket,
                  kelasTiket: c.kelasTiket,
                  targetBab: c.targetBab,
                  status: "AKTIF",
                  totalDipakai: 1,
                  expiredAt: c.expiredAt || new Date(Date.now() + 7 * 86400 * 1000).toISOString(),
                }));
                setBimbingan({ owner: user.id, kodeUndangan: [], siswa: [], guru: localGuru, offline: true });
              } catch {
                setBimbingan({ owner: user.id, kodeUndangan: [], siswa: [], guru: [], offline: true });
              }
            }
          } else {
            setBimbinganError(error instanceof Error ? error.message : "Gagal memuat data bimbingan.");
          }
        }
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(BIMBINGAN_CHANGED, refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      window.removeEventListener(BIMBINGAN_CHANGED, refresh);
    };
  }, [user]);

  const [localTopikEvaluasiList, setTopikEvaluasiList] = useState<TopikEvaluasi[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TOPIK);
      if (saved) {
        const parsed: TopikEvaluasi[] = JSON.parse(saved);
        return parsed.filter((t) => ![1, 2, 3, 4, 5].includes(t.id));
      }
      return INITIAL_TOPIK_EVALUASI;
    } catch {
      return INITIAL_TOPIK_EVALUASI;
    }
  });

  // Sync to LocalStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_SOAL, JSON.stringify(soalList));
  }, [soalList]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_SISWA, JSON.stringify(siswaList));
  }, [siswaList]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_TOPIK, JSON.stringify(localTopikEvaluasiList));
  }, [localTopikEvaluasiList]);

  const currentStudent = aktif?.currentStudent;
  const topikEvaluasiList = useMemo(() => {
    if (!user) return [];
    if (user.token.startsWith("local_token_")) return localTopikEvaluasiList;
    const students = user.role === "guru" ? siswaBinaanServer : currentStudent ? [currentStudent] : [];
    return aggregateTopics(students.flatMap(student => (student.riwayatPengerjaan ?? []).map(row => ({
      ...row, idSesi: `${student.id}:${row.idSesi}`, tingkat: row.tingkat ?? student.tingkat,
    }))));
  }, [user, currentStudent, siswaBinaanServer, localTopikEvaluasiList]);

  // Actions
  const addGeneratedSoalBatch = (items: SoalReview[]) => {
    if (items.length === 0) return;
    setSoalList((prev) => [...items, ...prev]);
  };

  const replaceRevisedSoal = (revisedItems: SoalReview[]) => {
    if (revisedItems.length === 0) return;
    const revMap = new Map(revisedItems.map((item) => [item.id, item]));
    setSoalList((prev) => prev.map((s) => revMap.get(s.id) ?? s));
  };

  const approveSoal = (soalId: number, reviewer: string = "Bu Ratna Kumalasari, S.Pd.") => {
    setSoalList((prev) =>
      prev.map((s) =>
        s.id === soalId
          ? {
            ...s,
            statusReview: "DISETUJUI",
            reviewer,
          }
          : s
      )
    );
  };

  const rejectSoal = (
    soalId: number,
    alasan: string,
    reviewer: string = "Bu Ratna Kumalasari, S.Pd."
  ) => {
    setSoalList((prev) =>
      prev.map((s) =>
        s.id === soalId
          ? {
            ...s,
            statusReview: "DITOLAK",
            catatanReviewer: alasan,
            reviewer,
          }
          : s
      )
    );
  };

  const editSoal = (soalId: number, updatedData: Partial<SoalReview>) => {
    setSoalList((prev) =>
      prev.map((s) => (s.id === soalId ? { ...s, ...updatedData } : s))
    );
  };

  const bulkApproveSoal = (soalIds: number[], reviewer: string = "Bu Ratna Kumalasari, S.Pd.") => {
    setSoalList((prev) =>
      prev.map((s) =>
        soalIds.includes(s.id)
          ? { ...s, statusReview: "DISETUJUI", reviewer }
          : s
      )
    );
  };

  const bulkRejectSoal = (
    soalIds: number[],
    alasan: string,
    reviewer: string = "Bu Ratna Kumalasari, S.Pd."
  ) => {
    setSoalList((prev) =>
      prev.map((s) =>
        soalIds.includes(s.id)
          ? { ...s, statusReview: "DITOLAK", catatanReviewer: alasan, reviewer }
          : s
      )
    );
  };

  const resetBankSoal = () => {
    setSoalList(INITIAL_SOAL_LIST);
    setSiswaList(INITIAL_SISWA_LIST);
    localStorage.removeItem(STORAGE_KEY_SOAL);
    localStorage.removeItem(STORAGE_KEY_SISWA);
  };

  const updateCatatanSiswa = async (siswaId: string, isiCatatan: string) => {
    if (!user || user.role !== "guru" || !siswaBinaanServer.some(siswa => siswa.id === siswaId)) {
      throw new Error("Siswa tidak terhubung dengan akun guru ini.");
    }
    if (user.token.startsWith("local_token_")) {
      setSiswaList(prev => prev.map(siswa => siswa.id === siswaId ? {...siswa, catatanGuru: isiCatatan} : siswa));
      return;
    }
    await bimbinganApi.simpanCatatan(siswaId, isiCatatan);
    setBimbingan(prev => prev?.owner === user.id ? {...prev, siswa: prev.siswa.map(siswa => siswa.id === siswaId ? {...siswa, catatanGuru: isiCatatan} : siswa)} : prev);
    notifyBimbinganChanged();
  };

  const updateStatusRemedial = (
    siswaId: string,
    status: "Perlu Remedial" | "Bimbingan" | "Tuntas"
  ) => {
    setSiswaList((prev) =>
      prev.map((sis) => (sis.id === siswaId ? { ...sis, statusRemedial: status } : sis))
    );
  };

  const catatHasilRemedial = (
    siswaNama: string,
    topikNama: string,
    skor: number
  ) => {
    const isLulus = skor >= 70;

    // 1. Update Siswa Binaan
    setSiswaList((prev) => {
      let found = false;
      const updated = prev.map((siswa) => {
        const isTarget =
          siswa.nama.toLowerCase().includes(siswaNama.toLowerCase()) ||
          siswaNama.toLowerCase().includes(siswa.nama.toLowerCase()) ||
          siswa.id === siswaNama;

        if (isTarget) {
          found = true;
          if (isLulus) {
            return {
              ...siswa,
              statusRemedial: "Tuntas" as const,
              topikKelemahan: "Tidak ada (Tuntas Remedial)",
              akurasiRataRata: Math.max(siswa.akurasiRataRata, skor),
              totalLatihan: siswa.totalLatihan + 1,
              terakhirAktif: "Baru saja",
              catatanGuru: `Siswa telah menyelesaikan remedial topik "${topikNama}" dengan nilai ${skor} (LULUS >= 70). Status dinyatakan Tuntas & sudah tidak remedial lagi.`,
            };
          } else {
            return {
              ...siswa,
              statusRemedial: "Perlu Remedial" as const,
              topikKelemahan: `${topikNama} (${skor}%)`,
              akurasiRataRata: skor,
              totalLatihan: siswa.totalLatihan + 1,
              terakhirAktif: "Baru saja",
              catatanGuru: `Siswa memperoleh nilai ${skor} (< 70 KKM) pada topik "${topikNama}". Diwajibkan mengikuti latihan remedial adaptif.`,
            };
          }
        }
        return siswa;
      });

      return updated;
    });

    // 2. Update Topik Evaluasi
    setTopikEvaluasiList((prev) => {
      let topicFound = false;
      const updated = prev.map((t) => {
        const isTargetTopik =
          t.namaTopik.toLowerCase().includes(topikNama.toLowerCase()) ||
          topikNama.toLowerCase().includes(t.namaTopik.toLowerCase()) ||
          (topikNama.toLowerCase().includes("peredaran darah") && t.namaTopik.toLowerCase().includes("jantung")) ||
          (topikNama.toLowerCase().includes("enzim") && t.namaTopik.toLowerCase().includes("lambung"));

        if (isTargetTopik) {
          topicFound = true;
          if (isLulus) {
            return {
              ...t,
              persentaseAkurasi: Math.max(t.persentaseAkurasi, skor),
              statusPenguasaan: "Tuntas & Sangat Baik" as const,
              totalBenar: t.totalBenar + Math.round((skor / 100) * 5),
              totalDikerjakan: t.totalDikerjakan + 5,
              rekomendasiAksi: `Siswa telah menuntaskan remedial dengan nilai ${skor} (>= 70). Seluruh indikator kompetensi telah tuntas.`,
            };
          } else {
            return {
              ...t,
              persentaseAkurasi: skor,
              statusPenguasaan: "Perlu Remedial" as const,
              totalBenar: t.totalBenar + Math.round((skor / 100) * 5),
              totalDikerjakan: t.totalDikerjakan + 5,
              rekomendasiAksi: `Nilai latihan ${skor} (< 70 KKM). Fokus latihan remedial pada butir soal yang keliru (${topikNama}).`,
            };
          }
        }
        return t;
      });

      if (!topicFound) {
        const newTopik: TopikEvaluasi = {
          id: Date.now(),
          bagianMateriId: 101,
          namaTopik: topikNama,
          mataPelajaran: topikNama.toLowerCase().includes("inggris")
            ? "Bahasa Inggris"
            : topikNama.toLowerCase().includes("matematika")
              ? "Matematika"
              : topikNama.toLowerCase().includes("ipa") || topikNama.toLowerCase().includes("darah")
                ? "IPA Terpadu"
                : "Latihan Adaptif",
          tingkat: "SMP",
          totalDikerjakan: 20,
          totalBenar: Math.round((skor / 100) * 20),
          persentaseAkurasi: skor,
          statusPenguasaan: isLulus ? ("Tuntas & Sangat Baik" as const) : ("Perlu Remedial" as const),
          rekomendasiAksi: isLulus
            ? `Siswa telah menuntaskan materi dengan nilai ${skor} (>= 70).`
            : `Nilai latihan ${skor} (< 70 KKM). Diwajibkan mengikuti remedial adaptif untuk memperkuat pemahaman.`,
          tipsPenguatan: "Fokus pada penguasaan butir soal dan kosa kata yang belum tepat dijawab.",
        };
        return [newTopik, ...updated];
      }
      return updated;
    });

    return {
      isLulus,
      message: isLulus
        ? `Remedial dinyatakan LULUS (Nilai ${skor} >= 70). Status telah diubah menjadi Tuntas!`
        : `Nilai remedial ${skor} belum mencapai batas kelulusan 70.`,
    };
  };

  const getSiswaByNama = (nama: string): SiswaBinaan | undefined => {
    if (!user || user.role === "guru") return undefined;
    if (!user.token.startsWith("local_token_")) return currentStudent;
    const clean = nama.toLowerCase().trim();
    return siswaList.find(
      (s) =>
        s.nama.toLowerCase().trim() === clean ||
        s.nama.toLowerCase().includes(clean) ||
        clean.includes(s.nama.toLowerCase())
    );
  };

  const catatAktivitasSiswa = (
    siswaNama: string,
    sesi: {
      idSesi: string;
      tingkat: "SD" | "SMP" | "SMA";
      mapel: string;
      mode: string;
      skor: number;
      totalBenar: number;
      totalSalah: number;
      totalSoal: number;
      topik?: string;
    }
  ) => {
    const isLulus = sesi.skor >= 70;
    const nowTime =
      "Hari ini, " +
      new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    const topikTitle = sesi.topik || sesi.mapel || "Modul Latihan Adaptif";

    const newRiwayat = {
      id: "rw-" + Date.now(),
      idSesi: sesi.idSesi,
      tanggal: nowTime,
      mapel: sesi.mapel,
      topik: topikTitle,
      mode: sesi.mode,
      skor: sesi.skor,
      totalSoal: sesi.totalSoal,
      totalBenar: sesi.totalBenar,
      totalSalah: sesi.totalSalah,
      akurasi: sesi.totalSoal > 0 ? Math.round((sesi.totalBenar / sesi.totalSoal) * 100) : 0,
      status: sesi.skor >= 75 ? ("Lulus" as const) : sesi.skor >= 60 ? ("Cukup" as const) : ("Remedial" as const),
    };

    setSiswaList((prev) => {
      let found = false;
      const updated = prev.map((siswa) => {
        const isTarget =
          siswa.nama.toLowerCase().trim() === siswaNama.toLowerCase().trim() ||
          siswa.nama.toLowerCase().includes(siswaNama.toLowerCase()) ||
          siswaNama.toLowerCase().includes(siswa.nama.toLowerCase());

        if (isTarget) {
          found = true;
          const oldRiwayat = siswa.riwayatPengerjaan || [];
          const updatedRiwayat = [newRiwayat, ...oldRiwayat];
          const totalLatihanBaru = (siswa.totalLatihan || 0) + 1;
          const newAkurasi = Math.round(
            ((siswa.akurasiRataRata || 0) * (siswa.totalLatihan || 0) + sesi.skor) / totalLatihanBaru
          );

          let newStatusRemedial: "Perlu Remedial" | "Bimbingan" | "Tuntas" = siswa.statusRemedial;
          let newTopikKelemahan = siswa.topikKelemahan;
          let catatanOtomatis = siswa.catatanGuru;

          if (isLulus) {
            newStatusRemedial = "Tuntas";
            catatanOtomatis = `Menyelesaikan ${sesi.mapel} (${sesi.mode}) dengan nilai ${sesi.skor} (${sesi.totalBenar}/${sesi.totalSoal} benar). Capaian sangat bagus!`;
            if (siswa.topikKelemahan.toLowerCase().includes(topikTitle.toLowerCase())) {
              newTopikKelemahan = "Tidak ada (Tuntas)";
            }
          } else {
            newStatusRemedial = "Perlu Remedial";
            newTopikKelemahan = `${topikTitle} (${sesi.skor}%)`;
            catatanOtomatis = `Perlu penguatan materi pada topik ${topikTitle}. Nilai latihan: ${sesi.skor}. Diwajibkan mengikuti latihan remedial.`;
          }

          let connectedCode = siswa.kodeUndanganTerhubung;
          let connectedCodes = Array.isArray(siswa.kodeUndanganList) ? [...siswa.kodeUndanganList] : [];
          let connectedGuru = siswa.guruPembimbing;
          let connectedGuruEmail = siswa.guruEmail;
          let connectedGuruId = siswa.guruId;
          try {
            const rawList = localStorage.getItem("soalku_connected_teachers");
            if (rawList) {
              const parsedList = JSON.parse(rawList) as any[];
              const matching = parsedList.filter(
                (c) => !c.targetTingkat || c.targetTingkat === "SEMUA" || c.targetTingkat === sesi.tingkat
              );
              if (matching.length > 0) {
                const merged = new Set<string>(connectedCodes);
                matching.forEach((c) => {
                  if (c.kode) merged.add(c.kode);
                });
                connectedCodes = Array.from(merged);
                connectedCode = matching[0].kode || connectedCode;
                connectedGuru = matching[0].guru || connectedGuru;
                connectedGuruEmail = matching[0].guruEmail || connectedGuruEmail;
                connectedGuruId = matching[0].guruId || connectedGuruId;
              }
            }
          } catch { }

          return {
            ...siswa,
            totalLatihan: totalLatihanBaru,
            akurasiRataRata: newAkurasi,
            statusRemedial: newStatusRemedial,
            topikKelemahan: newTopikKelemahan,
            terakhirAktif: nowTime,
            catatanGuru: catatanOtomatis,
            kodeUndanganTerhubung: connectedCode,
            kodeUndanganList: connectedCodes,
            guruPembimbing: connectedGuru,
            guruEmail: connectedGuruEmail,
            guruId: connectedGuruId,
            riwayatPengerjaan: updatedRiwayat,
          };
        }
        return siswa;
      });

      if (!found) {
        let connectedCode: string | undefined = undefined;
        let connectedCodes: string[] = [];
        let connectedGuru: string | undefined = undefined;
        let connectedGuruEmail: string | undefined = undefined;
        let connectedGuruId: string | undefined = undefined;
        try {
          const rawList = localStorage.getItem("soalku_connected_teachers");
          if (rawList) {
            const parsedList = JSON.parse(rawList) as any[];
            const matching = parsedList.filter(
              (c) => !c.targetTingkat || c.targetTingkat === "SEMUA" || c.targetTingkat === sesi.tingkat
            );
            if (matching.length > 0) {
              connectedCodes = Array.from(new Set(matching.map((c) => c.kode).filter(Boolean)));
              connectedCode = matching[0].kode;
              connectedGuru = matching[0].guru;
              connectedGuruEmail = matching[0].guruEmail;
              connectedGuruId = matching[0].guruId;
            }
          }
          if (!connectedCode) {
            const raw = localStorage.getItem("soalku_connected_teacher");
            if (raw) {
              const parsed = JSON.parse(raw);
              connectedCode = parsed.kode;
              connectedCodes = parsed.kode ? [parsed.kode] : [];
              connectedGuru = parsed.guru;
              connectedGuruEmail = parsed.guruEmail;
              connectedGuruId = parsed.guruId;
            }
          }
        } catch { }

        const newSiswaObj: SiswaBinaan = {
          id: "sis-" + Date.now(),
          nama: siswaNama,
          kelas:
            sesi.tingkat === "SD"
              ? "Kelas 4 SD"
              : sesi.tingkat === "SMA"
                ? "Kelas 10 SMA"
                : "Kelas 8-A SMP",
          tingkat: sesi.tingkat,
          avatarColor: sesi.tingkat === "SD" ? "bg-amber-500" : "bg-[#84A282]",
          totalLatihan: 1,
          akurasiRataRata: sesi.skor,
          topikKelemahan: isLulus ? "Tidak ada (Tuntas)" : `${topikTitle} (${sesi.skor}%)`,
          statusRemedial: isLulus ? ("Tuntas" as const) : ("Perlu Remedial" as const),
          catatanGuru: `Siswa mengerjakan modul ${topikTitle} dengan nilai ${sesi.skor}. ${isLulus ? "Capaian tuntas." : "Diwajibkan mengikuti remedial adaptif."
            }`,
          terakhirAktif: nowTime,
          kodeUndanganTerhubung: connectedCode,
          kodeUndanganList: connectedCodes,
          guruPembimbing: connectedGuru,
          guruEmail: connectedGuruEmail,
          guruId: connectedGuruId,
          riwayatPengerjaan: [newRiwayat],
        };
        return [newSiswaObj, ...prev];
      }

      return updated;
    });

    // Sinkronkan ke TopikEvaluasi guru jika topik sesuai
    setTopikEvaluasiList((prev) => {
      let matchFound = false;
      const updated = prev.map((te) => {
        if (
          te.tingkat === sesi.tingkat &&
          (te.namaTopik.toLowerCase().includes(topikTitle.toLowerCase()) ||
            topikTitle.toLowerCase().includes(te.namaTopik.toLowerCase()))
        ) {
          matchFound = true;
          const totalDikerjakan = te.totalDikerjakan + sesi.totalSoal;
          const totalBenar = te.totalBenar + sesi.totalBenar;
          const persentaseAkurasi = Math.round((totalBenar / totalDikerjakan) * 100);
          return {
            ...te,
            totalDikerjakan,
            totalBenar,
            persentaseAkurasi,
            statusPenguasaan:
              persentaseAkurasi >= 70
                ? ("Tuntas & Sangat Baik" as const)
                : ("Perlu Remedial" as const),
            rekomendasiAksi:
              persentaseAkurasi >= 70
                ? "Telah menuntaskan kriteria kelulusan KKM."
                : `Fokus latihan remedial pada butir soal yang keliru (${topikTitle}).`,
          };
        }
        return te;
      });

      if (!matchFound) {
        const newAkurasi = sesi.totalSoal > 0 ? Math.round((sesi.totalBenar / sesi.totalSoal) * 100) : 0;
        const newTopik: TopikEvaluasi = {
          id: Date.now(),
          bagianMateriId: 101,
          namaTopik: topikTitle,
          mataPelajaran: sesi.mapel,
          tingkat: sesi.tingkat,
          totalDikerjakan: sesi.totalSoal,
          totalBenar: sesi.totalBenar,
          persentaseAkurasi: newAkurasi,
          statusPenguasaan: newAkurasi >= 70 ? ("Tuntas & Sangat Baik" as const) : ("Perlu Remedial" as const),
          rekomendasiAksi:
            newAkurasi >= 70
              ? "Telah menuntaskan kriteria kelulusan KKM."
              : `Nilai ${newAkurasi} belum tuntas KKM 70. Fokus latihan remedial pada butir soal yang keliru (${topikTitle}).`,
          tipsPenguatan: "Fokus pada penguasaan butir soal dan kosa kata yang belum tepat dijawab.",
        };
        return [newTopik, ...updated];
      }
      return updated;
    });
  };

  const createKodeUndangan: MentorContextType["createKodeUndangan"] = async (request) => {
    if (!user) throw new Error("Masuk sebagai guru untuk menerbitkan kode.");
    let tiket: KodeUndangan;
    try {
      tiket = await bimbinganApi.buat(request);
    } catch (error) {
      if (!isBackendUnavailable(error) || !user?.token.startsWith("local_token_")) throw error;
      const prefix = (request.mapelTiket || "GURU").slice(0, 3).toUpperCase().replace(/[^A-Z]/g, "G");
      const rand = Math.floor(1000 + Math.random() * 9000);
      tiket = {
        id: "tiket-" + Date.now(),
        kode: `${prefix}-${request.targetTingkat}-${rand}`,
        dibuatOleh: user.name,
        guruEmail: (user as any).email,
        guruId: user.id,
        targetTingkat: request.targetTingkat,
        tipeTiket: request.tipeTiket,
        mapelTiket: request.mapelTiket,
        kelasTiket: request.kelasTiket,
        targetBab: request.targetBab,
        status: "AKTIF",
        totalDipakai: 0,
        expiredAt: new Date(Date.now() + 7 * 86400 * 1000).toISOString(),
      };
      const existing = loadLocalTiketList();
      saveLocalTiketList([tiket, ...existing]);
    }
    setBimbingan((prev) => ({
      owner: user.id,
      kodeUndangan: [tiket, ...(prev?.owner === user.id ? prev.kodeUndangan.filter((item) => item.id !== tiket.id) : [])],
      siswa: prev?.owner === user.id ? prev.siswa : [],
      guru: [],
      offline: prev?.owner === user.id ? prev.offline : true,
    }));
    return tiket;
  };

  const deleteKodeUndangan = async (id: string) => {
    try {
      await bimbinganApi.cabut(id);
    } catch (error) {
      if (!isBackendUnavailable(error) || !user?.token.startsWith("local_token_")) throw error;
      saveLocalTiketList(loadLocalTiketList().filter((t) => t.id !== id));
    }
    setBimbingan((prev) => prev && prev.owner === user?.id
      ? { ...prev, kodeUndangan: prev.kodeUndangan.filter((tiket) => tiket.id !== id) }
      : prev);
  };

  const salinKodeUndangan = async (kode: string) => {
    if (!navigator.clipboard?.writeText) return false;
    try {
      await navigator.clipboard.writeText(kode);
      return true;
    } catch {
      return false;
    }
  };

  const redeemKodeUndangan: MentorContextType["redeemKodeUndangan"] = async (kode, tingkat) => {
    if (!user || user.role === "guru") throw new Error("Masuk sebagai siswa untuk menggunakan kode.");
    const clean = kode.trim().toUpperCase();
    if (guruTerhubung.some((g) => g.kode.toUpperCase() === clean)) {
      throw new Error("Anda sudah terhubung dengan kode kelas ini.");
    }

    try {
      const tiket = await bimbinganApi.hubungkan(kode, tingkat, user.grade);
      const guru = await bimbinganApi.guru();
      setBimbingan(prev => ({ ...prev, owner: user.id, kodeUndangan: [], siswa: [], guru }));
      simpanKoneksiLokal(guru);
      notifyBimbinganChanged();
      return tiket;
    } catch (error) {
      if (!isBackendUnavailable(error) || !user?.token.startsWith("local_token_")) throw error;
      const found = loadLocalTiketList().find((k) => k.kode.toUpperCase() === clean);
      if (!found) {
        throw new Error("Kode undangan tidak ditemukan atau belum dibuat oleh guru.");
      }
      if (tingkat && found.targetTingkat !== "SEMUA" && found.targetTingkat !== tingkat) {
        throw new Error(`Kode ini khusus untuk jenjang ${found.targetTingkat}.`);
      }
      if (found.tipeTiket === "WALI_KELAS") {
        const existingWali = guruTerhubung.find((g) => g.tipeTiket === "WALI_KELAS");
        if (existingWali) {
          throw new Error(
            `Anda sudah terhubung dengan Wali Kelas (${existingWali.dibuatOleh}${existingWali.kelasTiket ? ` - ${existingWali.kelasTiket}` : ""}). Satu siswa hanya dapat memiliki 1 Wali Kelas.`
          );
        }
      }
      if (found.tipeTiket === "GURU_MAPEL") {
        const duplicateMapel = guruTerhubung.find(
          (g) =>
            g.tipeTiket === "GURU_MAPEL" &&
            g.dibuatOleh.toLowerCase().trim() === found.dibuatOleh.toLowerCase().trim() &&
            (g.mapelTiket || "").toLowerCase().trim() === (found.mapelTiket || "").toLowerCase().trim()
        );
        if (duplicateMapel) {
          throw new Error(
            `Anda sudah terhubung dengan ${found.dibuatOleh} untuk mata pelajaran ${found.mapelTiket || "ini"}.`
          );
        }
      }
      const nextGuru = [found, ...guruTerhubung.filter((g) => g.kode.toUpperCase() !== clean)];
      setBimbingan({ owner: user.id, kodeUndangan: [], siswa: [], guru: nextGuru, offline: true });
      simpanKoneksiLokal(nextGuru);

      // Sinkronkan juga ke siswaList lokal agar guru pembimbing & tiket langsung terhubung
      const studentLevel: "SD" | "SMP" | "SMA" =
        tingkat || (found.targetTingkat !== "SEMUA" ? found.targetTingkat : "SD");
      setSiswaList((prev) => {
        let matched = false;
        const updated = prev.map((s) => {
          if (
            s.nama.toLowerCase().trim() === user.name.toLowerCase().trim() ||
            s.nama.toLowerCase().includes(user.name.toLowerCase().trim()) ||
            user.name.toLowerCase().includes(s.nama.toLowerCase().trim())
          ) {
            matched = true;
            const prevCodes = Array.isArray(s.kodeUndanganList) ? s.kodeUndanganList : [];
            const nextCodes = prevCodes.includes(found.kode) ? prevCodes : [found.kode, ...prevCodes];
            return {
              ...s,
              tingkat: studentLevel,
              kodeUndanganTerhubung: found.kode,
              kodeUndanganList: nextCodes,
              guruPembimbing: found.dibuatOleh,
              guruEmail: found.guruEmail,
              guruId: found.guruId,
              catatanGuru: `Terhubung ke kelas bimbingan ${found.dibuatOleh} (${found.kode}).`,
              terakhirAktif: "Baru saja terhubung",
            };
          }
          return s;
        });
        if (!matched) {
          const newStudent: SiswaBinaan = {
            id: "sis-" + Date.now(),
            nama: user.name,
            kelas: (user as any).grade || (studentLevel === "SD" ? "Kelas 4 SD" : studentLevel === "SMA" ? "Kelas 10 SMA" : "Kelas 8 SMP"),
            tingkat: studentLevel,
            avatarColor: studentLevel === "SD" ? "bg-amber-500" : "bg-[#84A282]",
            totalLatihan: 0,
            akurasiRataRata: 0,
            topikKelemahan: "Belum ada riwayat",
            statusRemedial: "Bimbingan",
            catatanGuru: `Terhubung ke kelas bimbingan ${found.dibuatOleh} (${found.kode}).`,
            terakhirAktif: "Baru saja terhubung",
            kodeUndanganTerhubung: found.kode,
            kodeUndanganList: [found.kode],
            guruPembimbing: found.dibuatOleh,
            guruEmail: found.guruEmail,
            guruId: found.guruId,
            riwayatPengerjaan: [],
          };
          return [newStudent, ...updated];
        }
        return updated;
      });

      return found;
    }
  };

  const removeConnectedGuru = (kode: string) => {
    if (!user || user.role === "guru") return;
    const clean = kode.trim().toUpperCase();
    const nextGuru = guruTerhubung.filter((g) => g.kode.toUpperCase() !== clean);
    setBimbingan((prev) => ({
      owner: user.id,
      kodeUndangan: prev?.kodeUndangan ?? [],
      siswa: prev?.siswa ?? [],
      guru: nextGuru,
      offline: prev?.offline ?? true,
    }));
    simpanKoneksiLokal(nextGuru);

    setSiswaList((prev) =>
      prev.map((s) => {
        const isMe =
          s.nama.toLowerCase().trim() === user.name.toLowerCase().trim() ||
          s.nama.toLowerCase().includes(user.name.toLowerCase().trim()) ||
          user.name.toLowerCase().includes(s.nama.toLowerCase().trim());
        if (!isMe) return s;

        const nextCodes = (s.kodeUndanganList || []).filter((c) => c.toUpperCase() !== clean);
        const nextPrimary = nextGuru[0];
        return {
          ...s,
          kodeUndanganList: nextCodes,
          kodeUndanganTerhubung: nextPrimary?.kode,
          guruPembimbing: nextPrimary?.dibuatOleh,
          guruEmail: nextPrimary?.guruEmail,
          guruId: nextPrimary?.guruId,
          catatanGuru: nextPrimary ? s.catatanGuru : "",
        };
      })
    );
  };

  const getPendingCount = () => soalList.filter((s) => s.statusReview === "MENUNGGU").length;
  const getApprovedCount = () => soalList.filter((s) => s.statusReview === "DISETUJUI").length;
  const getRejectedCount = () => soalList.filter((s) => s.statusReview === "DITOLAK").length;

  return (
    <MentorContext.Provider
      value={{
        soalList,
        siswaList: user?.token.startsWith("local_token_") ? siswaList : user?.role === "guru" ? siswaBinaanServer : currentStudent ? [currentStudent] : [],
        kodeUndanganList,
        siswaBinaanServer,
        guruTerhubung,
        bimbinganError,
        topikEvaluasiList,
        approveSoal,
        addGeneratedSoalBatch,
        replaceRevisedSoal,
        rejectSoal,
        editSoal,
        bulkApproveSoal,
        bulkRejectSoal,
        resetBankSoal,
        updateCatatanSiswa,
        updateStatusRemedial,
        catatHasilRemedial,
        catatAktivitasSiswa,
        getSiswaByNama,
        createKodeUndangan,
        deleteKodeUndangan,
        salinKodeUndangan,
        redeemKodeUndangan,
        removeConnectedGuru,
        getPendingCount,
        getApprovedCount,
        getRejectedCount,
      }}
    >
      {children}
    </MentorContext.Provider>
  );
};

export const useMentor = () => {
  const context = useContext(MentorContext);
  if (!context) {
    throw new Error("useMentor must be used within a MentorProvider");
  }
  return context;
};
