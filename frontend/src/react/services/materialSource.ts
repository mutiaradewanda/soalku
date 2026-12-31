type Reservation = {id:string;uploadUrl:string};
export type SourceFile = {id:string;name:string;size:number};

export function isStoredDocument(file:File|null):boolean {
  return !!file && /\.(pdf|docx)$/i.test(file.name);
}
function privateUrl(value:string, action:"upload"|"download"):URL {
  const url=new URL(value);
  const prefix=action==="upload"?"/storage/v1/object/upload/sign/":"/storage/v1/object/sign/";
  if(url.protocol!=="https:"||!/^([a-z0-9]+)\.supabase\.co$/.test(url.hostname)||url.username||url.password||url.port||
     !url.pathname.startsWith(prefix)||!url.searchParams.get("token")||url.hash) throw new Error("Tautan penyimpanan privat tidak valid.");
  return url;
}
export async function uploadSourceFile(file:File,reserve:(meta:{name:string;size:number;sha256:string})=>Promise<Reservation>,
  checkSession:()=>void,send:typeof fetch=fetch):Promise<SourceFile> {
  if(!isStoredDocument(file)||file.size<1||file.size>10*1024*1024) throw new Error("Gunakan PDF/DOCX dengan ukuran maksimal 10 MB.");
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),
    n=>n.toString(16).padStart(2,"0")).join("");
  checkSession();
  const reservation=await reserve({name:file.name,size:file.size,sha256:hash});
  checkSession();
  const url=privateUrl(reservation.uploadUrl,"upload");
  if(!/^[a-f0-9-]{36}$/i.test(reservation.id)||!url.pathname.includes("/"+reservation.id+"/")) throw new Error("Identitas unggahan tidak sesuai.");
  const contentType=/\.pdf$/i.test(file.name)?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  // The scoped token authorizes only this object. Never send SoalKu credentials to Storage.
  const response=await send(url,{method:"PUT",headers:{"Content-Type":contentType,"Cache-Control":"max-age=0","x-upsert":"false"},body:file,
    credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(120000)});
  if(!response.ok) throw new Error("Penyimpanan file asli gagal. Modul belum disimpan, silakan coba lagi.");
  checkSession();
  return {id:reservation.id,name:file.name,size:file.size};
}
export function validateUploadUrl(url:string):URL {return privateUrl(url,"upload");}
export function validateDownloadUrl(url:string):string {return privateUrl(url,"download").toString();}

export async function readStoredDocument(source:SourceFile,link:()=>Promise<{url:string}>,checkSession:()=>void,send:typeof fetch=fetch):Promise<File> {
  if (!Number.isSafeInteger(source.size)||source.size<1||source.size>10*1024*1024) throw new Error("Ukuran berkas materi tidak valid.");
  checkSession();
  const {url}=await link();
  checkSession();
  const target=privateUrl(url,"download");
  if(!target.pathname.split("/").includes(source.id))throw new Error("Identitas berkas unduhan tidak sesuai.");
  const response=await send(target,{method:"GET",credentials:"omit",redirect:"error",
    referrerPolicy:"no-referrer",signal:AbortSignal.timeout(120000)});
  checkSession();
  if(!response.ok)throw new Error("Berkas asli tidak dapat dibaca. Coba lagi.");
  const length=response.headers.get("Content-Length");
  if(length!==null&&!response.headers.get("Content-Encoding")&&Number(length)!==source.size)throw new Error("Ukuran berkas asli tidak sesuai.");
  const blob=await response.blob();
  checkSession();
  if(blob.size!==source.size)throw new Error("Ukuran berkas asli tidak sesuai.");
  return new File([blob],source.name,{type:/\.pdf$/i.test(source.name)?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
}
