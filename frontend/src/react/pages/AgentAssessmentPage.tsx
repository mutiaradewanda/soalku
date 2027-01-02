import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  ChevronDown,
  FileText,
  Loader2,
  Pencil,
  Play,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getSessionIdentity } from "../services/apiClient";
import { newRequestId } from "../services/sessionId";
import {
  agentAssessmentApi,
  canEditAgentDraft,
  canReviewAgentDraft,
  isAgentRunActive,
  loadActiveRunId,
  pollAgentRun,
  pendingAgentStart,
  clearPendingAgentStart,
  saveActiveRunId,
} from "../services/agentAssessmentApi";
import type {
  AgentLevel,
  AgentQuestion,
  AgentRunSummary,
  AgentRunView,
  AgentSourceInfo,
} from "../types/agentAssessment";

const doodleStyle: React.CSSProperties = {
  backgroundColor: "#FDFBF7",
  backgroundImage: 'url("/doodle-pattern.svg")',
  backgroundRepeat: "repeat",
  backgroundSize: "320px 320px",
};

const cardCls =
  "rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] p-5 sm:p-6 shadow-sm space-y-4";
const inputCls =
  "block w-full rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] px-3.5 py-2.5 mt-1 text-sm text-slate-800 focus:outline-none focus:border-[#84A282] transition";
const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#60795e] hover:bg-[#4e634d] text-white px-4 py-2.5 text-xs sm:text-sm font-bold shadow-sm transition disabled:opacity-50";

export function AgentAssessmentPage() {
  const { user } = useAuth();
  const identity = getSessionIdentity();
  return user && identity ? <AgentAssessmentSession key={identity} identity={identity} /> : null;
}

function AgentAssessmentSession({ identity }: { identity: string }) {
  const nav = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultLevel = (
    ["SD", "SMP", "SMA"].includes((user as { guruJenjang?: string } | null)?.guruJenjang ?? "")
      ? (user as { guruJenjang?: string }).guruJenjang
      : "SMA"
  ) as AgentLevel;

  const [sources, setSources] = useState<AgentSourceInfo[]>([]);
  const [runs, setRuns] = useState<AgentRunSummary[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState("");
  const [level, setLevel] = useState<AgentLevel>(defaultLevel);
  const [subject, setSubject] = useState((user as { mapelAjar?: string } | null)?.mapelAjar || "");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(5);
  const [consent, setConsent] = useState(false);
  const [ocrConsent, setOcrConsent] = useState(false);
  useEffect(() => { setConsent(false); setOcrConsent(false); }, [selectedSourceId]);

  const [activeView, setActiveView] = useState<AgentRunView | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [editingQuestions, setEditingQuestions] = useState<AgentQuestion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const pollGeneration = useRef(0);
  const listEpoch=useRef(0);
  const sourceRevision=useRef(0);
  const runRevision=useRef(0);
  const [pollStatus, setPollStatus] = useState("");
  const startingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      ++pollGeneration.current;
      ++listEpoch.current;
    };
  }, []);

  const refreshLists = useCallback(async () => {
    const epoch=++listEpoch.current;
    const srcRev=sourceRevision.current, runRev=runRevision.current;
    const [srcList, runList] = await Promise.all([
      agentAssessmentApi.listSources(),
      agentAssessmentApi.listRuns(0),
    ]);
    if (!mounted.current || getSessionIdentity() !== identity || listEpoch.current!==epoch) return;
    if(srcRev===sourceRevision.current){
      setSources(srcList);
      setSelectedSourceId(prev => srcList.some(s => s.id === prev && s.status === "READY")
        ? prev : srcList.find(s => s.status === "READY")?.id ?? "");
    }
    setRuns(prev=>{
      if(runRev===runRevision.current)return runList;
      const merged=new Map(runList.map(r=>[r.id,r]));
      for(const run of prev){
        const listed=merged.get(run.id);
        if(!listed||Date.parse(run.updatedAt)>=Date.parse(listed.updatedAt))merged.set(run.id,run);
      }
      return [...merged.values()].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,50);
    });
  }, [identity]);

  const fetchAndSchedulePoll = useCallback(async (runId: string) => {
    const generation = ++pollGeneration.current;
    const current = () => mounted.current && pollGeneration.current === generation &&
      getSessionIdentity() === identity;
    if (!current()) return;
    setActiveView(prev => prev?.run.id === runId ? prev : null);
    setEditingQuestions(null);
    setReviewNote("");
    setPollStatus("Memuat status agen…");
    saveActiveRunId(identity, runId);
    setSearchParams({ runId }, { replace: true });
    try {
      await pollAgentRun(agentAssessmentApi.getRun, runId, {
        isCancelled: () => !current(),
        onUpdate: view => {
          setActiveView(view);
          ++runRevision.current;
          setRuns(prev => prev.some(r => r.id === view.run.id)
            ? prev.map(r => r.id === view.run.id ? view.run : r) : [view.run, ...prev].slice(0, 50));
          setPollStatus("");
        },
        onRetry: (_, delay) => {
          setPollStatus("Koneksi terputus. Mencoba lagi dalam " + Math.ceil(delay / 1000) + " detik.");
        },
      });
      if (current()) await refreshLists();
    } catch (e) {
      if (!current()) return;
      setPollStatus(e instanceof Error ? e.message : "Gagal memuat status pekerjaan agen.");
    }
  }, [identity, refreshLists, setSearchParams]);

  useEffect(() => {
    void refreshLists().catch((e) => {
      if (mounted.current) setError(e instanceof Error ? e.message : "Gagal memuat data agen.");
    });
    const initialRunId = searchParams.get("runId") || loadActiveRunId(identity);
    if (initialRunId) {
      void fetchAndSchedulePoll(initialRunId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setError("");
    setInfo("");
    setUploading(true);
    try {
      const created = await agentAssessmentApi.uploadSource(picked);
      if (!mounted.current) return;
      ++sourceRevision.current;
      setSources((prev) => [created, ...prev.filter((x) => x.id !== created.id)]);
      setSelectedSourceId(created.id);
      setInfo(`Materi "${created.filename}" siap diproses agen.`);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Gagal mengunggah materi.");
    } finally {
      if (mounted.current) setUploading(false);
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    if (!window.confirm("Hapus materi asli? Riwayat run, kutipan dan draf terdahulu tetap tersimpan. Materi yang sedang diproses tidak dapat dihapus.")) return;
    setError("");
    try {
      await agentAssessmentApi.deleteSource(sourceId);
      if(!mounted.current||getSessionIdentity()!==identity)return;
      ++sourceRevision.current;
      setSources((prev) => prev.filter((s) => s.id !== sourceId));
      if (selectedSourceId === sourceId) setSelectedSourceId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sumber tidak dapat dihapus.");
    }
  };

  const handleStartRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    if (!sources.some(s => s.id === selectedSourceId && s.status === "READY") || !subject.trim() || !topic.trim() || !consent) {
      setError("Pilih materi, isi mata pelajaran & topik, dan setujui pemrosesan AI.");
      return;
    }
    if (startingRef.current) return;
    startingRef.current = true;
    setBusy(true);
    try {
      const payload = {
        sourceId: selectedSourceId, jenjang: level, mapel: subject.trim(),
        topik: topic.trim(), jumlahSoal: count, consent, ocrConsent: ocrConsent && sources.some(s => s.id === selectedSourceId && s.kind === "PDF"),
      };
      const pending = await pendingAgentStart(identity, payload, newRequestId);
      if (!mounted.current || getSessionIdentity() !== identity) return;
      const run = await agentAssessmentApi.startRun(payload, pending.key);
      clearPendingAgentStart(pending);
      if (!mounted.current) return;
      ++runRevision.current;
      setRuns(prev => [run, ...prev.filter(r => r.id !== run.id)].slice(0, 50));
      void fetchAndSchedulePoll(run.id);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Gagal memulai agen.");
    } finally {
      startingRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!activeView) return;
    setBusy(true);
    setError("");
    try {
      await agentAssessmentApi.cancelRun(activeView.run.id);
      if (mounted.current) void fetchAndSchedulePoll(activeView.run.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membatalkan pekerjaan.");
    } finally {
      setBusy(false);
    }
  };

  const handleReview = async (decision: "APPROVE" | "REJECT" | "EDIT") => {
    if (!activeView?.draft) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const updated = await agentAssessmentApi.reviewRun(activeView.run.id, {
        decision,
        version: activeView.draft.version,
        questions: decision === "EDIT" ? editingQuestions ?? activeView.draft.questions : undefined,
        note: reviewNote.trim() || undefined,
      });
      if (!mounted.current) return;
      ++runRevision.current;
      setActiveView(updated);
      setRuns(prev=>prev.map(r=>r.id===updated.run.id?updated.run:r));
      setEditingQuestions(null);
      if (decision === "APPROVE") setInfo("Paket soal disetujui dan siap dijadwalkan di Ujian Privat.");
      if (decision === "REJECT") setInfo("Draf ditolak dan tidak dapat dijadwalkan ke siswa.");
      if (decision === "EDIT") setInfo("Perubahan disimpan sebagai versi baru dan divalidasi ulang.");
      await refreshLists().catch(e => { if (mounted.current) setPollStatus(e instanceof Error ? e.message : "Riwayat gagal dimuat."); });
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Gagal menyimpan tinjauan draf.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <main className="min-h-screen relative" style={doodleStyle}>
      <div className="min-h-screen bg-white/60 p-4 sm:p-6 md:p-8">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/dashboard/guru"
              className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#60795e] bg-white border border-[#B8CFB3] px-3.5 py-2 rounded-xl shadow-sm transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Kembali ke Dasbor Guru
            </Link>
            <Link
              to="/ujian-privat"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#B8CFB3] bg-white px-3.5 py-2 text-xs font-bold text-[#60795e] hover:bg-[#FEFAF3]"
            >
              <ShieldCheck className="w-4 h-4" />
              Buka Ujian Privat
            </Link>
          </div>

          <header className={cardCls}>
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#60795e] text-white flex items-center justify-center shrink-0">
                <Bot className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900">
                  Assessment Assistant (Agentic AI)
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Agen menyusun draf soal dari materi milik Anda secara bertahap. Soal tidak akan terbit ke siswa tanpa persetujuan Anda.
                </p>
              </div>
            </div>
          </header>

          {error && (
            <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-semibold text-rose-800">
              {error}
            </p>
          )}
          {pollStatus && (
            <p role="status" className="rounded-2xl border border-[#B8CFB3] bg-white px-4 py-3 text-xs text-slate-700">
              {pollStatus} {loadActiveRunId(identity) && <button type="button" className="font-bold underline" disabled={busy} onClick={() => {
                const id = loadActiveRunId(identity);
                if (id) void fetchAndSchedulePoll(id);
              }}>Cek ulang</button>}
            </p>
          )}
          {info && (
            <p role="status" className="rounded-2xl border border-[#B8CFB3] bg-[#FEFAF3] px-4 py-3 text-xs sm:text-sm font-semibold text-[#4e634d]">
              {info}
            </p>
          )}

          {/* Tahap 1: Set tujuan */}
          <section className={cardCls}>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              1. Set Tujuan & Materi Sumber
            </h2>

            <div className="rounded-2xl border border-dashed border-[#B8CFB3] bg-[#FEFAF3] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                <p className="font-bold text-slate-800">Unggah Materi Privat — PDF/DOCX maks. 10 MB; TXT maks. 400 KB / 100.000 karakter</p>
                <p>PDF scan tanpa teks: OCR maksimal 3 MB dan 30 halaman.</p>
                <p>Materi hanya dapat diakses oleh akun guru Anda dan tidak masuk dataset publik.</p>
              </div>
              <label className={`${btnPrimary} cursor-pointer shrink-0`}>
                <Upload className="w-4 h-4" />
                <span>{uploading ? "Mengunggah..." : "Unggah Materi"}</span>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,application/pdf,text/plain"
                  className="hidden"
                  disabled={uploading}
                  onChange={handleUpload}
                />
              </label>
            </div>

            {sources.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700">Materi Milik Anda:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {sources.map((s) => (
                    <div
                      key={s.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                        selectedSourceId === s.id
                          ? "border-[#60795e] bg-[#FEFAF3]"
                          : "border-[#B8CFB3]/60 bg-white hover:border-[#84A282]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSourceId(s.id)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left"
                      >
                        <FileText className="w-4 h-4 text-[#60795e] shrink-0" />
                        <span className="truncate font-semibold text-slate-800">{s.filename}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                          {s.kind}
                        </span>
                      </button>
                      <button
                        type="button"
                        title="Hapus materi"
                        onClick={() => handleDeleteSource(s.id)}
                        className="p-1 text-rose-500 hover:text-rose-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleStartRun} className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <label className="text-xs font-semibold text-slate-700">
                Jenjang
                <div className="relative mt-1">
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value as AgentLevel)}
                    className="block w-full appearance-none rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] pl-3.5 pr-10 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-[#84A282]"
                  >
                    <option value="SD">SD (Kelas 4–6)</option>
                    <option value="SMP">SMP (Kelas 7–9)</option>
                    <option value="SMA">SMA (Kelas 10–12)</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>

              <label className="text-xs font-semibold text-slate-700">
                Jumlah Soal (1–10)
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={count}
                  onChange={(e) => setCount(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className={inputCls}
                />
              </label>

              <label className="text-xs font-semibold text-slate-700">
                Mata Pelajaran
                <input
                  type="text"
                  maxLength={100}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Contoh: Biologi"
                  className={inputCls}
                />
              </label>

              <label className="text-xs font-semibold text-slate-700">
                Topik / Bab
                <input
                  type="text"
                  maxLength={200}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Contoh: Struktur & Fungsi Sel"
                  className={inputCls}
                />
              </label>

              <div className="sm:col-span-2 space-y-3">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 accent-[#60795e] w-4 h-4"
                  />
                  <span>
                    Saya menyetujui teks materi sumber dikirim ke model Gemini untuk menyusun draf soal. Estimasi kuota: 1 run aktif, maksimal 12 langkah alat, batas waktu eksekusi 5 menit (antrean maksimal 15 menit).
                  </span>
                </label>

                {sources.some(s => s.id === selectedSourceId && s.kind === "PDF") && (
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={ocrConsent} onChange={e => setOcrConsent(e.target.checked)} className="mt-0.5 accent-[#60795e] w-4 h-4" />
                    <span>Izinkan Gemini menerima PDF asli secara utuh untuk OCR hanya jika teks lokal tidak tersedia (maks. 3 MB, 30 halaman). Tanpa izin ini, PDF scan tidak dikirim.</span>
                  </label>
                )}
                <button type="submit" disabled={busy || !selectedSourceId || !subject.trim() || !topic.trim() || !consent || runs.some(r => isAgentRunActive(r.state)) || !!(activeView && isAgentRunActive(activeView.run.state))} className={btnPrimary}>
                  <Play className="w-4 h-4" />
                  <span>{busy ? "Memulai Agen..." : "Mulai Susun Draf"}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Tahap 2: Pekerjaan aktif */}
          {activeView && (
            <section className={cardCls}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                    2. Pekerjaan Aktif & Trace Alat
                  </h2>
                  <p className="text-xs text-slate-500">
                    Run ID: <code className="font-mono">{activeView.run.id}</code> • Model: {activeView.run.model} • Status:{" "}
                    <span className="font-bold text-[#4e634d]">{activeView.run.state}</span>
                  </p>
                </div>
                {isAgentRunActive(activeView.run.state) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCancel}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                  >
                    <XCircle className="w-4 h-4" />
                    Batalkan Run
                  </button>
                )}
              </div>

              {isAgentRunActive(activeView.run.state) && (
                <p role="status" className="inline-flex items-center gap-2 text-xs font-semibold text-[#60795e]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {activeView.run.state==="QUEUED" ? "Menunggu giliran worker." : "Agen sedang menjalankan alat."} {activeView.steps.length} langkah tercatat.
                </p>
              )}
              <p className="text-xs text-slate-500">{activeView.run.state==="QUEUED"?"Batas antrean":"Batas eksekusi"}: {new Date(activeView.run.deadline).toLocaleString("id-ID")}</p>

              {activeView.run.errorCode && (
                <p className="text-xs font-semibold text-rose-700">
                  {activeView.run.errorCode === "OCR_LIMIT"
                    ? "PDF scan melewati batas OCR atau format tidak mendukung OCR. Gunakan PDF berbasis teks, perkecil/pisahkan PDF scan (maks. 3 MB dan 30 halaman), atau unggah TXT/DOCX. (OCR_LIMIT)"
                    : activeView.run.errorCode === "OCR_CONSENT_REQUIRED" ? "PDF scan membutuhkan izin OCR. Mulai run baru dengan persetujuan PDF utuh, atau unggah materi berbasis teks." : `Kode kendala: ${activeView.run.errorCode}`}
                </p>
              )}

              {activeView.steps.length > 0 && (
                <div className="divide-y divide-[#B8CFB3]/40 rounded-2xl border border-[#B8CFB3]/70 bg-[#FEFAF3]">
                  {activeView.steps.map((st) => (
                    <div key={`${st.attempt}-${st.ordinal}`} className="flex items-center justify-between px-3.5 py-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-500">A{st.attempt} · #{st.ordinal}</span>
                        <span className="font-bold text-slate-800">{st.tool}{st.detail && <span className="block font-normal text-slate-600">{st.detail}</span>}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="px-2 py-0.5 rounded-full bg-white border border-[#B8CFB3] font-semibold text-[#4e634d]">
                          {st.outcome}
                        </span>
                        <span className="text-slate-500">{st.durationMillis} ms</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Tahap 3: Tinjau draf */}
          {activeView?.draft && (
            <section className={cardCls}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                    3. Tinjau Draf (Versi {activeView.draft.version} • {activeView.draft.status})
                  </h2>
                  <p className="text-xs text-slate-500 font-mono truncate max-w-md">
                    Hash: {activeView.draft.hash}
                  </p>
                </div>

                {canEditAgentDraft(activeView) && !editingQuestions && (
                  <button
                    type="button"
                    onClick={() => setEditingQuestions(activeView.draft!.questions.map((q) => ({ ...q, options: [...q.options] })))}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] px-3 py-2 text-xs font-bold text-[#60795e]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit Draf
                  </button>
                )}
              </div>

              {activeView.extraction && (
                <details className="rounded-xl border border-[#B8CFB3]/70 px-3 py-2 text-xs">
                  <summary className="font-semibold cursor-pointer">Bukti ekstraksi {activeView.extraction.mode} · {activeView.extraction.sections.length} bagian</summary>
                  <p className="break-all text-slate-500 my-2">SHA-256 sumber: {activeView.extraction.sourceHash}</p>
                  {activeView.extraction.sections.map(section=><details key={section.id} className="border-t border-[#B8CFB3]/40 py-2">
                    <summary className="cursor-pointer">{section.id} · {section.label}</summary>
                    <p className="whitespace-pre-wrap max-h-60 overflow-auto mt-2">{section.text}</p>
                  </details>)}
                </details>
              )}
              {!!activeView.versions?.length && (
                <details className="rounded-xl border border-[#B8CFB3]/70 px-3 py-2 text-xs">
                  <summary className="font-semibold cursor-pointer">Riwayat versi ({activeView.versions.length})</summary>
                  {activeView.versions.map(v=><div key={v.version} className="border-t border-[#B8CFB3]/40 py-2 space-y-1">
                    <p>Versi {v.version} · {v.status} · {v.questionCount} soal · {v.issueCount} temuan {v.reviewDecision&&`· ${v.reviewDecision}`}</p>
                    <p className="break-all text-slate-500">{v.hash}</p>
                  </div>)}
                </details>
              )}
              {activeView.draft.validation.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                  <p className="font-bold inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Catatan Validasi Struktural:
                  </p>
                  {activeView.draft.validation.map((v) => (
                    <p key={v.id}>
                      Soal #{v.question + 1}: {v.code}
                    </p>
                  ))}
                </div>
              )}

              <div className="space-y-4">
                {(editingQuestions ?? activeView.draft.questions).map((q, idx) => (
                  <div key={idx} className="rounded-2xl border border-[#B8CFB3] bg-[#FEFAF3] p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-bold text-slate-800">Soal {idx + 1}</span>
                      <span>
                        Sumber: {q.sectionId} • "{q.sourceQuote}"
                      </span>
                    </div>

                    {editingQuestions ? (
                      <>
                        <textarea
                          rows={2}
                          value={q.text}
                          onChange={(e) => {
                            const next = [...editingQuestions];
                            next[idx] = { ...next[idx], text: e.target.value };
                            setEditingQuestions(next);
                          }}
                          className={inputCls}
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt, oIdx) => (
                            <div key={oIdx} className="flex items-center gap-2">
                              <input
                                type="radio"
                                name={`ans-${idx}`}
                                checked={q.answerIndex === oIdx}
                                onChange={() => {
                                  const next = [...editingQuestions];
                                  next[idx] = { ...next[idx], answerIndex: oIdx };
                                  setEditingQuestions(next);
                                }}
                              />
                              <input
                                type="text"
                                value={opt}
                                onChange={(e) => {
                                  const next = [...editingQuestions];
                                  const opts = [...next[idx].options];
                                  opts[oIdx] = e.target.value;
                                  next[idx] = { ...next[idx], options: opts };
                                  setEditingQuestions(next);
                                }}
                                className={inputCls}
                              />
                            </div>
                          ))}
                        </div>
                        <textarea
                          rows={2}
                          value={q.explanation}
                          onChange={(e) => {
                            const next = [...editingQuestions];
                            next[idx] = { ...next[idx], explanation: e.target.value };
                            setEditingQuestions(next);
                          }}
                          placeholder="Pembahasan"
                          className={inputCls}
                        />
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-semibold text-slate-900">{q.text}</p>
                        <ul className="space-y-1 text-xs text-slate-700">
                          {q.options.map((opt, oIdx) => (
                            <li
                              key={oIdx}
                              className={oIdx === q.answerIndex ? "font-bold text-[#4e634d]" : ""}
                            >
                              {"ABCDE"[oIdx]}. {opt} {oIdx === q.answerIndex ? "✓" : ""}
                            </li>
                          ))}
                        </ul>
                        {q.explanation && (
                          <p className="text-xs text-slate-600 bg-white rounded-xl p-2.5 border border-[#B8CFB3]/60">
                            <span className="font-bold">Pembahasan:</span> {q.explanation}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>

              {(canReviewAgentDraft(activeView) || editingQuestions) && (
                <div className="space-y-3 pt-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Catatan Tinjauan (opsional)
                    <input
                      type="text"
                      maxLength={500}
                      value={reviewNote}
                      onChange={(e) => setReviewNote(e.target.value)}
                      placeholder="Catatan persetujuan, penolakan, atau revisi"
                      className={inputCls}
                    />
                  </label>

                  <div className="flex flex-wrap gap-2.5">
                    {editingQuestions ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReview("EDIT")}
                          className={btnPrimary}
                        >
                          Simpan Revisi (Versi Baru)
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setEditingQuestions(null)}
                          className="rounded-xl border border-[#B8CFB3] bg-white hover:bg-[#FEFAF3] px-4 py-2 text-xs font-bold text-slate-700 transition"
                        >
                          Batal Edit
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReview("APPROVE")}
                          className={btnPrimary}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Setujui Paket Soal
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReview("REJECT")}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                        >
                          <XCircle className="w-4 h-4" />
                          Tolak Draf
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Tahap 4 & 5: Buat Ujian dari Paket APPROVED */}
              {activeView.run.state === "APPROVED" && activeView.draft.status === "APPROVED" && (
                <div className="rounded-2xl border border-[#84A282] bg-[#FEFAF3] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-700">
                    <p className="font-bold text-slate-900">4. Paket Disetujui — Siap Dijadwalkan ke Ujian Privat</p>
                    <p>Anda tetap menentukan peserta, jadwal, dan durasi. Rilis kunci ke siswa tetap manual.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      nav(
                        `/ujian-privat?agentDraftId=${encodeURIComponent(activeView.draft!.id)}&version=${activeView.draft!.version}`,
                      )
                    }
                    className={btnPrimary}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Buat Ujian Privat
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Riwayat Run Guru */}
          {runs.length > 0 && (
            <section className={cardCls}>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">Riwayat Pekerjaan Agen</h2>
              <div className="divide-y divide-slate-100">
                {runs.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void fetchAndSchedulePoll(r.id)}
                    className="w-full flex items-center justify-between py-2.5 text-left text-xs hover:bg-[#FEFAF3] px-2 rounded-lg"
                  >
                    <div>
                      <p className="font-bold text-slate-800">
                        {r.target.level} • {r.target.subject} — {r.target.topic} ({r.target.count} soal)
                      </p>
                      <p className="text-slate-500 font-mono">{r.id}</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-[#FEFAF3] border border-[#B8CFB3] font-bold text-[#4e634d]">
                      {r.state}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
