import React, { useState, useEffect } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import {
  Shuffle,
  Clock,
  ShieldAlert,
  CheckCircle2,
  Check,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  School,
  BookOpen,
  Layers,
  HelpCircle,
  Zap,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useQuiz } from "../context/QuizContext";
import { workspaceApi } from "../services/workspaceApi";
import { workspaceErrorMessage } from "../services/workspaceIntegrity";
import { getRemoteDatasetSubjectsAsync, getRemoteSubjectQuestionsAsync } from "../services/referenceQuestionBank";
import { ModeLatihan } from "../types/quiz";
import {
  BannerMiniBook3D,
  BookmarkRibbon,
  PaperClipPin,
} from "../components/DashboardDecorations";

export const PilihLatihanPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, getDashboardRoute } = useAuth();
  const { currentSession, startSession, startTimedSession, startGuruSession, isRestoringSession, restoreError } = useQuiz();

  const modeParam = searchParams.get("mode");
  const normalizedMode = modeParam === "KELEMAHAN" ? "FOKUS_KELEMAHAN" : modeParam;
  const initialMode: ModeLatihan =
    normalizedMode && ["ACAK", "BERWAKTU", "FOKUS_KELEMAHAN"].includes(normalizedMode)
      ? (normalizedMode as ModeLatihan)
      : "FOKUS_KELEMAHAN";

  const [selectedMode, setSelectedMode] = useState<ModeLatihan>(initialMode);
  const tingkat = user?.role === "sd" ? "SD" : user?.role === "sma" ? "SMA" : "SMP";
  const [selectedJumlah, setSelectedJumlah] = useState(tingkat === "SD" ? 10 : tingkat === "SMA" ? 25 : 20);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [guruSubjects,setGuruSubjects]=useState<string[]>([]);
  const [guruMapel,setGuruMapel]=useState("");
  const [guruError,setGuruError]=useState("");
  useEffect(()=>{let active=true;setGuruSubjects([]);setGuruMapel("");setGuruError("");
    if(user&&user.role!=="guru")workspaceApi.approved().then(rows=>{if(active){const subjects=[...new Set(rows.filter(q=>q.tingkat===tingkat).map(q=>q.mataPelajaran))];setGuruSubjects(subjects);setGuruMapel(subjects[0]??"");}}).catch(e=>{if(active)setGuruError(workspaceErrorMessage(e,"Bank soal guru"));});
    return()=>{active=false;};
  },[user?.id,tingkat]);

  const kelas = user && user.role !== "guru" ? user.grade : "";
  const [datasetSubjects, setDatasetSubjects] = useState<{subject: string; count: number}[]>([]);
  const [datasetMapel, setDatasetMapel] = useState("");
  const [datasetError, setDatasetError] = useState("");
  const [datasetLoading, setDatasetLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setDatasetSubjects([]); setDatasetMapel(""); setDatasetError("");
    if (!kelas) return;
    setDatasetLoading(true);
    getRemoteDatasetSubjectsAsync(tingkat, kelas, 10).then(subjects => {
      if (!active) return;
      setDatasetSubjects(subjects); setDatasetMapel(subjects[0]?.subject ?? "");
    }).catch(e => {
      if (active) setDatasetError(e instanceof Error ? e.message : "Dataset tidak tersedia.");
    }).finally(() => { if (active) setDatasetLoading(false); });
    return () => { active = false; };
  }, [tingkat, kelas, user?.id]);

  const resumeTimed = currentSession?.status === "BERLANGSUNG";

  const handleStartExam = async () => {
    setStartError(null);
    setStarting(true);
    try {
      const docEl = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
      if ((resumeTimed ? currentSession?.mode === "BERWAKTU" : selectedMode === "BERWAKTU") && !document.fullscreenElement) {
        if (docEl.requestFullscreen) void docEl.requestFullscreen().catch(() => {});
        else if (docEl.webkitRequestFullscreen) void docEl.webkitRequestFullscreen().catch(() => {});
      }
      if (!resumeTimed) {
        if (selectedMode === "BERWAKTU") await startTimedSession(selectedJumlah, tingkat);
        else await startSession(selectedMode, selectedJumlah, tingkat);
      }
      navigate("/latihan/quiz");
    } catch (error) {
      setStartError(error instanceof Error ? error.message : "Sesi tidak dapat dimulai. Coba lagi.");
    } finally {
      setStarting(false);
    }
  };

  const handleStartDataset = async () => {
    if (!kelas || !datasetMapel || resumeTimed) return;
    setStartError(null); setStarting(true);
    try {
      if (selectedMode === "BERWAKTU" && !document.fullscreenElement)
        void document.documentElement.requestFullscreen?.().catch(() => {});
      const refs = await getRemoteSubjectQuestionsAsync(tingkat, datasetMapel, 10000, kelas);
      if (!refs.length) throw new Error("Belum ada soal terverifikasi untuk kelas dan mata pelajaran ini.");
      await startSession(selectedMode, selectedJumlah, tingkat, refs.map((q,i) => ({
        id: i+1, tingkat, kelas, mapel: q.mataPelajaran, bagianMateriId: 900,
        topik: q.topikUtama, pertanyaan: q.pertanyaan, opsi: q.opsi.map(o=>({label:o.label,teks:o.teks})),
        kunciJawabanIndex: q.opsi.findIndex(o=>o.isBenar), pembahasan: q.pembahasan, kesulitan: q.tingkatKesulitan
      })), datasetMapel, "Dataset terverifikasi");
      navigate("/latihan/quiz");
    } catch (e) {
      setStartError(e instanceof Error ? e.message : "Dataset tidak dapat dimulai.");
    } finally { setStarting(false); }
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-800 p-4 sm:p-6 md:p-10 relative overflow-hidden">
      {/* Background Glow */}
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-[#B8CFB3]/30 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-[#F6E2E9]/50 rounded-full blur-3xl pointer-events-none"></div>

      <div className="max-w-5xl mx-auto space-y-6 relative z-10">
        {/* Navigation Top */}
        <div className="flex items-center justify-between">
          <Link
            to={user ? getDashboardRoute(user.role) : "/"}
            className="inline-flex items-center gap-1.5 text-xs text-slate-700 hover:text-[#84A282] transition px-3 py-1.5 rounded-xl bg-white border border-[#B8CFB3] shadow-sm font-medium"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Dasbor</span>
          </Link>
        </div>

        {/* Banner Header */}
        <div className="rounded-3xl bg-gradient-to-r from-[#84A282] via-[#739071] to-[#60795e] p-5 sm:p-8 text-white shadow-md relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div aria-hidden="true" className="absolute -right-10 -bottom-12 w-48 h-48 rounded-full border-[20px] border-white/10 pointer-events-none" />
          <div aria-hidden="true" className="sm:hidden absolute right-3 bottom-2 z-0 opacity-90 pointer-events-none">
            <BannerMiniBook3D badge="Mode CBT" />
          </div>
          <div className="relative z-10 space-y-2 max-w-xl pr-16 sm:pr-0">
            <h1 className="text-xl sm:text-3xl font-black">Konfigurasi Mode Sesi Belajar</h1>
            <p className="text-[#FEFAF3]/95 text-xs sm:text-sm leading-relaxed">
              Pilih metode simulasi yang paling sesuai dengan target belajarmu hari ini, kemudian tentukan jumlah butir soal latihan.
            </p>
          </div>
          <div className="hidden sm:block relative z-10 pr-2 shrink-0">
            <BannerMiniBook3D badge="Mode CBT" />
          </div>
        </div>

        {/* 1. Pilih Strategi Mode Latihan */}
        <div className="space-y-3">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block">
            1. Pilih Mode Latihan
          </label>

          <div className="grid sm:grid-cols-3 gap-4">
            {/* Mode Fokus Kelemahan */}
            <div
              onClick={() => setSelectedMode("FOKUS_KELEMAHAN")}
              className={`relative p-5 rounded-2xl border border-b-[3px] cursor-pointer transition-all duration-200 hover:-translate-y-1 flex flex-col justify-between ${
                selectedMode === "FOKUS_KELEMAHAN"
                  ? "bg-[#F6E2E9]/60 border-[#84A282] border-b-[#60795e] text-slate-900 shadow-md scale-[1.01]"
                  : "bg-white border-[#B8CFB3]/60 border-b-[#B8CFB3] hover:border-[#84A282] text-slate-700 shadow-sm"
              }`}
            >
              {selectedMode === "FOKUS_KELEMAHAN" && (
                <div className="absolute -top-0.5 right-4 pointer-events-none">
                  <BookmarkRibbon />
                </div>
              )}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F6E2E9] text-[#739071] flex items-center justify-center">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  {selectedMode === "FOKUS_KELEMAHAN" && (
                    <span className="w-5 h-5 rounded-full bg-[#84A282] text-white flex items-center justify-center text-xs font-bold">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
                <h3 className="font-bold text-slate-900 text-base">Fokus Kelemahan</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Algoritma adaptif memprioritaskan butir materi dengan frekuensi kesalahan tertinggi.
                </p>
              </div>
            </div>

            {/* Mode Berwaktu */}
            <div
              onClick={() => setSelectedMode("BERWAKTU")}
              className={`relative p-5 rounded-2xl border border-b-[3px] cursor-pointer transition-all duration-200 hover:-translate-y-1 flex flex-col justify-between ${
                selectedMode === "BERWAKTU"
                  ? "bg-[#B8CFB3]/30 border-[#84A282] border-b-[#60795e] text-slate-900 shadow-md scale-[1.01]"
                  : "bg-white border-[#B8CFB3]/60 border-b-[#B8CFB3] hover:border-[#84A282] text-slate-700 shadow-sm"
              }`}
            >
              {selectedMode === "BERWAKTU" && (
                <div className="absolute -top-0.5 right-4 pointer-events-none">
                  <BookmarkRibbon />
                </div>
              )}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 rounded-xl bg-[#B8CFB3]/40 text-[#60795e] flex items-center justify-center">
                    <Clock className="w-5 h-5" />
                  </div>
                  {selectedMode === "BERWAKTU" && (
                    <span className="w-5 h-5 rounded-full bg-[#84A282] text-white flex items-center justify-center text-xs font-bold">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
                <h3 className="font-bold text-slate-900 text-base">Mode Berwaktu</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Simulasi ujian ketat dengan hitung mundur timer live (15 menit) melatih ketangkasan dan manajemen waktu ujian.
                </p>
              </div>
            </div>

            {/* Mode Acak */}
            <div
              onClick={() => setSelectedMode("ACAK")}
              className={`relative p-5 rounded-2xl border border-b-[3px] cursor-pointer transition-all duration-200 hover:-translate-y-1 flex flex-col justify-between ${
                selectedMode === "ACAK"
                  ? "bg-[#FEFAF3] border-[#84A282] border-b-[#60795e] text-slate-900 shadow-md scale-[1.01]"
                  : "bg-white border-[#B8CFB3]/60 border-b-[#B8CFB3] hover:border-[#84A282] text-slate-700 shadow-sm"
              }`}
            >
              {selectedMode === "ACAK" && (
                <div className="absolute -top-0.5 right-4 pointer-events-none">
                  <BookmarkRibbon />
                </div>
              )}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 rounded-xl bg-[#84A282]/20 text-[#60795e] flex items-center justify-center">
                    <Shuffle className="w-5 h-5" />
                  </div>
                  {selectedMode === "ACAK" && (
                    <span className="w-5 h-5 rounded-full bg-[#84A282] text-white flex items-center justify-center text-xs font-bold">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
                <h3 className="font-bold text-slate-900 text-base">Mode Acak</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Mengacak seluruh butir soal yang telah disetujui kurikulum di seluruh topik tanpa batas waktu terburu-buru.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bento Grid 7:5 — 2. Pilih Jumlah Butir Soal + 3. Ringkasan & Mulai Sesi */}
        <div className="grid lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 p-6 rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] shadow-sm flex flex-col justify-between space-y-4">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block">
              2. Tentukan Jumlah Butir Soal Sesi Ini
            </label>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 items-center">
              {(tingkat === "SMA" ? [5, 10, 15, 25] : [5, 10, 15, 20]).map((jumlah) => (
                <button
                  key={jumlah}
                  type="button"
                  onClick={() => setSelectedJumlah(jumlah)}
                  className={`p-4 rounded-2xl border border-b-[3px] font-bold text-sm transition-all flex flex-col items-center justify-center gap-1 h-full ${
                    selectedJumlah === jumlah
                      ? "bg-[#84A282] border-[#739071] border-b-[#4e634d] text-white shadow-md scale-[1.02]"
                      : "bg-[#FEFAF3] border-[#B8CFB3] border-b-[#9BB699] text-slate-700 hover:text-slate-900 hover:border-[#84A282]"
                  }`}
                >
                  <span className="text-xl">{jumlah} Soal</span>
                  <span className="text-[10px] font-normal opacity-90">
                    {jumlah === 5
                      ? "Sesi Cepat"
                      : jumlah === 10
                      ? (tingkat === "SD" ? "Standar SD" : "Latihan Sedang")
                      : jumlah === 20
                      ? (tingkat === "SMP" ? "Standar SMP" : "Lengkap")
                      : jumlah === 25 ? "Standar SMA" : "Komprehensif"}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Pool Soal & Ringkasan Konfigurasi */}
          <div className="lg:col-span-5 relative p-6 rounded-3xl bg-[#FEFAF3] border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] shadow-sm flex flex-col justify-between gap-4">
            <div className="absolute -top-2.5 right-5 bg-white border border-[#B8CFB3] rounded-full p-1 shadow-sm">
              <PaperClipPin />
            </div>

            <div className="space-y-2 pr-6">
              <span className="text-xs font-bold text-[#60795e] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#84A282] shrink-0" />
                <span>Ringkasan sesi</span>
              </span>
              <p className="text-xs text-slate-600">Jumlah aktual mengikuti soal unik yang tersedia.</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
                <span className="px-2.5 py-1 rounded-full bg-white border border-[#B8CFB3] text-[10px] font-bold text-slate-700">
                  Maks. {selectedJumlah} Soal
                </span>
                <span className="px-2.5 py-1 rounded-full bg-white border border-[#B8CFB3] text-[10px] font-bold text-[#4A6B47]">
                  Mode {selectedMode}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-white border border-[#B8CFB3] text-[10px] font-bold text-slate-700">
                  {tingkat} ({tingkat === "SD" ? "3" : "4–5"} opsi)
                </span>
              </div>
            </div>

            <div className="space-y-2 border-t border-[#B8CFB3] pt-3">
              <label htmlFor="dataset-mapel" className="block text-sm font-semibold">Dataset soal terverifikasi</label>
              {datasetLoading ? <p className="text-xs text-slate-600">Memuat dataset…</p> :
                datasetError ? <p role="alert" className="text-xs text-rose-700">{datasetError}</p> :
                datasetSubjects.length ? <>
                  <div className="relative">
                    <select id="dataset-mapel" value={datasetMapel} onChange={e=>setDatasetMapel(e.target.value)} className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl border border-[#B8CFB3] bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-[#84A282] cursor-pointer transition shadow-sm">
                      {datasetSubjects.map(({subject,count})=><option key={subject} value={subject}>{subject} ({count} soal)</option>)}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#739071] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  <button type="button" disabled={starting || isRestoringSession || resumeTimed} onClick={handleStartDataset} className="w-full px-4 py-2.5 rounded-xl bg-white hover:bg-[#F6E2E9]/40 border border-[#84A282] text-[#60795e] font-bold text-sm transition disabled:opacity-50">Mulai dari dataset</button>
                </> : <p className="text-xs text-slate-600">Belum ada soal terverifikasi untuk kelasmu.</p>}
            </div>
            {guruError && <p role="alert" className="text-xs text-rose-700">{guruError}</p>}
            {guruSubjects.length>0 && <div className="space-y-2 border-t border-[#B8CFB3] pt-3"><label htmlFor="guru-mapel" className="block text-sm font-semibold">Bank soal guru</label><div className="relative"><select id="guru-mapel" value={guruMapel} onChange={e=>setGuruMapel(e.target.value)} className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl border border-[#B8CFB3] bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-[#84A282] cursor-pointer transition shadow-sm">{guruSubjects.map(m=><option key={m}>{m}</option>)}</select><ChevronDown className="w-4 h-4 text-[#739071] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" /></div>
            <button type="button" disabled={starting||isRestoringSession||resumeTimed} className="w-full px-4 py-2.5 rounded-xl bg-white hover:bg-[#F6E2E9]/40 border border-[#84A282] text-[#60795e] font-bold text-sm transition disabled:opacity-50" onClick={async()=>{setStarting(true);setStartError(null);try{if(selectedMode==="BERWAKTU"&&!document.fullscreenElement)void document.documentElement.requestFullscreen?.().catch(()=>{});await startGuruSession(selectedMode,selectedJumlah,tingkat,guruMapel);navigate("/latihan/quiz");}catch(e){setStartError(e instanceof Error?e.message:"Soal guru belum tersedia.");}finally{setStarting(false);}}}>Mulai dari bank soal guru</button></div>}
            {restoreError && <p role="alert" className="text-sm font-medium text-rose-700">{restoreError}</p>}
            {startError && <p role="alert" className="text-sm font-medium text-rose-700">{startError}</p>}
            <button
              disabled={starting || isRestoringSession}
              onClick={handleStartExam}
              className="w-full px-6 py-3.5 rounded-2xl bg-[#84A282] hover:bg-[#739071] border-b-[3px] border-b-[#4e634d] text-white font-bold text-sm shadow-md shadow-[#84A282]/20 flex items-center justify-center gap-2.5 transition active:translate-y-0.5"
            >
              <span>{starting || isRestoringSession ? "Memuat sesi…" : resumeTimed ? "Lanjutkan sesi aktif" : "Mulai Sesi Ujian Latihan"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PilihLatihanPage;
