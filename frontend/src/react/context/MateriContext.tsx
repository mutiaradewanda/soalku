import { uniqueQuestions } from "../services/learningIntegrity";
import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { useAuth } from "./AuthContext";
import { workspaceApi } from "../services/workspaceApi";
import { workspaceErrorMessage } from "../services/workspaceIntegrity";
import { getSessionIdentity } from "../services/apiClient";
import { isStoredDocument, uploadSourceFile, readStoredDocument } from "../services/materialSource";
import { storeDocumentDraft, processStoredDocument, normalizeMaterialQuestions, isPendingDocument } from "../services/materialProcessing";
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
  materialProcessing: (id:number)=>{busy:boolean;error?:string};
  retryMaterial: (id:number)=>void;
  regenerateBagianMateri: (materiId: number, bagianId: number) => Promise<void>;
  resetToDefaultMateri: () => Promise<void>;
}

const MateriContext = createContext<MateriContextType | undefined>(undefined);

export const MateriProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {user}=useAuth(); const owner=user?.role!=="guru"?user?.id:undefined;
  const displayedIdentity=getSessionIdentity(user?.token??null);
  const [data,setData]=useState<{owner:string;items:Materi[]}|null>(null);
  const [activeId,setActiveId]=useState<number|null>(null);
  const [materiError,setMateriError]=useState<string|null>(null);
  const [materiLoading,setMateriLoading]=useState(false);
  const ownerRef=useRef(owner);ownerRef.current=owner;
  const revision=useRef(0);
  const loadSequence=useRef(0);
  const deleted=useRef(new Set<string>());
  const attempts=useRef(new Set<string>());
  const [processing,setProcessing]=useState<Record<string,{busy:boolean;error?:string}>>({});
  const materialProcessing=(id:number)=>processing[`${displayedIdentity}:${id}`]??{busy:false};
  const materiList=data?.owner===owner?data?.items??[]:[];
  const activeMateri=materiList.find(m=>m.id===activeId)??null;
  const setActiveMateri=(m:Materi|null)=>setActiveId(m?.id??null);
  useEffect(()=>{
    let active=true;
    setMateriError(null);setActiveId(null);setProcessing({});
    if(!owner||!displayedIdentity){setData(null);setMateriLoading(false);return;}
    const sameSession=()=>active&&ownerRef.current===owner&&getSessionIdentity()===displayedIdentity;
    const load=async()=>{
      const seq=++loadSequence.current,version=revision.current;
      setMateriLoading(true);
      try{
        const items=await workspaceApi.modules();
        if(!sameSession()||seq!==loadSequence.current)return;
        // A concurrent save/delete changed the list while this read was in-flight.
        if(version!==revision.current){void load();return;}
        setData({owner,items});setMateriError(null);
      }catch(e){
        if(sameSession()&&seq===loadSequence.current)setMateriError(workspaceErrorMessage(e,"Modul pribadi"));
      }finally{
        if(sameSession()&&seq===loadSequence.current)setMateriLoading(false);
      }
    };
    void load();window.addEventListener("focus",load);
    return()=>{active=false;window.removeEventListener("focus",load);};
  },[owner,displayedIdentity]);

  const assertSession=(expected:string|null)=>{
    if(!owner||!expected||displayedIdentity!==expected||getSessionIdentity()!==expected||ownerRef.current!==owner)
      throw new Error("Akun siswa telah berubah.");
  };
  const assertNotDeleted=(key:string)=>{
    if(deleted.current.has(key))throw new Error("Materi telah dihapus.");
  };
  const persist=async(m:Materi,expectedToken:string|null,activate=true)=>{
    assertSession(expectedToken);
    const key=`${expectedToken}:${m.id}`;
    assertNotDeleted(key);
    const saved=await workspaceApi.saveModule(m);
    assertSession(expectedToken);assertNotDeleted(key);
    revision.current++;
    setData(prev=>({owner:owner!,items:[saved,...(prev&&prev.owner===owner?prev.items.filter(item=>item.id!==saved.id):[])]}));
    if(activate)setActiveMateri(saved);
    return saved;
  };

  const startProcessing=(draft:Materi,initialFile?:File,expected=displayedIdentity)=>{
    assertSession(expected);
    const key=`${expected}:${draft.id}`;
    if(attempts.current.has(key))return;
    attempts.current.add(key);
    const checkSession=()=>{assertSession(expected);assertNotDeleted(key);};
    const update=(state:{busy:boolean;error?:string})=>{
      if(ownerRef.current===owner&&getSessionIdentity()===expected) setProcessing(prev=>({...prev,[key]:state}));
    };
    update({busy:true});
    const generate=async()=>{
      checkSession();
      let wrote=false;
      const result=await processStoredDocument(draft,{
        checkSession,
        current:async()=>(await workspaceApi.modules()).find(m=>m.id===draft.id),
        read:()=>initialFile?Promise.resolve(initialFile):readStoredDocument(draft.sourceFile!,()=>workspaceApi.moduleDownloadUrl(draft.id),checkSession),
        generate:file=>extractAndProcessDocument(file.name,file.name,draft.tingkat,Math.round(file.size/1024),file,draft.bahasaPengantar??"SESUAI_MODUL",checkSession),
        save:async m=>{const saved=await persist(m,expected,false);wrote=true;return saved;}
      });
      checkSession();
      // A different tab may already have completed it while this request waited for the lock.
      if(!wrote){revision.current++;
        setData(prev=>prev&&prev.owner===owner?{owner:prev.owner,items:prev.items.map(m=>m.id===result.id?result:m)}:prev);}
    };
    void (async()=>{
      try{
        if(typeof navigator!=="undefined"&&navigator.locks)await navigator.locks.request(`soalku-material:${owner}:${draft.id}`,generate);
        else await generate();
        update({busy:false});
      }catch(error){
        update({busy:false,error:error instanceof Error?error.message:"AI belum berhasil. Coba lagi."});
      }finally{attempts.current.delete(key);}
    })();
  };

  const retryMaterial=(id:number)=>{
    const draft=materiList.find(m=>m.id===id);
    if(draft&&isPendingDocument(draft)){try{startProcessing(draft);}catch(error){setMateriError(error instanceof Error?error.message:"AI belum dapat dimulai.");}}
  };

  const uploadMateri = async (
    file: File | null,
    manualText: string,
    tingkat: TingkatMateri,
    customTitle?: string,
    bahasaPengantar: "SESUAI_MODUL" | "INDONESIA" = "SESUAI_MODUL"
  ): Promise<Materi> => {
    const expectedToken=getSessionIdentity();
    const checkSession=()=>assertSession(expectedToken);
    checkSession();
    if(file&&isStoredDocument(file)){
      const saved=await storeDocumentDraft(file,tingkat,bahasaPengantar,{
        checkSession,
        upload:(id,original)=>uploadSourceFile(original,meta=>workspaceApi.reserveModuleFile(id,meta),checkSession),
        save:m=>persist(m,expectedToken)
      });
      // Do not make successful upload depend on AI availability.
      startProcessing(saved,file,expectedToken);
      return saved;
    }
    const fileName=file?.name??customTitle??"Materi Mandiri Siswa";
    const content=file?await file.text():manualText;
    checkSession();
    const processed=await extractAndProcessDocument(fileName,content,tingkat,file?Math.round(file.size/1024):0,file,bahasaPengantar,checkSession);
    checkSession();
    return persist(normalizeMaterialQuestions(processed),expectedToken);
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

  const deleteMateri=async(id:number)=>{
    const expected=displayedIdentity;
    assertSession(expected);await workspaceApi.deleteModule(id);
    assertSession(expected);
    deleted.current.add(`${expected}:${id}`);
    revision.current++;
    setData(prev=>prev&&prev.owner===owner?{owner:prev.owner,items:prev.items.filter(m=>m.id!==id)}:prev);
    setActiveId(prev=>prev===id?null:prev);
  };
  const regenerateBagianMateri=async(materiId:number,bagianId:number)=>{const token=getSessionIdentity();const m=materiList.find(item=>item.id===materiId);const part=m?.bagianMateri.find(b=>b.id===bagianId);if(!m||!part)throw new Error("Materi tidak ditemukan.");const fresh=await extractAndProcessDocument(part.judulBagian,part.teksRingkasan,m.tingkat);const items=uniqueQuestions(fresh.bagianMateri.flatMap(b=>b.generatedSoal??[])).map(q=>({...q,bagianMateriId:part.id}));if(!items.length)throw new Error("AI belum menghasilkan soal.");await persist({...m,bagianMateri:m.bagianMateri.map(b=>b.id===bagianId?{...b,generatedSoal:items}:b)},token);};
  const resetToDefaultMateri=async()=>{for(const m of materiList)await deleteMateri(m.id);};

  return (
    <MateriContext.Provider
      value={{
        materiList,
        materiError,
        materiLoading,
        materialProcessing,
        retryMaterial,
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
