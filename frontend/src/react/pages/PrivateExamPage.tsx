import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { ApiError, apiFetch, getSessionIdentity } from "../services/apiClient";
import { agentAssessmentApi } from "../services/agentAssessmentApi";
import type { ApprovedAgentDraftSummary } from "../types/agentAssessment";
import { useAuth } from "../context/AuthContext";
import { useQuiz } from "../context/QuizContext";
import { extractDocumentText, generateExamQuestionsFromNotes, ocrPrivatePdf } from "../services/aiExtractionService";
import { newRequestId } from "../services/sessionId";
import { newManualQuestion, resizeManualQuestions, type ManualQuestion as Draft } from "../services/privateExamDraft";

type Exam = {
  id: string;
  judul: string;
  tingkat: string;
  mapel: string;
  topik: string;
  mulaiAt: string;
  tutupAt: string;
  durasiMenit: number;
  jumlahSoal: number;
  kunciDirilis: boolean;
  sesiId: string | null;
  selesai: boolean;
  jumlahPeserta: number;
  jumlahSelesai: number;
  jenis?: "UJIAN"|"LATIHAN"|"REMEDIAL";
};

type BankSummary = {id:string; tingkat:string; mapel:string; topik:string; judul:string; jumlahSoal:number};
type BankQuestion = {pertanyaan:string; opsi:{label:string;teks:string}[];kunciJawabanIndex:number;pembahasan?:string};
type Participant = {id:string;nama:string;kelas:string};
type Score = {id:string;nama:string;totalSoal:number|null;totalBenar:number|null;selesaiAt:string|null;status?:"SELESAI"|"BELUM_MULAI"|"MENGERJAKAN"|"TIDAK_HADIR"|"MENUNGGU_PENILAIAN";totalPelanggaran?:number;isAutoSubmitPelanggaran?:boolean};
const scoreStatus=(s:Score)=>({SELESAI:"Selesai",BELUM_MULAI:"Belum mulai",MENGERJAKAN:"Mengerjakan",TIDAK_HADIR:"Tidak hadir",MENUNGGU_PENILAIAN:"Menunggu penilaian"}[s.status??(s.selesaiAt?"SELESAI":"MENGERJAKAN")]);

const doodleStyle: React.CSSProperties = {
  backgroundColor: "#FDFBF7",
  backgroundImage: 'url("/doodle-pattern.svg")',
  backgroundRepeat: "repeat",
  backgroundSize: "320px 320px",
};

const inputClass =
  "block w-full rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] px-3.5 py-2.5 mt-1 text-sm text-slate-800 focus:outline-none focus:border-[#84A282] transition";
const selectClass =
  "block w-full appearance-none rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] pl-3.5 pr-10 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-[#84A282] cursor-pointer transition";
const btn =
  "rounded-xl bg-[#60795e] hover:bg-[#4e634d] text-white px-4 py-2 text-xs sm:text-sm font-bold shadow-sm transition disabled:opacity-50";

export function PrivateExamPage() {
  const { user } = useAuth();
  const identity = getSessionIdentity();
  return user && identity ? <PrivateExamSession key={identity} identity={identity} /> : null;
}

function PrivateExamSession({identity}: {identity: string}) {
  const current = () => identity === getSessionIdentity();
  const { user, getDashboardRoute } = useAuth();
  const { startPrivateExam } = useQuiz();
  const nav = useNavigate();
  const teacher = user?.role === "guru";
  const endpoint = teacher ? "/api/mentor/ujian-privat" : "/api/siswa/ujian-privat";
  const [rows, setRows] = useState<Exam[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [draftId, setDraftId] = useState(newRequestId);
  const [title, setTitle] = useState("");
  const initialLevel = user?.role === "guru" && user.jenjang !== "SEMUA" ? user.jenjang : "SMA";
  const [level, setLevel] = useState<string>(initialLevel);
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [opens, setOpens] = useState("");
  const [closes, setCloses] = useState("");
  const [minutes, setMinutes] = useState(15);
  const [questions, setQuestions] = useState<Draft[]>(() => [newManualQuestion(initialLevel)]);
  const manualContext = useRef({level: String(initialLevel), subject: "", topic: ""});
  const [banks,setBanks]=useState<BankSummary[]>([]);
  const [bankPage,setBankPage]=useState(0);
  const [bankQuestions,setBankQuestions]=useState<BankQuestion[]>([]);
  const [selectedBank,setSelectedBank]=useState<BankSummary|null>(null);
  const [bankId,setBankId]=useState(newRequestId);
  const [editingBank,setEditingBank]=useState<string|null>(null);
  const [kind,setKind]=useState<"UJIAN"|"LATIHAN"|"REMEDIAL">("UJIAN");
  const [target,setTarget]=useState<"all"|"class"|"students">("all");
  const [participants,setParticipants]=useState<Participant[]>([]);
  const [targetClass,setTargetClass]=useState("");
  const [targetStudents,setTargetStudents]=useState<string[]>([]);
  const [file,setFile]=useState<File|null>(null);
  const [count,setCount]=useState(5);
  const [useOcr,setUseOcr]=useState(false);
  const [scoreExam,setScoreExam]=useState<Exam|null>(null);
  const [scores,setScores]=useState<Score[]>([]);
  const [searchParams]=useSearchParams();
  const initialAgentId=searchParams.get("agentDraftId");
  const initialAgentVer=searchParams.get("version");
  const [questionSourceMode,setQuestionSourceMode]=useState<"MANUAL"|"AGENT">(initialAgentId&&initialAgentVer?"AGENT":"MANUAL");
  const [approvedAgentDrafts,setApprovedAgentDrafts]=useState<ApprovedAgentDraftSummary[]>([]);
  const [selectedAgentDraftKey,setSelectedAgentDraftKey]=useState(initialAgentId&&initialAgentVer?`${initialAgentId}:${initialAgentVer}`:"");
  const [chosenAgentDraft,setChosenAgentDraft]=useState<ApprovedAgentDraftSummary|null>(null);
  const [agentPage,setAgentPage]=useState(0);
  const [agentListError,setAgentListError]=useState("");
  const [agentLoading,setAgentLoading]=useState(false);
  const selectionEpoch=useRef(0);
  const chosenRef=useRef<ApprovedAgentDraftSummary|null>(null);
  const agentListEpoch=useRef(0);
  const changeManualLevel = (next: string): boolean => {
    if (next === level) return true;
    const adjusted = resizeManualQuestions(questions, next);
    if (!adjusted) {
      setMessage("Jenjang tidak diubah. Kosongkan opsi tambahan dan pilih kunci yang sesuai sebelum mengurangi jumlah opsi.");
      return false;
    }
    setQuestions(adjusted);
    setLevel(next);
    setMessage("");
    return true;
  };
  const switchToManual = () => {
    ++selectionEpoch.current;
    if (questionSourceMode === "AGENT") {
      setLevel(manualContext.current.level);
      setSubject(manualContext.current.subject);
      setTopic(manualContext.current.topic);
    }
    setQuestionSourceMode("MANUAL");
  };
  const switchToAgent = () => {
    if (questionSourceMode === "MANUAL") manualContext.current = {level,subject,topic};
    setQuestionSourceMode("AGENT");
    applyAgentDraft(chosenAgentDraft);
  };
  const applyAgentDraft=(chosen:ApprovedAgentDraftSummary|null)=>{
    ++selectionEpoch.current;
    chosenRef.current=chosen;
    setChosenAgentDraft(chosen);
    setSelectedAgentDraftKey(chosen?`${chosen.draftId}:${chosen.version}`:"");
    if(chosen){setLevel(chosen.level);setSubject(chosen.subject);setTopic(chosen.topic);}
  };
  const loadApproved=async(p:number)=>{
    if(!current())return;
    const epoch=++agentListEpoch.current;
    const valid=()=>current()&&agentListEpoch.current===epoch;
    const selected=chosenRef.current;
    const selection=selectionEpoch.current;
    setAgentLoading(true);setAgentListError("");
    try{
      const items=await agentAssessmentApi.listApprovedDrafts(p);
      if(!valid())return;
      setApprovedAgentDrafts(items);setAgentPage(p);
      if(selected&&selectionEpoch.current===selection){
        try {
          await agentAssessmentApi.getApprovedDraft(selected.draftId,selected.version);
        } catch(e) {
          if(!valid()||selectionEpoch.current!==selection)return;
          if(e instanceof ApiError&&e.status===404){
            applyAgentDraft(null);
            setAgentListError("Paket pilihan sudah tidak disetujui. Pilih versi yang masih berlaku.");
          }else throw e;
        }
      }
    }catch(e){if(valid())setAgentListError(e instanceof Error?e.message:"Paket agen gagal dimuat.");}
    finally{if(valid())setAgentLoading(false);}
  };
  const bankEndpoint="/api/mentor/ujian-privat/bank";

  const questionPayload=()=>questions.map((q,i)=>({
    id:i+1,tingkat:level,bagianMateriId:1,topik:topic,pertanyaan:q.prompt,
    opsi:q.options.map((teks,j)=>({label:"ABCDE"[j],teks})),
    kunciJawabanIndex:q.correct,pembahasan:q.explanation,kesulitan:"SEDANG",hasDiagram:false,
  }));

  const readBanks=async(p:number)=>{
    if(!current())return;
    try{const identity=getSessionIdentity();const data=await apiFetch<BankSummary[]>(bankEndpoint+"?page="+p);if(identity!==getSessionIdentity())return;setBanks(data);setBankPage(p);}
    catch(e){setMessage(e instanceof Error?e.message:"Bank soal tidak dapat dimuat.");}
  };
  useEffect(()=>{
    setBanks([]);setBankQuestions([]);setSelectedBank(null);setScoreExam(null);setScores([]);setQuestions([newManualQuestion(initialLevel)]);setParticipants([]);setTargetStudents([]);setTargetClass("");setFile(null);
    if(teacher){
      void readBanks(0);
      void loadApproved(0);
      if(initialAgentId&&initialAgentVer){
        const selection=++selectionEpoch.current;
        void agentAssessmentApi.getApprovedDraft(initialAgentId,Number(initialAgentVer)).then(chosen=>{
          if(current()&&selectionEpoch.current===selection)applyAgentDraft(chosen);
        }).catch(e=>{
          if(current()&&selectionEpoch.current===selection){applyAgentDraft(null);setAgentListError(e instanceof Error?e.message:"Paket agen tidak lagi disetujui.");}
        });
      }
    }
  },[teacher,user?.id]);
  useEffect(()=>{setParticipants([]);setTargetClass("");setTargetStudents([]);},[level,subject,topic,target]);

  const saveBank=async()=>{
    if(!current())return;
    setBusy(true);setMessage("");
    try{
      const saved=await apiFetch<{info:BankSummary;soal:BankQuestion[]}>(editingBank?bankEndpoint+"/"+editingBank:bankEndpoint,{method:editingBank?"PUT":"POST",body:JSON.stringify({id:editingBank??bankId,tingkat:level,mapel:subject,topik:topic,judul:title,soal:questionPayload()})});
      if(!current())return;
      setSelectedBank(saved.info);setBankQuestions(saved.soal);setEditingBank(null);setBankId(newRequestId());setMessage("Bank soal privat tersimpan.");if(current())await readBanks(0);
    }catch(e){setMessage(e instanceof Error?e.message:"Gagal menyimpan bank.");}finally{setBusy(false);}
  };
  const openBank=async(b:BankSummary)=>{
    if(!current())return;
    setBusy(true);setMessage("");
    try{
      const identity=getSessionIdentity();
      const data=await apiFetch<{info:BankSummary;soal:BankQuestion[]}>(bankEndpoint+"/"+b.id);
      if(identity!==getSessionIdentity())return;
      setSelectedBank(data.info);setBankQuestions(data.soal);
    }catch(e){setMessage(e instanceof Error?e.message:"Gagal memuat soal.");}finally{setBusy(false);}
  };
  const editBank=()=>{
    if(!current()||!selectedBank||!window.confirm("Muat bank ke editor? Draf soal saat ini akan diganti."))return;
    setEditingBank(selectedBank.id);setTitle(selectedBank.judul);setLevel(selectedBank.tingkat);setSubject(selectedBank.mapel);setTopic(selectedBank.topik);
    setQuestions(bankQuestions.map(q=>({prompt:q.pertanyaan,options:q.opsi.map(o=>o.teks),correct:q.kunciJawabanIndex,explanation:q.pembahasan||""})));
  };
  const deleteBank=async()=>{
    if(!current()||!selectedBank||!window.confirm("Hapus bank ini? Ujian yang sudah dibuat tidak akan berubah."))return;
    setBusy(true);setMessage("");
    try{
      await apiFetch(bankEndpoint+"/"+selectedBank.id,{method:"DELETE"});
      if(!current())return;
      setSelectedBank(null);setBankQuestions([]);setEditingBank(null);setMessage("Bank dihapus. Ujian yang ada tetap utuh.");await readBanks(0);
    }catch(e){setMessage(e instanceof Error?e.message:"Gagal menghapus bank.");}finally{setBusy(false);}
  };
  const addBankQuestion=(q:BankQuestion)=>{
    if(!selectedBank)return;
    if(level!==selectedBank.tingkat||subject.trim().toLowerCase()!==selectedBank.mapel.toLowerCase()||topic.trim().toLowerCase()!==selectedBank.topik.toLowerCase()){
      setMessage("Samakan jenjang, mata pelajaran dan topik dengan bank sebelum memilih soal.");return;
    }
    setQuestions(prev=>{
      const remaining=prev.filter(v=>v.prompt.trim()||v.options.some(o=>o.trim()));
      if(remaining.length>=50||remaining.some(v=>v.prompt.trim().toLowerCase()===q.pertanyaan.trim().toLowerCase()))return prev;
      return [...remaining,{prompt:q.pertanyaan,options:q.opsi.map(o=>o.teks),correct:q.kunciJawabanIndex,explanation:q.pembahasan||""}];
    });
  };
  const loadParticipants=async()=>{
    if(!current())return;
    setBusy(true);setMessage("");
    try{setParticipants(await apiFetch<Participant[]>(endpoint+"/peserta?"+new URLSearchParams({tingkat:level,mapel:subject,topik:topic})));}catch(e){setMessage(e instanceof Error?e.message:"Gagal memuat peserta.");}finally{setBusy(false);}
  };
  const generateFromFile=async()=>{
    if(!current())return;
    if(!file||!subject.trim()||!topic.trim()){setMessage("Pilih PDF/DOCX dan isi mata pelajaran serta topik.");return;}
    if(file.size>10*1024*1024||!/\.(pdf|docx)$/i.test(file.name)){setMessage("Gunakan PDF/DOCX maksimal 10 MB.");return;}
    setBusy(true);setMessage("");
    try{
      if(useOcr&&!window.confirm("PDF akan dikirim ke layanan AI Gemini untuk mengenali teks. Lanjutkan hanya jika dokumen boleh diproses oleh layanan eksternal."))return;
      const notes=useOcr?await ocrPrivatePdf(file,identity):await extractDocumentText(file);
      if(!current())return;
      if(!notes.trim())throw new Error("Tidak ditemukan teks. Untuk PDF scan aktifkan OCR, atau pilih DOCX/PDF berbasis teks.");
      const items=await generateExamQuestionsFromNotes({pembahasan:notes.slice(0,10000),mataPelajaran:subject,tingkat:level as "SD"|"SMP"|"SMA",topik:topic,jumlahSoal:count});
      if(!current())return;
      const draft=items.map(q=>({prompt:q.pertanyaan,options:q.opsi.map(o=>o.teks),correct:q.opsi.findIndex(o=>o.isBenar),explanation:q.pembahasan}));
      setQuestions(prev=>[...prev.filter(q=>q.prompt.trim()||q.options.some(o=>o.trim())),...draft].slice(0,50));
      setMessage("Soal hasil AI ditambahkan ke draf privat. Periksa pertanyaan dan kunci sebelum menyimpan.");
    }catch(e){setMessage(e instanceof Error?e.message:"Ekstraksi/generasi gagal.");}finally{setBusy(false);}
  };
  const loadScores=async(exam:Exam)=>{
    if(!current())return;
    setBusy(true);setMessage("");
    try{
      const identity=getSessionIdentity();let items:Score[]=[];
      for(let p=0;p<41;p++){const batch=await apiFetch<Score[]>(endpoint+"/"+exam.id+"/nilai?page="+p);if(identity!==getSessionIdentity())return;items=items.concat(batch);if(batch.length<50)break;}
      if(items.length>2000)throw new Error("Laporan melebihi batas 2000 peserta.");
      setScoreExam(exam);setScores(items);
    }catch(e){setMessage(e instanceof Error?e.message:"Gagal memuat nilai.");}finally{setBusy(false);}
  };

  const exportExcel=async(exam:Exam)=>{
    if(!current())return;
    setBusy(true);setMessage("");
    try{
      const data=await apiFetch<{nama:string;base64:string}>(endpoint+"/"+exam.id+"/nilai/excel");
      if(!current())return;
      const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      const link=document.createElement("a");link.href=url;link.download=data.nama;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setMessage(e instanceof Error?e.message:"Gagal mengekspor Excel.");}finally{setBusy(false);}
  };
  const printScores=()=>{
    if(!current()||!scoreExam)return;
    window.print();
  };

  const scoreViolation=(s:Score)=>{
    const count=s.totalPelanggaran??0;
    if(s.isAutoSubmitPelanggaran)return `${count||3}/3 (Auto-submit)`;
    if(count>0)return `${count}/3`;
    return s.status==="SELESAI"||s.status==="MENGERJAKAN"||s.status==="MENUNGGU_PENILAIAN"?"0/3":"—";
  };
  const scoreTable=()=> (
    <table className="w-full text-sm border-collapse">
      <thead>
        <tr className="bg-[#FEFAF3] text-slate-700 border-b border-[#B8CFB3]">
          <th className="px-3 py-2 text-left font-bold">Nama</th>
          <th className="px-3 py-2 text-left font-bold">Benar / total</th>
          <th className="px-3 py-2 text-left font-bold">Nilai</th>
          <th className="px-3 py-2 text-left font-bold">Status</th>
          <th className="px-3 py-2 text-left font-bold">Pelanggaran</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[#B8CFB3]/50">
        {scores.map(s=>(
          <tr key={s.id}>
            <td className="px-3 py-2 text-slate-900 font-medium">{s.nama}</td>
            <td className="px-3 py-2">{s.totalSoal!==null?s.totalBenar+" / "+s.totalSoal:"—"}</td>
            <td className="px-3 py-2 font-semibold">{s.totalSoal&&s.totalBenar!==null?Math.round(s.totalBenar/s.totalSoal*100):"—"}</td>
            <td className="px-3 py-2">{scoreStatus(s)}</td>
            <td className={`px-3 py-2 ${s.isAutoSubmitPelanggaran?"font-semibold text-rose-700":(s.totalPelanggaran??0)>0?"font-semibold text-amber-700":""}`}>{scoreViolation(s)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  const read = async (p: number) => {
    if(!current())return;
    setLoading(true);
    try {
      const data = await apiFetch<Exam[]>(`${endpoint}?page=${p}`);
      setRows(data);
      setMore(data.length === 50);
      setPage(p);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Gagal memuat ujian.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setRows([]);
    void read(0);
  }, [endpoint, user?.id]);

  if (!user) return null;

  const modify = (index: number, patch: Partial<Draft>) =>
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));

  async function create() {
    if(!current())return;
    if(editingBank){setMessage("Simpan atau batalkan penyuntingan bank dahulu.");return;}
    if(target==="class"&&!targetClass||target==="students"&&!targetStudents.length){setMessage("Pilih peserta terlebih dahulu.");return;}
    let agentDraftId:string|undefined;
    let agentDraftVersion:number|undefined;
    if(questionSourceMode==="AGENT"){
      const chosen=chosenAgentDraft;
      if(!chosen){setMessage("Pilih paket Agentic AI berstatus APPROVED terlebih dahulu.");return;}
      if(level!==chosen.level||subject!==chosen.subject||topic!==chosen.topic){setMessage("Pilih ulang paket agar target ujian sesuai.");return;}
      agentDraftId=chosen.draftId;
      agentDraftVersion=chosen.version;
    }
    setBusy(true);
    setMessage("");
    try {
      await apiFetch<Exam>(endpoint, {
        method: "POST",
        body: JSON.stringify({
          id: draftId,
          tingkat: level,
          mapel: subject,
          topik: topic,
          judul: title,
          mulaiAt: new Date(opens).toISOString(),
          tutupAt: new Date(closes).toISOString(),
          durasiMenit: minutes,
          ...(questionSourceMode==="AGENT" ? { agentDraftId, agentDraftVersion } : { soal: questionPayload() }),
          jenis: kind,
          targetKelas: target==="class"?targetClass:null,
          targetSiswa: target==="students"?targetStudents:null,
        }),
      });
      setDraftId(newRequestId());
      setTitle("");
      setQuestions([newManualQuestion(questionSourceMode === "AGENT" ? manualContext.current.level : level)]);
      setMessage("Ujian tersimpan. Hanya siswa yang memenuhi aturan tiket dan target peserta yang dapat melihat jadwalnya.");
      if(current())await read(0);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Gagal membuat ujian.");
      if(questionSourceMode==="AGENT"&&e instanceof ApiError&&(e.status===404||e.code==="DRAFT_NOT_APPROVED"))void loadApproved(agentPage);
    } finally {
      setBusy(false);
    }
  }

  const run = async (exam: Exam) => {
    if(!current())return;
    setBusy(true);
    setMessage("");
    try {
      const session = await startPrivateExam(exam.id);
      if(!current())return;
      nav(session.status === "SELESAI" ? "/latihan/hasil" : "/latihan/quiz");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Ujian belum dapat dibuka.");
    } finally {
      setBusy(false);
    }
  };

  const release = async (exam: Exam) => {
    if(!current())return;
    if (!window.confirm("Rilis kunci jawaban kepada peserta yang telah menyelesaikan ujian? Setelah dirilis tidak bisa ditarik kembali.")) return;
    setBusy(true);
    setMessage("");
    try {
      await apiFetch(endpoint + `/${exam.id}/rilis`, { method: "PUT" });
      if(current())await read(page);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Rilis belum berhasil.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen relative" style={doodleStyle}>
      <div className="min-h-screen bg-white/55 p-4 sm:p-6 md:p-10">
        <div className="max-w-3xl mx-auto space-y-5">
          <Link
            to={getDashboardRoute(user.role)}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#60795e] bg-white border border-[#B8CFB3] px-3.5 py-2 rounded-xl shadow-sm transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke dasbor</span>
          </Link>

          <h1 className="text-2xl font-black text-slate-900">
            {teacher ? "Kelola Ujian Privat" : "Ujian Privat"}
          </h1>

          {teacher && (
            <form
              className="space-y-4 rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] p-5 sm:p-6 shadow-md"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <h2 className="font-bold text-xl text-slate-900">Buat Ujian / Tugas</h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={switchToManual} className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${questionSourceMode==="MANUAL"?"bg-[#60795e] text-white border-[#60795e]":"bg-[#FEFAF3] text-slate-700 border-[#B8CFB3]"}`}>
                  Soal Manual / Bank Privat
                </button>
                <button type="button" disabled={busy||!!editingBank} onClick={switchToAgent} className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${questionSourceMode==="AGENT"?"bg-[#60795e] text-white border-[#60795e]":"bg-[#FEFAF3] text-slate-700 border-[#B8CFB3]"}`}>
                  Paket Agentic AI (APPROVED)
                </button>
              </div>
              {questionSourceMode==="AGENT" && (
                <div className="rounded-2xl border border-[#84A282] bg-[#FEFAF3] p-4 space-y-2">
                  <label className="block text-xs sm:text-sm font-semibold text-slate-800">
                    Pilih Paket Agentic AI yang Sudah Disetujui
                    <div className="relative mt-1">
                      <select
                        className={selectClass}
                        value={selectedAgentDraftKey}
                        disabled={busy||agentLoading}
                        onChange={e=>{
                          const val=e.target.value;
                          const chosen=approvedAgentDrafts.find(d=>`${d.draftId}:${d.version}`===val) ??
                            (chosenAgentDraft && `${chosenAgentDraft.draftId}:${chosenAgentDraft.version}`===val ? chosenAgentDraft : null);
                          applyAgentDraft(chosen);
                        }}
                      >
                        <option value="">-- Pilih paket APPROVED --</option>
                        {chosenAgentDraft && !approvedAgentDrafts.some(d=>d.draftId===chosenAgentDraft.draftId&&d.version===chosenAgentDraft.version) &&
                          <option value={selectedAgentDraftKey}>{chosenAgentDraft.level} • {chosenAgentDraft.subject} — {chosenAgentDraft.topic} (v{chosenAgentDraft.version})</option>}
                        {approvedAgentDrafts.map(d=>(
                          <option key={`${d.draftId}:${d.version}`} value={`${d.draftId}:${d.version}`}>
                            {d.level} • {d.subject} — {d.topic} (v{d.version}, {d.questionCount} soal)
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </label>
                  <div className="flex items-center gap-2 text-xs">
                    <button type="button" className="bg-white border border-[#B8CFB3] hover:bg-[#FEFAF3] rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40 shadow-sm transition" disabled={!agentPage||agentLoading||busy} onClick={()=>void loadApproved(agentPage-1)}>Sebelumnya</button>
                    <span className="font-semibold text-slate-600">Hal. {agentPage+1}</span>
                    <button type="button" className="bg-white border border-[#B8CFB3] hover:bg-[#FEFAF3] rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40 shadow-sm transition" disabled={approvedAgentDrafts.length<50||agentLoading||busy} onClick={()=>void loadApproved(agentPage+1)}>Berikutnya</button>
                    <button type="button" className="font-semibold text-[#60795e] underline" disabled={agentLoading||busy} onClick={()=>void loadApproved(agentPage)}>Muat ulang</button>
                  </div>
                  {agentListError && <p role="alert" className="text-xs text-rose-700">{agentListError}</p>}
                  {!agentLoading&&!agentListError&&!approvedAgentDrafts.length&&!chosenAgentDraft&&<p className="text-xs text-slate-600">Belum ada paket yang disetujui pada halaman ini.</p>}
                  <p className="text-xs text-slate-600">
                    Hanya paket berstatus APPROVED yang tampil. Soal diambil langsung dari snapshot server terverifikasi. <Link to="/mentor/agent" className="font-bold text-[#60795e] underline">Kelola draf di Asisten Agen AI</Link>.
                  </p>
                </div>
              )}
              <label className="block text-xs sm:text-sm font-semibold text-slate-700">Jenis penugasan
                <div className="relative mt-1">
                  <select className={selectClass} value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>
                    <option value="UJIAN">Ujian privat</option><option value="LATIHAN">Latihan terjadwal</option><option value="REMEDIAL">Remedial terjadwal</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Gunakan soal baru yang belum pernah dipublikasikan di bank latihan. Soal ujian tidak masuk bank latihan. Peserta yang terhubung sesuai jenjang, mata pelajaran dan bab hanya dapat mengerjakan sekali. Periksa kembali isi soal sebelum menyimpan karena ujian yang dibuat bersifat tetap.
              </p>
              <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                Judul
                <input className={inputClass} required maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Jenjang
                  <div className="relative mt-1">
                    <select className={selectClass} value={level} disabled={questionSourceMode==="AGENT"} onChange={(e) => changeManualLevel(e.target.value)}>
                      {["SD", "SMP", "SMA"].map((l) => (
                        <option key={l}>{l}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </label>
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Mata pelajaran
                  <input className={inputClass} required maxLength={150} readOnly={questionSourceMode==="AGENT"} value={subject} onChange={(e) => setSubject(e.target.value)} />
                </label>
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Bab / topik
                  <input className={inputClass} required maxLength={255} readOnly={questionSourceMode==="AGENT"} value={topic} onChange={(e) => setTopic(e.target.value)} />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Dibuka
                  <input className={inputClass} type="datetime-local" required value={opens} onChange={(e) => setOpens(e.target.value)} />
                </label>
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Ditutup
                  <input className={inputClass} type="datetime-local" required value={closes} onChange={(e) => setCloses(e.target.value)} />
                </label>
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Durasi (menit)
                  <input className={inputClass} type="number" min={5} max={120} required value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
                </label>
              </div>

              <section className="rounded-2xl border border-[#B8CFB3] bg-[#FEFAF3]/50 p-4 space-y-2.5">
                <h3 className="font-bold text-slate-900">Target peserta</h3>
                <div className="relative">
                  <select className={selectClass} value={target} onChange={e=>setTarget(e.target.value as typeof target)}>
                    <option value="all">Semua siswa dengan tiket sesuai</option><option value="class">Kelas tertentu</option><option value="students">Siswa pilihan / remedial</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                {target!=="all"&&<><button type="button" className={btn} disabled={busy||!subject.trim()||!topic.trim()} onClick={()=>void loadParticipants()}>Muat peserta sesuai tiket</button>
                  {target==="class"?<div className="relative"><select className={selectClass} required value={targetClass} onChange={e=>setTargetClass(e.target.value)}><option value="">Pilih kelas</option>{[...new Set(participants.map(p=>p.kelas))].map(c=><option key={c}>{c}</option>)}</select><ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" /></div>:
                  <div className="max-h-52 overflow-auto space-y-1">{participants.filter((p,i,a)=>a.findIndex(v=>v.id===p.id)===i).map(p=><label key={p.id} className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="accent-[#60795e] w-4 h-4" checked={targetStudents.includes(p.id)} disabled={!targetStudents.includes(p.id)&&targetStudents.length>=200} onChange={e=>setTargetStudents(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))}/> <span>{p.nama} · {p.kelas}</span></label>)}</div>}</>}
              </section>
              {questionSourceMode==="MANUAL" && <>
              <section className="rounded-2xl border border-[#B8CFB3] bg-[#FEFAF3]/50 p-4 space-y-2.5">
                <h3 className="font-bold text-slate-900">Bank soal privat</h3>
                <p className="text-xs text-slate-600">Simpan draf sebagai bank tanpa jadwal, atau pilih soal dari bank milik Anda. Jangan gunakan ulang kunci yang telah dirilis kepada peserta.</p>
                {banks.map(b=><button key={b.id} type="button" className="block text-sm font-medium text-[#60795e] underline" disabled={busy||!!editingBank} onClick={()=>void openBank(b)}>{b.judul} · {b.tingkat} · {b.mapel} · {b.topik} ({b.jumlahSoal})</button>)}
                <div className="flex gap-2"><button type="button" className="bg-white border border-[#B8CFB3] hover:bg-[#FEFAF3] rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40 shadow-sm transition" disabled={!bankPage||busy} onClick={()=>void readBanks(bankPage-1)}>Sebelumnya</button><button type="button" className="bg-white border border-[#B8CFB3] hover:bg-[#FEFAF3] rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40 shadow-sm transition" disabled={banks.length<50||busy} onClick={()=>void readBanks(bankPage+1)}>Berikutnya</button></div>
                {editingBank&&<p role="status" className="text-sm font-bold text-[#60795e]">Mode edit bank. <button type="button" className="underline" disabled={busy} onClick={()=>setEditingBank(null)}>Batalkan mode edit</button></p>}
                {selectedBank&&<div className="space-y-2"><div className="flex flex-wrap gap-2"><button type="button" className={btn} disabled={busy||!!editingBank} onClick={editBank}>Edit bank</button><button type="button" className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 text-rose-700 text-xs sm:text-sm font-bold transition" disabled={busy||!!editingBank} onClick={()=>void deleteBank()}>Hapus bank</button></div><button type="button" className={btn} onClick={()=>{if(changeManualLevel(selectedBank.tingkat)){setSubject(selectedBank.mapel);setTopic(selectedBank.topik);}}}>Gunakan topik bank {selectedBank.judul}</button>
                  {bankQuestions.map((q,i)=><div className="flex items-start justify-between gap-2 text-sm" key={i}><span>{q.pertanyaan}</span><button type="button" className={btn} disabled={questions.some(v=>v.prompt.trim().toLowerCase()===q.pertanyaan.trim().toLowerCase())} onClick={()=>addBankQuestion(q)}>Pilih</button></div>)}</div>}
              </section>
              <section className="rounded-2xl border border-[#B8CFB3] bg-[#FEFAF3]/50 p-4 space-y-2.5">
                <h3 className="font-bold text-slate-900">Buat draf soal dari materi</h3>
                <p className="text-xs text-slate-600">PDF berbasis teks (maks. 30 halaman) atau DOCX, hingga 10 MB. PDF scan: aktifkan OCR (maks. 3 MB, 30 halaman). Hasil AI wajib diperiksa manual.</p>
                <input type="file" accept=".pdf,.docx" className="block w-full text-xs text-slate-700 file:mr-3 file:rounded-xl file:border file:border-[#B8CFB3] file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-[#60795e] hover:file:bg-[#FEFAF3] file:shadow-sm file:cursor-pointer file:transition" onChange={e=>{setFile(e.target.files?.[0]||null);setUseOcr(false);}}/>
                {file?.name.toLowerCase().endsWith(".pdf")&&<label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="accent-[#60795e] w-4 h-4" checked={useOcr} onChange={e=>setUseOcr(e.target.checked)}/> <span>Gunakan OCR AI untuk PDF scan / campuran</span></label>}
                <label className="block text-xs sm:text-sm font-semibold text-slate-700 max-w-[180px]">Jumlah soal <input className={inputClass} type="number" min={1} max={20} value={count} onChange={e=>setCount(Number(e.target.value))}/></label>
                <button type="button" className={btn} disabled={busy||!file||count<1||count>20} onClick={()=>void generateFromFile()}>Buat soal dengan AI</button>
              </section>
              </>}
              {questionSourceMode==="MANUAL" && questions.map((q, i) => (
                <fieldset key={i} className="border border-[#B8CFB3] rounded-2xl p-4 space-y-3 bg-[#FEFAF3]/60">
                  <legend className="font-bold text-sm text-[#60795e] px-2">Soal {i + 1}</legend>
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                    Pertanyaan
                    <textarea className={inputClass} required maxLength={12000} value={q.prompt} onChange={(e) => modify(i, { prompt: e.target.value })} />
                  </label>
                  {q.options.map((option, j) => (
                    <label key={j} className="block text-xs sm:text-sm font-semibold text-slate-700">
                      Opsi {"ABCDE"[j]}
                      <input
                        className={inputClass}
                        required
                        maxLength={5000}
                        value={option}
                        onChange={(e) => modify(i, { options: q.options.map((v, k) => (k === j ? e.target.value : v)) })}
                      />
                    </label>
                  ))}
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                    Kunci jawaban
                    <div className="relative mt-1">
                      <select className={selectClass} value={q.correct} onChange={(e) => modify(i, { correct: Number(e.target.value) })}>
                        {q.options.map((_, j) => (
                          <option key={j} value={j}>
                            {"ABCDE"[j]}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </label>
                  <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                    Pembahasan (opsional)
                    <textarea className={inputClass} maxLength={12000} value={q.explanation} onChange={(e) => modify(i, { explanation: e.target.value })} />
                  </label>
                  {questions.length > 1 && (
                    <button
                      type="button"
                      className="text-xs font-bold text-rose-700 hover:underline"
                      onClick={() => setQuestions((prev) => prev.filter((_, j) => j !== i))}
                    >
                      Hapus soal
                    </button>
                  )}
                </fieldset>
              ))}

              <div className="flex flex-wrap gap-3">
                {questionSourceMode==="MANUAL" && (
                  <>
                    <button
                      type="button"
                      className="border border-[#B8CFB3] bg-[#FEFAF3] hover:bg-[#F6E2E9]/40 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold text-[#60795e] transition"
                      disabled={questions.length >= 50}
                      onClick={() => setQuestions((p) => [...p, newManualQuestion(level)])}
                    >
                      Tambah soal
                    </button>
                    <button type="button" className={btn} disabled={busy||!title.trim()||!subject.trim()||!topic.trim()||questions.some(q=>!q.prompt.trim()||q.options.some(o=>!o.trim()))} onClick={()=>void saveBank()}>{editingBank?"Simpan perubahan bank":"Simpan ke bank privat"}</button>
                  </>
                )}
                <button className={btn} disabled={busy||!!editingBank||(questionSourceMode==="AGENT"&&!chosenAgentDraft)}>
                  Simpan ujian
                </button>
              </div>
            </form>
          )}

          {message && (
            <p role="status" className="bg-white rounded-2xl p-3.5 border border-[#B8CFB3] text-xs sm:text-sm shadow-sm">
              {message}
            </p>
          )}

          {teacher&&scoreExam&&<section className="rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] p-5 sm:p-6 shadow-md space-y-3">
            <h2 className="font-bold text-lg text-slate-900">Nilai: {scoreExam.judul}</h2>
            <p className="text-xs text-slate-600">Peserta berdasarkan tiket aktif yang sesuai sebelum penutupan dan seluruh siswa yang pernah memulai ujian.</p>
            <div className="overflow-auto">{scoreTable()}</div>
            {!scores.length&&<p className="text-sm">Belum ada peserta yang memenuhi target.</p>}
            <div className="flex flex-wrap gap-2"><button type="button" className={btn} disabled={busy} onClick={()=>void exportExcel(scoreExam)}>Unduh Excel (.xlsx)</button><button type="button" className={btn} onClick={printScores}>Cetak / Simpan PDF</button><button type="button" className={btn} onClick={()=>setScoreExam(null)}>Tutup</button></div>
          </section>}
          {teacher&&scoreExam&&current()&&createPortal(
            <section className="private-exam-print-report">
              <h1>Nilai: {scoreExam.judul}</h1>
              {scoreTable()}
              {!scores.length&&<p>Belum ada peserta yang memenuhi target.</p>}
            </section>, document.body)}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-xl text-slate-900">Daftar Ujian</h2>
              <button
                className="text-xs sm:text-sm text-[#60795e] font-bold hover:underline"
                disabled={loading}
                onClick={() => void read(page)}
              >
                Refresh
              </button>
            </div>

            {loading ? (
              <p role="status" className="text-sm text-slate-600">Memuat…</p>
            ) : rows.length === 0 ? (
              <div className="rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] p-6 text-center text-sm text-slate-600 shadow-sm">
                Belum ada ujian.
              </div>
            ) : (
              rows.map((e) => (
                <article
                  key={e.id}
                  className="bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] rounded-3xl p-5 space-y-2 shadow-sm"
                >
                  <h3 className="font-bold text-lg text-slate-900">{e.judul}</h3>
                  <p className="text-xs sm:text-sm font-semibold text-[#60795e]">
                    {e.jenis==="LATIHAN"?"Latihan":e.jenis==="REMEDIAL"?"Remedial":"Ujian"} · {e.tingkat} · {e.mapel} · {e.topik} · {e.jumlahSoal} soal · {e.durasiMenit} menit
                  </p>
                  <p className="text-xs sm:text-sm text-slate-600">
                    {new Date(e.mulaiAt).toLocaleString("id-ID")} – {new Date(e.tutupAt).toLocaleString("id-ID")}
                  </p>
                  <p className="text-xs sm:text-sm text-slate-600">
                    {e.kunciDirilis ? "Kunci dirilis" : "Kunci belum dirilis"}
                    {teacher ? ` · ${e.jumlahSelesai}/${e.jumlahPeserta} peserta selesai` : ""}
                  </p>
                  {teacher&&<button className={btn} disabled={busy} onClick={()=>void loadScores(e)}>Lihat nilai</button>}
                  {teacher ? (
                    !e.kunciDirilis && (
                      <button
                        className={btn}
                        disabled={busy || Date.now() < Date.parse(e.tutupAt)}
                        onClick={() => void release(e)}
                      >
                        Rilis kunci
                      </button>
                    )
                  ) : (
                    <button
                      className={btn}
                      disabled={busy || (!e.sesiId && (Date.now() < Date.parse(e.mulaiAt) || Date.now() >= Date.parse(e.tutupAt)))}
                      onClick={() => void run(e)}
                    >
                      {e.sesiId ? (e.selesai ? "Lihat hasil" : "Buka sesi") : "Mulai ujian"}
                    </button>
                  )}
                </article>
              ))
            )}

            <div className="flex gap-2">
              <button
                disabled={page === 0 || loading}
                className="bg-white border border-[#B8CFB3] rounded-xl px-3.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-40 shadow-sm"
                onClick={() => void read(page - 1)}
              >
                Sebelumnya
              </button>
              <button
                disabled={!more || loading}
                className="bg-white border border-[#B8CFB3] rounded-xl px-3.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-40 shadow-sm"
                onClick={() => void read(page + 1)}
              >
                Berikutnya
              </button>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
