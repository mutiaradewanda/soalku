import { uniqueQuestions } from "../services/learningIntegrity";
import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { useAuth } from "./AuthContext";
import { workspaceApi } from "../services/workspaceApi";
import { workspaceErrorMessage } from "../services/workspaceIntegrity";
import { getSessionIdentity } from "../services/apiClient";
import { isStoredDocument, uploadSourceFile } from "../services/materialSource";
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
  deleteMateri: (id: number) => Promise<void>;
  materiError: string|null;
  materiLoading: boolean;
  regenerateBagianMateri: (materiId: number, bagianId: number) => Promise<void>;
  resetToDefaultMateri: () => Promise<void>;
}

const MateriContext = createContext<MateriContextType | undefined>(undefined);

export const MateriProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {user}=useAuth(); const owner=user?.role!=="guru"?user?.id:undefined;
  const [data,setData]=useState<{owner:string;items:Materi[]}|null>(null);
  const [activeId,setActiveId]=useState<number|null>(null);
  const [materiError,setMateriError]=useState<string|null>(null);
  const [materiLoading,setMateriLoading]=useState(false);
  const ownerRef=useRef(owner);ownerRef.current=owner;
  const revision=useRef(0);
  const materiList=data?.owner===owner?data?.items??[]:[];
  const activeMateri=materiList.find(m=>m.id===activeId)??null;
  const setActiveMateri=(m:Materi|null)=>setActiveId(m?.id??null);
  useEffect(()=>{let active=true;setMateriError(null);setActiveId(null);if(!owner){setData(null);return;}
    const load=async()=>{const seq=++revision.current;setMateriLoading(true);try{const items=await workspaceApi.modules();if(active&&ownerRef.current===owner&&seq===revision.current){setData({owner,items});setMateriError(null);}}catch(e){if(active&&ownerRef.current===owner&&seq===revision.current)setMateriError(workspaceErrorMessage(e,"Modul pribadi"));}finally{if(active&&ownerRef.current===owner&&seq===revision.current)setMateriLoading(false);}};
    void load();window.addEventListener("focus",load);return()=>{active=false;window.removeEventListener("focus",load);};
  },[owner]);
  const persist=async(m:Materi,expectedToken:string|null)=>{if(!owner||!expectedToken||getSessionIdentity()!==expectedToken||ownerRef.current!==owner)throw new Error("Akun siswa telah berubah.");const saved=await workspaceApi.saveModule(m);if(ownerRef.current!==owner||getSessionIdentity()!==expectedToken)throw new Error("Akun siswa telah berubah.");revision.current++;setData(prev=>({owner,items:[saved,...(prev?.owner===owner?prev.items.filter(item=>item.id!==saved.id):[])]}));setActiveMateri(saved);return saved;};

  const uploadMateri = async (
    file: File | null,
    manualText: string,
    tingkat: TingkatMateri,
    customTitle?: string,
    bahasaPengantar: "SESUAI_MODUL" | "INDONESIA" = "SESUAI_MODUL"
  ): Promise<Materi> => {
    const expectedToken=getSessionIdentity();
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
    if(isStoredDocument(file)){
      const checkSession=()=>{if(!owner||!expectedToken||getSessionIdentity()!==expectedToken||ownerRef.current!==owner)throw new Error("Akun siswa telah berubah.");};
      const sourceFile=await uploadSourceFile(file,meta=>workspaceApi.reserveModuleFile(newMateri.id,meta),checkSession);
      return persist({...newMateri,sourceFile},expectedToken);
    }
    return persist(newMateri,expectedToken);
  };

  const addDefaultMathModule = async (tingkat: TingkatMateri, kelas?: string): Promise<Materi> => {
    const expectedToken=getSessionIdentity();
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

    return persist(newMateri,expectedToken);
  };

  const deleteMateri=async(id:number)=>{if(!owner)throw new Error("Masuk sebagai siswa.");await workspaceApi.deleteModule(id);if(ownerRef.current!==owner)return;revision.current++;setData(prev=>prev?.owner===owner?{owner,items:prev.items.filter(m=>m.id!==id)}:prev);if(activeId===id)setActiveId(null);};
  const regenerateBagianMateri=async(materiId:number,bagianId:number)=>{const token=getSessionIdentity();const m=materiList.find(item=>item.id===materiId);const part=m?.bagianMateri.find(b=>b.id===bagianId);if(!m||!part)throw new Error("Materi tidak ditemukan.");const fresh=await extractAndProcessDocument(part.judulBagian,part.teksRingkasan,m.tingkat);const items=uniqueQuestions(fresh.bagianMateri.flatMap(b=>b.generatedSoal??[])).map(q=>({...q,bagianMateriId:part.id}));if(!items.length)throw new Error("AI belum menghasilkan soal.");await persist({...m,bagianMateri:m.bagianMateri.map(b=>b.id===bagianId?{...b,generatedSoal:items}:b)},token);};
  const resetToDefaultMateri=async()=>{for(const m of materiList)await deleteMateri(m.id);};

  return (
    <MateriContext.Provider
      value={{
        materiList,
        materiError,
        materiLoading,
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
