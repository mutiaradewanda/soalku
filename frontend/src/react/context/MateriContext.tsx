import { uniqueQuestions } from "../services/learningIntegrity";
import React, { createContext, useContext, useState, useEffect } from "react";
import { Materi, TingkatMateri } from "../types/materi";
import { extractAndProcessDocument } from "../services/aiExtractionService";
import { getRemoteMathQuestionsAsync } from "../services/referenceQuestionBank";

interface MateriContextType {
  materiList: Materi[];
  activeMateri: Materi | null;
  setActiveMateri: (materi: Materi | null) => void;
  uploadMateri: (
    file: File | null,
    manualText: string,
    tingkat: TingkatMateri,
    customTitle?: string,
    bahasaPengantar?: "SESUAI_MODUL" | "INDONESIA"
  ) => Promise<Materi>;
  addDefaultMathModule: (tingkat: TingkatMateri, kelas?: string) => Promise<Materi>;
  deleteMateri: (id: number) => void;
  regenerateBagianMateri: (materiId: number, bagianId: number) => Promise<void>;
  resetToDefaultMateri: () => void;
}

// Awal login siswa bersih tanpa modul bawaan/dummy
const SEED_MATERI_LIST: Materi[] = [];

const DUMMY_TITLES = [
  "biologi sistem pencernaan",
  "aljabar dasar & faktorisasi",
  "aljabar dasar dan faktorisasi",
  "sistem peredaran darah manusia",
  "mengenal bagian tumbuhan & fotosintesis",
  "mengenal bagian tumbuhan dan fotosintesis",
  "tumbuhan sahabat kita",
];

const MateriContext = createContext<MateriContextType | undefined>(undefined);

export const MateriProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [materiList, setMateriList] = useState<Materi[]>(() => {
    try {
      const saved = localStorage.getItem("soalku_materi_list");
      if (saved) {
        const parsed: Materi[] = JSON.parse(saved);
        // Bersihkan modul mock/dummy bawaan (ids: 1, 2, 3, 4 atau judul dummy)
        return parsed.filter(
          (m) =>
            ![1, 2, 3, 4].includes(m.id) &&
            !DUMMY_TITLES.includes(m.judul.toLowerCase().trim())
        );
      }
      return SEED_MATERI_LIST;
    } catch {
      return SEED_MATERI_LIST;
    }
  });

  const [activeMateri, setActiveMateri] = useState<Materi | null>(() => {
    return materiList.length > 0 ? materiList[0] : null;
  });

  useEffect(() => {
    try {
      localStorage.setItem("soalku_materi_list", JSON.stringify(materiList));
    } catch (e) {
      console.error("Gagal menyimpan materi ke localStorage", e);
    }
  }, [materiList]);

  const uploadMateri = async (
    file: File | null,
    manualText: string,
    tingkat: TingkatMateri,
    customTitle?: string,
    bahasaPengantar: "SESUAI_MODUL" | "INDONESIA" = "SESUAI_MODUL"
  ): Promise<Materi> => {
    let fileName = customTitle || "Materi Mandiri Siswa.pdf";
    let fileSizeKb = 150;
    let contentToProcess = manualText;

    if (file) {
      fileName = file.name;
      fileSizeKb = Math.round(file.size / 1024);

      if (file.type === "text/plain" || file.name.endsWith(".txt")) {
        try {
          contentToProcess = await file.text();
        } catch {
          contentToProcess = manualText;
        }
      }
    }

    const processed = await extractAndProcessDocument(
      fileName,
      contentToProcess || fileName,
      tingkat,
      fileSizeKb,
      file,
      bahasaPengantar
    );

    const unique = new Map(uniqueQuestions(processed.bagianMateri.flatMap(b => b.generatedSoal ?? [])).map(q => [q.id, q]));
    const newMateri = {...processed, bagianMateri: processed.bagianMateri.map(b => ({...b,
      generatedSoal: (b.generatedSoal ?? []).filter(q => unique.has(q.id)).map(q => {const normalized = unique.get(q.id)!; unique.delete(q.id); return {...normalized, kunciJawaban: normalized.opsi.find(o => o.isBenar)?.label ?? normalized.kunciJawaban};}),
    }))};
    setMateriList((prev) => {
      const updated = [newMateri, ...prev];
      try {
        localStorage.setItem("soalku_materi_list", JSON.stringify(updated));
      } catch (e) {
        console.error("Gagal menyimpan materi ke localStorage", e);
      }
      return updated;
    });
    setActiveMateri(newMateri);
    return newMateri;
  };

  const addDefaultMathModule = async (tingkat: TingkatMateri, kelas?: string): Promise<Materi> => {
    const targetCount = tingkat === "SD" ? 10 : tingkat === "SMP" ? 20 : 25;
    const remoteMath = await getRemoteMathQuestionsAsync(tingkat, targetCount, kelas);

    if (remoteMath.length === 0) {
      throw new Error(
        `Dataset Matematika untuk ${kelas || tingkat} belum tersedia di Supabase. Silakan unggah file modul pelajaran Anda atau perbarui dataset.`
      );
    }

    const materiId = Date.now();
    const bmId = materiId + 1;
    const generatedSoal = remoteMath.map((ref, idx) => {
      let opsi = ref.opsi.map((o) => ({
        label: o.label,
        teks: o.teks,
        isBenar: o.isBenar,
      }));
      if (tingkat === "SD" && opsi.length > 3) {
        const correctOpt = opsi.find((o) => o.isBenar) || opsi[0];
        const wrongOpts = opsi.filter((o) => o !== correctOpt).slice(0, 2);
        opsi = [correctOpt, ...wrongOpts]
          .sort((a, b) => a.label.localeCompare(b.label))
          .map((o, i) => ({
            label: (["A", "B", "C"][i] || "A") as "A" | "B" | "C",
            teks: o.teks,
            isBenar: o.isBenar,
          }));
      }
      opsi = opsi.map((o, i) => ({ ...o, label: String.fromCharCode(65+i) as typeof o.label }));
      if (!opsi.some((o) => o.isBenar) && opsi.length > 0) {
        opsi[0].isBenar = true;
      }
      return {
        id: bmId * 100 + idx + 1,
        bagianMateriId: bmId,
        pertanyaan: ref.pertanyaan,
        opsi,
        kunciJawaban: opsi.find((o) => o.isBenar)?.label || "A",
        pembahasan: ref.pembahasan,
        tingkatKesulitan: ref.tingkatKesulitan,
      };
    });

    const newMateri: Materi = {
      id: materiId,
      judul: `Matematika ${tingkat} (Dataset Observasi)`,
      tingkat,
      bab: remoteMath[0]?.topikUtama || "Bab 1: Matematika",
      mataPelajaran: "Matematika",
      deskripsi: `Modul Matematika jenjang ${tingkat} yang diambil langsung dari dataset Google Drive / Supabase untuk keperluan observasi dan pengujian.`,
      akurasi: 0,
      status: "DIGENERATE",
      namaFileAsli: `Dataset_Matematika_${tingkat}.json`,
      ukuranFileKb: 0,
      tanggalUpload: new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      poinKunci: [
        "Soal diambil langsung dari dataset real Google Drive / Supabase.",
        "Cocok untuk menguji alur latihan dan sinkronisasi akun Guru Matematika default.",
      ],
      bagianMateri: [
        {
          id: bmId,
          materiId,
          judulBagian: remoteMath[0]?.topikUtama || "Latihan Matematika Dataset",
          teksRingkasan: "Kumpulan soal Matematika terstandar langsung dari dataset remote.",
          urutan: 1,
          status: "DIGENERATE",
          generatedSoal,
        },
      ],
    };

    setMateriList((prev) => {
      const updated = [newMateri, ...prev];
      try {
        localStorage.setItem("soalku_materi_list", JSON.stringify(updated));
      } catch (e) {
        console.error("Gagal menyimpan materi ke localStorage", e);
      }
      return updated;
    });
    setActiveMateri(newMateri);
    return newMateri;
  };

  const deleteMateri = (id: number) => {
    setMateriList((prev) => prev.filter((m) => m.id !== id));
    if (activeMateri?.id === id) {
      setActiveMateri(null);
    }
  };

  const regenerateBagianMateri = async (materiId: number, bagianId: number) => {
    // Delay simulasi AI regeneration
    await new Promise((resolve) => setTimeout(resolve, 600));

    setMateriList((prev) =>
      prev.map((m) => {
        if (m.id !== materiId) return m;

        const updatedBagian = m.bagianMateri.map((bm) => {
          if (bm.id !== bagianId) return bm;

          const newSoalId = Date.now();
          const regeneratedSoal: typeof bm.generatedSoal = [
            {
              id: newSoalId,
              bagianMateriId: bm.id,
              pertanyaan: `[Variasi AI Baru] Berdasarkan konsep ${bm.judulBagian}, manakah pernyataan analisis yang paling akurat?`,
              opsi:
                m.tingkat === "SD"
                  ? [
                      { label: "A", teks: "Materi ini dapat diterapkan dalam kehidupan harian dengan baik", isBenar: true },
                      { label: "B", teks: "Materi ini bertentangan dengan fakta sains alam", isBenar: false },
                      { label: "C", teks: "Hasil pengamatan tidak memiliki kegunaan", isBenar: false },
                    ]
                  : [
                      { label: "A", teks: "Mekanisme proses ini menjaga homeostasis dan keseimbangan sistemik tubuh", isBenar: true },
                      { label: "B", teks: "Proses ini berlangsung secara pasif tanpa memerlukan energi seluler", isBenar: false },
                      { label: "C", teks: "Terjadi penurunan drastis pada laju metabolisme basal organ", isBenar: false },
                      { label: "D", teks: "Reaksi ini mengeliminasi seluruh enzim pencernaan", isBenar: false },
                    ],
              kunciJawaban: "A",
              pembahasan: "Butir soal telah di-generate ulang dengan variasi tingkat kognitif analitis baru.",
              tingkatKesulitan: "SEDANG",
            },
          ];

          return {
            ...bm,
            status: "DIGENERATE" as const,
            teksRingkasan: `${bm.teksRingkasan} (Telah diperbarui oleh AI Gemini Engine)`,
            generatedSoal: regeneratedSoal,
          };
        });

        const updatedMateri = { ...m, bagianMateri: updatedBagian };
        if (activeMateri?.id === materiId) {
          setActiveMateri(updatedMateri);
        }
        return updatedMateri;
      })
    );
  };

  const resetToDefaultMateri = () => {
    setMateriList([]);
    setActiveMateri(null);
    localStorage.removeItem("soalku_materi_list");
  };

  return (
    <MateriContext.Provider
      value={{
        materiList,
        activeMateri,
        setActiveMateri,
        uploadMateri,
        addDefaultMathModule,
        deleteMateri,
        regenerateBagianMateri,
        resetToDefaultMateri,
      }}
    >
      {children}
    </MateriContext.Provider>
  );
};

export const useMateri = () => {
  const context = useContext(MateriContext);
  if (!context) {
    throw new Error("useMateri harus digunakan di dalam MateriProvider");
  }
  return context;
};
