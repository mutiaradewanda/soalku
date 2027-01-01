export interface ReferenceQuestion {
  id: string;
  mataPelajaran:
  | "Matematika"
  | "Bahasa Inggris"
  | "Bahasa Indonesia"
  | "IPA"
  | "IPAS"
  | "PPKn"
  | "Informatika"
  | "IPS"
  | "PAI"
  | "Fisika"
  | "Kimia"
  | "Biologi"
  | "Ekonomi"
  | "Geografi"
  | "Sosiologi"
  | "Sejarah"
  | "Bahasa Jawa"
  | "Bahasa Arab"
  | "PJOK"
  | "Seni Budaya"
  | "Prakarya";
  jenjang: "SD" | "SMP" | "SMA" | "SEMUA";
  kelas?: number[];
  topikUtama: string;
  subTopik: string[];
  kataKunci: string[];
  pertanyaan: string;
  opsi: {
    label: "A" | "B" | "C" | "D" | "E";
    teks: string;
    isBenar: boolean;
  }[];
  kunciJawaban: "A" | "B" | "C" | "D" | "E";
  pembahasan: string;
  tingkatKesulitan: "MUDAH" | "SEDANG" | "SULIT";
}

/**
 * Dataset soal acuan sekarang dimuat sepenuhnya secara dinamis dari Supabase Storage
 * (bank_soal_verified.json) agar selalu terbarukan tanpa data lokal statis.
 */
export const REFERENCE_QUESTION_BANK: ReferenceQuestion[] = [];

const SUPABASE_DATASET_URL =
  (import.meta as any).env?.VITE_DATASET_JSON_URL ||
  "https://mapnncqfmcoqlgngwrhw.supabase.co/storage/v1/object/public/Soalku-project/bank_soal_verified.json";

let remoteQuestionsCache: ReferenceQuestion[] | null = null;
let remoteFetchPromise: Promise<ReferenceQuestion[]> | null = null;

function normalizeSubjectName(subject: unknown): ReferenceQuestion["mataPelajaran"] | null {
  const s = typeof subject === "string" ? subject.toLowerCase().trim() : "";
  if (s.includes("matematika") || s === "mtk") return "Matematika";
  if (s.includes("bahasa jawa")) return "Bahasa Jawa";
  if (s.includes("bahasa arab")) return "Bahasa Arab";
  if (s.includes("pjok")) return "PJOK";
  if (s.includes("seni budaya")) return "Seni Budaya";
  if (s.includes("prakarya")) return "Prakarya";
  if (s.includes("inggris") || s.includes("english")) return "Bahasa Inggris";
  if (s.includes("indonesia")) return "Bahasa Indonesia";
  if (s.includes("fisika")) return "Fisika";
  if (s.includes("kimia")) return "Kimia";
  if (s.includes("biologi")) return "Biologi";
  if (s.includes("ekonomi")) return "Ekonomi";
  if (s.includes("geografi")) return "Geografi";
  if (s.includes("sosiologi")) return "Sosiologi";
  if (s.includes("sejarah")) return "Sejarah";
  if (s === "ipas") return "IPAS";
  if (s.includes("ipa")) return "IPA";
  if (s.includes("ips")) return "IPS";
  if (s.includes("pai") || s.includes("islam") || s.includes("agama")) return "PAI";
  if (s.includes("ppkn") || s.includes("pancasila")) return "PPKn";
  if (s.includes("informatika")) return "Informatika";
  return null;
}

function mapRemoteItemToReference(raw: any, index: number): ReferenceQuestion | null {
  if (!raw || typeof raw.question !== "string" || !raw.question.trim() || !raw.options) return null;
  // Fail closed: never serve structural-only, quarantined or unreviewed items.
  if (!["VERIFIED", "APPROVED"].includes(raw.validation_status)) return null;
  const mataPelajaran = normalizeSubjectName(raw.subject);
  if (!mataPelajaran) return null;

  const parseGrade = (value: unknown): number =>
    /^\d{1,2}$/.test(String(value ?? "").trim()) ? Number(value) : NaN;
  const gradeList = [...new Set<number>((Array.isArray(raw.grades) ? raw.grades : [raw.grade]).map(parseGrade))];
  const gradeNum = gradeList[0];
  const gradeLevel = (grade: number) => grade >= 1 && grade <= 6 ? "SD" : grade >= 7 && grade <= 9 ? "SMP" : grade >= 10 && grade <= 12 ? "SMA" : null;
  const jenjang = gradeLevel(gradeNum);
  if (!jenjang || !gradeList.every(g => Number.isInteger(g) && gradeLevel(g) === jenjang) ||
      (raw.grade != null && !gradeList.includes(parseGrade(raw.grade))) ||
      (raw.level && String(raw.level).trim().toUpperCase() !== jenjang)) return null;
  const correctKey = String(raw.correct_answer || "").trim().toUpperCase();
  const rawOptions = raw.options || {};
  const labels: ("A" | "B" | "C" | "D" | "E")[] = ["A", "B", "C", "D", "E"];
  let opsi = labels
    .filter((lbl) => typeof rawOptions[lbl] === "string" && rawOptions[lbl].trim().length > 0)
    .map((lbl) => ({
      label: lbl,
      teks: String(rawOptions[lbl]).trim(),
      isBenar: lbl === correctKey,
    }));

  if (opsi.length < 3 || !opsi.some((o) => o.isBenar)) return null;
  if (new Set(opsi.map(o => o.teks.toLowerCase())).size !== opsi.length) return null;

  // Untuk SD, pastikan maksimal 3 opsi (A, B, C) dengan mempertahankan opsi yang benar
  if (jenjang === "SD" && opsi.length > 3) {
    const correctOpt = opsi.find((o) => o.isBenar) || opsi[0];
    const wrongOpts = opsi.filter((o) => o !== correctOpt).slice(0, 2);
    const merged = [correctOpt, ...wrongOpts].sort((a, b) => a.label.localeCompare(b.label));
    opsi = merged.map((o, idx) => ({
      label: (["A", "B", "C"][idx] || "A") as "A" | "B" | "C",
      teks: o.teks,
      isBenar: o.isBenar,
    }));
  }

  if (jenjang === "SD" ? opsi.length !== 3 : opsi.length < 4 || opsi.length > 5) return null;
  const finalCorrect = opsi.find((o) => o.isBenar)!.label;
  const diffRaw = String(raw.difficulty || "Sedang").toUpperCase();
  const tingkatKesulitan: "MUDAH" | "SEDANG" | "SULIT" =
    diffRaw.includes("MUDAH") ? "MUDAH" : diffRaw.includes("SULIT") ? "SULIT" : "SEDANG";

  const chapterText = String(raw.chapter || raw.subject || "Materi Umum").trim();
  const keywords = Array.from(
    new Set(
      `${chapterText} ${raw.subject || ""} ${raw.category || ""}`
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    )
  );

  return {
    id: String(raw.id || `SUPA-${index + 1}`),
    mataPelajaran,
    jenjang,
    kelas: gradeList,
    topikUtama: chapterText,
    subTopik: [chapterText],
    kataKunci: keywords,
    pertanyaan: String(raw.question).trim(),
    opsi,
    kunciJawaban: finalCorrect,
    pembahasan: String(raw.explanation || "Pembahasan belum tersedia di sumber.").trim(),
    tingkatKesulitan,
  };
}

/**
 * Mengambil dataset bank soal dari Supabase Storage (hasil ekstraksi Google Drive)
 * dengan caching di memori agar hanya di-fetch satu kali per sesi browser.
 */
export async function loadRemoteDatasetQuestions(): Promise<ReferenceQuestion[]> {
  if (remoteQuestionsCache !== null) {
    return remoteQuestionsCache;
  }
  if (remoteFetchPromise) {
    return remoteFetchPromise;
  }

  remoteFetchPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(SUPABASE_DATASET_URL, { signal: controller.signal });
      if (!res.ok) throw new Error(`Dataset Supabase tidak dapat dibaca (HTTP ${res.status}). Coba lagi nanti.`);

      const data = await res.json();
      const rawList = Array.isArray(data?.questions) ? data.questions : Array.isArray(data) ? data : null;
      if (!rawList) throw new Error("Format dataset Supabase tidak valid.");
      const mapped = rawList
        .map((item: any, idx: number) => mapRemoteItemToReference(item, idx))
        .filter((q: ReferenceQuestion | null): q is ReferenceQuestion => q !== null);

      if (rawList.length && mapped.length === 0) throw new Error("Dataset Supabase tidak memiliki soal terverifikasi yang valid.");
      remoteQuestionsCache = mapped;
      return mapped;
    } catch (err) {
      if (controller.signal.aborted) throw new Error("Dataset Supabase terlalu lama merespons. Coba lagi.");
      if (err instanceof Error && err.message.includes("dataset Supabase")) throw err;
      if (err instanceof Error && err.message.includes("Dataset Supabase")) throw err;
      throw new Error("Gagal memuat dataset Supabase. Periksa koneksi, lalu coba lagi.");
    } finally {
      clearTimeout(timer);
      remoteFetchPromise = null;
    }
  })();

  return remoteFetchPromise;
}

/**
 * Filter soal acuan terstandar secara KETAT berdasarkan:
 * 1. Mata Pelajaran (harus sama)
 * 2. Jenjang (SD / SMP atau SEMUA)
 * 3. Kesesuaian Subtopik atau Kata Kunci Inti materi
 */
export function getStrictMatchingQuestions(
  mataPelajaran: string,
  jenjang: "SD" | "SMP" | "SMA",
  extractedContentText: string,
  maxCount: number = 10
): ReferenceQuestion[] {
  const normMapel = mataPelajaran.toLowerCase().trim();
  const normText = extractedContentText.toLowerCase();

  const combinedBank: ReferenceQuestion[] = [
    ...(remoteQuestionsCache || []),
    ...REFERENCE_QUESTION_BANK,
  ];

  // 1. Saring berdasarkan mata pelajaran & jenjang
  const candidates = combinedBank.filter((item) => {
    const itemMapel = item.mataPelajaran.toLowerCase();
    const mapelMatches =
      itemMapel === normMapel ||
      normMapel.includes(itemMapel) ||
      itemMapel.includes(normMapel) ||
      (normMapel.includes("ipa") && itemMapel.includes("ipas")) ||
      (normMapel.includes("ipas") && itemMapel.includes("ipa"));

    if (!mapelMatches) return false;

    if (item.jenjang !== "SEMUA" && item.jenjang !== jenjang) {
      return false;
    }

    return true;
  });

  // 2. Beri skor relevansi berdasarkan kemunculan subtopik & kata kunci di teks dokumen
  const scored = candidates.map((item) => {
    let score = 0;
    if (normText.includes(item.topikUtama.toLowerCase())) {
      score += 10;
    }
    item.subTopik.forEach((sub) => {
      if (normText.includes(sub.toLowerCase())) {
        score += 8;
      }
    });
    item.kataKunci.forEach((kw) => {
      if (normText.includes(kw.toLowerCase())) {
        score += 3;
      }
    });

    return { item, score };
  });

  // 3. Prioritaskan soal yang memiliki skor kecocokan topik > 0,
  // lalu jika masih kurang dari maxCount, lengkapi dari mapel & jenjang yang sama
  const sorted = scored.sort((a, b) => b.score - a.score);
  const strictlyRelevant = sorted.filter((s) => s.score > 0).map((s) => s.item);

  if (strictlyRelevant.length >= maxCount) {
    return strictlyRelevant.slice(0, maxCount);
  }

  const sameSubjectFallback = sorted.filter((s) => s.score === 0).map((s) => s.item);
  return [...strictlyRelevant, ...sameSubjectFallback].slice(0, maxCount);
}

export async function getStrictMatchingQuestionsAsync(
  mataPelajaran: string,
  jenjang: "SD" | "SMP" | "SMA",
  extractedContentText: string,
  maxCount: number = 10
): Promise<ReferenceQuestion[]> {
  await loadRemoteDatasetQuestions();
  return getStrictMatchingQuestions(mataPelajaran, jenjang, extractedContentText, maxCount);
}

function parseGradeNumber(kelas?: string): number | null {
  if (!kelas) return null;
  const match = kelas.match(/\b(1[0-2]|[1-9])\b/);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Mengambil soal Matematika langsung dari dataset remote (Google Drive / Supabase)
 * secara ketat per jenjang dan kelas siswa (tanpa mencampur kelas di bawah/atasnya).
 */
export function getRemoteSubjectQuestions(
  jenjang: "SD" | "SMP" | "SMA", subject: string, maxCount = 10, kelas?: string
): ReferenceQuestion[] {
  if (remoteQuestionsCache === null) {
    loadRemoteDatasetQuestions().catch(() => {});
    return [];
  }
  const kelasNum = parseGradeNumber(kelas);
  const mapel = normalizeSubjectName(subject);
  if (!mapel || (kelas !== undefined && kelasNum === null)) return [];
  return remoteQuestionsCache.filter(q => q.mataPelajaran === mapel && q.jenjang === jenjang &&
    (kelasNum === null || q.kelas?.includes(kelasNum))).slice(0, maxCount);
}

export async function getRemoteSubjectQuestionsAsync(
  jenjang: "SD" | "SMP" | "SMA", subject: string, maxCount = 10, kelas?: string
): Promise<ReferenceQuestion[]> {
  await loadRemoteDatasetQuestions();
  return getRemoteSubjectQuestions(jenjang, subject, maxCount, kelas);
}

/** Use only the requested verified topic, without falling back to unrelated chapters. */
export async function getRemoteTopicQuestionsAsync(
  jenjang: "SD" | "SMP" | "SMA", subject: string, kelas: string, topik: string,
): Promise<ReferenceQuestion[]> {
  const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' ');
  if (!topik.trim() || !kelas.trim()) return [];
  const questions = await getRemoteSubjectQuestionsAsync(jenjang, subject, 10000, kelas);
  return questions.filter(q => normalize(q.topikUtama) === normalize(topik));
}

export async function getRemoteDatasetSubjectsAsync(
  jenjang: "SD" | "SMP" | "SMA",
  kelas: string,
  minCount: number = 1
): Promise<{subject: string; count: number}[]> {
  await loadRemoteDatasetQuestions();
  const kelasNum = parseGradeNumber(kelas);
  if (kelasNum === null) return [];
  const counts = new Map<string, number>();
  for (const q of remoteQuestionsCache ?? []) {
    if (q.jenjang === jenjang && q.kelas?.includes(kelasNum))
      counts.set(q.mataPelajaran, (counts.get(q.mataPelajaran) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count >= minCount)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([subject, count]) => ({ subject, count }));
}

export function getRemoteMathQuestions(
  jenjang: "SD" | "SMP" | "SMA", maxCount = 10, kelas?: string
): ReferenceQuestion[] {
  return getRemoteSubjectQuestions(jenjang, "Matematika", maxCount, kelas);
}

export async function getRemoteMathQuestionsAsync(
  jenjang: "SD" | "SMP" | "SMA", maxCount = 10, kelas?: string
): Promise<ReferenceQuestion[]> {
  return getRemoteSubjectQuestionsAsync(jenjang,"Matematika",maxCount,kelas);
}
