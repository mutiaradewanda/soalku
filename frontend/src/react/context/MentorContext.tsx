import React,{createContext,useContext,useState,useEffect,useMemo,useRef,useCallback} from "react";
import {useAuth} from "./AuthContext";
import {bimbinganApi,keSiswaBinaan,BIMBINGAN_CHANGED,notifyBimbinganChanged} from "../services/bimbinganApi";
import {workspaceApi} from "../services/workspaceApi";
import {loadTeacherWorkspace,teacherWorkspaceStatus,type TeacherWorkspaceLoad,type TeacherWorkspaceStatus} from "../services/workspaceIntegrity";
import {aggregateTopics,uniqueQuestions} from "../services/learningIntegrity";
import {KodeUndangan,SiswaBinaan,SoalReview,TopikEvaluasi} from "../types/mentor";

type Data={owner:string;bank:SoalReview[];siswa:SiswaBinaan[];tickets:KodeUndangan[];guru:KodeUndangan[];student?:SiswaBinaan};
interface MentorContextType {
  soalList:SoalReview[]; siswaBinaanServer:SiswaBinaan[]; kodeUndanganList:KodeUndangan[]; guruTerhubung:KodeUndangan[]; bimbinganError:string|null; topikEvaluasiList:TopikEvaluasi[]; studentEvaluationLoading:boolean;
  studentPage:number; hasMoreStudents:boolean; setStudentPage:(page:number)=>void; teacherStatus:TeacherWorkspaceStatus;
  getSiswaByNama:(nama:string)=>SiswaBinaan|undefined; getPendingCount:()=>number;
  addGeneratedSoalBatch:(items:SoalReview[])=>Promise<void>; replaceRevisedSoal:(items:SoalReview[])=>Promise<void>;
  approveSoal:(id:number,reviewer?:string)=>Promise<void>; rejectSoal:(id:number,alasan:string,reviewer?:string)=>Promise<void>;
  editSoal:(id:number,patch:Partial<SoalReview>)=>Promise<void>; bulkApproveSoal:(ids:number[],reviewer?:string)=>Promise<void>; resetBankSoal:()=>Promise<void>;
  updateCatatanSiswa:(id:string,note:string)=>Promise<void>; createKodeUndangan:(request:Parameters<typeof bimbinganApi.buat>[0])=>Promise<KodeUndangan>; deleteKodeUndangan:(id:string)=>Promise<void>; salinKodeUndangan:(kode:string)=>Promise<boolean>;
  redeemKodeUndangan:(kode:string,tingkat:SiswaBinaan["tingkat"])=>Promise<KodeUndangan>; removeConnectedGuru:(kode:string)=>Promise<void>;
}
const MentorContext=createContext<MentorContextType|undefined>(undefined);
export const MentorProvider:React.FC<{children:React.ReactNode}>=({children})=>{
  const {user}=useAuth(); const [studentPage,setStudentPageRaw]=useState(0);const [hasMoreStudents,setHasMoreStudents]=useState(false);
  const setStudentPage=(page:number)=>{setStudentPageRaw(Math.max(0,page));};
  useEffect(()=>{setStudentPageRaw(0);setHasMoreStudents(false);},[user?.id]);
  const [data,setData]=useState<Data|null>(null); const [bimbinganError,setError]=useState<string|null>(null);
  const [teacherLoad,setTeacherLoad]=useState<TeacherWorkspaceLoad|null>(null);
  const teacherStatus=teacherWorkspaceStatus(teacherLoad,user?.id,studentPage);
  const ownerRef=useRef(user?.id);ownerRef.current=user?.id;const seq=useRef(0);const active=data?.owner===user?.id?data:null;
  const refresh=useCallback(async()=>{if(!user)return;const owner=user.id;const request=++seq.current;try{
    let next:Data;
    if(user.role==="guru"){
      const result=await loadTeacherWorkspace({tickets:bimbinganApi.undangan,students:()=>bimbinganApi.siswa(studentPage),bank:workspaceApi.bank});
      if(ownerRef.current===owner&&request===seq.current){
        if(result.students)setHasMoreStudents(result.students.length===50);
        setTeacherLoad({owner,page:studentPage,status:teacherWorkspaceStatus(null,owner,studentPage,result)});
        setData(previous=>{
          const own=previous?.owner===owner?previous:undefined;
          return {owner,tickets:result.tickets??own?.tickets??[],siswa:result.students?.map(keSiswaBinaan)??own?.siswa??[],bank:result.bank??own?.bank??[],guru:[]};
        });
        setError(result.errors.length?result.errors.join(" "):null);
      }
      return;
    }
    else {const [guru,riwayatPengerjaan,notes]=await Promise.all([bimbinganApi.guru(),bimbinganApi.riwayat(),bimbinganApi.catatan()]);const student=keSiswaBinaan({id:owner,nama:user.name,kelas:user.grade,tingkat:user.role.toUpperCase() as SiswaBinaan["tingkat"],riwayatPengerjaan,catatanGuru:notes.map(n=>`${n.namaGuru}: ${n.catatan}`).join("\n\n")});next={owner,tickets:[],siswa:[],bank:[],guru,student:{...student,guruPembimbing:guru[0]?.dibuatOleh,kodeUndanganList:guru.map(t=>t.kode)}};}
    if(ownerRef.current===owner&&request===seq.current){setData(next);setError(null);}
  }catch(e){if(ownerRef.current===owner&&request===seq.current){setError(e instanceof Error?e.message:"Data bimbingan belum dapat dimuat.");if(user.role==="guru")setTeacherLoad({owner,page:studentPage,status:teacherWorkspaceStatus(null,owner,studentPage,{})});}}},[user,studentPage]);
  useEffect(()=>{setError(null);void refresh();window.addEventListener("focus",refresh);window.addEventListener(BIMBINGAN_CHANGED,refresh);return()=>{seq.current++;window.removeEventListener("focus",refresh);window.removeEventListener(BIMBINGAN_CHANGED,refresh);};},[refresh]);
  const soalList=active?.bank??[];const siswaBinaanServer=active?.siswa??[];const kodeUndanganList=active?.tickets??[];const guruTerhubung=active?.guru??[];
  const topikEvaluasiList=useMemo(()=>aggregateTopics((active?.student?[active.student]:[]).flatMap(s=>(s.riwayatPengerjaan??[]).map(r=>({...r,idSesi:`${s.id}:${r.idSesi}`,tingkat:r.tingkat??s.tingkat})))),[active,user?.role]);
  function assertOwner(role:"guru"|"student"){if(!user||(role==="guru"?user.role!=="guru":user.role==="guru"))throw new Error("Akun tidak memiliki akses.");return user.id;}
  function updateBank(owner:string,items:SoalReview[]){if(ownerRef.current!==owner)return;seq.current++;setData(prev=>prev?.owner===owner?{...prev,bank:[...items,...prev.bank.filter(q=>!items.some(x=>x.id===q.id))]}:prev);void refresh();}
  const addGeneratedSoalBatch=async(items:SoalReview[])=>{const owner=assertOwner("guru");const unique=uniqueQuestions(items);if(!unique.length)throw new Error("Tidak ada soal unik.");updateBank(owner,await workspaceApi.addBank(unique));};
  const editSoal=async(id:number,patch:Partial<SoalReview>)=>{const owner=assertOwner("guru");const q=soalList.find(x=>x.id===id);if(!q)throw new Error("Soal tidak ditemukan.");updateBank(owner,[await workspaceApi.editBank({...q,...patch,id})]);};
  const replaceRevisedSoal=async(items:SoalReview[])=>{const owner=assertOwner("guru");const saved:SoalReview[]=[];try{for(const q of items){if(ownerRef.current!==owner)throw new Error("Akun telah berubah.");saved.push(await workspaceApi.editBank(q));}}finally{updateBank(owner,saved);}};
  const decide=async(ids:number[],status:"DISETUJUI"|"DITOLAK",note?:string)=>{const owner=assertOwner("guru");updateBank(owner,await workspaceApi.decide(ids,status,note));};
  const resetBankSoal=async()=>{assertOwner("guru");await workspaceApi.clearBank();await refresh();};
  const updateCatatanSiswa=async(id:string,note:string)=>{assertOwner("guru");await bimbinganApi.simpanCatatan(id,note);await refresh();};
  const createKodeUndangan=async(request:Parameters<typeof bimbinganApi.buat>[0])=>{assertOwner("guru");const ticket=await bimbinganApi.buat(request);await refresh();return ticket;};
  const deleteKodeUndangan=async(id:string)=>{assertOwner("guru");await bimbinganApi.cabut(id);await refresh();};
  const redeemKodeUndangan=async(kode:string,tingkat:SiswaBinaan["tingkat"])=>{assertOwner("student");if(!user||user.role==="guru")throw new Error("Masuk sebagai siswa.");const ticket=await bimbinganApi.hubungkan(kode,tingkat,user.grade);notifyBimbinganChanged();await refresh();return ticket;};
  const removeConnectedGuru=async(kode:string)=>{assertOwner("student");await bimbinganApi.putuskan(kode);notifyBimbinganChanged();await refresh();};
  const salinKodeUndangan=async(kode:string)=>{try{await navigator.clipboard.writeText(kode);return true;}catch{return false;}};
  return <MentorContext.Provider value={{studentPage,hasMoreStudents,setStudentPage,teacherStatus,soalList,siswaBinaanServer,kodeUndanganList,guruTerhubung,bimbinganError,topikEvaluasiList,studentEvaluationLoading:!active&&!bimbinganError,getSiswaByNama:()=>active?.student,getPendingCount:()=>soalList.filter(q=>q.statusReview==="MENUNGGU").length,addGeneratedSoalBatch,replaceRevisedSoal,approveSoal:id=>decide([id],"DISETUJUI"),rejectSoal:(id,note)=>decide([id],"DITOLAK",note),editSoal,bulkApproveSoal:ids=>decide(ids,"DISETUJUI"),resetBankSoal,updateCatatanSiswa,createKodeUndangan,deleteKodeUndangan,salinKodeUndangan,redeemKodeUndangan,removeConnectedGuru}}>{children}</MentorContext.Provider>;
};
export function useMentor(){const context=useContext(MentorContext);if(!context)throw new Error("useMentor harus digunakan dalam MentorProvider");return context;}
