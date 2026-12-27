import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { apiFetch } from "../services/apiClient";
import { useAuth } from "../context/AuthContext";
import { useQuiz } from "../context/QuizContext";
import { newRequestId } from "../services/sessionId";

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
};

type Draft = { prompt: string; options: string[]; correct: number; explanation: string };
const newQuestion = (): Draft => ({ prompt: "", options: ["", "", "", ""], correct: 0, explanation: "" });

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
  const [level, setLevel] = useState("SMA");
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [opens, setOpens] = useState("");
  const [closes, setCloses] = useState("");
  const [minutes, setMinutes] = useState(15);
  const [questions, setQuestions] = useState<Draft[]>([newQuestion()]);

  const read = async (p: number) => {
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
          soal: questions.map((q, i) => ({
            id: i + 1,
            tingkat: level,
            bagianMateriId: 1,
            topik: topic,
            pertanyaan: q.prompt,
            opsi: q.options.map((teks, j) => ({ label: "ABCDE"[j], teks })),
            kunciJawabanIndex: q.correct,
            pembahasan: q.explanation,
            kesulitan: "SEDANG",
            hasDiagram: false,
          })),
        }),
      });
      setDraftId(newRequestId());
      setTitle("");
      setQuestions([newQuestion()]);
      setMessage("Ujian disimpan di bank privat. Siswa yang terhubung dan sesuai lingkup tiket akan melihat jadwalnya.");
      await read(0);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Gagal membuat ujian.");
    } finally {
      setBusy(false);
    }
  }

  const run = async (exam: Exam) => {
    setBusy(true);
    setMessage("");
    try {
      const session = await startPrivateExam(exam.id);
      nav(session.status === "SELESAI" ? "/latihan/hasil" : "/latihan/quiz");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Ujian belum dapat dibuka.");
    } finally {
      setBusy(false);
    }
  };

  const release = async (exam: Exam) => {
    if (!window.confirm("Rilis kunci jawaban kepada peserta yang telah menyelesaikan ujian? Setelah dirilis tidak bisa ditarik kembali.")) return;
    setBusy(true);
    setMessage("");
    try {
      await apiFetch(endpoint + `/${exam.id}/rilis`, { method: "PUT" });
      await read(page);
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
              <h2 className="font-bold text-xl text-slate-900">Buat Ujian</h2>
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
                    <select className={selectClass} value={level} onChange={(e) => setLevel(e.target.value)}>
                      {["SD", "SMP", "SMA"].map((l) => (
                        <option key={l}>{l}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </label>
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Mata pelajaran
                  <input className={inputClass} required maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} />
                </label>
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Bab / topik
                  <input className={inputClass} required maxLength={255} value={topic} onChange={(e) => setTopic(e.target.value)} />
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

              {questions.map((q, i) => (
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
                <button
                  type="button"
                  className="border border-[#B8CFB3] bg-[#FEFAF3] hover:bg-[#F6E2E9]/40 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold text-[#60795e] transition"
                  disabled={questions.length >= 50}
                  onClick={() => setQuestions((p) => [...p, newQuestion()])}
                >
                  Tambah soal
                </button>
                <button className={btn} disabled={busy}>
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
                    {e.tingkat} · {e.mapel} · {e.topik} · {e.jumlahSoal} soal · {e.durasiMenit} menit
                  </p>
                  <p className="text-xs sm:text-sm text-slate-600">
                    {new Date(e.mulaiAt).toLocaleString("id-ID")} – {new Date(e.tutupAt).toLocaleString("id-ID")}
                  </p>
                  <p className="text-xs sm:text-sm text-slate-600">
                    {e.kunciDirilis ? "Kunci dirilis" : "Kunci belum dirilis"}
                    {teacher ? ` · ${e.jumlahSelesai}/${e.jumlahPeserta} peserta selesai` : ""}
                  </p>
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
