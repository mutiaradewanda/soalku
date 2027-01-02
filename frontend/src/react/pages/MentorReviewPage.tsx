import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  CheckCircle,
  XCircle,
  Clock,
  Sparkles,
  Edit3,
  Check,
  Search,
  ArrowLeft,
  HelpCircle,
  Lightbulb,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  BookOpen,
  ChevronDown,
  Wand2,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useMentor } from "../context/MentorContext";
import { useAuth } from "../context/AuthContext";
import { SoalReview, StatusReview } from "../types/mentor";
import {
  generateExamQuestionsFromNotes,
  reviseBankQuestionsWithNotes,
} from "../services/aiExtractionService";
import { warmUpBackend } from "../services/apiClient";
import { EditQuestionModal } from "../components/EditQuestionModal";
import { RejectReasonModal } from "../components/RejectReasonModal";
import { BannerMiniBook3D } from "../components/DashboardDecorations";

export const MentorReviewPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    soalList,
    bimbinganError,
    addGeneratedSoalBatch,
    replaceRevisedSoal,
    approveSoal,
    rejectSoal,
    editSoal,
    bulkApproveSoal,
    resetBankSoal,
  } = useMentor();

  const [activeTab, setActiveTab] = useState<StatusReview>("MENUNGGU");
  const [filterMapel, setFilterMapel] = useState<string>("SEMUA");
  const [searchQuery, setSearchQuery] = useState("");

  // Teacher topic/explanation -> AI exam question generator
  const guruJenjangRaw = user?.role === "guru" ? user.jenjang : "SMP";
  const defaultTingkat: "SD" | "SMP" | "SMA" =
    guruJenjangRaw === "SD" || guruJenjangRaw === "SMA" ? guruJenjangRaw : "SMP";
  const lockedTeacherMapel =
    user?.role === "guru" && user.isGuruMapel && !user.isWaliKelas && user.mapelAjar
      ? user.mapelAjar
      : null;
  const mapelChoices =
    defaultTingkat === "SD"
      ? ["Matematika", "Bahasa Indonesia", "Bahasa Inggris", "IPAS", "PPKn", "PAI"]
      : defaultTingkat === "SMP"
      ? ["Matematika", "Bahasa Indonesia", "Bahasa Inggris", "IPA", "IPS", "PPKn", "Informatika", "PAI"]
      : ["Matematika", "Fisika", "Kimia", "Biologi", "Ekonomi", "Geografi", "Sosiologi", "Sejarah", "Bahasa Indonesia", "Bahasa Inggris", "Informatika", "PAI"];

  const [genMapel, setGenMapel] = useState<string>(lockedTeacherMapel || mapelChoices[0]);
  const [genTopik, setGenTopik] = useState("");
  const [genJumlah, setGenJumlah] = useState<number>(5);
  const [genPembahasan, setGenPembahasan] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  useEffect(() => {
    warmUpBackend();
  }, []);

  // Revision container state
  const [isRevisionOpen, setIsRevisionOpen] = useState(false);
  const [revisionMode, setRevisionMode] = useState<"SEBAGIAN" | "SEMUA">("SEBAGIAN");
  const [selectedRevisionIds, setSelectedRevisionIds] = useState<number[]>([]);
  const [catatanRevisi, setCatatanRevisi] = useState("");
  const [isRevising, setIsRevising] = useState(false);
  const [revisionError, setRevisionError] = useState<string | null>(null);

  // Modals state
  const [editTargetSoal, setEditTargetSoal] = useState<SoalReview | null>(null);
  const [rejectTargetSoal, setRejectTargetSoal] = useState<SoalReview | null>(null);
  const [notificationMsg, setNotificationMsg] = useState<string | null>(null);

  const guruJenjang = guruJenjangRaw;
  const soalBinaan = soalList.filter((soal) => {
    const levelMatch = !soal.tingkat || guruJenjang === "SEMUA" || soal.tingkat === guruJenjang;
    const mapelMatch = !lockedTeacherMapel || soal.mataPelajaran.toLowerCase() === lockedTeacherMapel.toLowerCase();
    return levelMatch && mapelMatch;
  });
  const soalMenunggu = soalBinaan.filter((soal) => soal.statusReview === "MENUNGGU");

  const showNotification = (msg: string) => {
    setNotificationMsg(msg);
    setTimeout(() => setNotificationMsg(null), 3000);
  };

  const handleApprove = async (soalId: number) => {
    try { await approveSoal(soalId, user?.name || "Guru");
    showNotification("Soal berhasil disetujui dan ditambahkan ke Bank Soal Siswa!"); }catch(e){showNotification(e instanceof Error?e.message:"Gagal menyetujui soal.");}
  };

  const handleRejectConfirm = async (soalId: number, alasan: string) => {
    await rejectSoal(soalId, alasan, user?.name || "Bu Ratna Kumalasari, S.Pd.");
    showNotification("Soal telah ditolak dan dicatat ke log penolakan.");
  };

  const handleBulkApprove = async () => {
    const pendingIds = soalMenunggu.map((soal) => soal.id);
    if (pendingIds.length > 0) {
      try { await bulkApproveSoal(pendingIds, user?.name || "Guru"); }catch(e){showNotification(e instanceof Error?e.message:"Gagal menyetujui soal.");return;}
      setIsRevisionOpen(false);
      setSelectedRevisionIds([]);
      showNotification(`Berhasil menyetujui sekaligus ${pendingIds.length} butir soal AI!`);
    }
  };

  const handleGenerateFromPembahasan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genPembahasan.trim()) {
      setGenError("Masukkan pembahasan atau ringkasan materi yang akan diujikan terlebih dahulu.");
      return;
    }
    setIsGenerating(true);
    setGenError(null);
    try {
      const targetMapel = lockedTeacherMapel || genMapel;
      const items = await generateExamQuestionsFromNotes({
        pembahasan: genPembahasan,
        mataPelajaran: targetMapel,
        tingkat: defaultTingkat,
        topik: genTopik,
        jumlahSoal: genJumlah,
      });
      await addGeneratedSoalBatch(items);
      setActiveTab("MENUNGGU");
      setIsRevisionOpen(false);
      setSelectedRevisionIds([]);
      showNotification(`AI berhasil membuat ${items.length} soal ${targetMapel} untuk diverifikasi!`);
    } catch (err: any) {
      setGenError(err?.message || "Gagal membuat soal dari pembahasan.");
    } finally {
      setIsGenerating(false);
    }
  };

  const toggleRevisionSelection = (soalId: number) => {
    setSelectedRevisionIds((prev) =>
      prev.includes(soalId) ? prev.filter((id) => id !== soalId) : [...prev, soalId]
    );
  };

  const handleRunRevision = async () => {
    const targets =
      revisionMode === "SEMUA"
        ? soalMenunggu
        : soalMenunggu.filter((s) => selectedRevisionIds.includes(s.id));

    if (targets.length === 0) {
      setRevisionError("Pilih minimal 1 soal yang ingin direvisi terlebih dahulu.");
      return;
    }
    if (!catatanRevisi.trim()) {
      setRevisionError("Tuliskan catatan revisi spesifik agar AI dapat memperbaiki soal.");
      return;
    }

    setIsRevising(true);
    setRevisionError(null);
    try {
      const revised = await reviseBankQuestionsWithNotes({
        soalTargets: targets,
        catatanGuru: catatanRevisi,
        konteksPembahasan: genPembahasan,
      });
      await replaceRevisedSoal(revised);
      setIsRevisionOpen(false);
      setSelectedRevisionIds([]);
      setCatatanRevisi("");
      showNotification(`Berhasil merevisi ${revised.length} soal sesuai catatan guru!`);
    } catch (err: any) {
      setRevisionError(err?.message || "Gagal merevisi soal melalui AI.");
    } finally {
      setIsRevising(false);
    }
  };

  // Distinct subjects in the question bank for this jenjang
  const availableMapelList = Array.from(
    new Set(soalBinaan.map((soal) => soal.mataPelajaran))
  ).filter(Boolean);

  // Filtered list
  const filteredList = soalBinaan.filter((s) => {
    if (s.statusReview !== activeTab) return false;
    if (filterMapel !== "SEMUA" && s.mataPelajaran !== filterMapel) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchPertanyaan = s.pertanyaan.toLowerCase().includes(q);
      const matchTopik = s.topik.toLowerCase().includes(q);
      const matchMapel = s.mataPelajaran.toLowerCase().includes(q);
      if (!matchPertanyaan && !matchTopik && !matchMapel) return false;
    }
    return true;
  });

  // Group filtered questions by subject for structured visual separation
  const groupedByMapel = filteredList.reduce<Record<string, SoalReview[]>>((acc, soal) => {
    const mapel = soal.mataPelajaran || "Lainnya";
    if (!acc[mapel]) acc[mapel] = [];
    acc[mapel].push(soal);
    return acc;
  }, {});

  const pendingCount = soalMenunggu.length;
  const approvedCount = soalBinaan.filter((soal) => soal.statusReview === "DISETUJUI").length;
  const rejectedCount = soalBinaan.filter((soal) => soal.statusReview === "DITOLAK").length;

  return (
    <div className="min-h-screen bg-transparent text-slate-800 p-4 sm:p-6 md:p-10 relative">
      {/* Toast Notification */}
      {notificationMsg && (
        <div className="fixed top-6 right-6 z-50 bg-[#84A282] text-white px-5 py-3 rounded-2xl shadow-xl font-bold text-xs flex items-center gap-2 border border-[#739071] animate-in slide-in-from-top duration-200">
          <CheckCircle2 className="w-4 h-4" />
          <span>{notificationMsg}</span>
        </div>
      )}

      <div className="max-w-6xl mx-auto space-y-6">
        {bimbinganError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{bimbinganError}</p>}
        {/* Top Breadcrumb Header */}
        <div className="flex items-center justify-between">
          <Link
            to="/dashboard/guru"
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#84A282] transition px-3.5 py-2 rounded-xl bg-white border border-[#B8CFB3] shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Dasbor Guru</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              to="/evaluasi"
              className="text-xs font-bold text-[#60795e] hover:text-[#4e634d] bg-[#F6E2E9] border border-[#B8CFB3] px-3.5 py-2 rounded-xl transition flex items-center gap-1.5 shadow-sm"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Lihat Rapor Evaluasi Siswa</span>
            </Link>

            <button
              onClick={async()=>{if(!window.confirm("Hapus seluruh bank soal Anda?"))return;try{await resetBankSoal();showNotification("Bank soal dihapus.");}catch(e){showNotification(e instanceof Error?e.message:"Gagal menghapus bank soal.");}}}
              className="text-xs text-slate-600 hover:text-slate-900 bg-white border border-[#B8CFB3] px-3 py-2 rounded-xl transition shadow-sm"
              title="Reset data review ke kondisi awal"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 1. Hero Banner */}
        <div className="rounded-3xl bg-gradient-to-r from-[#84A282] via-[#739071] to-[#60795e] p-6 sm:p-8 text-white shadow-md relative overflow-hidden">
          <div aria-hidden="true" className="absolute -right-10 -bottom-12 w-48 h-48 rounded-full border-[20px] border-white/10 pointer-events-none" />
          <div className="space-y-4 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-black">
                  Review Soal AI &amp; Manajemen Bank Soal
                </h1>

                <p className="text-[#FEFAF3]/90 text-xs sm:text-sm max-w-2xl leading-relaxed">
                  Kurasi dan verifikasi seluruh butir soal hasil ekstraksi AI dari modul PDF sebelum diakses oleh siswa pada sesi latihan.
                </p>
              </div>
              <div className="pr-2">
                <BannerMiniBook3D badge="Panel Guru" />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3">
              <div className="p-3.5 rounded-2xl bg-white/15 border border-white/20 backdrop-blur-md">
                <span className="text-2xl font-black text-[#F6E2E9] block">{pendingCount}</span>
                <span className="text-[11px] text-[#FEFAF3]/80 font-medium">Menunggu Review</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-white/15 border border-white/20 backdrop-blur-md">
                <span className="text-2xl font-black text-white block">{approvedCount}</span>
                <span className="text-[11px] text-[#FEFAF3]/80 font-medium">Disetujui Masuk Bank</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-white/15 border border-white/20 backdrop-blur-md">
                <span className="text-2xl font-black text-[#F6E2E9] block">{rejectedCount}</span>
                <span className="text-[11px] text-[#FEFAF3]/80 font-medium">Ditolak / Diperbaiki</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-white/15 border border-white/20 backdrop-blur-md">
                <span className="text-2xl font-black text-white block">{soalList.length}</span>
                <span className="text-[11px] text-[#FEFAF3]/80 font-medium">Total Soal Terdata</span>
              </div>
            </div>
          </div>
        </div>

        {/* 1.5 Teacher Exam Generator from Pembahasan */}
        <form
          onSubmit={handleGenerateFromPembahasan}
          className="bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] rounded-3xl p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-[#60795e]" />
                <span>Buat Soal Ujian dari Pembahasan Guru</span>
              </h2>
              <p className="text-xs text-slate-500">
                Input pembahasan materi yang akan diujikan, AI akan men-generate soal untuk Anda verifikasi sebelum masuk ujian.
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Mata Pelajaran</label>
              {lockedTeacherMapel ? (
                <div className="w-full bg-[#FEFAF3] border border-[#B8CFB3] rounded-xl px-3 py-2 text-xs font-bold text-[#60795e]">
                  {lockedTeacherMapel}
                </div>
              ) : (
                <div className="relative">
                  <select
                    value={genMapel}
                    onChange={(e) => setGenMapel(e.target.value)}
                    className="w-full appearance-none bg-[#FEFAF3] border border-[#B8CFB3] rounded-xl pl-3 pr-8 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:border-[#84A282] cursor-pointer transition"
                  >
                    {mapelChoices.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#739071] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Jenjang Ujian (Sesuai Akun Guru)</label>
              <div className="w-full bg-[#FEFAF3] border border-[#B8CFB3] rounded-xl px-3 py-2 text-xs font-bold text-[#60795e]">
                {defaultTingkat === "SD" ? "SD (3 Opsi A-C)" : defaultTingkat === "SMA" ? "SMA (5 Opsi A-E)" : "SMP (4 Opsi A-D)"}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Topik / Bab</label>
              <input
                type="text"
                value={genTopik}
                onChange={(e) => setGenTopik(e.target.value)}
                placeholder="Misal: Persamaan Kuadrat"
                className="w-full bg-[#FEFAF3] border border-[#B8CFB3] rounded-xl px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#84A282]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Jumlah Soal</label>
              <div className="relative">
                <select
                  value={genJumlah}
                  onChange={(e) => setGenJumlah(Number(e.target.value))}
                  className="w-full appearance-none bg-[#FEFAF3] border border-[#B8CFB3] rounded-xl pl-3 pr-8 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:border-[#84A282] cursor-pointer transition"
                >
                  {[5, 10, 15, 20].map((n) => (
                    <option key={n} value={n}>{n} Soal</option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-[#739071] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Pembahasan / Kisi-kisi Materi yang Diujikan</label>
            <textarea
              rows={3}
              value={genPembahasan}
              onChange={(e) => {
                setGenPembahasan(e.target.value);
                if (genError) setGenError(null);
              }}
              placeholder="Tempel atau tulis pembahasan materi, rumus, konsep utama, dan batasan soal yang ingin diujikan..."
              className="w-full bg-[#FEFAF3] border border-[#B8CFB3] rounded-2xl px-3.5 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#84A282] resize-y"
            />
          </div>

          {genError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {genError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isGenerating}
              className="px-4 py-2.5 rounded-xl bg-[#60795e] hover:bg-[#4e634d] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition"
            >
              {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{isGenerating ? "AI sedang membuat soal..." : "Generate Soal untuk Verifikasi"}</span>
            </button>
          </div>
        </form>

        {/* 2. Unified Filter Toolbar (Tabs + Search + Subject Dropdown) */}
        <div className="bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] rounded-3xl p-4 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 p-1 bg-[#FEFAF3] rounded-xl border border-[#B8CFB3] w-fit">
              <button
                onClick={() => setActiveTab("MENUNGGU")}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
                  activeTab === "MENUNGGU"
                    ? "bg-[#84A282] text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Menunggu ({pendingCount})</span>
              </button>

              <button
                onClick={() => setActiveTab("DISETUJUI")}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
                  activeTab === "DISETUJUI"
                    ? "bg-[#60795e] text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <CheckCircle className="w-3.5 h-3.5" />
                <span>Disetujui ({approvedCount})</span>
              </button>

              <button
                onClick={() => setActiveTab("DITOLAK")}
                className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
                  activeTab === "DITOLAK"
                    ? "bg-rose-700 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Ditolak ({rejectedCount})</span>
              </button>
            </div>

            {activeTab === "MENUNGGU" && pendingCount > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsRevisionOpen((prev) => !prev);
                    setRevisionError(null);
                  }}
                  className={`px-4 py-2 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 border transition ${
                    isRevisionOpen
                      ? "bg-[#F6E2E9] text-[#60795e] border-[#84A282]"
                      : "bg-[#FEFAF3] hover:bg-[#F6E2E9]/60 text-[#60795e] border-[#B8CFB3]"
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isRevisionOpen ? "Tutup Kontainer Revisi" : "Revisi Soal AI"}</span>
                </button>

                <button
                  onClick={handleBulkApprove}
                  className="px-4 py-2 bg-[#84A282] hover:bg-[#739071] text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition"
                >
                  <Check className="w-4 h-4" />
                  <span>Setujui Semua Soal Menunggu ({pendingCount})</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-12 gap-3 pt-2 border-t border-[#B8CFB3]/40">
            <div className="sm:col-span-7 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari topik, pertanyaan, atau mata pelajaran..."
                className="w-full bg-[#FEFAF3] border border-[#B8CFB3] rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#84A282] transition"
              />
            </div>

            <div className="sm:col-span-5 flex items-center gap-2">
              <div className="relative flex-1">
                <select
                  value={filterMapel}
                  onChange={(e) => setFilterMapel(e.target.value)}
                  className="w-full bg-[#FEFAF3] hover:bg-[#F6E2E9]/40 border border-[#B8CFB3] text-slate-800 text-xs font-bold rounded-xl pl-3 pr-8 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#84A282]/30 focus:border-[#84A282] transition appearance-none cursor-pointer"
                >
                  <option value="SEMUA">
                    Semua Mata Pelajaran ({soalList.filter((s) => s.statusReview === activeTab).length})
                  </option>
                  {availableMapelList.map((mapel) => {
                    const countInTab = soalList.filter(
                      (s) => s.mataPelajaran === mapel && s.statusReview === activeTab
                    ).length;
                    return (
                      <option key={mapel} value={mapel}>
                        {mapel} ({countInTab})
                      </option>
                    );
                  })}
                </select>
                <ChevronDown className="w-4 h-4 text-[#739071] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {filterMapel !== "SEMUA" && (
                <button
                  onClick={() => setFilterMapel("SEMUA")}
                  className="px-3 py-2 text-xs font-bold text-[#84A282] hover:text-[#739071] hover:underline whitespace-nowrap"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Kontainer Revisi Baru */}
          {activeTab === "MENUNGGU" && isRevisionOpen && pendingCount > 0 && (
            <div className="mt-3 p-4 sm:p-5 rounded-2xl bg-[#FEFAF3] border border-[#84A282] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRevisionMode("SEBAGIAN");
                      setRevisionError(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      revisionMode === "SEBAGIAN"
                        ? "bg-[#60795e] text-white shadow-sm"
                        : "bg-white text-slate-600 border border-[#B8CFB3]"
                    }`}
                  >
                    Revisi Beberapa Soal ({selectedRevisionIds.length} dipilih)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRevisionMode("SEMUA");
                      setRevisionError(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      revisionMode === "SEMUA"
                        ? "bg-[#60795e] text-white shadow-sm"
                        : "bg-white text-slate-600 border border-[#B8CFB3]"
                    }`}
                  >
                    Revisi Semua Soal ({pendingCount})
                  </button>
                </div>

                {revisionMode === "SEBAGIAN" && (
                  <div className="flex items-center gap-2 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setSelectedRevisionIds(soalMenunggu.map((s) => s.id))}
                      className="text-[#60795e] hover:underline"
                    >
                      Pilih Semua
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedRevisionIds([])}
                      className="text-slate-500 hover:underline"
                    >
                      Kosongkan
                    </button>
                  </div>
                )}
              </div>

              <textarea
                rows={3}
                value={catatanRevisi}
                onChange={(e) => {
                  setCatatanRevisi(e.target.value);
                  if (revisionError) setRevisionError(null);
                }}
                placeholder="Announcement: Tulis catatan revisi secara spesifik (misal: ubah ke soal cerita kontekstual, naikkan tingkat kesulitan HOTS, atau perbaiki pengecoh opsi C & D) agar hasil soal AI lebih baik dari soal sebelumnya..."
                className="w-full bg-white border border-[#B8CFB3] rounded-2xl px-3.5 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#60795e]"
              />

              {revisionError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                  {revisionError}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isRevising}
                  onClick={handleRunRevision}
                  className="px-4 py-2 rounded-xl bg-[#60795e] hover:bg-[#4e634d] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 shadow-sm transition"
                >
                  {isRevising ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>
                    {isRevising
                      ? "AI sedang merevisi soal..."
                      : revisionMode === "SEMUA"
                      ? `Revisi Semua (${pendingCount} Soal)`
                      : `Revisi Soal Terpilih (${selectedRevisionIds.length})`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 3. Question Cards Grouped by Subject Category */}
        <div className="space-y-6">
          {filteredList.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] shadow-sm space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#B8CFB3]/30 text-[#60795e] flex items-center justify-center mx-auto border border-[#B8CFB3]">
                <HelpCircle className="w-6 h-6" />
              </div>
              <h4 className="text-base font-bold text-slate-900">Tidak ada butir soal ditemukan</h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {activeTab === "MENUNGGU"
                  ? "Semua butir soal AI telah ditinjau dan dikurasi!"
                  : `Tidak ada soal pada status ${activeTab.toLowerCase()} untuk kriteria pencarian ini.`}
              </p>
            </div>
          ) : (
            Object.entries(groupedByMapel).map(([mapelName, items]) => (
              <div key={mapelName} className="space-y-3.5">
                {/* Subject Category Header Separator */}
                <div className="flex items-center justify-between bg-gradient-to-r from-[#FEFAF3] via-white to-[#FEFAF3] border border-[#B8CFB3] px-4 py-2.5 rounded-2xl shadow-sm">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#84A282]/20 text-[#60795e] flex items-center justify-center font-bold">
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                        Kategori: {mapelName}
                      </h3>
                      <span className="text-[10px] text-slate-500">
                        Memisahkan butir soal mata pelajaran {mapelName}
                      </span>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-[#60795e] bg-white border border-[#B8CFB3] px-3 py-1 rounded-full shadow-sm">
                    {items.length} Butir Soal
                  </span>
                </div>

                {/* Question Cards in this Subject Category */}
                <div className="space-y-4">
                  {items.map((soal) => {
                    const kunciOpsi = soal.opsi.find((o) => o.isBenar);

                    return (
                      <div
                        key={soal.id}
                        className={`p-6 rounded-3xl border transition shadow-sm space-y-4 bg-white ${
                          soal.statusReview === "MENUNGGU"
                            ? "border-[#B8CFB3] hover:border-[#84A282]"
                            : soal.statusReview === "DISETUJUI"
                            ? "border-[#84A282]/60"
                            : "border-rose-300"
                        }`}
                      >
                        {/* Card Header Meta */}
                        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#B8CFB3]/60 pb-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {soal.statusReview === "MENUNGGU" && isRevisionOpen && revisionMode === "SEBAGIAN" && (
                              <label className="inline-flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded-lg bg-[#FEFAF3] border border-[#84A282] text-[11px] font-bold text-[#60795e]">
                                <input
                                  type="checkbox"
                                  checked={selectedRevisionIds.includes(soal.id)}
                                  onChange={() => toggleRevisionSelection(soal.id)}
                                  className="accent-[#60795e] w-3.5 h-3.5"
                                />
                                <span>Revisi</span>
                              </label>
                            )}
                            <span className="w-7 h-7 rounded-xl bg-[#B8CFB3]/30 border border-[#B8CFB3] text-[#60795e] font-bold text-xs flex items-center justify-center">
                              #{soal.id}
                            </span>

                            <span className="text-xs font-semibold text-slate-700">
                              {soal.mataPelajaran} • {soal.topik}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                soal.tingkatKesulitan === "MUDAH"
                                  ? "bg-[#FEFAF3] border-[#B8CFB3] text-[#60795e]"
                                  : soal.tingkatKesulitan === "SEDANG"
                                  ? "bg-[#B8CFB3]/40 border-[#B8CFB3] text-[#60795e]"
                                  : "bg-rose-100 border-rose-300 text-rose-800"
                              }`}
                            >
                              {soal.tingkatKesulitan}
                            </span>

                            <span className="text-[10.5px] font-bold text-[#60795e] bg-[#FEFAF3] border border-[#B8CFB3] px-2 py-0.5 rounded-full flex items-center gap-1">
                              <span>AI {soal.aiConfidence}%</span>
                            </span>
                          </div>
                        </div>

                        {/* Pertanyaan */}
                        <div>
                          <p className="text-sm sm:text-base font-bold text-slate-900 leading-relaxed">
                            {soal.pertanyaan}
                          </p>
                        </div>

                        {/* Opsi Jawaban Grid */}
                        <div className="grid sm:grid-cols-2 gap-2 text-xs">
                          {soal.opsi.map((op, oIdx) => (
                            <div
                              key={oIdx}
                              className={`p-3 rounded-2xl border flex items-start gap-2.5 transition ${
                                op.isBenar
                                  ? "bg-[#B8CFB3]/25 border-[#84A282] text-[#60795e] font-semibold"
                                  : "bg-[#FEFAF3] border-[#B8CFB3] text-slate-700"
                              }`}
                            >
                              <span
                                className={`w-6 h-6 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 ${
                                  op.isBenar
                                    ? "bg-[#84A282] text-white"
                                    : "bg-white border border-[#B8CFB3] text-slate-700"
                                }`}
                              >
                                {op.label}
                              </span>
                              <div className="flex-1">
                                <span>{op.teks}</span>
                                {op.isBenar && (
                                  <span className="block text-[10px] font-bold text-[#60795e] mt-0.5 uppercase tracking-wider">
                                    Kunci Jawaban Benar
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Pembahasan & Tips */}
                        <div className="p-3.5 rounded-2xl bg-[#FEFAF3] border border-[#B8CFB3] text-xs space-y-1.5 shadow-sm">
                          <div className="flex items-center gap-1.5 text-[#60795e] font-bold">
                            <Lightbulb className="w-4 h-4 text-[#84A282]" />
                            <span>Pembahasan AI:</span>
                          </div>
                          <p className="text-slate-800 leading-relaxed text-[11.5px]">{soal.pembahasan}</p>

                          {soal.tipsAdaptif && (
                            <div className="pt-1.5 text-[#84A282] font-semibold text-[11px] flex items-start gap-1.5">
                              <span className="font-bold">Tips Rumus Cepat:</span>
                              <span>{soal.tipsAdaptif}</span>
                            </div>
                          )}
                        </div>

                        {/* Rejection Note (jika status DITOLAK) */}
                        {soal.statusReview === "DITOLAK" && (
                          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-300 text-xs text-rose-800 flex items-start gap-2.5">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-bold block">Alasan Penolakan Kurator:</span>
                              <p className="text-[11.5px] text-rose-700">{soal.catatanReviewer}</p>
                            </div>
                          </div>
                        )}

                        {/* Reviewer Note (jika disetujui) */}
                        {soal.statusReview === "DISETUJUI" && (
                          <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                            <span className="flex items-center gap-1.5 text-[#60795e] font-semibold">
                              <CheckCircle2 className="w-4 h-4 text-[#84A282]" />
                              <span>Disetujui oleh: {soal.reviewer || "Kurator Mentor"}</span>
                            </span>
                            <span className="text-[11px] text-slate-500">Tersedia di Bank Soal Siswa</span>
                          </div>
                        )}

                        {/* Card Action Buttons */}
                        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#B8CFB3]/60">
                          <button
                            onClick={() => setEditTargetSoal(soal)}
                            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#FEFAF3] hover:bg-[#F6E2E9] text-slate-700 border border-[#B8CFB3] flex items-center gap-1.5 transition shadow-sm"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[#60795e]" />
                            <span>Edit Soal</span>
                          </button>

                          {soal.statusReview === "MENUNGGU" && (
                            <>
                              <button
                                onClick={() => setRejectTargetSoal(soal)}
                                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#F6E2E9] hover:bg-rose-100 text-rose-800 border border-rose-300 flex items-center gap-1.5 transition shadow-sm"
                              >
                                <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                <span>Tolak Soal</span>
                              </button>

                              <button
                                onClick={() => handleApprove(soal.id)}
                                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#84A282] hover:bg-[#739071] text-white flex items-center gap-1.5 shadow-sm transition"
                              >
                                <Check className="w-4 h-4" />
                                <span>Setujui Masuk Bank Soal</span>
                              </button>
                            </>
                          )}

                          {soal.statusReview === "DITOLAK" && (
                            <button
                              onClick={() => handleApprove(soal.id)}
                              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#84A282] hover:bg-[#739071] text-white flex items-center gap-1.5 shadow-sm transition"
                            >
                              <Check className="w-4 h-4" />
                              <span>Tinjau Ulang & Setujui</span>
                            </button>
                          )}

                          {soal.statusReview === "DISETUJUI" && (
                            <button
                              onClick={() => setRejectTargetSoal(soal)}
                              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-[#B8CFB3] hover:border-rose-300 flex items-center gap-1.5 transition"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Batalkan Persetujuan</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Modals */}
      <EditQuestionModal
        soal={editTargetSoal}
        isOpen={!!editTargetSoal}
        onClose={() => setEditTargetSoal(null)}
        onSave={async (soalId, updated) => {
          await editSoal(soalId, updated);
          setEditTargetSoal(null);
          showNotification("Perubahan butir soal berhasil disimpan!");
        }}
      />

      <RejectReasonModal
        soal={rejectTargetSoal}
        isOpen={!!rejectTargetSoal}
        onClose={() => setRejectTargetSoal(null)}
        onConfirmReject={handleRejectConfirm}
      />
    </div>
  );
};

export default MentorReviewPage;
