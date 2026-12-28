import {apiFetch} from "./apiClient";
import type {Materi} from "../types/materi";
import type {SoalReview} from "../types/mentor";
async function all<T>(endpoint:string):Promise<T[]>{const result:T[]=[];for(let page=0;;page++){const rows=await apiFetch<T[]>(`${endpoint}?page=${page}`);result.push(...rows);if(rows.length<50)return result;}}
const body=(method:string,value?:unknown)=>({method,...(value!==undefined?{body:JSON.stringify(value)}:{})});
export const workspaceApi={
  reserveModuleFile:(id:number,meta:{name:string;size:number;sha256:string})=>apiFetch<{id:string;uploadUrl:string}>(`/api/siswa/modul/${id}/source/upload-url`,body("POST",meta)),
  moduleDownloadUrl:(id:number)=>apiFetch<{url:string}>(`/api/siswa/modul/${id}/source/download-url`),
  modules:()=>all<Materi>("/api/siswa/modul"), saveModule:(m:Materi)=>apiFetch<Materi>(`/api/siswa/modul/${m.id}`,body("PUT",m)), deleteModule:(id:number)=>apiFetch<void>(`/api/siswa/modul/${id}`,body("DELETE")),
  bank:()=>all<SoalReview>("/api/mentor/bank-soal"), addBank:(items:SoalReview[])=>apiFetch<SoalReview[]>("/api/mentor/bank-soal",body("POST",items)), editBank:(q:SoalReview)=>apiFetch<SoalReview>(`/api/mentor/bank-soal/${q.id}`,body("PUT",q)), decide:(ids:number[],status:"DISETUJUI"|"DITOLAK",catatan?:string)=>apiFetch<SoalReview[]>("/api/mentor/bank-soal/review",body("POST",{ids,status,catatan})), clearBank:()=>apiFetch<void>("/api/mentor/bank-soal",body("DELETE")), approved:()=>all<SoalReview>("/api/siswa/bank-soal")
};
