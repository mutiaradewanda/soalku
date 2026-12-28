import type { Materi, TingkatMateri } from "../types/materi";
import type { SourceFile } from "./materialSource";
import { uniqueQuestions } from "./learningIntegrity.ts";

export type MaterialLanguage = "SESUAI_MODUL" | "INDONESIA";
type StoreDeps = {
  upload: (id:number,file:File)=>Promise<SourceFile>;
  save: (m:Materi)=>Promise<Materi>;
  checkSession: ()=>void;
};
type ProcessDeps = {
  current: ()=>Promise<Materi|undefined>;
  read: ()=>Promise<File>;
  generate: (file:File)=>Promise<Materi>;
  save: (m:Materi)=>Promise<Materi>;
  checkSession: ()=>void;
};
export function isPendingDocument(m:Materi):boolean {
  return Boolean(m.sourceFile && (m.status==="DIEKSTRAK" || m.status==="GAGAL_GENERATE"));
}

/** Persist a real source before requesting any generated content. The draft is itself the durable retry state. */
export async function storeDocumentDraft(file:File,level:TingkatMateri,language:MaterialLanguage,deps:StoreDeps):Promise<Materi> {
  const [hi,lo]=crypto.getRandomValues(new Uint32Array(2));
  // Random positive 52-bit safe integer, independent of device clocks.
  const id=(hi&0xfffff)*2**32+lo+1;
  const title=file.name.replace(/\.(pdf|docx)$/i,"").replace(/[-_]/g," ").trim().slice(0,255)||"Materi pribadi";
  deps.checkSession();
  const sourceFile=await deps.upload(id,file);
  deps.checkSession();
  const saved=await deps.save({
    id,judul:title,tingkat:level,bab:"Belum diproses",mataPelajaran:"Belum ditentukan",
    deskripsi:"Dokumen asli tersimpan. Ringkasan dan soal latihan belum tersedia.",
    akurasi:0,status:"DIEKSTRAK",sourceFile,bahasaPengantar:language,
    namaFileAsli:file.name,ukuranFileKb:Math.round(file.size/1024),
    tanggalUpload:new Date().toLocaleDateString("id-ID",{day:"numeric",month:"short",year:"numeric"}),
    poinKunci:[],bagianMateri:[]
  });
  deps.checkSession();
  return saved;
}

export function normalizeMaterialQuestions(material:Materi):Materi {
  const unique=new Map(uniqueQuestions(material.bagianMateri.flatMap(b=>b.generatedSoal??[])).map(q=>[q.id,q]));
  return {...material,bagianMateri:material.bagianMateri.map(b=>({...b,
    generatedSoal:(b.generatedSoal??[]).flatMap(q=>{
      const normalized=unique.get(q.id);
      if(!normalized)return [];
      unique.delete(q.id);
      return [{...normalized,kunciJawaban:normalized.opsi.find(o=>o.isBenar)?.label??normalized.kunciJawaban}];
    })
  }))};
}

/** Complete only the same existing source; a failed attempt never overwrites the saved draft. */
export async function processStoredDocument(draft:Materi,deps:ProcessDeps):Promise<Materi> {
  const source=draft.sourceFile;
  if(!source)throw new Error("Berkas materi tidak ditemukan.");
  const existing=async()=>{
    deps.checkSession();
    const current=await deps.current();
    deps.checkSession();
    if(!current || current.id!==draft.id || current.sourceFile?.id!==source.id)
      throw new Error("Berkas materi tidak ditemukan atau telah dihapus.");
    return current;
  };
  const before=await existing();
  if(!isPendingDocument(before))return before;
  const file=await deps.read();
  deps.checkSession();
  if(file.name!==source.name||file.size!==source.size)throw new Error("Ukuran atau nama berkas materi tidak sesuai.");
  const generated=normalizeMaterialQuestions(await deps.generate(file));
  deps.checkSession();
  if(generated.status!=="DIGENERATE"||!generated.bagianMateri.some(b=>b.generatedSoal?.length))
    throw new Error("AI belum menghasilkan soal yang valid. Coba lagi.");
  const latest=await existing();
  if(!isPendingDocument(latest))return latest;
  const saved=await deps.save({...generated,id:latest.id,tingkat:latest.tingkat,sourceFile:source,
    bahasaPengantar:latest.bahasaPengantar,namaFileAsli:source.name,ukuranFileKb:latest.ukuranFileKb,
    tanggalUpload:latest.tanggalUpload,bagianMateri:generated.bagianMateri.map(b=>({...b,materiId:latest.id}))});
  deps.checkSession();
  return saved;
}
