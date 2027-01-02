import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  Clock,
  Sparkles,
  Flame,
  CheckCircle2,
  HelpCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Send,
  Lightbulb,
  BrainCircuit,
  Flag,
  Shield,
  ShieldAlert,
  Maximize,
  Minimize,
  Lock,
  AlertOctagon,
} from "lucide-react";
import { useQuiz } from "../context/QuizContext";
import { useQuizPosition } from "../context/useQuizPosition";
import { useAuth } from "../context/AuthContext";
import { DigestiveDiagram } from "../components/DigestiveDiagram";
import { rememberViolation, violationCount } from "../services/quizViolations";
import { getToken } from "../services/apiClient";

const MAX_VIOLATIONS = 3;

export const QuizPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { currentSession, answerQuestion, toggleRaguRagu, decrementTimer, finishSession,
    isRestoringSession, draftError, syncDraft, syncViolations } = useQuiz();

  const { currentIndex, goToQuestion } = useQuizPosition(currentSession);
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const submitting = useRef(false);
  const autoFinishAttempted = useRef(false);

  // Anti-Cheat & CBT Security States
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [canUseFullscreen, setCanUseFullscreen] = useState(() =>
    document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === "function"
  );
  const [showFullscreenWarning, setShowFullscreenWarning] = useState<boolean>(false);
  const [violationError,setViolationError]=useState(false);
  const [violationRevision,setViolationRevision]=useState(0);
  const attempt=currentSession?.ownerId&&currentSession.syncId?{ownerId:currentSession.ownerId,syncId:currentSession.syncId}:undefined;
  const violationsCount=attempt&&currentSession?.mode==="BERWAKTU"&&currentSession.status==="BERLANGSUNG"
    ? violationCount(attempt,currentSession.totalPelanggaran??0):currentSession?.totalPelanggaran??0;
  const [showViolationModal, setShowViolationModal] = useState<boolean>(false);
  const [latestViolationReason, setLatestViolationReason] = useState<string>("");
  const [isAutoSubmitting, setIsAutoSubmitting] = useState<boolean>(false);

  const lastViolationTimeRef = useRef<number>(0);
  const lastAttempt=useRef<string>();
  const wasInFullscreenRef = useRef(false);

  const submitSession = async (violation = false, count = violationsCount) => {
    if (submitting.current) return;
    submitting.current = true;
    setIsSubmitting(true);
    setShowConfirmModal(false);
    setSubmissionError(null);
    setNeedsSignIn(false);
    try {
      await finishSession(violation, count);
      wasInFullscreenRef.current = false;
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      navigate("/latihan/hasil", { replace: true });
    } catch (error) {
      if (!getToken()) {
        setNeedsSignIn(true);
        setSubmissionError("Sesi masuk telah berakhir. Masuk kembali, lalu lanjutkan CBT Berwaktu untuk mengumpulkan jawaban.");
      } else {
        setSubmissionError(error instanceof Error ? error.message : "CBT belum terkumpul. Coba lagi.");
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const retrySubmission = () => {
    if (needsSignIn) {
      logout();
      navigate("/auth", { replace: true });
    } else {
      void submitSession(isAutoSubmitting);
    }
  };

  // If no session exists, redirect to /latihan
  useEffect(() => {
    if (!currentSession && !isRestoringSession) {
      navigate("/latihan");
    }
  }, [currentSession, isRestoringSession, navigate]);

  // Live Timer Countdown
  const running = currentSession?.status === "BERLANGSUNG";
  const isTimed = currentSession?.mode === "BERWAKTU";
  useEffect(() => {
    if (!running || !isTimed) return;
    const interval = setInterval(decrementTimer, 1000);
    return () => clearInterval(interval);
  }, [running, isTimed, decrementTimer]);

  useEffect(()=>{
    if(lastAttempt.current!==currentSession?.syncId){
      lastAttempt.current=currentSession?.syncId;
      lastViolationTimeRef.current=0;
      autoFinishAttempted.current=false;
      setIsAutoSubmitting(false);
      setShowViolationModal(false);
      setViolationError(false);
    }
  },[currentSession?.syncId]);

  useEffect(()=>{
    const update=()=>setViolationRevision(n=>n+1);
    window.addEventListener("online",update);
    window.addEventListener("storage",update);
    return ()=>{window.removeEventListener("online",update);window.removeEventListener("storage",update);};
  },[]);

  useEffect(()=>{
    if(!running||!isTimed||!attempt)return;
    if(violationsCount>=MAX_VIOLATIONS){
      if(!autoFinishAttempted.current){
        autoFinishAttempted.current=true;
        setShowViolationModal(false);
        setIsAutoSubmitting(true);
        void submitSession(true,violationsCount);
      }
    }else if(violationsCount>(currentSession.totalPelanggaran??0)){
      let active=true;
      void syncViolations(violationsCount).then(()=>{if(active)setViolationError(false);})
        .catch(()=>{if(active)setViolationError(true);});
      return ()=>{active=false;};
    }else setViolationError(false);
  },[running,isTimed,currentSession?.syncId,currentSession?.totalPelanggaran,violationsCount,violationRevision,syncViolations]);

  useEffect(() => {
    if (running && isTimed && violationsCount<MAX_VIOLATIONS && currentSession.waktuDetikSisa === 0 && !autoFinishAttempted.current && !isAutoSubmitting) {
      autoFinishAttempted.current = true;
      void submitSession();
    }
  }, [running, isTimed, currentSession?.waktuDetikSisa, isAutoSubmitting, submitSession]);

  useEffect(() => {
    if (currentSession?.status === "SELESAI" && !submitting.current) {
      wasInFullscreenRef.current=false;
      if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});
      navigate("/latihan/hasil", { replace: true });
    }
  }, [currentSession?.status, isSubmitting, navigate]);

  useEffect(()=>{
    if(!isAutoSubmitting||!submissionError||needsSignIn||!running)return;
    const retry=()=>{if(!submitting.current)void submitSession(true,violationsCount);};
    window.addEventListener("online",retry);
    return ()=>window.removeEventListener("online",retry);
  },[isAutoSubmitting,submissionError,needsSignIn,running,violationsCount,submitSession]);

  // Request Fullscreen Function
  const requestFullscreenMode = async () => {
    if (!canUseFullscreen) return;
    try {
      const docEl = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
      if (!document.fullscreenElement) {
        if (docEl.requestFullscreen) await docEl.requestFullscreen();
        else if (docEl.webkitRequestFullscreen) await docEl.webkitRequestFullscreen();
        setIsFullscreen(true);
        setShowFullscreenWarning(false);
      }
    } catch (err) {
      console.warn("Fullscreen request requires user gesture or was blocked:", err);
    }
  };

  // Auto-enter fullscreen on quiz entry (mobile & desktop) + fallback on first tap/key
  useEffect(() => {
    if (!canUseFullscreen || !running || !isTimed) return;
    void requestFullscreenMode();

    const onFirstGesture = () => {
      if (!document.fullscreenElement && running) {
        void requestFullscreenMode();
      }
    };
    window.addEventListener("pointerdown", onFirstGesture, { once: true, passive: true });
    window.addEventListener("keydown", onFirstGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
  }, [canUseFullscreen, running, isTimed]);

  // 1 & 2. Fullscreen Exit (ESC), Tab-Switch, & Blur Violation Detection
  useEffect(() => {
    if (!isTimed) return;
    const recordViolation = (reason: string) => {
      if (!currentSession || currentSession.status !== "BERLANGSUNG" || isAutoSubmitting || submitting.current) return;

      const now = Date.now();
      // Debounce 2 seconds so ESC + fullscreenchange or blur + visibilitychange don't trigger dual count
      if (now - lastViolationTimeRef.current < 2000) return;
      lastViolationTimeRef.current = now;

      if(!attempt)return;
      const previous=violationCount(attempt,currentSession.totalPelanggaran??0);
      if(previous>=MAX_VIOLATIONS)return;
      const next=rememberViolation(attempt,previous+1);
      setViolationRevision(n=>n+1);
      setLatestViolationReason(reason);
      if (next >= MAX_VIOLATIONS) {
        setShowViolationModal(false);
        setIsAutoSubmitting(true);
        autoFinishAttempted.current=true;
        void submitSession(true, next);
      } else {
        setShowViolationModal(true);
        // Send before the browser suspends the page on a tab switch; retain the local outbox on failure.
        void syncViolations(next).catch(()=>{});
      }
    };

    const handleFullscreenChange = () => {
      const inFullscreen = !!document.fullscreenElement;
      setIsFullscreen(inFullscreen);
      if (inFullscreen) {
        wasInFullscreenRef.current = true;
        setShowFullscreenWarning(false);
      } else if (wasInFullscreenRef.current && currentSession && currentSession.status === "BERLANGSUNG" && !isAutoSubmitting && !submitting.current) {
        recordViolation("Menekan tombol ESC atau keluar dari mode layar penuh saat ujian berlangsung.");
      }
    };

    const handleEscapeKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && currentSession?.status === "BERLANGSUNG" && !isAutoSubmitting && !submitting.current) {
        e.preventDefault();
        recordViolation("Menekan tombol ESC atau keluar dari mode layar penuh saat ujian berlangsung.");
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordViolation("Terdeteksi berpindah tab browser lain atau meminimalkan jendela ujian.");
      }
    };

    const handleWindowBlur = () => {
      if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
        recordViolation("Terdeteksi kehilangan fokus jendela (membuka aplikasi lain atau Alt+Tab).");
      }
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    window.addEventListener("keydown", handleEscapeKey, true);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("keydown", handleEscapeKey, true);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [currentSession, isTimed, isAutoSubmitting, submitSession]);

  // 3. Prevent Copy-Paste, Context Menu & DevTools Shortcuts (Anti Copy-Cheat)
  useEffect(() => {
    if (!isTimed) return;
    const preventContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      return false;
    };

    const preventClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
      return false;
    };

    const preventDevTools = (e: KeyboardEvent) => {
      // F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, Ctrl+U
      if (
        e.key === "F12" ||
        (e.ctrlKey && e.shiftKey && ["I", "J", "C"].includes(e.key.toUpperCase())) ||
        (e.ctrlKey && e.key.toUpperCase() === "U")
      ) {
        e.preventDefault();
        return false;
      }
    };

    document.addEventListener("contextmenu", preventContextMenu);
    document.addEventListener("copy", preventClipboard);
    document.addEventListener("cut", preventClipboard);
    document.addEventListener("paste", preventClipboard);
    window.addEventListener("keydown", preventDevTools);

    return () => {
      document.removeEventListener("contextmenu", preventContextMenu);
      document.removeEventListener("copy", preventClipboard);
      document.removeEventListener("cut", preventClipboard);
      document.removeEventListener("paste", preventClipboard);
      window.removeEventListener("keydown", preventDevTools);
    };
  }, [isTimed]);

  // 4. Prevent Tab Close / Reload (beforeunload)
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (currentSession && currentSession.status === "BERLANGSUNG") {
        e.preventDefault();
        e.returnValue = "Ujian sedang berlangsung. Jawaban Anda mungkin hilang jika keluar.";
        return e.returnValue;
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [currentSession]);

  // Keyboard Shortcuts: A, B, C, D to pick option, Enter to save & advance
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!currentSession || currentSession.status === "SELESAI" || showFullscreenWarning || showViolationModal || isAutoSubmitting)
        return;

      const currentSoal = currentSession.daftarSoal[currentIndex];
      if (!currentSoal) return;

      const key = e.key.toUpperCase();
      const opsiIndex = currentSoal.opsi.findIndex((opsi) => opsi.label === key);
      if (opsiIndex !== -1) {
        answerQuestion(currentSoal.id, opsiIndex);
      } else if (key === "ENTER") {
        if (currentIndex < currentSession.daftarSoal.length - 1) {
          goToQuestion(currentIndex + 1);
        } else {
          setShowConfirmModal(true);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentIndex, currentSession, answerQuestion, showFullscreenWarning, showViolationModal, isAutoSubmitting, goToQuestion]);

  if (!currentSession) return isRestoringSession ? <p role="status">Memuat sesi CBT…</p> : null;

  const totalSoal = currentSession.daftarSoal.length;
  const currentSoal = currentSession.daftarSoal[currentIndex];
  const userJawaban = currentSession.jawabanMap[currentSoal?.id];

  // Format timer MM:SS
  const minutes = Math.floor(currentSession.waktuDetikSisa / 60);
  const seconds = currentSession.waktuDetikSisa % 60;
  const timerFormatted = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  // Counts
  const dijawabCount = Object.values(currentSession.jawabanMap).filter(
    (j) => j.selectedOpsiIndex !== null && !j.isRaguRagu
  ).length;
  const raguCount = Object.values(currentSession.jawabanMap).filter((j) => j.isRaguRagu).length;
  const belumCount = totalSoal - (dijawabCount + raguCount);

  return (
    <div className="min-h-[100dvh] bg-transparent text-slate-800 flex flex-col justify-between select-none relative overflow-x-hidden">
      {/* 1. Bar Sesi CBT Header */}
      <header className="bg-white/95 border-b border-[#B8CFB3] sticky top-0 z-30 backdrop-blur-md px-3 sm:px-6 py-2.5 sm:py-3.5 shadow-md shadow-black/5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          {/* Sesi info */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Anti-Cheat Violation Badge */}
            {isTimed && <div
              className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border transition shadow-sm ${
                violationsCount === 0
                  ? "bg-[#B8CFB3]/30 border-[#84A282] text-[#60795e]"
                  : violationsCount === 1
                  ? "bg-amber-500/20 border-amber-400 text-amber-700"
                  : "bg-rose-500/20 border-rose-400 text-rose-700 animate-pulse"
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Pelanggaran: {violationsCount} / {MAX_VIOLATIONS}</span>
            </div>}
          </div>

          {/* Fullscreen, Streak, Timer, Selesaikan Button */}
          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2.5 ml-auto">
            {/* Fullscreen Button */}
            {isTimed && canUseFullscreen && !isFullscreen && <button
              onClick={requestFullscreenMode}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1 transition bg-[#F6E2E9] border-[#B8CFB3] text-[#739071] hover:bg-[#F6E2E9]/80"
              title="Aktifkan Layar Penuh"
            >
              <Maximize className="w-4 h-4" />
              <span className="hidden sm:inline text-[11px]">Layar Penuh</span>
            </button>}

            {/* Timer Countdown */}
            {isTimed && <div
              className={`flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-xl border text-[11px] sm:text-xs font-mono font-bold ${
                currentSession.waktuDetikSisa < 120
                  ? "bg-rose-500/20 border-rose-500 text-rose-600 animate-pulse"
                  : "bg-[#FEFAF3] border-[#B8CFB3] text-[#739071]"
              }`}
            >
              <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#84A282]" />
              <span className="hidden sm:inline">Sisa Waktu: </span>
              <span>{timerFormatted}</span>
            </div>}

            {/* Tombol Selesaikan Ujian */}
            <button
              onClick={() => setShowConfirmModal(true)}
              className="px-3 sm:px-4 py-1.5 rounded-xl bg-[#84A282] hover:bg-[#739071] text-white font-bold text-[11px] sm:text-xs shadow-md shadow-[#84A282]/20 transition whitespace-nowrap"
            >
              <span className="sm:hidden">Selesai</span>
              <span className="hidden sm:inline">Selesaikan Ujian</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. Main CBT Exam Body */}
      {violationError && <p role="alert" className="max-w-7xl mx-auto w-full px-4 pt-4 text-sm text-rose-700">Pelanggaran belum tersinkron ke server. <button type="button" className="underline" onClick={()=>setViolationRevision(n=>n+1)}>Coba lagi</button></p>}
      {(draftError || (submissionError && !isAutoSubmitting)) && (
        <div role="alert" className="max-w-7xl mx-auto w-full px-4 pt-4 text-sm font-medium text-rose-700">
          {submissionError ?? draftError}{" "}
          <button type="button" disabled={isSubmitting} className="underline" onClick={() => {
            if (submissionError) retrySubmission();
            else void syncDraft().catch(() => {});
          }}>{needsSignIn ? "Masuk kembali" : "Coba lagi"}</button>
        </div>
      )}
      <main className="max-w-7xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 flex-1 grid lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Kolom Kiri: Kartu Soal Utama & Anatomi */}
        <div className="lg:col-span-8 space-y-4 sm:space-y-5">
          <div className="bg-white border border-[#B8CFB3] rounded-2xl sm:rounded-3xl p-4 sm:p-8 shadow-sm space-y-4 sm:space-y-6">
            {/* Soal Meta Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#B8CFB3]/60 pb-4">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-[#84A282] text-white font-black text-sm flex items-center justify-center shadow-sm">
                  {currentIndex + 1}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Soal No. {currentIndex + 1} dari {totalSoal}
                    </h3>
                    {currentSession.mode === "FOKUS_KELEMAHAN" && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 text-rose-500" />
                        <span>Fokus Penguatan</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">{currentSoal?.topik}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => toggleRaguRagu(currentSoal.id)}
                  className={`px-3 py-1 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
                    userJawaban?.isRaguRagu
                      ? "bg-amber-500 text-white border-amber-600 shadow-sm"
                      : "bg-[#FEFAF3] border-[#B8CFB3] text-slate-600 hover:bg-[#F6E2E9]/40"
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{userJawaban?.isRaguRagu ? "Ragu-ragu (Aktif)" : "Ragu-ragu"}</span>
                </button>
              </div>
            </div>

            {/* Pertanyaan */}
            <p className="text-sm sm:text-base font-medium text-slate-800 leading-relaxed">
              {currentSoal?.pertanyaan}
            </p>

            {/* Visualisasi Skema Anatomi Organ (Jika Soal No. 7 / hasDiagram) */}
            {currentSoal?.hasDiagram && (
              <div className="pt-1">
                <DigestiveDiagram />
              </div>
            )}

            {/* Pilihan Ganda Opsi A, B, C, D */}
            <div className="space-y-3 pt-2">
              {currentSoal?.opsi.map((opsi, idx) => {
                const isSelected = userJawaban?.selectedOpsiIndex === idx;
                return (
                  <div
                    key={opsi.label}
                    onClick={() => answerQuestion(currentSoal.id, idx)}
                    className={`p-4 rounded-2xl border text-sm font-medium cursor-pointer transition-all flex items-center gap-3.5 group ${
                      isSelected
                        ? "bg-[#F6E2E9]/70 border-[#84A282] text-slate-900 shadow-md shadow-[#84A282]/10"
                        : "bg-white border-[#B8CFB3]/60 text-slate-700 hover:bg-[#FEFAF3] hover:border-[#84A282]"
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs transition-colors shrink-0 ${
                        isSelected
                          ? "bg-[#84A282] text-white shadow-sm"
                          : "bg-[#FEFAF3] border border-[#B8CFB3] text-slate-600 group-hover:bg-[#B8CFB3]/30 group-hover:text-slate-900"
                      }`}
                    >
                      {opsi.label}
                    </span>
                    <span className="flex-1 leading-relaxed">{opsi.teks}</span>
                    <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                      [{opsi.label}]
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Feedback Jawaban Tersimpan */}
            {userJawaban?.selectedOpsiIndex !== null && (
              <div className="flex items-center gap-2 text-xs text-[#60795e] font-semibold pt-1">
                <CheckCircle2 className="w-4 h-4 text-[#84A282]" />
                <span>
                  Jawaban Anda saat ini tersimpan: Opsi {currentSoal.opsi[userJawaban.selectedOpsiIndex]?.label}
                </span>
              </div>
            )}

            {/* Navigasi Soal Bawah */}
            <div className="flex items-center justify-between gap-2.5 pt-4 border-t border-[#B8CFB3]/60">
              <button
                onClick={() => goToQuestion(currentIndex - 1)}
                disabled={currentIndex === 0}
                className="min-h-11 px-3.5 sm:px-4 py-2.5 rounded-xl bg-white border border-[#B8CFB3] hover:bg-[#FEFAF3] disabled:opacity-40 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition shadow-sm whitespace-nowrap"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span className="sm:hidden">Sebelumnya</span>
                <span className="hidden sm:inline">Soal Sebelumnya</span>
              </button>

              {currentIndex < totalSoal - 1 ? (
                <button
                  onClick={() => goToQuestion(currentIndex + 1)}
                  className="min-h-11 flex-1 sm:flex-none px-4 sm:px-5 py-2.5 rounded-xl bg-[#84A282] hover:bg-[#739071] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-[#84A282]/20 transition whitespace-nowrap"
                >
                  <span>Simpan &amp; Lanjut</span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              ) : (
                <button
                  onClick={() => setShowConfirmModal(true)}
                  className="min-h-11 flex-1 sm:flex-none px-4 sm:px-5 py-2.5 rounded-xl bg-[#60795e] hover:bg-[#4e634d] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-[#60795e]/20 transition whitespace-nowrap"
                >
                  <span className="sm:hidden">Selesaikan</span>
                  <span className="hidden sm:inline">Selesaikan &amp; Lihat Hasil</span>
                  <Send className="w-4 h-4 shrink-0" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Kolom Kanan: Grid Navigasi Nomor Soal & Status */}
        <div className="lg:col-span-4 space-y-4 sm:space-y-5">
          <div className="bg-white border border-[#B8CFB3] rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm space-y-4 sm:space-y-5">
            <div>
              <h4 className="text-sm font-bold text-slate-900">Navigasi Butir Soal</h4>
            </div>

            {/* Status Counter */}
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="p-2.5 rounded-xl bg-[#B8CFB3]/30 border border-[#84A282]/30">
                <span className="font-extrabold text-[#60795e] text-base">{dijawabCount}</span>
                <p className="text-[10px] text-slate-600 font-medium">Dijawab</p>
              </div>

              <div className="p-2.5 rounded-xl bg-[#F6E2E9] border border-[#B8CFB3]">
                <span className="font-extrabold text-amber-700 text-base">{raguCount}</span>
                <p className="text-[10px] text-slate-600 font-medium">Ragu-ragu</p>
              </div>

              <div className="p-2.5 rounded-xl bg-[#FEFAF3] border border-[#B8CFB3]">
                <span className="font-extrabold text-slate-500 text-base">{belumCount}</span>
                <p className="text-[10px] text-slate-500 font-medium">Belum</p>
              </div>
            </div>

            {/* Grid Tombol Nomor Soal (1 - 10) */}
            <div className="grid grid-cols-5 gap-2.5 pt-1">
              {currentSession.daftarSoal.map((soal, idx) => {
                const jwb = currentSession.jawabanMap[soal.id];
                const isCurrent = currentIndex === idx;
                const isAnswered = jwb?.selectedOpsiIndex !== null;
                const isRagu = jwb?.isRaguRagu;

                let btnStyle = "bg-[#FEFAF3] border-[#B8CFB3] text-slate-700"; // Belum
                if (isRagu) {
                  btnStyle = "bg-amber-400 border-amber-500 text-slate-950 font-black";
                } else if (isAnswered) {
                  btnStyle = "bg-[#84A282] border-[#739071] text-white font-black shadow-sm";
                }

                return (
                  <button
                    key={soal.id}
                    onClick={() => goToQuestion(idx)}
                    className={`h-11 rounded-xl border text-xs font-bold transition-all relative flex items-center justify-center ${btnStyle} ${
                      isCurrent ? "ring-2 ring-[#84A282] ring-offset-2 ring-offset-white scale-105" : ""
                    }`}
                  >
                    <span>{idx + 1}</span>
                    {isCurrent && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#84A282]"></span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </main>

      {/* 3. MODAL: Fullscreen Warning Lock Overlay (Metode 1) */}
      {canUseFullscreen && showFullscreenWarning && !isAutoSubmitting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="max-w-md w-full bg-white border border-[#B8CFB3] rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-5">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-[#B8CFB3]/30 border border-[#B8CFB3] flex items-center justify-center text-[#60795e]">
              <Lock className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-black text-slate-900">Mode Layar Penuh Dinonaktifkan</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Demi menjaga integritas ujian, Anda wajib berada dalam mode layar penuh. Seluruh kontrol ujian dijeda sementara hingga mode layar penuh diaktifkan kembali.
              </p>
            </div>

            <button
              onClick={requestFullscreenMode}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#84A282] hover:bg-[#739071] text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2"
            >
              <Maximize className="w-4 h-4" />
              <span>Kembali ke Mode Layar Penuh</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. MODAL: Violation Warning Popup (Metode 2) */}
      {showViolationModal && !isAutoSubmitting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="max-w-md w-full bg-white border border-rose-300 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#F6E2E9] border border-rose-200 text-rose-700 flex items-center justify-center">
              <ShieldAlert className="w-7 h-7" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#F6E2E9] text-rose-800 border border-rose-300">
                  Peringatan Pelanggaran #{violationsCount} dari {MAX_VIOLATIONS}
                </span>
              </div>
              <h3 className="text-lg font-black text-slate-900 mt-1">Terdeteksi Berpindah Halaman!</h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {latestViolationReason}
              </p>
              <p className="text-[11px] text-rose-800 mt-2 font-medium bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                Perhatian: Jika Anda berpindah tab/aplikasi sebanyak <b>{MAX_VIOLATIONS} kali</b>, ujian akan otomatis <b>di-submit paksa</b> oleh sistem.
              </p>
            </div>

            <button
              onClick={() => {
                setShowViolationModal(false);
                requestFullscreenMode();
              }}
              className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/20 transition"
            >
              Saya Mengerti & Lanjutkan Ujian
            </button>
          </div>
        </div>
      )}

      {/* 5. MODAL: Auto-Submit Disqualification Notification (Metode 3) */}
      {isAutoSubmitting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-md animate-in fade-in duration-200">
          <div className="max-w-md w-full bg-white border border-rose-300 rounded-3xl p-8 shadow-2xl text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-rose-600 text-white flex items-center justify-center shadow-lg shadow-rose-600/30 animate-bounce">
              <AlertOctagon className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-black text-slate-900">Batas Pelanggaran Terlampaui (3/3)</h3>
              <p className="text-xs text-rose-700 font-semibold">
                Sesi Ujian Dihentikan & Dikumpulkan Otomatis
              </p>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Anda telah meninggalkan halaman ujian sebanyak 3 kali. Sesuai regulasi integritas CBT, sesi ujian Anda otomatis diakhiri dan dicatat ke dalam rapor pengawas.
            </p>

            <div className="pt-2">
              {submissionError ? (
                <p role="alert" className="text-xs text-rose-700">
                  {submissionError}{" "}
                  <button type="button" className="underline" onClick={retrySubmission}>
                    {needsSignIn ? "Masuk kembali" : "Coba lagi"}
                  </button>
                </p>
              ) : <p role="status" className="text-xs text-slate-500">Mengumpulkan jawaban…</p>}
            </div>
          </div>
        </div>
      )}

      {/* 6. MODAL: Normal Finish Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="max-w-md w-full bg-white border border-[#B8CFB3] rounded-3xl p-6 shadow-xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#F6E2E9] border border-[#B8CFB3] text-[#739071] flex items-center justify-center">
              <Send className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900">Selesaikan Sesi Latihan?</h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Anda telah menjawab <b>{Object.values(currentSession.jawabanMap).filter(j => j.selectedOpsiIndex !== null).length}</b> dari <b>{totalSoal}</b> butir soal ({raguCount} ragu-ragu).
                Jawaban Anda akan dinilai dan dimasukkan ke dalam Rapor Evaluasi Adaptif.
              </p>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-[#FEFAF3] hover:bg-[#F6E2E9]/40 text-slate-700 border border-[#B8CFB3] transition"
              >
                Periksa Kembali
              </button>
              <button
                onClick={() => void submitSession()}
                disabled={isSubmitting}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-[#84A282] hover:bg-[#739071] text-white shadow-sm transition"
              >
                Ya, Selesaikan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default QuizPage;
