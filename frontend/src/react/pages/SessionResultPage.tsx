import { bimbinganApi, notifyBimbinganChanged } from "../services/bimbinganApi";
import React, { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
  Trophy,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ArrowRight,
  RotateCcw,
  BookOpen,
  Sparkles,
  Flame,
  BarChart3,
  Layers,
  ChevronDown,
  ChevronUp,
  AlertOctagon,
  ShieldAlert,
} from "lucide-react";
import { useQuiz } from "../context/QuizContext";
import { useAuth } from "../context/AuthContext";

export const SessionResultPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentSession, restartSession, clearSession, startRemedialSession } = useQuiz();
  const { user, getDashboardRoute } = useAuth();

  const [filterMode, setFilterMode] = useState<"ALL" | "SALAH" | "BENAR">("ALL");
  const [expandedSoalId, setExpandedSoalId] = useState<number | null>(null);

  const [retry, setRetry] = useState(0);
  const [syncStatus, setSyncStatus] = useState<"saving" | "saved" | "failed">("saving");

  useEffect(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);
  const [restartError, setRestartError] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);

  const ownerId = user && user.role !== "guru" && currentSession?.ownerId === user.id ? user.id : undefined;
  const syncId = currentSession?.status === "SELESAI" ? currentSession.syncId : undefined;
  const canSync = Boolean(ownerId && syncId);
  const alreadySaved = currentSession?.serverBacked === true && currentSession.status === "SELESAI";

  useEffect(() => {
    if (!ownerId || !syncId || !currentSession || alreadySaved) return;
    let active = true;
    setSyncStatus("saving");
    bimbinganApi.hasil(syncId, ownerId, currentSession).then(() => {
      if (active) setSyncStatus("saved");
    }).catch((error) => {
      console.warn("Gagal menyimpan hasil CBT ke backend.", error);
      if (active) setSyncStatus("failed");
    });
    return () => { active = false; };
  }, [ownerId, syncId, currentSession, retry, alreadySaved]);

  // KKM sesi: jangan mengklaim penutupan remedial atau sinkronisasi guru tanpa bukti.
  const skor = currentSession?.skor || 0;
  const isLulus = skor >= 70;
  const isRemedial = currentSession?.subjek.startsWith("Remedial ") === true;
  const resultSaved = alreadySaved || (canSync && syncStatus === "saved");

  useEffect(() => {
    if (alreadySaved && ownerId && syncId) notifyBimbinganChanged();
  }, [alreadySaved, ownerId, syncId]);

  if (!currentSession) {
    return (
      <div className="min-h-screen bg-transparent text-slate-800 flex items-center justify-center p-6">
        <div className="text-center space-y-4">
          <p className="text-slate-600 font-medium">Belum ada data sesi latihan yang diselesaikan.</p>
          <Link
            to="/latihan"
            className="px-5 py-2.5 bg-[#84A282] hover:bg-[#739071] rounded-xl text-white font-bold text-xs inline-block shadow-sm"
          >
            Mulai Latihan Baru
          </Link>
        </div>
      </div>
    );
  }

  if(currentSession.ujianPrivatId&&!currentSession.kunciDirilis)return (
    <main className="min-h-screen flex items-center justify-center bg-transparent p-4 sm:p-6">
      <div className="bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-md text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#B8CFB3]/30 border border-[#B8CFB3] text-[#60795e] flex items-center justify-center">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h1 className="text-xl sm:text-2xl font-black text-slate-900">Ujian telah dikumpulkan</h1>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">Jawaban telah disimpan. Nilai dan kunci jawaban hanya tersedia setelah guru menutup dan merilis ujian.</p>
        <Link to="/ujian-privat" className="inline-flex items-center justify-center rounded-xl bg-[#84A282] hover:bg-[#739071] text-white px-5 py-2.5 text-xs sm:text-sm font-bold shadow-sm transition">
          Kembali ke daftar ujian
        </Link>
      </div>
    </main>
  );

  const { totalBenar, totalSalah, totalRagu, totalDijawab, xpDidapat, daftarSoal, jawabanMap } =
    currentSession;

  const filteredSoal = daftarSoal.filter((soal) => {
    const jwb = jawabanMap[soal.id];
    const isBenar = jwb?.selectedOpsiIndex === soal.kunciJawabanIndex;
    if (filterMode === "SALAH") return !isBenar;
    if (filterMode === "BENAR") return isBenar;
    return true;
  });

  const handleRestart = async () => {
    setRestarting(true);
    setRestartError(null);
    try {
      await restartSession();
      navigate("/latihan/quiz");
    } catch (error) {
      setRestartError(error instanceof Error ? error.message : "Sesi tidak dapat diulang. Coba lagi.");
    } finally {
      setRestarting(false);
    }
  };

  const handleBackToDashboard = () => {
    clearSession();
    navigate(user ? getDashboardRoute(user.role) : "/");
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-800 p-3.5 sm:p-6 md:p-10 relative overflow-x-hidden">
      <div className="max-w-4xl mx-auto space-y-4 sm:space-y-6 relative z-10">
      {canSync && !alreadySaved && (syncStatus === "saving" || syncStatus === "failed") && (
        <div role="status" className="rounded-xl bg-white border border-[#B8CFB3] px-4 py-2.5 text-xs sm:text-sm text-slate-700 shadow-sm">
          {syncStatus === "saving" && "Menyimpan hasil ke SoalKu…"}
          {syncStatus === "failed" && (
            <>
              Sinkronisasi tertunda. Jika sesi masuk kedaluwarsa, masuk lagi dengan akun yang sama.{" "}
              <button type="button" className="font-semibold underline" onClick={() => setRetry((value) => value + 1)}>
                Coba sinkronkan lagi
              </button>
            </>
          )}
        </div>
      )}
        {/* Top Header Breadcrumb */}
        <div className="flex items-center justify-between">
          <button
            onClick={handleBackToDashboard}
            className="inline-flex items-center gap-1.5 text-xs text-slate-700 hover:text-[#84A282] transition px-3 py-1.5 rounded-xl bg-white border border-[#B8CFB3] shadow-sm font-medium"
          >
            <span>Ke Dasbor Siswa</span>
          </button>
        </div>

        {/* Anti-Cheat Violation Banner (jika terdeteksi auto-submit atau pelanggaran) */}
        {currentSession.isAutoSubmitPelanggaran && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 sm:p-5 flex items-start gap-4 text-rose-700 shadow-sm">
            <div className="p-2.5 rounded-xl bg-rose-100 text-rose-600 shrink-0 border border-rose-200">
              <AlertOctagon className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-slate-900 text-sm">
                Sesi Dihentikan Otomatis oleh Sistem CBT
              </h3>
              <p className="text-xs text-rose-700 leading-relaxed">
                Ujian Anda telah di-submit secara otomatis karena terdeteksi meninggalkan halaman pengerjaan (berpindah tab browser atau jendela aplikasi lain) sebanyak 3 kali. Hasil jawaban yang sudah diisi tetap dinilai.
              </p>
            </div>
          </div>
        )}

        {Boolean(currentSession.totalPelanggaran && currentSession.totalPelanggaran > 0 && !currentSession.isAutoSubmitPelanggaran) && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex items-center gap-3 text-amber-800 text-xs">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
            <span>
              <b>Catatan Integritas:</b> Terdeteksi {currentSession.totalPelanggaran} kali peringatan perpindahan fokus jendela selama ujian.
            </span>
          </div>
        )}

        {/* Status nilai sesi */}
        {isLulus ? (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-300 p-4 sm:p-5 flex items-start gap-3.5 shadow-sm">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 border border-emerald-300 flex items-center justify-center text-emerald-700 shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-emerald-950 text-sm">
                {isRemedial ? "Nilai sesi remedial" : "Nilai sesi latihan"} memenuhi KKM: {skor}
              </h3>
              <p className="text-xs text-emerald-800 leading-relaxed">
                {resultSaved ? "Hasil sesi telah tersimpan di SoalKu." : "Hasil sesi sedang menunggu penyimpanan."} Nilai memenuhi batas tuntas 70.
              </p>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 sm:p-5 flex items-start gap-3.5 shadow-sm">
            <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0">
              <RotateCcw className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-amber-950 text-sm">
                {isRemedial ? "Nilai sesi remedial" : "Nilai sesi latihan"} belum memenuhi KKM 70
              </h3>
              <p className="text-xs text-amber-800 leading-relaxed">
                Pelajari kembali soal yang belum dikuasai dan ulangi latihan hingga nilai minimal 70.
              </p>
            </div>
          </div>
        )}

        {/* 1. Header Banner Skor Akhir (Sesuai SessionResultView.java) */}
        <div className="rounded-2xl sm:rounded-3xl bg-gradient-to-r from-[#84A282] via-[#739071] to-[#60795e] p-5 sm:p-8 text-white shadow-md relative overflow-hidden">
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5 sm:gap-6">
            <div className="space-y-2.5 sm:space-y-3">
              <div>
                <h1 className="text-xl sm:text-3xl font-black leading-tight">
                  {isLulus ? "Kerja Bagus! Penguasaan Materi Tuntas" : "Perlu Remedial Pada Materi Tertentu"}
                </h1>
                <p className="text-[#FEFAF3]/90 text-xs sm:text-sm mt-1.5 max-w-lg leading-relaxed">
                  {isLulus
                    ? "Hasil sesi memenuhi batas tuntas 70. Tinjau kembali pembahasan untuk memperkuat pemahaman."
                    : "Nilai di bawah 70. Tinjau butir soal yang keliru untuk penguatan adaptif."}
                </p>
              </div>

              <div className="flex items-center gap-3 pt-0.5">
                <span className="text-xs font-medium text-[#FEFAF3]">
                  {currentSession.subjek} • {currentSession.mapel}
                </span>
              </div>
            </div>

            {/* Score Big Display */}
            <div className="w-full md:w-auto flex justify-center">
              <div className="bg-white/20 p-5 sm:p-6 rounded-2xl sm:rounded-3xl border border-white/30 backdrop-blur-md text-center w-full sm:w-auto sm:min-w-[170px] shadow-sm">
                <span className="text-xs font-bold uppercase tracking-wider text-[#FEFAF3] block">
                  Skor Akhir
                </span>
                <p className="text-5xl sm:text-6xl font-black tracking-tight text-white my-1">
                  {skor}
                </p>
                <span className="text-[11px] font-bold text-[#F6E2E9] block">
                  {totalBenar} dari {daftarSoal.length} Soal Benar
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Stats Summary Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="p-4 rounded-2xl bg-[#B8CFB3]/30 border border-[#84A282]/40 text-center">
            <span className="text-2xl font-black text-[#60795e] block">{totalBenar}</span>
            <span className="text-xs text-slate-600 font-semibold">Jawaban Benar</span>
          </div>

          <div className="p-4 rounded-2xl bg-[#F6E2E9] border border-[#B8CFB3] text-center">
            <span className="text-2xl font-black text-rose-700 block">{totalSalah}</span>
            <span className="text-xs text-slate-600 font-semibold">Jawaban Salah</span>
          </div>

          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-center">
            <span className="text-2xl font-black text-amber-700 block">{totalRagu}</span>
            <span className="text-xs text-slate-600 font-semibold">Sempat Ragu</span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#B8CFB3] text-center shadow-sm">
            <span className="text-2xl font-black text-[#84A282] block">{skor}%</span>
            <span className="text-xs text-slate-600 font-semibold">Tingkat Akurasi</span>
          </div>
        </div>

        {/* 3. Review & Pembahasan Soal */}
        <div className="bg-white border border-[#B8CFB3] rounded-3xl p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#B8CFB3]/60 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Analisis Butir Soal & Kunci Jawaban
              </h3>
            </div>

            {/* Filter Buttons */}
            <div className="flex items-center gap-1.5 p-1 bg-[#FEFAF3] rounded-xl border border-[#B8CFB3]">
              <button
                onClick={() => setFilterMode("ALL")}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  filterMode === "ALL" ? "bg-[#84A282] text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Semua ({daftarSoal.length})
              </button>
              <button
                onClick={() => setFilterMode("SALAH")}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  filterMode === "SALAH" ? "bg-rose-600 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Salah ({totalSalah})
              </button>
              <button
                onClick={() => setFilterMode("BENAR")}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  filterMode === "BENAR" ? "bg-[#60795e] text-white shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Benar ({totalBenar})
              </button>
            </div>
          </div>

          {/* List Soal Review */}
          <div className="space-y-3">
            {filteredSoal.map((soal, idx) => {
              const jwb = jawabanMap[soal.id];
              const isBenar = jwb?.selectedOpsiIndex === soal.kunciJawabanIndex;
              const isExpanded = expandedSoalId === soal.id || filterMode === "SALAH";
              const userOpsi = jwb?.selectedOpsiIndex !== null && jwb?.selectedOpsiIndex !== undefined
                ? soal.opsi[jwb.selectedOpsiIndex]
                : null;
              const kunciOpsi = soal.opsi[soal.kunciJawabanIndex];

              return (
                <div
                  key={soal.id}
                  className={`rounded-2xl border p-4 sm:p-5 transition-all bg-white ${
                    isBenar
                      ? "border-[#B8CFB3] shadow-sm"
                      : "border-rose-300 shadow-sm"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span
                        className={`w-7 h-7 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${
                          isBenar
                            ? "bg-[#B8CFB3]/40 text-[#60795e] border border-[#B8CFB3]"
                            : "bg-[#F6E2E9] text-rose-800 border border-rose-300"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-600 font-semibold">{soal.topik}</span>
                        </div>
                        <p className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                          {soal.pertanyaan}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => setExpandedSoalId(isExpanded ? null : soal.id)}
                      className="p-1 text-slate-500 hover:text-slate-800 transition"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Expanded Pembahasan */}
                  {isExpanded && (
                    <div className="mt-4 pt-4 border-t border-[#B8CFB3]/50 space-y-3 text-xs">
                      {/* Jawaban Anda vs Kunci */}
                      <div className="grid sm:grid-cols-2 gap-2">
                        <div
                          className={`p-2.5 rounded-xl border ${
                            isBenar
                              ? "bg-white border-[#B8CFB3] text-[#60795e]"
                              : "bg-white border-rose-300 text-rose-700"
                          }`}
                        >
                          <span className="font-bold text-[10px] uppercase tracking-wider block text-slate-500">
                            Jawaban Anda:
                          </span>
                          <span className="font-medium">
                            {userOpsi ? `${userOpsi.label}. ${userOpsi.teks}` : "Belum dijawab"}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-white border border-[#84A282] text-[#60795e]">
                          <span className="font-bold text-[10px] uppercase tracking-wider block text-slate-500">
                            Kunci Jawaban Benar:
                          </span>
                          <span className="font-medium">
                            {kunciOpsi.label}. {kunciOpsi.teks}
                          </span>
                        </div>
                      </div>

                      {/* Penjelasan */}
                      <div className="p-3 rounded-xl bg-white border border-[#B8CFB3] text-slate-800 space-y-1 shadow-sm">
                        <span className="font-bold text-[#60795e] block">Pembahasan:</span>
                        <p className="leading-relaxed text-slate-700">{soal.pembahasan}</p>
                      </div>

                      {/* Tips Hafalan */}
                      {soal.tipsAdaptif && (
                        <div className="p-2.5 rounded-xl bg-[#F6E2E9]/60 border border-[#B8CFB3] text-slate-800">
                          <span className="font-bold text-[11px] text-[#60795e] block">Tips Rumus Cepat:</span>
                          <p className="text-[11px] text-slate-700 whitespace-pre-line">{soal.tipsAdaptif}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. Bottom Action Bar */}
        {restartError && <p role="alert" className="text-sm text-rose-700">{restartError}</p>}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
          <button
            onClick={handleBackToDashboard}
            className="w-full sm:w-auto px-5 py-3 rounded-xl bg-white hover:bg-[#FEFAF3] text-slate-700 font-bold text-xs flex items-center justify-center gap-2 border border-[#B8CFB3] shadow-sm transition"
          >
            <span>Kembali ke Dasbor Siswa</span>
          </button>

          {currentSession.ujianPrivatId && <Link to="/ujian-privat" className="font-semibold text-[#60795e]">Kembali ke daftar ujian</Link>}
          {!isLulus ? (
            <button
              onClick={async () => {
                try { await startRemedialSession(currentSession.tingkat, currentSession.ujianPrivatId ? undefined : (currentSession.daftarSoal[0]?.topik || currentSession.mapel), currentSession.mapel); navigate("/latihan/quiz"); }
                catch (error) { setRestartError(error instanceof Error ? error.message : "Remedial belum tersedia."); }
              }}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#84A282] hover:bg-[#739071] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-[#84A282]/20 transition"
            >
              <span>Mulai Latihan Remedial Adaptif</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : !currentSession.ujianPrivatId ? (
            <button
              onClick={handleRestart}
              disabled={restarting}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#84A282] hover:bg-[#739071] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-[#84A282]/20 transition"
            >
              <span>Ulangi Latihan</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default SessionResultPage;
