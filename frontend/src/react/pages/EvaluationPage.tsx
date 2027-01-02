import React, { useEffect, useState } from "react";
import { bimbinganApi, BIMBINGAN_CHANGED } from "../services/bimbinganApi";
import { examReadiness, teacherReportTopics, evaluationSubjectOptions } from "../services/learningIntegrity";
import { Link, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Target,
  Sparkles,
  TrendingDown,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Play,
  RotateCcw,
  BookOpen,
  ArrowLeft,
  Flame,
  Award,
  Layers,
  ChevronRight,
  MessageSquare,
  ChevronDown,
} from "lucide-react";
import { useMentor } from "../context/MentorContext";
import { useQuiz } from "../context/QuizContext";
import { useAuth } from "../context/AuthContext";
import { TopikEvaluasi } from "../types/mentor";
import { BannerMiniBook3D, PaperClipPin } from "../components/DashboardDecorations";

export const EvaluationPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, getDashboardRoute } = useAuth();
  const { topikEvaluasiList:studentTopics, getSiswaByNama, bimbinganError, studentEvaluationLoading } = useMentor();
  const [teacherReport,setTeacherReport]=useState<{owner:string;topics:TopikEvaluasi[];error?:string}>();
  const [reportRevision,setReportRevision]=useState(0);
  const isTeacher=user?.role==="guru";
  const owner=user?.id;
  useEffect(()=>{
    if(!isTeacher||!owner)return;
    let active=true;
    let seq=0;
    const refresh=()=>{
      const request=++seq;
      void bimbinganApi.evaluasi().then(rows=>{
        if(active&&request===seq)setTeacherReport({owner,topics:teacherReportTopics(rows)});
      }).catch(error=>{
        if(active&&request===seq)setTeacherReport({owner,topics:[],error:error instanceof Error?error.message:"Rapor belum dapat dimuat."});
      });
    };
    refresh();
    window.addEventListener("focus",refresh);
    window.addEventListener(BIMBINGAN_CHANGED,refresh);
    return ()=>{active=false;window.removeEventListener("focus",refresh);window.removeEventListener(BIMBINGAN_CHANGED,refresh);};
  },[owner,isTeacher,reportRevision]);
  const report=teacherReport?.owner===owner?teacherReport:undefined;
  const topikEvaluasiList=isTeacher?report?.topics??[]:studentTopics;
  const reportError=isTeacher?report?.error:bimbinganError;
  const reportLoading=isTeacher?!report:studentEvaluationLoading;
  const unavailable=reportLoading||!!reportError;
  const [remedialError, setRemedialError] = useState<string | null>(null);
  const { startSession, startRemedialSession } = useQuiz();

  const defaultTingkat: "SEMUA" | "SMP" | "SD" | "SMA" =
    user?.role === "sd"
      ? "SD"
      : user?.role === "smp"
      ? "SMP"
      : user?.role === "sma"
      ? "SMA"
      : "SEMUA";

  const [filterTingkat, setFilterTingkat] = useState<"SEMUA" | "SMP" | "SD" | "SMA">(defaultTingkat);
  const [filterMapel, setFilterMapel] = useState<string>("SEMUA");
  useEffect(()=>{
    setFilterTingkat(defaultTingkat);
    setFilterMapel("SEMUA");
  },[owner,defaultTingkat]);

  // Get current logged in student's notes only when connected to a teacher
  const currentStudent = user?.role !== "guru" && user?.name ? getSiswaByNama(user.name) : undefined;

  const hasConnectedTeacher = Boolean(
    currentStudent &&
      currentStudent.catatanGuru &&
      (currentStudent.guruPembimbing ||
        currentStudent.kodeUndanganTerhubung ||
        (currentStudent.kodeUndanganList && currentStudent.kodeUndanganList.length > 0))
  );

  const mapelOptions = evaluationSubjectOptions(filterTingkat, topikEvaluasiList);

  const filteredTopik = topikEvaluasiList
    .filter((t) => {
      if (filterTingkat !== "SEMUA" && t.tingkat !== filterTingkat) return false;
      if (filterMapel !== "SEMUA" && t.mataPelajaran !== filterMapel) return false;
      return true;
    })
    .sort((a, b) =>
      user?.role === "guru"
        ? b.persentaseAkurasi - a.persentaseAkurasi
        : a.persentaseAkurasi - b.persentaseAkurasi
    );

  const totalDikerjakan = filteredTopik.reduce((acc, t) => acc + t.totalDikerjakan, 0);
  const totalBenar = filteredTopik.reduce((acc, t) => acc + t.totalBenar, 0);
  const akurasiRataRata = totalDikerjakan > 0 ? Math.round((totalBenar / totalDikerjakan) * 100) : 0;
  const topikRemedialCount = filteredTopik.filter(
    (t) => !t.statusPenguasaan.startsWith("Tuntas") && t.persentaseAkurasi < 70
  ).length;

  const handleLaunchRemedial = async (topik: TopikEvaluasi) => {
    try { await startRemedialSession(topik.tingkat, topik.namaTopik, topik.mataPelajaran); navigate("/latihan/quiz"); }
    catch (error) { setRemedialError(error instanceof Error ? error.message : "Remedial belum tersedia."); }
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-800 p-4 sm:p-6 md:p-10 relative overflow-hidden">
      {/* Background Ambient Glow */}
      <div className="absolute top-0 right-1/4 w-96 h-96 bg-[#B8CFB3]/30 rounded-full blur-3xl pointer-events-none"></div>

      <div className="max-w-6xl mx-auto space-y-6 relative z-10">
        {(reportError || remedialError) && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{reportError || remedialError} {isTeacher&&reportError&&<button type="button" className="underline" onClick={()=>{setTeacherReport(undefined);setReportRevision(r=>r+1);}}>Coba lagi</button>}</p>}
        {reportLoading&&<p role="status" className="text-sm text-slate-600">Memuat rapor belajar…</p>}
        {/* Top Breadcrumb Header */}
        <div className="flex items-center justify-between">
          <button
            onClick={() => navigate(user ? getDashboardRoute(user.role) : "/")}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#84A282] transition px-3.5 py-2 rounded-xl bg-white border border-[#B8CFB3] shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Dasbor</span>
          </button>

          <div className="flex items-center gap-2">
            {user?.role === "guru" ? (
              <Link
                to="/mentor/review"
                className="text-xs font-bold text-[#60795e] hover:text-[#4e634d] bg-[#B8CFB3]/40 border border-[#B8CFB3] px-3.5 py-2 rounded-xl transition shadow-sm"
              >
                Review Bank Soal AI
              </Link>
            ) : (
              <Link
                to="/latihan"
                className="text-xs font-bold text-white bg-[#84A282] hover:bg-[#739071] px-3.5 py-2 rounded-xl transition flex items-center gap-1.5 shadow-sm"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Mulai Sesi Latihan Baru</span>
              </Link>
            )}
          </div>
        </div>

        {/* 1. Header Hero Banner */}
        <div className="rounded-3xl bg-gradient-to-r from-[#84A282] via-[#739071] to-[#60795e] p-5 sm:p-8 text-white shadow-md relative overflow-hidden">
          <div aria-hidden="true" className="absolute -right-10 -bottom-12 w-48 h-48 rounded-full border-[20px] border-white/10 pointer-events-none" />
          <div aria-hidden="true" className="sm:hidden absolute right-3 bottom-2 z-0 opacity-85 pointer-events-none">
            <BannerMiniBook3D badge="Rapor" />
          </div>
          <div className="space-y-4 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-2">
                <h1 className="text-xl sm:text-3xl font-black">
                  Analisis Titik Kelemahan & Rapor Belajar Siswa
                </h1>

                <p className="text-[#FEFAF3]/95 text-xs sm:text-sm max-w-2xl leading-relaxed">
                  Algoritma adaptif SoalKu mengelompokkan riwayat jawaban salah per bagian materi (tag topik) agar siswa dan guru dapat fokus pada kompetensi dasar yang paling membutuhkan pengulangan dan remedial.
                </p>
              </div>
              <div className="hidden sm:block pr-2 shrink-0">
                <BannerMiniBook3D badge="Rapor" />
              </div>
            </div>

            {/* Quick Stat Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 pt-2">
              <div className="p-3.5 rounded-2xl bg-white/10 sm:bg-white/15 border border-white/25 drop-shadow-sm flex flex-col justify-between">
                <span className="text-xl sm:text-2xl font-black text-white leading-tight">{unavailable?"—":totalDikerjakan}</span>
                <span className="text-[11px] text-[#FEFAF3]/90 font-medium mt-1">Total Soal Dikerjakan</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/10 sm:bg-white/15 border border-white/25 drop-shadow-sm flex flex-col justify-between">
                <span className="text-xl sm:text-2xl font-black text-white leading-tight">{unavailable||!totalDikerjakan?"—":`${akurasiRataRata}%`}</span>
                <span className="text-[11px] text-[#FEFAF3]/90 font-medium mt-1">Akurasi Rata-rata</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/10 sm:bg-white/15 border border-white/25 drop-shadow-sm flex flex-col justify-between">
                <span className="text-xl sm:text-2xl font-black text-[#F6E2E9] leading-tight whitespace-nowrap">{unavailable?"—":`${topikRemedialCount} Topik`}</span>
                <span className="text-[11px] text-[#FEFAF3]/90 font-medium mt-1">Perlu Remedial Intensif</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-white/10 sm:bg-white/15 border border-white/25 drop-shadow-sm flex flex-col justify-between">
                <span className="text-xl sm:text-2xl font-black text-white leading-tight">{unavailable?"—":examReadiness(filteredTopik)}</span>
                <span className="text-[11px] text-[#FEFAF3]/90 font-medium mt-1">Capaian KKM Topik</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bento Grid 8:4 — Penguasaan Materi (Kiri) + Catatan Guru & Fokus Remedial (Kanan) */}
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Kolom Kiri (8/12 untuk siswa, penuh untuk guru): List Tingkat Penguasaan Per Tag Topik */}
          <div className={`${isTeacher ? "lg:col-span-12" : "lg:col-span-8"} bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] rounded-3xl p-6 shadow-sm space-y-5`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#B8CFB3]/60 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Tingkat Penguasaan Per Bagian Materi (
                  {user?.role === "guru" ? "Diurutkan dari Tertinggi" : "Diurutkan dari Terlemah"})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Topik dengan akurasi di bawah KKM 70% direkomendasikan untuk remedial.
                </p>
              </div>

              <div className="flex flex-col gap-2 w-full sm:w-auto shrink-0">
                {isTeacher&&<div className="relative w-full sm:min-w-[200px]">
                <select
                  aria-label="Filter jenjang"
                  value={filterTingkat}
                  onChange={(e)=>{setFilterTingkat(e.target.value as typeof filterTingkat);setFilterMapel("SEMUA");}}
                  className="w-full bg-[#FEFAF3] hover:bg-[#F6E2E9]/40 border border-[#B8CFB3] text-slate-800 text-xs font-bold rounded-xl pl-3 pr-8 py-2 focus:outline-none focus:ring-2 focus:ring-[#84A282]/30 focus:border-[#84A282] transition appearance-none cursor-pointer shadow-sm"
                >
                  <option value="SEMUA">Semua Jenjang</option>
                  <option value="SD">SD</option>
                  <option value="SMP">SMP</option>
                  <option value="SMA">SMA</option>
                </select>
                <ChevronDown className="w-4 h-4 text-[#739071] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>}
                <div className="relative w-full sm:min-w-[200px]">
                <select
                  aria-label="Filter mata pelajaran"
                  value={filterMapel}
                  onChange={(e) => setFilterMapel(e.target.value)}
                  className="w-full bg-[#FEFAF3] hover:bg-[#F6E2E9]/40 border border-[#B8CFB3] text-slate-800 text-xs font-bold rounded-xl pl-3 pr-8 py-2 focus:outline-none focus:ring-2 focus:ring-[#84A282]/30 focus:border-[#84A282] transition appearance-none cursor-pointer shadow-sm"
                >
                  <option value="SEMUA">Semua Mata Pelajaran</option>
                  {mapelOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-[#739071] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

          <div className="space-y-4">
            {!unavailable&&filteredTopik.length===0&&<p className="text-sm text-slate-500">Belum ada riwayat pada pilihan ini.</p>}
            {!unavailable&&filteredTopik.map((topik, idx) => {
              const isTuntas = topik.statusPenguasaan.startsWith("Tuntas") || topik.persentaseAkurasi >= 70;
              const isRemedial = !isTuntas && (topik.statusPenguasaan === "Perlu Remedial" || topik.persentaseAkurasi < 70);
              const isPenguatan = !isTuntas && !isRemedial;

              return (
                <div
                  key={topik.id}
                  className={`p-5 rounded-2xl border transition space-y-3.5 ${
                    isRemedial
                      ? "bg-[#FEFAF3] border-rose-300 shadow-sm"
                      : isPenguatan
                      ? "bg-[#FEFAF3] border-amber-300 shadow-sm"
                      : "bg-[#FEFAF3] border-[#B8CFB3] shadow-sm"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-3">
                      <span
                        className={`w-7 h-7 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${
                          isRemedial
                            ? "bg-rose-100 text-rose-700 border border-rose-200"
                            : isPenguatan
                            ? "bg-amber-100 text-amber-800 border border-amber-200"
                            : "bg-[#B8CFB3]/40 text-[#60795e] border border-[#B8CFB3]"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white border border-[#B8CFB3] text-slate-700">
                            {topik.tingkat} • {topik.mataPelajaran}
                          </span>
                          <span
                            className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                              isRemedial
                                ? "bg-[#F6E2E9] text-rose-900 border-rose-300"
                                : isPenguatan
                                ? "bg-amber-100 text-amber-900 border-amber-300"
                                : "bg-[#B8CFB3] text-[#243822] border-[#84A282]"
                            }`}
                          >
                            {topik.statusPenguasaan}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 mt-1">{topik.namaTopik}</h4>
                      </div>
                    </div>

                    <div className="text-right sm:self-auto self-end">
                      <span
                        className={`text-2xl font-black ${
                          isRemedial
                            ? "text-rose-600"
                            : isPenguatan
                            ? "text-amber-600"
                            : "text-[#60795e]"
                        }`}
                      >
                        {topik.persentaseAkurasi}%
                      </span>
                      <span className="block text-[11px] text-slate-500 font-medium">
                        {topik.totalBenar} dari {topik.totalDikerjakan} Soal Benar
                      </span>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full bg-[#e8e2d8] rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-2 rounded-full transition-all duration-500 ${
                        isRemedial
                          ? "bg-rose-500"
                          : isPenguatan
                          ? "bg-amber-500"
                          : "bg-[#84A282]"
                      }`}
                      style={{ width: `${topik.persentaseAkurasi}%` }}
                    ></div>
                  </div>

                  {/* AI Recommendation & Fast Action */}
                  <div className="p-3.5 rounded-xl bg-white border border-[#B8CFB3]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-sm">
                    <div className="space-y-1 flex-1">
                      <p className="text-slate-800 leading-relaxed text-[11.5px]">
                        <b className="text-[#60795e]">Rekomendasi belajar:</b> {topik.rekomendasiAksi}
                      </p>
                      <p className="text-slate-700 font-semibold text-[11px]">
                        <b className="text-[#60795e]">Tips penguatan:</b> {topik.tipsPenguatan}
                      </p>
                    </div>

                    {user?.role !== "guru" && (
                      <button
                        onClick={() => handleLaunchRemedial(topik)}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold shrink-0 flex items-center justify-center gap-1.5 transition shadow-sm bg-[#84A282] hover:bg-[#739071] text-white"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{isRemedial ? "Latihan Remedial" : "Latihan Penguatan"}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          </div>

          {/* Kolom Kanan (4/12): Catatan Guru & Fokus Remedial Teratas */}
          <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-6">
            {hasConnectedTeacher && currentStudent && (
              <div className="relative p-5 rounded-3xl bg-[#FEFAF3] border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] border-l-4 border-l-[#84A282] shadow-sm space-y-3">
                <div className="absolute -top-2.5 right-5 bg-white border border-[#B8CFB3] rounded-full p-1 shadow-sm">
                  <PaperClipPin />
                </div>
                <div className="flex items-center gap-2.5 pr-6">
                  <div className="w-9 h-9 rounded-xl bg-[#84A282]/20 text-[#60795e] flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Catatan Guru Pembimbing</h4>
                    <span className="text-[10px] text-[#60795e] font-semibold">
                      {currentStudent.guruPembimbing} • {currentStudent.terakhirAktif}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-700 italic leading-relaxed bg-white/70 p-3 rounded-xl border border-[#B8CFB3]/50">
                  “{currentStudent.catatanGuru}”
                </p>
              </div>
            )}

            {user?.role !== "guru" && !unavailable && filteredTopik.length > 0 && (
              <div className="rounded-3xl bg-gradient-to-br from-[#84A282] via-[#739071] to-[#60795e] p-5 text-white shadow-lg border-b-[3px] border-b-[#4e634d] space-y-4">
                <div className="space-y-1.5">
                  <h3 className="text-base font-black leading-snug">
                    {filteredTopik[0].namaTopik}
                  </h3>
                  <p className="text-xs text-[#FEFAF3]/90 leading-relaxed">
                    Tingkatkan nilai akurasi Anda dengan mengerjakan sesi simulasi yang diprioritaskan pada butir soal yang sering keliru.
                  </p>
                </div>

                <button
                  onClick={() => handleLaunchRemedial(filteredTopik[0])}
                  className="w-full px-5 py-3 rounded-2xl bg-white text-[#60795e] hover:bg-[#FEFAF3] font-black text-xs flex items-center justify-center gap-2 shadow-md transition"
                >
                  <span>{filteredTopik[0].persentaseAkurasi<70?"Mulai Remedial Sekarang":"Mulai Latihan Penguatan"}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default EvaluationPage;
