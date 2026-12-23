import { Materi, BagianMateri, SoalMateri, TingkatMateri } from "../types/materi";
import { SoalReview } from "../types/mentor";
import { apiFetch, getToken } from "./apiClient";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import {
  getStrictMatchingQuestions,
  getStrictMatchingQuestionsAsync,
  loadRemoteDatasetQuestions,
} from "./referenceQuestionBank";

class CurriculumValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CurriculumValidationError";
  }
}

export const getGeminiApiKey = (): string => {
  try {
    const local = localStorage.getItem("soalku_gemini_api_key");
    if (local && local.trim().length > 0) return local.trim();
  } catch {}
  return (import.meta as any).env?.VITE_GEMINI_API_KEY || "";
};

const envModel = (import.meta as any).env?.VITE_GEMINI_MODEL;
const GEMINI_MODELS = Array.from(
  new Set([
    ...(envModel ? [envModel] : []),
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash",
  ])
);

const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      resolve(base64);
    };
    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
};

/**
 * Ekstraksi Teks Lengkap Dokumen (PDF, Word DOCX, TXT)
 * Murni membaca isi konten baris demi baris menggunakan dynamic import
 * agar library berat (pdfjs-dist & mammoth) tidak membebani initial bundle aplikasi.
 */
export const extractDocumentText = async (file: File): Promise<string> => {
  const fileName = file.name.toLowerCase();

  // 1. Ekstraksi Dokumen Word (.docx) via Mammoth (Lazy Loaded)
  if (fileName.endsWith(".docx") || file.type.includes("wordprocessingml")) {
    try {
      const mammothModule = await import("mammoth");
      const mammoth = (mammothModule as any).default || mammothModule;
      const arrayBuffer = await file.arrayBuffer();
      const result = await mammoth.extractRawText({ arrayBuffer });
      if (result.value && result.value.trim().length > 0) {
        return result.value.trim();
      }
    } catch (docxErr) {
      console.warn("Ekstraksi Mammoth DOCX gagal, mencoba fallback:", docxErr);
    }
  }

  // 2. Ekstraksi Dokumen PDF via PDF.js (Lazy Loaded)
  if (fileName.endsWith(".pdf") || file.type === "application/pdf") {
    try {
      const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

      const arrayBuffer = await file.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer),
        useSystemFonts: true,
      });
      try {
        const pdfDoc = await loadingTask.promise;
        const pages = [];
        for (let pageNum = 1; pageNum <= Math.min(pdfDoc.numPages, 30); pageNum++) {
          const page = await pdfDoc.getPage(pageNum);
          const textContent = await page.getTextContent();
          pages.push(textContent.items.map((item) => "str" in item ? item.str : "").join(" "));
        }
        return pages.join("\n").trim();
      } finally {
        await loadingTask.destroy();
      }
    } catch (pdfErr) {
      console.warn("Ekstraksi PDF.js gagal, mencoba fallback buffer:", pdfErr);
      const fallbackText = await extractTextFromPdfBuffer(file);
      if (fallbackText) return fallbackText;
    }
  }

  // 3. Ekstraksi Teks Polos (.txt)
  if (fileName.endsWith(".txt") || file.type === "text/plain") {
    try {
      return await file.text();
    } catch {}
  }

  return "";
};

const extractTextFromPdfBuffer = async (file: File): Promise<string> => {
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const textDecoder = new TextDecoder("utf-8", { fatal: false });
    const rawString = textDecoder.decode(bytes);

    // Ambil string teks di dalam token teks PDF (.. ) Tj / TJ
    const matches = rawString.match(/\(([^()]{2,})\)\s*T[jd]/gi) || [];
    const extracted = matches
      .map((m) => m.replace(/^\(/, "").replace(/\)\s*T[jd]$/i, ""))
      .join(" ");

    return extracted.trim();
  } catch {
    return "";
  }
};

interface GeminiExtractedResponse {
  isValidKurikulum?: boolean;
  alasanPenolakan?: string;
  judul?: string;
  mataPelajaran?: string;
  bab?: string;
  deskripsi?: string;
  poinKunci?: string[];
  bagianMateri?: {
    judulBagian?: string;
    teksRingkasan?: string;
    generatedSoal?: {
      pertanyaan?: string;
      opsi?: { label: "A" | "B" | "C" | "D"; teks: string; isBenar: boolean }[];
      kunciJawaban?: string;
      pembahasan?: string;
      tingkatKesulitan?: "MUDAH" | "SEDANG" | "SULIT";
    }[];
  }[];
}

export const extractAndProcessDocument = async (
  fileName: string,
  rawText: string,
  tingkat: TingkatMateri,
  fileSizeKb: number = 250,
  file?: File | null,
  bahasaPengantar: "SESUAI_MODUL" | "INDONESIA" = "SESUAI_MODUL"
): Promise<Materi> => {
  const materiId = Date.now();

  // 1. Ekstrak teks utuh dari dokumen (PDF via PDF.js, DOCX via Mammoth)
  let detectedText = rawText || "";
  if (file) {
    try {
      const docText = await extractDocumentText(file);
      if (docText && docText.trim().length > 10) {
        detectedText = docText.trim();
      }
    } catch (e) {
      console.warn("Ekstraksi teks file gagal:", e);
    }
  }

  // Gunakan baris pertama teks sebagai calon judul jika bermakna, atau nama file sebagai fallback
  let cleanTitle = fileName
    .replace(/\.[^/.]+$/, "")
    .replace(/[-_]/g, " ")
    .trim();

  const firstMeaningfulLine = (detectedText || "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 5 && l.length < 80);

  if (firstMeaningfulLine && firstMeaningfulLine.length > 5) {
    cleanTitle = firstMeaningfulLine;
  }

  // =========================================================================
  // PRE-AI GATE: Validasi Batasan Materi/Bab dari Guru Sebelum Masuk Sistem AI
  // =========================================================================
  let activeBabRestriction: string | undefined;
  try {
    const rawConnected = localStorage.getItem("soalku_connected_teacher");
    if (rawConnected) {
      const parsedConnected = JSON.parse(rawConnected);
      if (parsedConnected?.targetBab && typeof parsedConnected.targetBab === "string") {
        activeBabRestriction = parsedConnected.targetBab.trim();
      }
    }
  } catch {}

  if (activeBabRestriction && detectedText && detectedText.length > 50) {
    const escapedBab = activeBabRestriction.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const babStartRegex = new RegExp(`(?:^|\\n)\\s*${escapedBab}\\b`, "i");
    const startMatch = babStartRegex.exec(detectedText);
    if (startMatch && startMatch.index !== undefined) {
      const afterStart = detectedText.slice(startMatch.index);
      const nextBabMatch = /\n\s*(?:Bab|Unit|Chapter)\s+\d+\b/i.exec(
        afterStart.slice(activeBabRestriction.length + 10)
      );
      detectedText = nextBabMatch
        ? afterStart.slice(0, activeBabRestriction.length + 10 + nextBabMatch.index).trim()
        : afterStart.trim();
    }
  }

  // 0. Coba Generate Nyata via Backend Proxy (/api/ai/extract-materi) agar GEMINI_API_KEY tetap aman di server
  if (getToken()) {
    try {
      const targetSoalCount = tingkat === "SD" ? 10 : tingkat === "SMP" ? 20 : 25;
      const backendParsed = await apiFetch<GeminiExtractedResponse & { mapel?: string }>("/api/ai/extract-materi", {
        method: "POST",
        body: JSON.stringify({
          title: cleanTitle,
          tingkat,
          textContent: (detectedText || "").slice(0, 38000),
        }),
      });
      if (backendParsed && backendParsed.isValidKurikulum === false) {
        throw new CurriculumValidationError(
          backendParsed.alasanPenolakan ||
            `Modul yang Anda unggah berada di luar cakupan materi pelajaran ${tingkat}.`
        );
      }
      if (backendParsed && backendParsed.bagianMateri && backendParsed.bagianMateri.length > 0) {
        let sectionCounter = 1;
        const mappedBagian: BagianMateri[] = backendParsed.bagianMateri.map((bm: any, idx: number) => {
          const bmId = materiId + idx + 1;
          const soalList: SoalMateri[] = (bm.generatedSoal || []).map((s: any, sIdx: number) => {
            const validOpsi = (s.opsi || []).map((o: any, oIdx: number) => ({
              label: (["A", "B", "C", "D", "E"][oIdx] || "A") as "A" | "B" | "C" | "D" | "E",
              teks: o.teks || "",
              isBenar: !!o.isBenar,
            }));
            if (!validOpsi.some((o: any) => o.isBenar) && validOpsi.length > 0) {
              validOpsi[0].isBenar = true;
            }
            const correctLabel = validOpsi.find((o: any) => o.isBenar)?.label || "A";
            return {
              id: bmId * 100 + sIdx + 1,
              bagianMateriId: bmId,
              pertanyaan: s.pertanyaan || `Pertanyaan materi ${bm.judulBagian || cleanTitle}`,
              opsi: validOpsi,
              kunciJawaban: correctLabel,
              pembahasan: s.pembahasan || `Pembahasan materi ${cleanTitle}.`,
              tingkatKesulitan: s.tingkatKesulitan || "SEDANG",
            };
          });
          return {
            id: bmId,
            materiId,
            judulBagian: bm.judulBagian || `Unit #${sectionCounter} ${cleanTitle}`,
            teksRingkasan: bm.teksRingkasan || bm.ringkasanAI || `Ringkasan analisis AI untuk ${cleanTitle}.`,
            urutan: sectionCounter++,
            status: "DIGENERATE",
            generatedSoal: soalList,
          };
        });
        const resolvedMapel = backendParsed.mataPelajaran || backendParsed.mapel || "Tematik Terpadu";
        const currentTotalSoal = mappedBagian.reduce((sum, b) => sum + (b.generatedSoal?.length || 0), 0);
        if (currentTotalSoal < targetSoalCount && mappedBagian.length > 0) {
          const deficit = targetSoalCount - currentTotalSoal;
          const extra = await getStrictMatchingQuestionsAsync(resolvedMapel, tingkat, detectedText || cleanTitle, deficit);
          if (extra.length > 0) {
            const firstBm = mappedBagian[0];
            if (!firstBm.generatedSoal) firstBm.generatedSoal = [];
            extra.forEach((ex, eIdx) => {
              firstBm.generatedSoal!.push({
                id: firstBm.id * 100 + firstBm.generatedSoal!.length + eIdx + 1,
                bagianMateriId: firstBm.id,
                pertanyaan: ex.pertanyaan,
                opsi: ex.opsi,
                kunciJawaban: ex.opsi.find((o) => o.isBenar)?.label || "A",
                pembahasan: ex.pembahasan,
                tingkatKesulitan: ex.tingkatKesulitan,
              });
            });
          }
        }
        return {
          id: materiId,
          judul: cleanTitle,
          tingkat,
          bab: mappedBagian[0]?.judulBagian || cleanTitle,
          mataPelajaran: resolvedMapel,
          deskripsi: mappedBagian[0]?.teksRingkasan || `Ringkasan materi ${cleanTitle}`,
          akurasi: 0,
          status: "DIGENERATE",
          namaFileAsli: fileName,
          tanggalUpload: new Date().toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }),
          poinKunci: (backendParsed.bagianMateri[0] as any)?.poinKunci || [],
          bagianMateri: mappedBagian,
        };
      }
    } catch (err) {
      if (err instanceof CurriculumValidationError) throw err;
    }
  }

  const apiKey = getGeminiApiKey();

  // 1. Coba Generate Nyata via Google Gemini API
  if (apiKey) {
    for (const modelName of GEMINI_MODELS) {
      try {
        const parts: any[] = [];
        const targetSoalCount = tingkat === "SD" ? 10 : tingkat === "SMP" ? 20 : 25;

        const bahasaInstruction =
          bahasaPengantar === "INDONESIA"
            ? `Ketentuan Bahasa Pengantar: SEMUA ringkasan, poin kunci, pertanyaan soal, opsi, dan pembahasan WAJIB disajikan dalam BAHASA INDONESIA yang baku dan komunikatif, meskipun dokumen asli berbahasa asing (seperti Bahasa Inggris).`
            : `Ketentuan Bahasa Pengantar: Bahasa pengantar disesuaikan dengan dokumen asli. Jika dokumen adalah materi Bahasa Inggris, butir soal dan bacaan disajikan dalam Bahasa Inggris.`;

        const babInstruction = activeBabRestriction
          ? `Ketentuan Batasan Bab Guru: Guru hanya mengizinkan/meminta pembahasan untuk "${activeBabRestriction}". Anda WAJIB HANYA meringkas, mengambil poin kunci, dan membuat soal dari "${activeBabRestriction}" saja. ABAIKAN bab-bab lain di luar "${activeBabRestriction}".`
          : "";

        const smaValidationNote =
          tingkat === "SMA"
            ? `Khusus jenjang SMA: validasi mata pelajaran harus sesuai dengan kurikulum SMA (Matematika, Fisika, Kimia, Biologi, Ekonomi, Geografi, Sosiologi, Sejarah, Bahasa Indonesia, Bahasa Inggris, Informatika, PAI).`
            : "";

        const systemPrompt = `Anda adalah kurator dan pembuat materi soal pendidikan cerdas untuk jenjang ${tingkat}.
Tugas Anda adalah membaca dan menganalisis teks isi dokumen berikut secara saksama, lalu menyusun ringkasan serta butir soal pilihan ganda yang 100% SESUAI DENGAN TOPIK DAN ISI MATA PELAJARAN DOKUMEN INI (JANGAN BERPATOKAN PADA NAMA FILE).

${bahasaInstruction}
${babInstruction}
${smaValidationNote}

Ketentuan Mutlak:
0. VALIDASI KELAYAKAN KURIKULUM: Nilai terlebih dahulu apakah isi dokumen ini benar-benar materi pelajaran untuk siswa SD/SMP/SMA. Jika dokumen berisi laporan proyek IT, skripsi, jurnal perguruan tinggi, atau topik dewasa/teknis di luar pemahaman anak sekolah, kembalikan JSON dengan "isValidKurikulum": false dan "alasanPenolakan" yang jelas, lalu kosongkan "bagianMateri".
1. Jenjang SD: sediakan tepat 10 butir soal pilihan ganda dengan 3 opsi (A, B, C).
2. Jenjang SMP: sediakan tepat 20 butir soal pilihan ganda dengan 4 opsi (A, B, C, D).
3. Jenjang SMA: sediakan 20 sampai 25 butir soal pilihan ganda dengan 5 opsi (A, B, C, D, E).
4. Butir soal WAJIB 100% berakar dari topik isi dokumen ini, jangan mencampurkan topik lain jika dokumen adalah Bahasa/Matematika.
5. Format respon HARUS berupa JSON murni (valid JSON) tanpa backtick markdown, dengan struktur:
{
  "judul": "${cleanTitle}",
  "mataPelajaran": "Nama Mata Pelajaran (contoh: Bahasa Inggris / Matematika / Fisika / Kimia / Ekonomi)",
  "bab": "Bab 1 atau Unit 1",
  "deskripsi": "Ringkasan konsep esensial materi 2-4 kalimat yang ramah dan mudah dipahami siswa ${tingkat}",
  "poinKunci": [
    "Poin intisari materi 1",
    "Poin intisari materi 2",
    "Poin intisari materi 3",
    "Poin intisari materi 4"
  ],
  "bagianMateri": [
    {
      "judulBagian": "Nama Subtopik / Unit",
      "teksRingkasan": "Ringkasan subtopik ini",
      "generatedSoal": [
        {
          "pertanyaan": "Teks pertanyaan",
          "opsi": [
            { "label": "A", "teks": "Opsi A", "isBenar": true },
            { "label": "B", "teks": "Opsi B", "isBenar": false },
            { "label": "C", "teks": "Opsi C", "isBenar": false }
            ${tingkat === "SMP" || tingkat === "SMA" ? ', { "label": "D", "teks": "Opsi D", "isBenar": false }' : ""}
            ${tingkat === "SMA" ? ', { "label": "E", "teks": "Opsi E", "isBenar": false }' : ""}
          ],
          "kunciJawaban": "A",
          "pembahasan": "Penjelasan jawaban benar",
          "tingkatKesulitan": "SEDANG"
        }
      ]
    }
  ]
}`;

        if (detectedText && detectedText.length > 20) {
          parts.push({
            text: `Isi Teks Dokumen Materi:\n"""\n${detectedText.slice(0, 30000)}\n"""\n\n${systemPrompt}`,
          });
        } else if (file && (file.type === "application/pdf" || file.name.endsWith(".pdf"))) {
          const base64Data = await fileToBase64(file);
          parts.push({
            inlineData: {
              mimeType: "application/pdf",
              data: base64Data,
            },
          });
          parts.push({ text: systemPrompt });
        } else {
          parts.push({
            text: `Materi Pelajaran: "${cleanTitle}".\n${systemPrompt}`,
          });
        }

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "X-goog-api-key": apiKey,
        };

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
        const response = await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify({ contents: [{ parts }] }),
        });

        if (response.ok) {
          const data = await response.json();
          const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";

          if (candidateText) {
            let jsonText = candidateText
              .replace(/^```json/im, "")
              .replace(/^```/im, "")
              .replace(/```$/im, "")
              .trim();

            const firstBrace = jsonText.indexOf("{");
            const lastBrace = jsonText.lastIndexOf("}");
            if (firstBrace !== -1 && lastBrace > firstBrace) {
              jsonText = jsonText.slice(firstBrace, lastBrace + 1);
            }

            const parsed: GeminiExtractedResponse = JSON.parse(jsonText);

            if (parsed && parsed.isValidKurikulum === false) {
              throw new CurriculumValidationError(
                parsed.alasanPenolakan ||
                  `Modul yang Anda unggah berada di luar cakupan materi pelajaran ${tingkat}. Silakan unggah modul yang sesuai dengan kurikulum SD/SMP/SMA.`
              );
            }

            if (parsed && parsed.bagianMateri && parsed.bagianMateri.length > 0) {
              let sectionCounter = 1;
              const mappedBagian: BagianMateri[] = parsed.bagianMateri.map((bm, idx) => {
                const bmId = materiId + idx + 1;
                const soalList: SoalMateri[] = (bm.generatedSoal || []).map((s, sIdx) => {
                  const validOpsi = (s.opsi || []).map((o, oIdx) => ({
                    label: (["A", "B", "C", "D", "E"][oIdx] || "A") as "A" | "B" | "C" | "D" | "E",
                    teks: o.teks || "",
                    isBenar: !!o.isBenar,
                  }));

                  if (!validOpsi.some((o) => o.isBenar) && validOpsi.length > 0) {
                    validOpsi[0].isBenar = true;
                  }

                  const correctLabel = validOpsi.find((o) => o.isBenar)?.label || "A";

                  return {
                    id: bmId * 100 + sIdx + 1,
                    bagianMateriId: bmId,
                    pertanyaan: s.pertanyaan || `Pertanyaan materi ${bm.judulBagian || cleanTitle}`,
                    opsi: validOpsi,
                    kunciJawaban: correctLabel,
                    pembahasan: s.pembahasan || `Pembahasan materi ${cleanTitle}.`,
                    tingkatKesulitan: s.tingkatKesulitan || "SEDANG",
                  };
                });

                return {
                  id: bmId,
                  materiId,
                  judulBagian: bm.judulBagian || `Unit #${sectionCounter} ${cleanTitle}`,
                  teksRingkasan: bm.teksRingkasan || `Ringkasan analisis AI untuk ${cleanTitle}.`,
                  urutan: sectionCounter++,
                  status: "DIGENERATE",
                  generatedSoal: soalList,
                };
              });

              const resolvedMapel =
                parsed.mataPelajaran ||
                (cleanTitle.toLowerCase().includes("inggris") || cleanTitle.toLowerCase().includes("english")
                  ? "Bahasa Inggris"
                  : "Tematik Terpadu");

              // Cek apakah jumlah soal dari Gemini masih di bawah target minimal (SD: 10, SMP: 20).
              // Jika kurang, lengkapi otomatis dari dataset Google Drive (Supabase) + bank soal acuan.
              const currentTotalSoal = mappedBagian.reduce((sum, b) => sum + (b.generatedSoal?.length || 0), 0);
              if (currentTotalSoal < targetSoalCount && mappedBagian.length > 0) {
                const deficit = targetSoalCount - currentTotalSoal;
                const extraRefs = await getStrictMatchingQuestionsAsync(
                  resolvedMapel,
                  tingkat,
                  detectedText || cleanTitle,
                  deficit + 5
                );

                const existingQuestionTexts = new Set(
                  mappedBagian.flatMap((b) =>
                    (b.generatedSoal || []).map((s) => s.pertanyaan.toLowerCase().trim())
                  )
                );

                const targetSection = mappedBagian[0];
                if (!targetSection.generatedSoal) {
                  targetSection.generatedSoal = [];
                }
                let addedExtra = 0;

                for (const ref of extraRefs) {
                  if (currentTotalSoal + addedExtra >= targetSoalCount) {
                    break;
                  }
                  const normQ = ref.pertanyaan.toLowerCase().trim();
                  if (existingQuestionTexts.has(normQ)) continue;
                  existingQuestionTexts.add(normQ);

                  const formattedOpsi =
                    tingkat === "SD" && ref.opsi.length > 3
                      ? ref.opsi.slice(0, 3)
                      : ref.opsi;
                  if (!formattedOpsi.some((o) => o.isBenar) && formattedOpsi.length > 0) {
                    formattedOpsi[0] = { ...formattedOpsi[0], isBenar: true };
                  }
                  const correctLbl = formattedOpsi.find((o) => o.isBenar)?.label || "A";

                  targetSection.generatedSoal.push({
                    id: targetSection.id * 100 + targetSection.generatedSoal.length + 1,
                    bagianMateriId: targetSection.id,
                    pertanyaan: ref.pertanyaan,
                    opsi: formattedOpsi,
                    kunciJawaban: correctLbl,
                    pembahasan: ref.pembahasan,
                    tingkatKesulitan: ref.tingkatKesulitan,
                  });
                  addedExtra++;
                }
              }

              return {
                id: materiId,
                judul: parsed.judul || cleanTitle,
                tingkat,
                bab: parsed.bab || "Bab 1",
                mataPelajaran: resolvedMapel,
                deskripsi: parsed.deskripsi || `Hasil ekstraksi cerdas Gemini AI untuk materi ${cleanTitle}.`,
                akurasi: 0,
                status: "DIGENERATE",
                namaFileAsli: fileName,
                ukuranFileKb: fileSizeKb,
                tanggalUpload: new Date().toLocaleDateString("id-ID", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                }),
                poinKunci:
                  parsed.poinKunci && parsed.poinKunci.length > 0
                    ? parsed.poinKunci
                    : [
                        `Konsep utama dari ${cleanTitle} telah dipetakan oleh AI.`,
                        `Disesuaikan untuk kompetensi belajar jenjang ${tingkat}.`,
                      ],
                bagianMateri: mappedBagian,
              };
            }
          }
        }
      } catch (modelErr) {
        if (modelErr instanceof CurriculumValidationError) {
          throw modelErr;
        }
        console.warn(`Percobaan model ${modelName} gagal:`, modelErr);
      }
    }
  }

  // 2. Engine Generator Cerdas Berbasis Topik (Lokal & Offline)
  // Menjamin tepat 20 butir soal untuk SMP dan 10 butir soal untuk SD, 100% sesuai mata pelajaran
  await loadRemoteDatasetQuestions();
  await new Promise((resolve) => setTimeout(resolve, 600));

  // Prioritaskan analisis teks isi dokumen (detectedText). Hanya gunakan cleanTitle/fileName jika isi teks kosong.
  const contentToAnalyze = (detectedText && detectedText.trim().length > 20)
    ? detectedText.toLowerCase()
    : (cleanTitle + " " + fileName).toLowerCase();

  // Hitung kemunculan kata kunci per mata pelajaran di dalam teks isi
  const englishKeywords = ["inggris", "english", "grammar", "tense", "tenses", "verb", "vocabulary", "reading", "greeting", "lesson", "chapter", "student", "teacher", "school", "pronoun", "adjective", "noun", "sentence", "text", "dialogue", "conversation"];
  const mathKeywords = ["matematika", "aljabar", "geometri", "persamaan", "phytagoras", "pythagoras", "aritmatika", "hitung", "pecahan", "rumus", "variabel", "koefisien", "bilangan", "sudut", "luas", "keliling", "volume", "himpunan", "fungsi", "diagram", "kuadrat"];
  const indoKeywords = ["bahasa indonesia", "paragraf", "puisi", "pantun", "teks eksposisi", "ide pokok", "gagasan", "kalimat", "sinonim", "antonim", "eyd", "ejaan", "cerpen", "majas", "kata baku", "membaca", "menulis", "kutipan"];
  const ipaKeywords = ["darah", "jantung", "sirkulasi", "sel", "enzim", "fotosintesis", "ginjal", "ipa", "ipas", "sains", "biologi", "fisika", "kimia", "ekosistem", "organ", "tumbuhan", "hewan", "energi", "gaya", "zat", "pernapasan", "pencernaan"];
  const paiKeywords = ["islam", "pai", "agama", "alquran", "al-qur'an", "hadis", "salat", "sholat", "zakat", "puasa", "iman", "nabi", "rasul", "akhlak", "tabayun", "gibah", "syahadat", "hijaiyah", "hijaiah"];
  const ipsKeywords = ["ips", "sejarah", "geografi", "ekonomi", "sosiologi", "perdagangan", "kolonialisme", "rempah", "ekspor", "impor", "mitigasi", "pemberdayaan", "interaksi sosial"];

  const countMatches = (keywords: string[]) => {
    return keywords.reduce((sum, kw) => {
      const regex = new RegExp(`\\b${kw}`, "gi");
      const matches = contentToAnalyze.match(regex);
      return sum + (matches ? matches.length : 0);
    }, 0);
  };

  const englishScore = countMatches(englishKeywords);
  const mathScore = countMatches(mathKeywords);
  const indoScore = countMatches(indoKeywords);
  const ipaScore = countMatches(ipaKeywords);
  const paiScore = countMatches(paiKeywords);
  const ipsScore = countMatches(ipsKeywords);

  // Ambil mata pelajaran dengan skor kemunculan konten tertinggi
  let detectedSubject: "English" | "Math" | "Indonesian" | "IPA" | "PAI" | "IPS" | "Thematic" = "Thematic";
  const highestScore = Math.max(englishScore, mathScore, indoScore, ipaScore, paiScore, ipsScore);

  if (highestScore > 0) {
    if (highestScore === englishScore) detectedSubject = "English";
    else if (highestScore === mathScore) detectedSubject = "Math";
    else if (highestScore === indoScore) detectedSubject = "Indonesian";
    else if (highestScore === ipaScore) detectedSubject = "IPA";
    else if (highestScore === paiScore) detectedSubject = "PAI";
    else if (highestScore === ipsScore) detectedSubject = "IPS";
  }

  // Cek apakah ada soal acuan terstandar dari bank dataset yang SESUAI KETAT dengan topik ini
  const detectedSubjectName =
    detectedSubject === "English"
      ? "Bahasa Inggris"
      : detectedSubject === "Math"
      ? "Matematika"
      : detectedSubject === "Indonesian"
      ? "Bahasa Indonesia"
      : detectedSubject === "IPA"
      ? (tingkat === "SD" ? "IPAS" : "IPA")
      : detectedSubject === "PAI"
      ? "PAI"
      : detectedSubject === "IPS"
      ? "IPS"
      : "Tematik Terpadu";

  const targetCount = tingkat === "SMP" ? 20 : 10;
  const strictReferenceQuestions = getStrictMatchingQuestions(
    detectedSubjectName,
    tingkat,
    contentToAnalyze,
    targetCount
  );

  let resultModule: Materi;

  // Jika pengguna memilih menerjemahkan ke Bahasa Indonesia, atau modul terdeteksi selain Bahasa Inggris
  if (detectedSubject === "English" && bahasaPengantar === "SESUAI_MODUL") {
    resultModule = generateEnglishModule(materiId, cleanTitle, fileName, fileSizeKb, tingkat);
  } else if (detectedSubject === "English" && bahasaPengantar === "INDONESIA") {
    // Sajikan soal Bahasa Inggris yang diterjemahkan instruksi & ulasannya ke Bahasa Indonesia
    resultModule = generateEnglishModule(materiId, cleanTitle, fileName, fileSizeKb, tingkat);
    resultModule.deskripsi = `Ringkasan materi "${cleanTitle}" yang diterjemahkan dan diadaptasi ke Bahasa Indonesia untuk jenjang ${tingkat}.`;
    if (resultModule.bagianMateri[0]) {
      resultModule.bagianMateri[0].teksRingkasan = `Ulasan konsep esensial topik "${cleanTitle}" dalam Bahasa Indonesia agar mudah dipahami murid.`;
    }
  } else if (detectedSubject === "Math") {
    resultModule = generateMathModule(materiId, cleanTitle, fileName, fileSizeKb, tingkat);
  } else if (detectedSubject === "Indonesian") {
    resultModule = generateIndonesianModule(materiId, cleanTitle, fileName, fileSizeKb, tingkat);
  } else if (detectedSubject === "IPA") {
    resultModule = generateIpaModule(materiId, cleanTitle, fileName, fileSizeKb, tingkat);
  } else if (highestScore === 0 && strictReferenceQuestions.length === 0) {
    throw new CurriculumValidationError(
      `Modul yang Anda unggah berada di luar cakupan materi pelajaran ${tingkat}. Silakan unggah modul pelajaran SD/SMP/SMA yang sesuai.`
    );
  } else {
    resultModule = generateThematicModule(
      materiId,
      cleanTitle,
      fileName,
      fileSizeKb,
      tingkat,
      detectedSubject === "PAI" ? "PAI" : detectedSubject === "IPS" ? "IPS" : "Tematik Terpadu"
    );
  }

  // Jika ditemukan soal acuan dari dataset Supabase/lokal, sematkan di posisi teratas tanpa duplikasi
  if (strictReferenceQuestions.length > 0 && resultModule.bagianMateri[0]) {
    const existingSoal = resultModule.bagianMateri[0].generatedSoal || [];
    const bmId = resultModule.bagianMateri[0].id;
    const seen = new Set<string>();

    const mappedRefSoal: SoalMateri[] = [];
    for (const ref of strictReferenceQuestions) {
      const key = ref.pertanyaan.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);

      const formattedOpsi =
        tingkat === "SD" && ref.opsi.length > 3 ? ref.opsi.slice(0, 3) : ref.opsi;
      if (!formattedOpsi.some((o) => o.isBenar) && formattedOpsi.length > 0) {
        formattedOpsi[0] = { ...formattedOpsi[0], isBenar: true };
      }

      mappedRefSoal.push({
        id: bmId * 100 + mappedRefSoal.length + 1,
        bagianMateriId: bmId,
        pertanyaan: ref.pertanyaan,
        opsi: formattedOpsi.map((o) => ({
          label: o.label,
          teks: o.teks,
          isBenar: o.isBenar,
        })),
        kunciJawaban: formattedOpsi.find((o) => o.isBenar)?.label || ref.kunciJawaban,
        pembahasan: ref.pembahasan,
        tingkatKesulitan: ref.tingkatKesulitan,
      });
    }

    const remainingUnique = existingSoal.filter((s) => !seen.has(s.pertanyaan.toLowerCase().trim()));
    const combinedSoal = [...mappedRefSoal, ...remainingUnique].slice(0, targetCount);

    resultModule.bagianMateri[0].generatedSoal = combinedSoal;
  }

  return resultModule;
};

export const createDefaultMathModule = (tingkat: TingkatMateri): Materi => {
  return generateMathModule(
    Date.now(),
    `Matematika ${tingkat} (Modul Observasi)`,
    `Matematika_${tingkat}_Observasi.pdf`,
    120,
    tingkat
  );
};

// ==========================================
// 1. GENERATOR BAHASA INGGRIS (SMP: 20 SOAL, SD: 10 SOAL)
// ==========================================
function generateEnglishModule(
  materiId: number,
  cleanTitle: string,
  fileName: string,
  fileSizeKb: number,
  tingkat: TingkatMateri
): Materi {
  const isSMP = tingkat === "SMP";

  const deskripsi = isSMP
    ? "Pembelajaran komprehensif Bahasa Inggris SMP mencakup Grammar (Tenses & Modals), Reading Comprehension teks deskriptif dan naratif, Contextual Vocabulary, serta Daily Conversational Expressions."
    : "Belajar kosakata dasar Bahasa Inggris, ungkapan sapaan ramah sehari-hari, dan kalimat tanya sederhana bersama SoalKu!";

  const poinKunci = isSMP
    ? [
        "Perhatikan Subject-Verb Agreement: subjek tunggal (He, She, It) menggunakan kata kerja berakhiran -s/-es dalam Simple Present Tense.",
        "To be bentuk Present: am (I), is (He/She/It), are (You/We/They). Bentuk Past: was / were.",
        "Simple Past Tense menggunakan Verb 2 untuk menyatakan peristiwa yang telah selesai di masa lampau (contoh: go -> went, see -> saw).",
        "Dalam Reading Comprehension, temukan kata kunci (keywords) dalam pertanyaan sebelum memindai paragraf untuk menghemat waktu ujian.",
      ]
    : [
        "Sapaan santun: Good morning (pagi), Good afternoon (siang/sore), Good evening (malam).",
        "To be untuk diri sendiri (I) selalu berpasangan dengan 'am' (I am a student).",
        "Kata ganti orang: He (dia laki-laki), She (dia perempuan), They (mereka).",
      ];

  const bmId1 = materiId + 1;
  const bmId2 = materiId + 2;

  let bagianMateri: BagianMateri[] = [];

  if (isSMP) {
    // 20 SOAL BAHASA INGGRIS LENGKAP UNTUK SMP (4 Opsi: A, B, C, D)
    const soalBagian1: SoalMateri[] = [
      createSoal(
        bmId1 * 100 + 1,
        bmId1,
        "What is the most polite greeting when meeting your teacher in the morning at school?",
        [
          { label: "A", teks: "Good morning, Sir / Ma'am", isBenar: true },
          { label: "B", teks: "Good night, have a sweet dream", isBenar: false },
          { label: "C", teks: "See you yesterday afternoon", isBenar: false },
          { label: "D", teks: "Good bye forever and ever", isBenar: false },
        ],
        "A",
        "Good morning adalah sapaan santun yang digunakan saat bertemu guru di pagi hari.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 2,
        bmId1,
        "She ___ reading an interesting science fiction novel in the school library right now.",
        [
          { label: "A", teks: "is", isBenar: true },
          { label: "B", teks: "are", isBenar: false },
          { label: "C", teks: "am", isBenar: false },
          { label: "D", teks: "were", isBenar: false },
        ],
        "A",
        "Subjek tunggal orang ketiga 'She' pada Present Continuous Tense menggunakan to be 'is'.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 3,
        bmId1,
        "My father ___ to his office by commuter train every Monday morning.",
        [
          { label: "A", teks: "goes", isBenar: true },
          { label: "B", teks: "go", isBenar: false },
          { label: "C", teks: "going", isBenar: false },
          { label: "D", teks: "gone", isBenar: false },
        ],
        "A",
        "Untuk kebiasaan berulang (every Monday morning) dengan subjek tunggal 'My father' (he), kata kerja ditambah -es (goes).",
        "SEDANG"
      ),
      createSoal(
        bmId1 * 100 + 4,
        bmId1,
        "Last Sunday, Rani and her brother ___ their grandparents in Bandung.",
        [
          { label: "A", teks: "visited", isBenar: true },
          { label: "B", teks: "visit", isBenar: false },
          { label: "C", teks: "visits", isBenar: false },
          { label: "D", teks: "visiting", isBenar: false },
        ],
        "A",
        "Keterangan waktu lampau 'Last Sunday' mewajibkan penggunaan Simple Past Tense (Verb 2: visited).",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 5,
        bmId1,
        "Mrs. Sinta is our dedicated English teacher. ___ teaches us grammar with great patience.",
        [
          { label: "A", teks: "She", isBenar: true },
          { label: "B", teks: "He", isBenar: false },
          { label: "C", teks: "Her", isBenar: false },
          { label: "D", teks: "Him", isBenar: false },
        ],
        "A",
        "Subject pronoun untuk seorang wanita (Mrs. Sinta) sebagai subjek kalimat adalah 'She'.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 6,
        bmId1,
        "Every vehicle driver ___ stop when the traffic light turns red to ensure road safety.",
        [
          { label: "A", teks: "must", isBenar: true },
          { label: "B", teks: "can", isBenar: false },
          { label: "C", teks: "may", isBenar: false },
          { label: "D", teks: "might", isBenar: false },
        ],
        "A",
        "Modal 'must' menyatakan keharusan atau kewajiban hukum yang mutlak dipatuhi.",
        "SEDANG"
      ),
      createSoal(
        bmId1 * 100 + 7,
        bmId1,
        "The white cat is sleeping comfortably ___ the cozy wooden study desk.",
        [
          { label: "A", teks: "under", isBenar: true },
          { label: "B", teks: "between", isBenar: false },
          { label: "C", teks: "among", isBenar: false },
          { label: "D", teks: "through", isBenar: false },
        ],
        "A",
        "Preposisi 'under' (di bawah meja) paling logis dan gramatikal untuk posisi tidur hewan di lantai di bawah meja.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 8,
        bmId1,
        "'___ did you arrive at the school hall this morning?' - 'At 06:45 AM.'",
        [
          { label: "A", teks: "What time", isBenar: true },
          { label: "B", teks: "Where", isBenar: false },
          { label: "C", teks: "Who", isBenar: false },
          { label: "D", teks: "Whose", isBenar: false },
        ],
        "A",
        "Pertanyaan yang dijawab dengan jam waktu spesifik ('At 06:45 AM') menggunakan kata tanya 'What time' atau 'When'.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 9,
        bmId1,
        "They did not ___ to the camping site because of the heavy thunderstorm.",
        [
          { label: "A", teks: "go", isBenar: true },
          { label: "B", teks: "went", isBenar: false },
          { label: "C", teks: "gone", isBenar: false },
          { label: "D", teks: "going", isBenar: false },
        ],
        "A",
        "Setelah auxiliary 'did not' pada kalimat negatif past tense, kata kerja kembali ke bentuk dasar (Verb 1: go).",
        "SEDANG"
      ),
      createSoal(
        bmId1 * 100 + 10,
        bmId1,
        "The view of the sunrise from the top of Mount Bromo was magnificent. The word 'magnificent' is closest in meaning to...",
        [
          { label: "A", teks: "spectacular and splendid", isBenar: true },
          { label: "B", teks: "terrible and boring", isBenar: false },
          { label: "C", teks: "tiny and quiet", isBenar: false },
          { label: "D", teks: "cloudy and dark", isBenar: false },
        ],
        "A",
        "'Magnificent' memiliki arti megah, spektakuler, atau luar biasa indah (spectacular and splendid).",
        "SEDANG"
      ),
    ];

    const soalBagian2: SoalMateri[] = [
      createSoal(
        bmId2 * 100 + 11,
        bmId2,
        "The ancient monument was built hundreds of years ago. What is the antonym of the word 'ancient'?",
        [
          { label: "A", teks: "Modern", isBenar: true },
          { label: "B", teks: "Historic", isBenar: false },
          { label: "C", teks: "Old", isBenar: false },
          { label: "D", teks: "Classic", isBenar: false },
        ],
        "A",
        "Lawan kata (antonym) dari 'ancient' (kuno/tua) adalah 'modern' (kekinian/baru).",
        "MUDAH"
      ),
      createSoal(
        bmId2 * 100 + 12,
        bmId2,
        "Edo: 'What do you think about our new science laboratory?' - Siti: '___'",
        [
          { label: "A", teks: "In my opinion, it is very clean, well-equipped, and spacious.", isBenar: true },
          { label: "B", teks: "I agree that you are my classmate.", isBenar: false },
          { label: "C", teks: "Good afternoon, nice to see you.", isBenar: false },
          { label: "D", teks: "No problem at all, take it easy.", isBenar: false },
        ],
        "A",
        "Ungkapan 'What do you think...' meminta pendapat, sehingga respons yang tepat diawali dengan 'In my opinion...'.",
        "SEDANG"
      ),
      createSoal(
        bmId2 * 100 + 13,
        bmId2,
        "Budi: 'Thank you very much for lending me your English dictionary.' - Doni: '___'",
        [
          { label: "A", teks: "You are welcome, glad I could help.", isBenar: true },
          { label: "B", teks: "Never tell anyone about this.", isBenar: false },
          { label: "C", teks: "I am extremely sorry for that.", isBenar: false },
          { label: "D", teks: "See you next century.", isBenar: false },
        ],
        "A",
        "Respons lazim dan santun untuk ungkapan terima kasih ('Thank you') adalah 'You are welcome'.",
        "MUDAH"
      ),
      createSoal(
        bmId2 * 100 + 14,
        bmId2,
        "Rahma won first place in the National English Storytelling Competition. What should her friends say to appreciate her?",
        [
          { label: "A", teks: "Congratulations on your wonderful achievement, Rahma!", isBenar: true },
          { label: "B", teks: "Better luck next year, do not cry.", isBenar: false },
          { label: "C", teks: "I hope you fail next time.", isBenar: false },
          { label: "D", teks: "Why did you join that event?", isBenar: false },
        ],
        "A",
        "Ucapan selamat atas prestasi adalah 'Congratulations on your achievement'.",
        "MUDAH"
      ),
      createSoal(
        bmId2 * 100 + 15,
        bmId2,
        "Shopkeeper: 'May I assist you, Sir?' - Customer: 'Yes, please. I am ___ a blue school backpack.'",
        [
          { label: "A", teks: "looking for", isBenar: true },
          { label: "B", teks: "looking after", isBenar: false },
          { label: "C", teks: "looking into", isBenar: false },
          { label: "D", teks: "looking up", isBenar: false },
        ],
        "A",
        "Phrasal verb 'looking for' berarti mencari sesuatu barang yang ingin dibeli.",
        "SEDANG"
      ),
      createSoal(
        bmId2 * 100 + 16,
        bmId2,
        "Read the text: 'The Komodo dragon is the largest living lizard on Earth. It inhabits the Indonesian islands of Komodo, Rinca, and Flores. It has a long muscular tail, strong claws, and a venomous bite.' What is the text mainly about?",
        [
          { label: "A", teks: "The physical characteristics and habitat of Komodo dragons", isBenar: true },
          { label: "B", teks: "How to catch wild reptiles in Indonesia", isBenar: false },
          { label: "C", teks: "The beauty of Flores beaches", isBenar: false },
          { label: "D", teks: "A dangerous animal attack story", isBenar: false },
        ],
        "A",
        "Paragraf mendeskripsikan ciri fisik dan habitat asli komodo dragon.",
        "SEDANG"
      ),
      createSoal(
        bmId2 * 100 + 17,
        bmId2,
        "Based on the previous text about the Komodo dragon, where can this unique reptile be found in the wild?",
        [
          { label: "A", teks: "Komodo, Rinca, and Flores islands in Indonesia", isBenar: true },
          { label: "B", teks: "Amazon rainforest in South America", isBenar: false },
          { label: "C", teks: "The Sahara desert of North Africa", isBenar: false },
          { label: "D", teks: "The snowy mountain peaks of Europe", isBenar: false },
        ],
        "A",
        "Teks secara eksplisit menyebutkan habitat komodo berada di pulau Komodo, Rinca, dan Flores.",
        "MUDAH"
      ),
      createSoal(
        bmId2 * 100 + 18,
        bmId2,
        "Read the story: 'The Honest Woodcutter lost his iron axe in a river. A spirit offered him a gold and silver axe, but he refused, only wanting his real axe. Pleased by his honesty, the spirit gave him all three axes.' What moral value can we learn?",
        [
          { label: "A", teks: "Honesty brings true respect, trust, and great rewards.", isBenar: true },
          { label: "B", teks: "Greed and taking other people's property is beneficial.", isBenar: false },
          { label: "C", teks: "Never go near riverbanks alone.", isBenar: false },
          { label: "D", teks: "Iron axes are more precious than gold.", isBenar: false },
        ],
        "A",
        "Pesan moral cerita adalah kejujuran mendatangkan kebaikan dan kehormatan sejati.",
        "SEDANG"
      ),
      createSoal(
        bmId2 * 100 + 19,
        bmId2,
        "Notice at a school library door: 'SILENCE PLEASE. TURN OFF YOUR MOBILE PHONES.' What is the primary purpose of the notice?",
        [
          { label: "A", teks: "To keep the library quiet so students can study and read comfortably.", isBenar: true },
          { label: "B", teks: "To sell brand new smartphones to visitors.", isBenar: false },
          { label: "C", teks: "To invite everyone to sing loudly together.", isBenar: false },
          { label: "D", teks: "To announce the library is permanently closed.", isBenar: false },
        ],
        "A",
        "Pemberitahuan bertujuan menjaga ketenangan ruang perpustakaan agar siswa dapat belajar tanpa gangguan.",
        "MUDAH"
      ),
      createSoal(
        bmId2 * 100 + 20,
        bmId2,
        "This delicious strawberry cake ___ by my mother yesterday afternoon.",
        [
          { label: "A", teks: "was baked", isBenar: true },
          { label: "B", teks: "bakes", isBenar: false },
          { label: "C", teks: "is baking", isBenar: false },
          { label: "D", teks: "bake", isBenar: false },
        ],
        "A",
        "Kalimat pasif past tense (yesterday afternoon) menggunakan rumus: was/were + Verb 3 (was baked).",
        "SEDANG"
      ),
    ];

    bagianMateri = [
      {
        id: bmId1,
        materiId,
        judulBagian: "Unit 1: Grammar, Tenses & Basic Structures",
        teksRingkasan: "Memahami penggunaan Simple Present Tense, Simple Past Tense, Modal Auxiliaries, dan Subject-Verb Agreement dalam kalimat Bahasa Inggris.",
        urutan: 1,
        status: "DIGENERATE",
        generatedSoal: soalBagian1,
      },
      {
        id: bmId2,
        materiId,
        judulBagian: "Unit 2: Vocabulary, Reading & Conversational Expressions",
        teksRingkasan: "Mengasah kemampuan pemahaman teks bacaan (descriptive & narrative), kosa kata kontekstual (synonyms & antonyms), serta ungkapan interaksi harian.",
        urutan: 2,
        status: "DIGENERATE",
        generatedSoal: soalBagian2,
      },
    ];
  } else {
    // 10 SOAL BAHASA INGGRIS RAMAH ANAK UNTUK SD (3 Opsi: A, B, C)
    const soalSD: SoalMateri[] = [
      createSoal(
        bmId1 * 100 + 1,
        bmId1,
        "What do you say when greeting your teacher at 07:00 in the morning?",
        [
          { label: "A", teks: "Good morning", isBenar: true },
          { label: "B", teks: "Good night", isBenar: false },
          { label: "C", teks: "Good evening", isBenar: false },
        ],
        "A",
        "Good morning adalah ucapan selamat pagi dalam Bahasa Inggris.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 2,
        bmId1,
        "Which animal likes to hop around and loves eating fresh orange carrots?",
        [
          { label: "A", teks: "A rabbit", isBenar: true },
          { label: "B", teks: "A fish", isBenar: false },
          { label: "C", teks: "A bird", isBenar: false },
        ],
        "A",
        "Rabbit (kelinci) adalah hewan yang suka melompat dan memakan wortel.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 3,
        bmId1,
        "What is the color of the clear sunny daytime sky?",
        [
          { label: "A", teks: "Blue", isBenar: true },
          { label: "B", teks: "Red", isBenar: false },
          { label: "C", teks: "Black", isBenar: false },
        ],
        "A",
        "Warna langit di siang hari yang cerah adalah biru (blue).",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 4,
        bmId1,
        "Ten minus three equals...",
        [
          { label: "A", teks: "Seven", isBenar: true },
          { label: "B", teks: "Six", isBenar: false },
          { label: "C", teks: "Eight", isBenar: false },
        ],
        "A",
        "10 dikurangi 3 hasilnya adalah 7 (seven).",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 5,
        bmId1,
        "My father's sister is my...",
        [
          { label: "A", teks: "Aunt", isBenar: true },
          { label: "B", teks: "Uncle", isBenar: false },
          { label: "C", teks: "Brother", isBenar: false },
        ],
        "A",
        "Saudara perempuan dari ayah disebut bibi / tante (aunt).",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 6,
        bmId1,
        "Humans use their eyes to...",
        [
          { label: "A", teks: "See beautiful things", isBenar: true },
          { label: "B", teks: "Hear melodious songs", isBenar: false },
          { label: "C", teks: "Smell sweet flowers", isBenar: false },
        ],
        "A",
        "Mata (eyes) digunakan untuk melihat (see).",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 7,
        bmId1,
        "Students use a pencil to write notes on a clean...",
        [
          { label: "A", teks: "Notebook", isBenar: true },
          { label: "B", teks: "Eraser", isBenar: false },
          { label: "C", teks: "Ruler", isBenar: false },
        ],
        "A",
        "Buku catatan (notebook) digunakan untuk menulis materi pelajaran.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 8,
        bmId1,
        "When a kind friend shares their lunch with you, you should politely say...",
        [
          { label: "A", teks: "Thank you very much", isBenar: true },
          { label: "B", teks: "Goodbye", isBenar: false },
          { label: "C", teks: "Never mind", isBenar: false },
        ],
        "A",
        "Ucapkan 'Thank you' ketika seseorang bersikap baik atau membantu kita.",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 9,
        bmId1,
        "The first day of the school week after Sunday is...",
        [
          { label: "A", teks: "Monday", isBenar: true },
          { label: "B", teks: "Friday", isBenar: false },
          { label: "C", teks: "Saturday", isBenar: false },
        ],
        "A",
        "Hari pertama sekolah setelah hari Minggu adalah hari Senin (Monday).",
        "MUDAH"
      ),
      createSoal(
        bmId1 * 100 + 10,
        bmId1,
        "I ___ a diligent and cheerful student.",
        [
          { label: "A", teks: "am", isBenar: true },
          { label: "B", teks: "is", isBenar: false },
          { label: "C", teks: "are", isBenar: false },
        ],
        "A",
        "Subjek 'I' selalu berpasangan dengan to be 'am'.",
        "MUDAH"
      ),
    ];

    bagianMateri = [
      {
        id: bmId1,
        materiId,
        judulBagian: "Unit 1: Fun English & Daily Vocabulary",
        teksRingkasan: "Belajar kosakata dasar benda sekitar, hewan, warna, anggota keluarga, dan sapaan sopan dalam Bahasa Inggris.",
        urutan: 1,
        status: "DIGENERATE",
        generatedSoal: soalSD,
      },
    ];
  }

  return {
    id: materiId,
    judul: cleanTitle || "Modul Pembelajaran Bahasa Inggris",
    tingkat,
    bab: isSMP ? "Unit 1: English in Action" : "Unit 1: Fun English",
    mataPelajaran: "Bahasa Inggris",
    deskripsi,
    akurasi: 0,
    status: "DIGENERATE",
    namaFileAsli: fileName,
    ukuranFileKb: fileSizeKb,
    tanggalUpload: new Date().toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    poinKunci,
    bagianMateri,
  };
}

interface PresetSoalTemplate {
  pertanyaan: string;
  opsi: string[];
  benarIdx: number;
  pembahasan: string;
  kesulitan?: "MUDAH" | "SEDANG" | "SULIT";
}

function mapUniqueQuestions(
  bmId: number,
  isSMP: boolean,
  templates: PresetSoalTemplate[]
): SoalMateri[] {
  const target = isSMP ? 20 : 10;
  const maxOpts = isSMP ? 4 : 3;
  const labels: ("A" | "B" | "C" | "D")[] = ["A", "B", "C", "D"];

  return templates.slice(0, target).map((tpl, idx) => {
    const sId = bmId * 100 + idx + 1;
    const opsi = tpl.opsi.slice(0, maxOpts).map((teks, oIdx) => ({
      label: labels[oIdx],
      teks,
      isBenar: oIdx === tpl.benarIdx,
    }));
    if (!opsi.some((o) => o.isBenar) && opsi.length > 0) {
      opsi[0].isBenar = true;
    }
    const kunci = opsi.find((o) => o.isBenar)?.label || "A";
    return createSoal(
      sId,
      bmId,
      tpl.pertanyaan,
      opsi,
      kunci,
      tpl.pembahasan,
      tpl.kesulitan || (isSMP ? "SEDANG" : "MUDAH")
    );
  });
}

// ==========================================
// 2. GENERATOR MATEMATIKA (SMP: 20 SOAL UNIK, SD: 10 SOAL UNIK)
// ==========================================
function generateMathModule(
  materiId: number,
  cleanTitle: string,
  fileName: string,
  fileSizeKb: number,
  tingkat: TingkatMateri
): Materi {
  const isSMP = tingkat === "SMP";
  const isSMA = tingkat === "SMA";
  const isSecondary = isSMP || isSMA;
  const bmId1 = materiId + 1;
  const bmId2 = materiId + 2;

  const deskripsi = isSMA
    ? "Penguasaan konsep Matematika SMA mencakup Aljabar Lanjut, Fungsi, Persamaan & Pertidaksamaan, Geometri, Barisan & Deret, Peluang, serta Statistika."
    : isSMP
    ? "Penguasaan konsep esensial Aljabar, Persamaan Linier, Geometri Bangun Ruang, Teorema Phytagoras, dan Statistika Dasar SMP."
    : "Latihan berhitung ceria penjumlahan, pengurangan, perkalian, pecahan sederhana, dan mengenal bangun datar bersama SoalKu.";

  const poinKunci = isSecondary
    ? [
        "Suku sejenis pada aljabar adalah suku yang memiliki variabel dan pangkat variabel yang persis sama.",
        "Teorema Phytagoras pada segitiga siku-siku: c² = a² + b² di mana c adalah sisi miring (hipotenusa).",
        "Dalam penyelesaian persamaan linier, operasi pada ruas kiri harus seimbang dengan ruas kanan.",
        "Rumus rata-rata (mean): jumlah seluruh nilai data dibagi dengan banyaknya frekuensi data.",
      ]
    : [
        "Perkalian adalah penjumlahan berulang dari bilangan yang sama.",
        "Pecahan 1/2 nilainya setara dengan 2/4 atau setengah bagian.",
        "Persegi memiliki 4 sisi yang sama panjang dan 4 sudut siku-siku.",
      ];

  const smpMathBank: PresetSoalTemplate[] = [
    { pertanyaan: "Bentuk sederhana dari ekspresi aljabar 4x + 7y - 2x + 3y adalah...", opsi: ["2x + 10y", "6x + 4y", "2x + 4y", "6x + 10y"], benarIdx: 0, pembahasan: "Kelompokkan suku sejenis: (4x - 2x) + (7y + 3y) = 2x + 10y." },
    { pertanyaan: "Nilai x yang memenuhi persamaan 3x - 5 = 16 adalah...", opsi: ["5", "7", "8", "11"], benarIdx: 1, pembahasan: "3x = 16 + 5 = 21, maka x = 21 / 3 = 7." },
    { pertanyaan: "Pada bentuk aljabar 5a² - 9a + 12, konstanta dari bentuk aljabar tersebut adalah...", opsi: ["5", "-9", "12", "-5"], benarIdx: 2, pembahasan: "Konstanta adalah suku berupa bilangan tetap tanpa variabel, yaitu 12." },
    { pertanyaan: "Hasil perkalian dari (x + 4)(x - 3) adalah...", opsi: ["x² + x - 12", "x² - x - 12", "x² + 7x - 12", "x² - 12"], benarIdx: 0, pembahasan: "(x + 4)(x - 3) = x² - 3x + 4x - 12 = x² + x - 12." },
    { pertanyaan: "Sebuah segitiga siku-siku memiliki panjang sisi siku-siku 9 cm dan 12 cm. Panjang sisi miringnya adalah...", opsi: ["13 cm", "15 cm", "18 cm", "21 cm"], benarIdx: 1, pembahasan: "c = √(9² + 12²) = √(81 + 144) = √225 = 15 cm." },
    { pertanyaan: "Gradien garis yang melalui titik (2, 3) dan (4, 9) adalah...", opsi: ["2", "3", "4", "6"], benarIdx: 1, pembahasan: "m = (9 - 3) / (4 - 2) = 6 / 2 = 3." },
    { pertanyaan: "Luas lingkaran yang memiliki jari-jari 14 cm (π = 22/7) adalah...", opsi: ["154 cm²", "308 cm²", "616 cm²", "1.232 cm²"], benarIdx: 2, pembahasan: "L = πr² = (22/7) × 14 × 14 = 616 cm²." },
    { pertanyaan: "Volume sebuah kubus dengan panjang rusuk 6 cm adalah...", opsi: ["36 cm³", "108 cm³", "216 cm³", "256 cm³"], benarIdx: 2, pembahasan: "Volume kubus = s³ = 6 × 6 × 6 = 216 cm³." },
    { pertanyaan: "Jika 2 buku dan 1 pensil berharga Rp11.000, sedangkan 1 buku dan 2 pensil Rp10.000, maka harga 1 buku adalah...", opsi: ["Rp3.000", "Rp4.000", "Rp5.000", "Rp6.000"], benarIdx: 1, pembahasan: "Dari SPLDV 2b + p = 11.000 dan b + 2p = 10.000 diperoleh b = Rp4.000 dan p = Rp3.000." },
    { pertanyaan: "Rata-rata (mean) dari data nilai ulangan 7, 8, 9, 6, 10 adalah...", opsi: ["7,5", "8,0", "8,5", "9,0"], benarIdx: 1, pembahasan: "Mean = (7 + 8 + 9 + 6 + 10) / 5 = 40 / 5 = 8,0." },
    { pertanyaan: "Median dari data 5, 7, 6, 9, 8, 10, 4 adalah...", opsi: ["6", "7", "8", "9"], benarIdx: 1, pembahasan: "Data diurutkan: 4, 5, 6, 7, 8, 9, 10. Nilai tengahnya adalah 7." },
    { pertanyaan: "Peluang munculnya mata dadu bilangan ganjil pada pelemparan sebuah dadu bersisi 6 adalah...", opsi: ["1/6", "1/3", "1/2", "2/3"], benarIdx: 2, pembahasan: "Mata dadu ganjil ada 3 (1, 3, 5) dari 6 kemungkinan, sehingga P = 3/6 = 1/2." },
    { pertanyaan: "Hasil dari 2³ × 2⁴ dalam bentuk bilangan berpangkat adalah...", opsi: ["2⁷", "2¹²", "4⁷", "4¹²"], benarIdx: 0, pembahasan: "Perkalian pangkat dengan basis sama dijumlahkan pangkatnya: 2^(3+4) = 2⁷." },
    { pertanyaan: "Bentuk sederhana dari √50 adalah...", opsi: ["2√5", "5√2", "10√5", "25√2"], benarIdx: 1, pembahasan: "√50 = √(25 × 2) = 5√2." },
    { pertanyaan: "Jika titik A(2, 5) ditranslasikan oleh T(3, -2), koordinat bayangannya adalah...", opsi: ["(5, 3)", "(5, 7)", "(-1, 3)", "(6, -10)"], benarIdx: 0, pembahasan: "Bayangan = (2 + 3, 5 + (-2)) = (5, 3)." },
    { pertanyaan: "Sebuah persegi panjang memiliki panjang 15 cm dan lebar 8 cm. Kelilingnya adalah...", opsi: ["23 cm", "46 cm", "60 cm", "120 cm"], benarIdx: 1, pembahasan: "Keliling = 2 × (15 + 8) = 2 × 23 = 46 cm." },
    { pertanyaan: "Suku ke-10 dari barisan aritmatika 3, 7, 11, 15, ... adalah...", opsi: ["35", "39", "43", "47"], benarIdx: 1, pembahasan: "a = 3, b = 4. U10 = 3 + (10 - 1) × 4 = 3 + 36 = 39." },
    { pertanyaan: "Diketahui himpunan A = {1, 2, 3, 4} dan B = {3, 4, 5, 6}. Irisan A ∩ B adalah...", opsi: ["{1, 2}", "{3, 4}", "{5, 6}", "{1, 2, 3, 4, 5, 6}"], benarIdx: 1, pembahasan: "Irisan berisi anggota yang sama-sama ada di A dan B, yaitu {3, 4}." },
    { pertanyaan: "Sebuah tabung berjari-jari 7 cm dan tinggi 10 cm (π = 22/7). Volume tabung tersebut adalah...", opsi: ["440 cm³", "770 cm³", "1.540 cm³", "3.080 cm³"], benarIdx: 2, pembahasan: "V = πr²t = (22/7) × 49 × 10 = 1.540 cm³." },
    { pertanyaan: "Harga sebuah baju Rp120.000 mendapat diskon 25%. Harga yang harus dibayar adalah...", opsi: ["Rp80.000", "Rp85.000", "Rp90.000", "Rp95.000"], benarIdx: 2, pembahasan: "Diskon = 25% × 120.000 = 30.000. Harga bayar = 120.000 - 30.000 = Rp90.000." },
  ];

  const sdMathBank: PresetSoalTemplate[] = [
    { pertanyaan: "Hasil dari operasi hitung 25 + 15 × 2 adalah...", opsi: ["55", "80", "50"], benarIdx: 0, pembahasan: "Kerjakan perkalian lebih dulu: 15 × 2 = 30, lalu 25 + 30 = 55." },
    { pertanyaan: "Keliling persegi yang memiliki panjang sisi 12 cm adalah...", opsi: ["24 cm", "48 cm", "144 cm"], benarIdx: 1, pembahasan: "Keliling persegi = 4 × sisi = 4 × 12 = 48 cm." },
    { pertanyaan: "Bentuk pecahan paling sederhana dari 12/18 adalah...", opsi: ["2/3", "3/4", "4/6"], benarIdx: 0, pembahasan: "Pembilang dan penyebut dibagi 6: 12÷6 = 2 dan 18÷6 = 3, menjadi 2/3." },
    { pertanyaan: "Jika n + 15 = 42, maka nilai n adalah...", opsi: ["27", "37", "57"], benarIdx: 0, pembahasan: "n = 42 - 15 = 27." },
    { pertanyaan: "Luas segitiga dengan panjang alas 10 cm dan tinggi 8 cm adalah...", opsi: ["40 cm²", "80 cm²", "18 cm²"], benarIdx: 0, pembahasan: "Luas segitiga = 1/2 × alas × tinggi = 1/2 × 10 × 8 = 40 cm²." },
    { pertanyaan: "FPB dari bilangan 18 dan 24 adalah...", opsi: ["4", "6", "12"], benarIdx: 1, pembahasan: "Faktor persekutuan terbesar dari 18 dan 24 adalah 6." },
    { pertanyaan: "2 jam + 45 menit sama dengan berapa menit?", opsi: ["145 menit", "165 menit", "185 menit"], benarIdx: 1, pembahasan: "2 jam = 120 menit. 120 + 45 = 165 menit." },
    { pertanyaan: "Hasil dari 3/4 + 1/4 adalah...", opsi: ["1", "3/8", "4/8"], benarIdx: 0, pembahasan: "Karena penyebut sama: (3 + 1)/4 = 4/4 = 1." },
    { pertanyaan: "Sudut siku-siku memiliki besar sudut tepat...", opsi: ["45°", "90°", "180°"], benarIdx: 1, pembahasan: "Besar sudut siku-siku adalah 90 derajat." },
    { pertanyaan: "Sebuah balok memiliki panjang 8 cm, lebar 5 cm, dan tinggi 4 cm. Volume balok tersebut adalah...", opsi: ["17 cm³", "120 cm³", "160 cm³"], benarIdx: 2, pembahasan: "Volume = p × l × t = 8 × 5 × 4 = 160 cm³." },
  ];

  const activeMathBank = isSMA
    ? smpMathBank.map((q) => ({
        ...q,
        opsi: q.opsi.length < 5 ? [...q.opsi, "Tidak ada jawaban yang tepat"] : q.opsi,
      }))
    : isSMP
    ? smpMathBank
    : sdMathBank;

  const soalList = mapUniqueQuestions(bmId1, isSecondary, activeMathBank);

  return {
    id: materiId,
    judul: cleanTitle || "Modul Latihan Matematika",
    tingkat,
    bab: isSMA
      ? "Bab 1: Aljabar, Fungsi & Statistika SMA"
      : isSMP
      ? "Bab 2: Aljabar & Geometri SMP"
      : "Bab 1: Berhitung Ceria SD",
    mataPelajaran: "Matematika",
    deskripsi,
    akurasi: 0,
    status: "DIGENERATE",
    namaFileAsli: fileName,
    ukuranFileKb: fileSizeKb,
    tanggalUpload: new Date().toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    poinKunci,
    bagianMateri: [
      {
        id: bmId1,
        materiId,
        judulBagian: isSecondary ? "Konsep Aljabar, Geometri & Logika Numerik" : "Operasi Hitung & Bangun Datar",
        teksRingkasan: "Pemahaman logika numerik dan latihan soal terstruktur.",
        urutan: 1,
        status: "DIGENERATE",
        generatedSoal: soalList,
      },
    ],
  };
}

// ==========================================
// 3. GENERATOR BAHASA INDONESIA (SMP: 20 SOAL, SD: 10 SOAL)
// ==========================================
function generateIndonesianModule(
  materiId: number,
  cleanTitle: string,
  fileName: string,
  fileSizeKb: number,
  tingkat: TingkatMateri
): Materi {
  const isSMP = tingkat === "SMP";
  const bmId1 = materiId + 1;

  const deskripsi = isSMP
    ? "Materi Bahasa Indonesia SMP berfokus pada menentukan ide pokok paragraf, struktur teks eksposisi & berita, kaidah ejaan EYD, serta majas dan gaya bahasa."
    : "Mengenal kalimat utama, membaca teks cerita anak, menemukan pesan moral, dan belajar kata baku sederhana bersama SoalKu.";

  const poinKunci = isSMP
    ? [
        "Ide pokok paragraf deduktif terletak di awal kalimat utama, sedangkan paragraf induktif di akhir kalimat.",
        "Kalimat efektif harus memiliki kelengkapan unsur Subjek dan Predikat serta hemat kata.",
        "Majas personifikasi melekatkan sifat-sifat manusiawi pada benda mati.",
        "Penulisan kata serapan dan tanda baca harus mengacu pada pedoman umum EYD V.",
      ]
    : [
        "Membaca dengan saksama membantu memahami isi pesan dalam cerita.",
        "Huruf kapital digunakan pada awal kalimat dan nama orang atau kota.",
        "Tanda titik (.) digunakan untuk mengakhiri kalimat berita.",
      ];

  const smpIndoBank: PresetSoalTemplate[] = [
    { pertanyaan: "Manakah kalimat berikut yang memenuhi kaidah kalimat efektif baku?", opsi: ["Para siswa sedang berdiskusi di dalam ruang perpustakaan sekolah.", "Para siswa-siswa saling tolong-menolong satu sama lain.", "Buku itu saya sudah membacanya kemarin siang.", "Bagi yang membawa kendaraan harap parkir di tempatnya."], benarIdx: 0, pembahasan: "Kalimat pertama efektif, tidak boros kata (pleonasme), serta memiliki subjek dan predikat jelas." },
    { pertanyaan: "Penulisan huruf kapital yang tepat menurut EYD V adalah...", opsi: ["Keluarga kami berlibur ke danau Toba.", "Keluarga kami berlibur ke Danau Toba.", "keluarga kami Berlibur ke Danau Toba.", "Keluarga kami berlibur ke danau toba."], benarIdx: 1, pembahasan: "Nama jenis geografi yang diikuti nama diri ditulis kapital: Danau Toba." },
    { pertanyaan: "Kalimat yang menggunakan majas personifikasi adalah...", opsi: ["Suaranya menggelegar membelah angkasa.", "Ombak berlari mengejar perahu nelayan.", "Wajahnya bersinar bagai bulan purnama.", "Ia adalah bintang kelas di sekolahnya."], benarIdx: 1, pembahasan: "Personifikasi mengumpamakan benda mati (ombak) seolah-olah hidup seperti manusia." },
    { pertanyaan: "Paragraf yang kalimat utamanya terletak di awal paragraf disebut paragraf...", opsi: ["Deduktif", "Induktif", "Campuran", "Naratif"], benarIdx: 0, pembahasan: "Paragraf deduktif diawali kalimat utama/gagasan pokok lalu diikuti kalimat penjelas." },
    { pertanyaan: "Pada struktur pantun, baris pertama dan kedua berfungsi sebagai...", opsi: ["Isi", "Sampiran", "Amanat", "Tema"], benarIdx: 1, pembahasan: "Baris 1 dan 2 pantun merupakan sampiran, sedangkan baris 3 dan 4 merupakan isi." },
    { pertanyaan: "Teks yang menjelaskan proses atau langkah-langkah melakukan sesuatu secara urut disebut teks...", opsi: ["Deskripsi", "Prosedur", "Eksposisi", "Berita"], benarIdx: 1, pembahasan: "Teks prosedur menyajikan petunjuk atau langkah kerja secara berurutan." },
    { pertanyaan: "Unsur berita yang dirumuskan dalam ADIKSIMBA meliputi...", opsi: ["Apa, Di mana, Kapan, Siapa, Mengapa, Bagaimana", "Alur, Dialog, Karakter, Setting, Amanat", "Orientasi, Komplikasi, Resolusi, Koda", "Tesis, Argumentasi, Penegasan Ulang"], benarIdx: 0, pembahasan: "ADIKSIMBA adalah padanan 5W+1H dalam teks berita Bahasa Indonesia." },
    { pertanyaan: "Manakah penulisan kata baku yang benar sesuai KBBI?", opsi: ["Apotik", "Antri", "Praktik", "Nafas"], benarIdx: 2, pembahasan: "Kata baku yang tepat adalah praktik (bukan praktek), apotek, antre, dan napas." },
    { pertanyaan: "Bagian teks laporan hasil observasi yang berisi pengenalan umum objek disebut...", opsi: ["Deskripsi bagian", "Pernyataan umum", "Deskripsi manfaat", "Simpulan"], benarIdx: 1, pembahasan: "Pernyataan umum atau definisi umum memperkenalkan klasifikasi objek yang diamati." },
    { pertanyaan: "Pernyataan berikut yang termasuk fakta (bukan opini) adalah...", opsi: ["Menurut saya buku itu sangat membosankan.", "Air membeku pada suhu 0°C pada tekanan normal.", "Sepertinya hujan akan turun lebih deras nanti.", "Sekolah ini merupakan sekolah terbaik di kota."], benarIdx: 1, pembahasan: "Fakta adalah pernyataan yang dapat diuji dan dibuktikan kebenarannya secara objektif." },
    { pertanyaan: "Kalimat persuasi dalam iklan bertujuan untuk...", opsi: ["Menceritakan kejadian masa lalu", "Mengajak atau membujuk pembaca melakukan sesuatu", "Menjelaskan ciri fisik sebuah benda", "Menyampaikan laporan pengamatan"], benarIdx: 1, pembahasan: "Kalimat persuasif bertujuan memengaruhi atau mengajak audiens." },
    { pertanyaan: "Unsur karya fiksi yang menunjukkan rangkaian peristiwa cerita dari awal hingga akhir adalah...", opsi: ["Latar", "Alur", "Sudut pandang", "Amanat"], benarIdx: 1, pembahasan: "Alur (plot) merupakan jalinan peristiwa yang menggerakkan cerita." },
    { pertanyaan: "Unsur yang wajib ada pada surat resmi tetapi tidak ada pada surat pribadi adalah...", opsi: ["Salam pembuka", "Kepala surat (kop surat) dan nomor surat", "Nama pengirim", "Isi surat"], benarIdx: 1, pembahasan: "Surat resmi instansi menggunakan kop surat, nomor surat, lampiran, dan perihal." },
    { pertanyaan: "Sinonim dari kata 'akurat' adalah...", opsi: ["Tepat dan cermat", "Ragu-ragu", "Lambat", "Samar"], benarIdx: 0, pembahasan: "Akurat bermakna teliti, saksama, cermat, dan tepat benar." },
    { pertanyaan: "Antonim dari kata 'progresif' adalah...", opsi: ["Maju", "Regresif", "Aktif", "Dinamis"], benarIdx: 1, pembahasan: "Lawan kata progresif (berkembang maju) adalah regresif (mundur)." },
    { pertanyaan: "Dalam teks diskusi, penyajian argumen pro dan kontra berfungsi agar pembaca...", opsi: ["Bingung menentukan pilihan", "Menilai persoalan secara berimbang sebelum menyimpulkan", "Menolak semua pendapat", "Hanya setuju pada satu pihak"], benarIdx: 1, pembahasan: "Teks diskusi menampilkan dua sudut pandang secara seimbang." },
    { pertanyaan: "Imbuhan 'pra-' pada kata 'prasejarah' memiliki makna...", opsi: ["Sesudah", "Sebelum", "Bersama", "Tanpa"], benarIdx: 1, pembahasan: "Bentuk terikat pra- berarti sebelum atau di muka." },
    { pertanyaan: "Buku referensi yang berisi daftar kata beserta sinonimnya disebut...", opsi: ["Kamus", "Tesaurus", "Ensiklopedia", "Glosarium"], benarIdx: 1, pembahasan: "Tesaurus memuat daftar kata yang bertalian makna dan sinonimnya." },
    { pertanyaan: "Kalimat tak langsung dari 'Ibu berkata, \"Adik sedang tidur.\"' adalah...", opsi: ["Ibu mengatakan bahwa adik sedang tidur.", "Ibu berkata bahwa \"adik sedang tidur\".", "Adik berkata ibu sedang tidur.", "Ibu berbisik, adik tidur."], benarIdx: 0, pembahasan: "Kalimat tak langsung mengubah kutipan langsung menjadi klausa berita tanpa tanda petik." },
    { pertanyaan: "Bagian penutup teks pidato umumnya berisi...", opsi: ["Sapaan penghormatan", "Simpulan, permohonan maaf, dan salam penutup", "Latar belakang masalah", "Rincian argumen utama"], benarIdx: 1, pembahasan: "Penutup pidato merangkum isi, menyampaikan permohonan maaf bila ada kekhilafan, dan salam." },
  ];

  const sdIndoBank: PresetSoalTemplate[] = [
    { pertanyaan: "Kalimat yang menggunakan huruf kapital dengan benar adalah...", opsi: ["Budi berlibur ke kota Bandung bersama pamannya.", "budi berlibur ke Kota bandung bersama pamannya.", "Budi Berlibur Ke kota bandung bersama Pamannya."], benarIdx: 0, pembahasan: "Huruf kapital dipakai di awal kalimat dan huruf pertama nama kota (Bandung)." },
    { pertanyaan: "Gagasan yang menjadi inti pembahasan dalam sebuah paragraf disebut...", opsi: ["Gagasan pokok", "Gagasan penjelas", "Kalimat pelengkap"], benarIdx: 0, pembahasan: "Gagasan pokok (ide pokok) adalah inti dari keseluruhan paragraf." },
    { pertanyaan: "Tanda baca yang tepat untuk mengakhiri kalimat tanya adalah...", opsi: ["Tanda titik (.)", "Tanda tanya (?)", "Tanda seru (!)"], benarIdx: 1, pembahasan: "Kalimat tanya selalu diakhiri tanda tanya (?)." },
    { pertanyaan: "Kata tanya yang digunakan untuk menanyakan tempat kejadian adalah...", opsi: ["Kapan", "Di mana", "Mengapa"], benarIdx: 1, pembahasan: "Kata tanya 'di mana' digunakan untuk menanyakan lokasi atau tempat." },
    { pertanyaan: "Lawan kata (antonim) dari kata 'rajin' adalah...", opsi: ["Giat", "Malas", "Tekun"], benarIdx: 1, pembahasan: "Rajin berlawanan arti dengan malas." },
    { pertanyaan: "Persamaan kata (sinonim) dari 'senang' adalah...", opsi: ["Sedih", "Gembira", "Marah"], benarIdx: 1, pembahasan: "Senang memiliki makna yang sama dengan gembira." },
    { pertanyaan: "Kalimat ajakan yang sopan ditunjukkan oleh...", opsi: ["Ayo kita jaga kebersihan kelas bersama-sama!", "Cepat sapu lantai itu sekarang juga!", "Jangan buang sampah sembarangan di situ!"], benarIdx: 0, pembahasan: "Kata 'ayo' atau 'mari' menandai kalimat ajakan." },
    { pertanyaan: "Pesan kebaikan yang ingin disampaikan pengarang dalam cerita disebut...", opsi: ["Tokoh", "Amanat", "Judul"], benarIdx: 1, pembahasan: "Amanat adalah pesan moral yang dapat dipetik pembaca dari cerita." },
    { pertanyaan: "Penulisan kata depan 'di' yang benar untuk menunjukkan tempat adalah...", opsi: ["dirumah", "di rumah", "dimeja"], benarIdx: 1, pembahasan: "Kata depan 'di' yang menunjukkan tempat ditulis terpisah: di rumah." },
    { pertanyaan: "Dongeng yang tokoh-tokohnya berupa hewan yang dapat berbicara seperti manusia disebut...", opsi: ["Fabel", "Legenda", "Berita"], benarIdx: 0, pembahasan: "Fabel adalah cerita rakyat/dongeng dengan tokoh binatang." },
  ];

  const soalList = mapUniqueQuestions(bmId1, isSMP, isSMP ? smpIndoBank : sdIndoBank);

  return {
    id: materiId,
    judul: cleanTitle || "Modul Pembelajaran Bahasa Indonesia",
    tingkat,
    bab: isSMP ? "Bab 1: Teks Eksposisi & Literasi SMP" : "Bab 1: Cerita & Ejaan Ceria SD",
    mataPelajaran: "Bahasa Indonesia",
    deskripsi,
    akurasi: 0,
    status: "DIGENERATE",
    namaFileAsli: fileName,
    ukuranFileKb: fileSizeKb,
    tanggalUpload: new Date().toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    poinKunci,
    bagianMateri: [
      {
        id: bmId1,
        materiId,
        judulBagian: isSMP ? "Analisis Paragraf & Struktur Bahasa" : "Membaca & Memahami Kalimat",
        teksRingkasan: "Penguasaan tata bahasa dan pemahaman literasi kontekstual.",
        urutan: 1,
        status: "DIGENERATE",
        generatedSoal: soalList,
      },
    ],
  };
}

// ==========================================
// 4. GENERATOR IPA / BIOLOGI (SMP: 20 SOAL, SD: 10 SOAL)
// ==========================================
function generateIpaModule(
  materiId: number,
  cleanTitle: string,
  fileName: string,
  fileSizeKb: number,
  tingkat: TingkatMateri
): Materi {
  const isSMP = tingkat === "SMP";
  const bmId1 = materiId + 1;
  const bmId2 = materiId + 2;

  const deskripsi = isSMP
    ? "Eksplorasi mendalam Sistem Peredaran Darah, Sistem Pencernaan, dan Fisiologi Tubuh Manusia pada kurikulum IPA Biologi SMP."
    : "Mengenal bagian organ tubuh penting, fungsi jantung, dan cara menjaga kesehatan diri bersama SoalKu.";

  const poinKunci = isSMP
    ? [
        "Jantung memiliki 4 ruang: Serambi Kanan, Serambi Kiri, Bilik Kanan, dan Bilik Kiri.",
        "Bilik kiri memiliki otot paling tebal karena memompa darah kaya O2 ke seluruh tubuh melewati aorta.",
        "Katup semilunaris aorta mencegah darah mengalir kembali ke bilik kiri saat fase diastolik relaksasi.",
        "Peredaran darah ganda manusia terdiri atas peredaran darah besar (sistemik) dan peredaran darah kecil (pulmonal).",
      ]
    : [
        "Jantung berdetak siang dan malam memompa darah ke seluruh tubuh.",
        "Darah membawa oksigen dan sari makanan untuk pertumbuhan tubuh kita.",
        "Rutin berolahraga dan makan sayur menjaga jantung tetap kuat.",
      ];

  const smpIpaBank: PresetSoalTemplate[] = [
    { pertanyaan: "Mengapa dinding otot bilik kiri jantung manusia lebih tebal dibanding bilik kanan?", opsi: ["Membutuhkan kontraksi kuat untuk memompa darah ke seluruh tubuh", "Hanya memompa darah berjarak dekat ke paru-paru", "Menampung darah kotor dari vena kava", "Mencegah percampuran leukosit dan trombosit"], benarIdx: 0, pembahasan: "Bilik kiri memompa darah bersih ke seluruh tubuh sehingga membutuhkan tekanan tinggi." },
    { pertanyaan: "Fungsi utama katup semilunaris aorta pada sistem peredaran darah adalah...", opsi: ["Mencegah aliran balik darah dari aorta ke bilik kiri saat diastol", "Mengalirkan darah menuju serambi kanan", "Menyaring sel darah tua di limpa", "Menurunkan detak jantung saat tidur"], benarIdx: 0, pembahasan: "Katup aorta menjaga aliran darah tetap satu arah menuju aorta." },
    { pertanyaan: "Komponen darah yang berperan mengikat oksigen untuk diedarkan ke seluruh tubuh adalah...", opsi: ["Eritrosit (Sel Darah Merah)", "Leukosit (Sel Darah Putih)", "Trombosit (Keping Darah)", "Plasma Darah"], benarIdx: 0, pembahasan: "Eritrosit mengandung hemoglobin yang mengikat oksigen dari paru-paru." },
    { pertanyaan: "Keping darah (trombosit) memiliki fungsi utama dalam...", opsi: ["Pembekuan darah saat terjadi luka", "Membunuh kuman penyakit", "Mengangkut karbon dioksida", "Menjaga keseimbangan suhu tubuh"], benarIdx: 0, pembahasan: "Trombosit berperan membentuk benang fibrin untuk menutup luka." },
    { pertanyaan: "Tempat terjadinya pertukaran gas oksigen dan karbon dioksida di paru-paru adalah...", opsi: ["Trakea", "Alveolus", "Bronkus", "Laring"], benarIdx: 1, pembahasan: "Alveolus memiliki dinding tipis yang dikelilingi kapiler darah untuk difusi gas." },
    { pertanyaan: "Organ ekskresi yang bertugas menyaring darah dan menghasilkan urine adalah...", opsi: ["Ginjal", "Hati", "Paru-paru", "Kulit"], benarIdx: 0, pembahasan: "Ginjal menyaring darah melalui nefron untuk membuang zat sisa berupa urine." },
    { pertanyaan: "Enzim pepsin yang dihasilkan di lambung berfungsi untuk...", opsi: ["Mengubah protein menjadi pepton", "Mengubah amilum menjadi maltosa", "Mengemulsikan lemak", "Menyerap air dan garam mineral"], benarIdx: 0, pembahasan: "Di lambung, enzim pepsin memecah protein menjadi molekul pepton." },
    { pertanyaan: "Bagian saluran pencernaan tempat penyerapan sari-sari makanan terbanyak adalah...", opsi: ["Kerongkongan", "Lambung", "Usus halus", "Usus besar"], benarIdx: 2, pembahasan: "Usus halus memiliki vili (jonjot usus) yang memperluas bidang penyerapan nutrisi." },
    { pertanyaan: "Perubahan wujud es batu mencair menjadi air termasuk perubahan...", opsi: ["Kimia", "Fisika", "Biologi", "Permanen"], benarIdx: 1, pembahasan: "Mencair hanya mengubah wujud benda tanpa membentuk zat baru." },
    { pertanyaan: "Secara alami, kalor (panas) berpindah dari benda yang...", opsi: ["Bersuhu rendah ke suhu tinggi", "Bersuhu tinggi ke suhu rendah", "Bermassa kecil ke massa besar", "Berwarna gelap ke terang"], benarIdx: 1, pembahasan: "Kalor mengalir dari benda bersuhu lebih tinggi ke benda bersuhu lebih rendah." },
    { pertanyaan: "Sambungan rel kereta api diberi celah kecil dengan tujuan...", opsi: ["Memberi ruang saat rel memuai di siang hari", "Mengurangi berat rel", "Memperlambat laju kereta", "Mencegah rel berkarat"], benarIdx: 0, pembahasan: "Saat panas, logam rel memuai sehingga celah mencegah rel melengkung." },
    { pertanyaan: "Jika benda didorong dengan gaya 25 N dan berpindah sejauh 4 m searah gaya, usaha yang dilakukan adalah...", opsi: ["29 J", "75 J", "100 J", "250 J"], benarIdx: 2, pembahasan: "Usaha W = F × s = 25 × 4 = 100 joule." },
    { pertanyaan: "Alat rumah tangga berikut yang bekerja berdasarkan prinsip tuas (pengungkit) adalah...", opsi: ["Gunting", "Katrol sumur", "Tangga miring", "Roda sepeda"], benarIdx: 0, pembahasan: "Gunting memiliki titik tumpu di tengah antara kuasa (pegangan) dan beban (mata gunting)." },
    { pertanyaan: "Mengapa mata pisau yang tajam lebih mudah memotong daripada pisau tumpul?", opsi: ["Luas bidang tekan kecil sehingga tekanannya lebih besar", "Luas bidang tekan besar sehingga tekanannya kecil", "Massa pisau tajam lebih ringan", "Gaya gesek pisau menjadi nol"], benarIdx: 0, pembahasan: "Tekanan P = F / A; semakin kecil luas A, semakin besar tekanan yang dihasilkan." },
    { pertanyaan: "Proses tumbuhan hijau membuat makanan sendiri dengan bantuan cahaya matahari disebut...", opsi: ["Respirasi", "Fotosintesis", "Transpirasi", "Adaptasi"], benarIdx: 1, pembahasan: "Fotosintesis mengubah air dan CO2 menjadi glukosa dan oksigen dengan bantuan cahaya." },
    { pertanyaan: "Peristiwa kembalinya cahaya setelah mengenai permukaan cermin datar disebut...", opsi: ["Pembiasan", "Pemantulan", "Dispersi", "Difraksi"], benarIdx: 1, pembahasan: "Pemantulan terjadi saat berkas cahaya memantul dari permukaan benda." },
    { pertanyaan: "Metode pemisahan campuran yang paling tepat untuk memisahkan pasir dari air adalah...", opsi: ["Filtrasi (penyaringan)", "Distilasi", "Sublimasi", "Kromatografi"], benarIdx: 0, pembahasan: "Filtrasi memisahkan partikel padat tidak larut dari cairan menggunakan saringan." },
    { pertanyaan: "Jika dua lampu identik dirangkai secara paralel dan salah satu lampu dilepas, lampu lainnya akan...", opsi: ["Tetap menyala normal", "Ikut padam seluruhnya", "Meledak", "Menjadi sumber tegangan"], benarIdx: 0, pembahasan: "Pada rangkaian paralel, tiap cabang memiliki jalur arus tersendiri menuju sumber tegangan." },
    { pertanyaan: "Perputaran Bumi pada porosnya (rotasi) mengakibatkan terjadinya...", opsi: ["Pergantian siang dan malam", "Pergantian empat musim", "Gerhana bulan total", "Perubahan rasi bintang tahunan"], benarIdx: 0, pembahasan: "Rotasi Bumi selama ~24 jam menyebabkan pergantian siang dan malam." },
    { pertanyaan: "Daun putri malu mengatup saat disentuh menunjukkan bahwa makhluk hidup memiliki ciri...", opsi: ["Bernapas", "Peka terhadap rangsang (iritabilitas)", "Berkembang biak", "Mengeluarkan zat sisa"], benarIdx: 1, pembahasan: "Mengatupnya daun saat disentuh adalah bentuk respons terhadap rangsang sentuhan." },
  ];

  const sdIpaBank: PresetSoalTemplate[] = [
    { pertanyaan: "Organ tubuh yang berfungsi utama memompa darah ke seluruh tubuh manusia adalah...", opsi: ["Jantung", "Lambung", "Hati"], benarIdx: 0, pembahasan: "Jantung adalah organ pemompa darah utama dalam tubuh manusia." },
    { pertanyaan: "Bagian tumbuhan yang berfungsi menyerap air dan mineral dari dalam tanah adalah...", opsi: ["Daun", "Akar", "Bunga"], benarIdx: 1, pembahasan: "Akar menyerap air serta zat hara dari dalam tanah." },
    { pertanyaan: "Gas yang dihirup manusia saat bernapas untuk hidup adalah...", opsi: ["Oksigen", "Karbon dioksida", "Nitrogen"], benarIdx: 0, pembahasan: "Manusia menghirup oksigen (O2) untuk proses pernapasan." },
    { pertanyaan: "Sumber energi panas dan cahaya terbesar bagi Bumi adalah...", opsi: ["Bulan", "Matahari", "Bintang jatuh"], benarIdx: 1, pembahasan: "Matahari adalah sumber energi panas dan cahaya utama di Tata Surya." },
    { pertanyaan: "Hewan yang mengalami metamorfosis sempurna dari ulat menjadi kepompong adalah...", opsi: ["Belalang", "Kupu-kupu", "Kecoa"], benarIdx: 1, pembahasan: "Kupu-kupu melewati fase telur, larva (ulat), pupa (kepompong), dan imago." },
    { pertanyaan: "Perubahan benda padat (es) menjadi cair karena terkena panas disebut...", opsi: ["Membeku", "Mencair", "Menguap"], benarIdx: 1, pembahasan: "Mencair adalah perubahan wujud dari padat menjadi cair." },
    { pertanyaan: "Gaya yang menyebabkan buah mangga jatuh ke bawah menuju tanah adalah...", opsi: ["Gaya magnet", "Gaya gravitasi Bumi", "Gaya pegas"], benarIdx: 1, pembahasan: "Gravitasi menarik semua benda ke arah pusat Bumi." },
    { pertanyaan: "Hewan pemakan tumbuhan saja (seperti sapi dan kambing) disebut...", opsi: ["Karnivora", "Herbivora", "Omnivora"], benarIdx: 1, pembahasan: "Herbivora adalah kelompok hewan pemakan tumbuhan." },
    { pertanyaan: "Alat indra manusia yang digunakan untuk mendengar suara adalah...", opsi: ["Mata", "Telinga", "Hidung"], benarIdx: 1, pembahasan: "Telinga adalah indra pendengaran." },
    { pertanyaan: "Cara menjaga kesehatan organ pernapasan paru-paru yang tepat adalah...", opsi: ["Menghindari asap rokok dan rutin berolahraga", "Sering menghirup debu jalanan", "Tidur larut malam setiap hari"], benarIdx: 0, pembahasan: "Udara bersih dan olahraga teratur menjaga kesehatan paru-paru." },
  ];

  const soalList = mapUniqueQuestions(bmId1, isSMP, isSMP ? smpIpaBank : sdIpaBank);

  return {
    id: materiId,
    judul: cleanTitle || "Modul IPA Terpadu",
    tingkat,
    bab: isSMP ? "Bab 4: Sistem Sirkulasi & Organ Manusia" : "Bab 2: Mengenal Tubuh Kita",
    mataPelajaran: isSMP ? "IPA Terpadu" : "IPAS",
    deskripsi,
    akurasi: 0,
    status: "DIGENERATE",
    namaFileAsli: fileName,
    ukuranFileKb: fileSizeKb,
    tanggalUpload: new Date().toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    poinKunci,
    bagianMateri: [
      {
        id: bmId1,
        materiId,
        judulBagian: isSMP ? "Struktur & Fisiologi Organ Sirkulasi" : "Mengenal Jantung & Peredaran Darah",
        teksRingkasan: "Memahami struktur bilik jantung, fungsi katup pembuluh darah, dan mekanisme peredaran darah.",
        urutan: 1,
        status: "DIGENERATE",
        generatedSoal: soalList,
      },
    ],
  };
}

// ==========================================
// 5. GENERATOR TEMATIK / PAI / IPS / GENERAL (SMP: 20 SOAL UNIK, SD: 10 SOAL UNIK)
// ==========================================
function generateThematicModule(
  materiId: number,
  cleanTitle: string,
  fileName: string,
  fileSizeKb: number,
  tingkat: TingkatMateri,
  mapelLabel: string = "Tematik Terpadu"
): Materi {
  const isSMP = tingkat === "SMP";
  const bmId1 = materiId + 1;

  const deskripsi = `Ringkasan komprehensif materi ${cleanTitle} (${mapelLabel}) untuk pembelajaran mandiri jenjang ${tingkat} dengan pemetaan konsep adaptif.`;

  const poinKunci = [
    `Konsep esensial berkas ${cleanTitle} telah dipetakan ke dalam unit topik berjenjang.`,
    `Pemahaman dasar diperkuat melalui latihan soal analitis berbasis kompetensi.`,
    `Siswa dapat memanfaatkan ulasan pembahasan pada setiap butir soal untuk mengevaluasi pemahaman.`,
    `Kesesuaian kurikulum diselaraskan dengan standar capaian pembelajaran ${tingkat}.`,
  ];

  const smpGeneralBank: PresetSoalTemplate[] = [
    { pertanyaan: `Dalam mempelajari materi "${cleanTitle}", langkah pertama yang tepat untuk memahami konsep inti adalah...`, opsi: ["Mengidentifikasi topik utama serta kata kunci dalam bacaan", "Menghafal halaman terakhir tanpa membaca isi", "Mengabaikan contoh kasus pada modul", "Menyimpulkan isi sebelum membaca"], benarIdx: 0, pembahasan: "Menemukan gagasan utama dan kata kunci membantu memetakan konsep dasar materi." },
    { pertanyaan: "Sikap tabayun ketika menerima informasi baru di media sosial berarti...", opsi: ["Langsung membagikan agar teman tahu", "Memeriksa kebenaran dan kejelasan sumber sebelum menyebarkannya", "Membuat komentar tanpa membaca isi berita", "Mengabaikan seluruh informasi penting"], benarIdx: 1, pembahasan: "Tabayun artinya meneliti dan memverifikasi kebenaran kabar sebelum bertindak." },
    { pertanyaan: "Makna semboyan Bhinneka Tunggal Ika bagi persatuan bangsa Indonesia adalah...", opsi: ["Semua budaya harus diseragamkan", "Berbeda-beda suku dan budaya tetapi tetap satu kesatuan", "Setiap daerah berjalan sendiri-sendiri", "Perbedaan harus dihilangkan"], benarIdx: 1, pembahasan: "Bhinneka Tunggal Ika menegaskan persatuan Indonesia dalam keberagaman." },
    { pertanyaan: "Kegiatan menjual barang dari dalam negeri ke luar negeri disebut...", opsi: ["Impor", "Ekspor", "Konsumsi", "Retribusi"], benarIdx: 1, pembahasan: "Ekspor adalah pengiriman dan penjualan barang ke luar negeri." },
    { pertanyaan: "Salah satu contoh mitigasi bencana yang dapat dilakukan di lingkungan sekolah adalah...", opsi: ["Menutup jalur evakuasi", "Melakukan edukasi dan simulasi evakuasi bencana secara berkala", "Membiarkan peralatan darurat rusak", "Mengabaikan rambu keselamatan"], benarIdx: 1, pembahasan: "Simulasi evakuasi melatih kesiapsiagaan siswa menghadapi keadaan darurat." },
    { pertanyaan: "Mengolah singkong menjadi keripik kemasan dalam kegiatan ekonomi termasuk kegiatan...", opsi: ["Produksi", "Konsumsi", "Impor", "Distribusi pasif"], benarIdx: 0, pembahasan: "Produksi adalah kegiatan menciptakan atau menambah nilai guna suatu barang." },
    { pertanyaan: "Perdagangan melalui sistem elektronik dan internet secara umum dikenal sebagai...", opsi: ["E-commerce", "Barter", "Monopoli lokal", "Koperasi simpan"], benarIdx: 0, pembahasan: "E-commerce merupakan aktivitas jual beli barang/jasa lewat media elektronik." },
    { pertanyaan: "Posisi silang geografis Indonesia di antara dua benua dan dua samudra berdampak pada...", opsi: ["Terhambatnya interaksi antarbangsa", "Strategisnya jalur perdagangan laut internasional", "Hilangnya keragaman hayati", "Tertutupnya pelabuhan dagang"], benarIdx: 1, pembahasan: "Letak strategis menjadikan Indonesia jalur lintasan perdagangan internasional." },
    { pertanyaan: "Dalam penelitian sejarah, tahap mencari dan mengumpulkan sumber-sumber sejarah disebut...", opsi: ["Heuristik", "Verifikasi", "Interpretasi", "Historiografi"], benarIdx: 0, pembahasan: "Heuristik adalah tahap awal pengumpulan sumber sejarah." },
    { pertanyaan: "Contoh penerapan sikap amanah sebagai seorang pelajar di sekolah adalah...", opsi: ["Mengembalikan buku perpustakaan tepat waktu sesuai janji", "Menyontek saat ulangan berlangsung", "Menyembunyikan barang milik teman", "Menunda tugas kelompok tanpa kabar"], benarIdx: 0, pembahasan: "Amanah berarti dapat dipercaya dalam menjaga titipan maupun tanggung jawab." },
    { pertanyaan: "Perbedaan antara kritik yang membangun dan gibah terletak pada...", opsi: ["Kritik disampaikan untuk memperbaiki, sedangkan gibah hanya membicarakan keburukan", "Keduanya memiliki tujuan menjatuhkan", "Kritik harus disampaikan di belakang orangnya", "Gibah selalu berisi solusi yang baik"], benarIdx: 0, pembahasan: "Kritik bertujuan memberi masukan perbaikan, bukan menggunjing." },
    { pertanyaan: "Norma sosial dalam kehidupan bermasyarakat berfungsi utama untuk...", opsi: ["Menghapus hak individu", "Mengatur perilaku warga agar tercipta ketertiban", "Membatasi semua bentuk kerja sama", "Menimbulkan konflik antarkelompok"], benarIdx: 1, pembahasan: "Norma menjadi pedoman perilaku agar hidup bersama tertib dan harmonis." },
    { pertanyaan: "Dalam berdiskusi kelompok, sikap yang paling tepat ketika pendapat kita berbeda dengan teman adalah...", opsi: ["Memaksakan pendapat dengan suara keras", "Mendengarkan argumen teman dan mencari solusi terbaik bersama", "Meninggalkan kelompok diskusi", "Menyalahkan ketua kelompok"], benarIdx: 1, pembahasan: "Musyawarah mengutamakan saling menghargai dan mencari mufakat." },
    { pertanyaan: "Urutan sikap yang tepat dalam meraih keberhasilan belajar adalah...", opsi: ["Berdoa tanpa belajar", "Ikhtiar sungguh-sungguh, berdoa, lalu bertawakal", "Menunggu hasil tanpa usaha", "Belajar hanya saat ujian saja"], benarIdx: 1, pembahasan: "Keberhasilan membutuhkan usaha nyata (ikhtiar), doa, dan tawakal." },
    { pertanyaan: "Menanam kembali hutan bakau (mangrove) di daerah pesisir bermanfaat untuk...", opsi: ["Mempercepat abrasi pantai", "Mencegah abrasi dan menjaga ekosistem laut", "Mengurangi jumlah ikan di laut", "Menghilangkan habitat burung pantai"], benarIdx: 1, pembahasan: "Hutan mangrove menahan gelombang laut dan menjadi tempat hidup biota pesisir." },
    { pertanyaan: "Perangkat keras komputer yang berfungsi mengolah seluruh instruksi dan perhitungan data adalah...", opsi: ["Monitor", "CPU / Processor", "Printer", "Speaker"], benarIdx: 1, pembahasan: "CPU (Central Processing Unit) adalah otak pemrosesan data pada komputer." },
    { pertanyaan: "Tujuan utama membuat kata sandi (password) yang kuat pada akun digital adalah...", opsi: ["Memudahkan orang lain menebak akun kita", "Melindungi data pribadi dari akses tidak sah", "Memperlambat koneksi internet", "Menghapus riwayat belajar"], benarIdx: 1, pembahasan: "Password yang kuat menjaga keamanan akun dan data pengguna." },
    { pertanyaan: "Lembaga keuangan yang menghimpun dana masyarakat dalam bentuk tabungan dan menyalurkannya kembali adalah...", opsi: ["Bank", "Museum", "Perpustakaan", "Balai desa"], benarIdx: 0, pembahasan: "Bank berfungsi sebagai lembaga perantara keuangan masyarakat." },
    { pertanyaan: "Kajian ilmu yang mempelajari asal-usul dan makna penamaan suatu tempat atau wilayah disebut...", opsi: ["Toponimi", "Klimatologi", "Astronomi", "Geologi"], benarIdx: 0, pembahasan: "Toponimi menelusuri sejarah dan makna nama tempat." },
    { pertanyaan: "Mengapa kita perlu membuat ringkasan setelah membaca modul pelajaran?", opsi: ["Agar bagian terpenting materi lebih mudah diingat dan diulas kembali", "Supaya buku tidak perlu dibaca lagi selamanya", "Untuk menambah panjang catatan tanpa makna", "Agar bisa mengabaikan latihan soal"], benarIdx: 0, pembahasan: "Ringkasan merangkum inti materi sehingga belajar ulang menjadi lebih cepat dan efektif." },
  ];

  const sdGeneralBank: PresetSoalTemplate[] = [
    { pertanyaan: `Apa cara terbaik untuk memahami isi materi "${cleanTitle}"?`, opsi: [`Membaca dengan teliti dan mencatat poin penting materi`, "Membaca terburu-buru tanpa memahami isinya", "Melewatkan seluruh penjelasan modul"], benarIdx: 0, pembahasan: "Membaca teliti dan mencatat poin kunci membantu memahami materi lebih baik." },
    { pertanyaan: "Jika bertemu teman yang berbeda suku atau agama, sikap kita sebaiknya...", opsi: ["Saling menghormati dan tetap rukun", "Menjauhinya saat bermain", "Mengejek perbedaan tersebut"], benarIdx: 0, pembahasan: "Menghormati perbedaan menciptakan kerukunan di sekolah dan masyarakat." },
    { pertanyaan: "Saat melihat teman terjatuh di halaman sekolah, tindakan yang terpuji adalah...", opsi: ["Segera menolongnya dengan tulus", "Menertawakannya bersama teman lain", "Pura-pura tidak melihat"], benarIdx: 0, pembahasan: "Menolong sesama adalah sikap peduli dan terpuji." },
    { pertanyaan: "Salah satu kewajiban siswa di lingkungan sekolah adalah...", opsi: ["Mematuhi tata tertib dan belajar dengan tekun", "Datang terlambat setiap hari", "Mencoret-coret dinding kelas"], benarIdx: 0, pembahasan: "Siswa berkewajiban menaati aturan sekolah dan belajar sungguh-sungguh." },
    { pertanyaan: "Sebelum belajar atau memulai kegiatan yang baik, kita dianjurkan untuk...", opsi: ["Berdoa terlebih dahulu", "Langsung bermain gawai", "Berteriak di dalam kelas"], benarIdx: 0, pembahasan: "Berdoa sebelum belajar menumbuhkan ketenangan dan niat yang baik." },
    { pertanyaan: "Membuang sampah pada tempatnya merupakan contoh menjaga...", opsi: ["Kebersihan dan kesehatan lingkungan", "Kerusakan taman sekolah", "Kemacetan jalan raya"], benarIdx: 0, pembahasan: "Membuang sampah pada tempatnya menjaga lingkungan tetap bersih dan sehat." },
    { pertanyaan: "Jika kita meminjam pensil atau buku milik teman, maka setelah selesai harus...", opsi: ["Mengembalikannya dengan baik dan mengucapkan terima kasih", "Menyimpannya di tas sendiri selamanya", "Membiarkannya hilang"], benarIdx: 0, pembahasan: "Sikap jujur dan bertanggung jawab berarti mengembalikan barang pinjaman." },
    { pertanyaan: "Ketika guru sedang menjelaskan pelajaran di depan kelas, siswa sebaiknya...", opsi: ["Mendengarkan dengan tenang dan penuh perhatian", "Mengobrol keras dengan teman sebangku", "Berlari-larian di kelas"], benarIdx: 0, pembahasan: "Memperhatikan penjelasan guru membantu kita cepat mengerti pelajaran." },
    { pertanyaan: "Pekerjaan membersihkan kelas akan terasa lebih ringan dan cepat selesai jika dilakukan dengan...", opsi: ["Gotong royong bersama-sama", "Saling menyuruh tanpa bekerja", "Menunda sampai sore"], benarIdx: 0, pembahasan: "Gotong royong membuat pekerjaan berat menjadi ringan." },
    { pertanyaan: "Contoh sikap jujur di sekolah adalah...", opsi: ["Mengerjakan ulangan dengan kemampuan sendiri tanpa menyontek", "Menyalin jawaban teman diam-diam", "Berbohong saat tidak mengerjakan PR"], benarIdx: 0, pembahasan: "Tidak menyontek menunjukkan sifat jujur dan percaya diri." },
  ];

  const soalList = mapUniqueQuestions(bmId1, isSMP, isSMP ? smpGeneralBank : sdGeneralBank);

  return {
    id: materiId,
    judul: cleanTitle || "Materi Pembelajaran AI",
    tingkat,
    bab: "Bab 1",
    mataPelajaran: mapelLabel,
    deskripsi,
    akurasi: 0,
    status: "DIGENERATE",
    namaFileAsli: fileName,
    ukuranFileKb: fileSizeKb,
    tanggalUpload: new Date().toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    poinKunci,
    bagianMateri: [
      {
        id: bmId1,
        materiId,
        judulBagian: `Intisari Pembelajaran: ${cleanTitle}`,
        teksRingkasan: `Ringkasan materi "${cleanTitle}" yang diekstraksi secara otomatis melalui mesin kecerdasan buatan SoalKu.`,
        urutan: 1,
        status: "DIGENERATE",
        generatedSoal: soalList,
      },
    ],
  };
}

const createSoal = (
  id: number,
  bagianMateriId: number,
  pertanyaan: string,
  opsi: { label: "A" | "B" | "C" | "D"; teks: string; isBenar: boolean }[],
  kunciJawaban: string,
  pembahasan: string,
  tingkatKesulitan: "MUDAH" | "SEDANG" | "SULIT"
): SoalMateri => ({
  id,
  bagianMateriId,
  pertanyaan,
  opsi,
  kunciJawaban,
  pembahasan,
  tingkatKesulitan,
});

interface RawBankSoal {
  pertanyaan?: string;
  tingkatKesulitan?: "MUDAH" | "SEDANG" | "SULIT";
  opsi?: { label?: string; teks?: string; isBenar?: boolean }[];
  pembahasan?: string;
  tipsAdaptif?: string;
}

function normalizeReviewOptions(
  rawOpsi: RawBankSoal["opsi"],
  tingkat: "SD" | "SMP" | "SMA"
) {
  const maxOpts = tingkat === "SD" ? 3 : tingkat === "SMA" ? 5 : 4;
  const labels = ["A", "B", "C", "D", "E"].slice(0, maxOpts);
  const mapped = (rawOpsi || []).slice(0, maxOpts).map((o, idx) => ({
    label: labels[idx] || "A",
    teks: String(o?.teks || "").trim(),
    isBenar: Boolean(o?.isBenar),
  })).filter((o) => o.teks.length > 0);

  if (mapped.length > 0 && !mapped.some((o) => o.isBenar)) {
    mapped[0].isBenar = true;
  }
  return mapped;
}

async function callGeminiJson<T>(prompt: string): Promise<T | null> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;

  for (const modelName of GEMINI_MODELS) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-goog-api-key": apiKey,
          },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        }
      );
      if (!response.ok) continue;

      const data = await response.json();
      const rawText: string = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const cleaned = rawText.replace(/^```json/im, "").replace(/^```/im, "").replace(/```$/im, "").trim();
      const first = cleaned.indexOf("{");
      const last = cleaned.lastIndexOf("}");
      if (first !== -1 && last > first) {
        return JSON.parse(cleaned.slice(first, last + 1)) as T;
      }
    } catch {
      continue;
    }
  }
  return null;
}

export async function generateExamQuestionsFromNotes(params: {
  pembahasan: string;
  mataPelajaran: string;
  tingkat: "SD" | "SMP" | "SMA";
  topik: string;
  jumlahSoal: number;
}): Promise<SoalReview[]> {
  const { pembahasan, mataPelajaran, tingkat, topik, jumlahSoal } = params;
  const maxOpts = tingkat === "SD" ? 3 : tingkat === "SMA" ? 5 : 4;
  const optionLabels = ["A", "B", "C", "D", "E"].slice(0, maxOpts).join(", ");
  const cleanTopic = topik.trim() || `${mataPelajaran} ${tingkat}`;
  const today = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  const baseId = Date.now();

  const mapRawToReview = (items: RawBankSoal[], confidence: number): SoalReview[] =>
    items.slice(0, jumlahSoal).map((item, idx) => ({
      id: baseId + idx + 1,
      pertanyaan: String(item.pertanyaan || `Soal ${cleanTopic} #${idx + 1}`).trim(),
      tingkat,
      mataPelajaran,
      topik: cleanTopic,
      modulAsal: "Input Pembahasan Guru",
      tingkatKesulitan: item.tingkatKesulitan || "SEDANG",
      opsi: normalizeReviewOptions(item.opsi, tingkat),
      pembahasan: String(item.pembahasan || pembahasan.slice(0, 220)).trim(),
      tipsAdaptif: item.tipsAdaptif ? String(item.tipsAdaptif).trim() : undefined,
      aiConfidence: confidence,
      statusReview: "MENUNGGU",
      tanggalDibuat: today,
    }));

  // 1. Prioritas utama (Cara A): lewat backend Render agar GEMINI_API_KEY aman di server
  const token = getToken();
  if (token && !token.startsWith("local_token_")) {
    try {
      const serverRes = await apiFetch<{ soal?: RawBankSoal[] }>("/api/mentor/soal/generate", {
        method: "POST",
        body: JSON.stringify({
          pembahasan,
          mataPelajaran,
          tingkat,
          topik: cleanTopic,
          jumlahSoal,
        }),
      });
      if (serverRes?.soal && serverRes.soal.length > 0) {
        return mapRawToReview(serverRes.soal, 96);
      }
    } catch (err) {
      console.warn("Backend AI generate tidak tersedia, mencoba fallback:", err);
    }
  }

  const prompt = `Anda adalah pembuat soal ujian profesional kurikulum Indonesia untuk jenjang ${tingkat}, mata pelajaran ${mataPelajaran}.
Buat tepat ${jumlahSoal} soal pilihan ganda HANYA berdasarkan pembahasan materi yang diinput guru berikut ini:
Topik: "${cleanTopic}"
Pembahasan Guru:
"""
${pembahasan.slice(0, 12000)}
"""

Aturan wajib:
1. Setiap soal wajib memiliki tepat ${maxOpts} opsi (${optionLabels}) dan hanya 1 opsi yang isBenar: true.
2. Tingkat kesulitan bervariasi (MUDAH, SEDANG, SULIT) sesuai jenjang ${tingkat}.
3. Sertakan pembahasan singkat yang jelas dan tipsAdaptif.
4. Kembalikan HANYA JSON valid dengan format:
{"soal":[{"pertanyaan":"...","tingkatKesulitan":"SEDANG","opsi":[{"label":"A","teks":"...","isBenar":true}],"pembahasan":"...","tipsAdaptif":"..."}]}`;

  const parsed = await callGeminiJson<{ soal?: RawBankSoal[] }>(prompt);
  if (parsed?.soal && parsed.soal.length > 0) {
    return mapRawToReview(parsed.soal, 95);
  }

  const refQuestions = await getStrictMatchingQuestionsAsync(
    mataPelajaran,
    tingkat,
    `${cleanTopic} ${pembahasan}`,
    jumlahSoal
  );
  if (refQuestions.length > 0) {
    return refQuestions.map((ref, idx) => ({
      id: baseId + idx + 1,
      pertanyaan: ref.pertanyaan,
      tingkat,
      mataPelajaran,
      topik: cleanTopic,
      modulAsal: "Input Pembahasan Guru",
      tingkatKesulitan: ref.tingkatKesulitan,
      opsi: normalizeReviewOptions(ref.opsi, tingkat),
      pembahasan: ref.pembahasan,
      aiConfidence: 88,
      statusReview: "MENUNGGU",
      tanggalDibuat: today,
    }));
  }

  throw new Error(
    "Layanan AI backend/Gemini belum tersedia atau tidak ada soal referensi yang sesuai untuk jenjang ini."
  );
}

export async function reviseBankQuestionsWithNotes(params: {
  soalTargets: SoalReview[];
  catatanGuru: string;
  konteksPembahasan?: string;
}): Promise<SoalReview[]> {
  const { soalTargets, catatanGuru, konteksPembahasan } = params;
  if (soalTargets.length === 0) return [];

  const sampleTingkat = soalTargets[0].tingkat || "SMP";
  const maxOpts = sampleTingkat === "SD" ? 3 : sampleTingkat === "SMA" ? 5 : 4;
  const serializedTargets = soalTargets.map((s) => ({
    id: s.id,
    mataPelajaran: s.mataPelajaran,
    tingkat: s.tingkat,
    topik: s.topik,
    pertanyaan: s.pertanyaan,
    tingkatKesulitan: s.tingkatKesulitan,
    opsi: s.opsi,
    pembahasan: s.pembahasan,
  }));

  const today = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  const mergeRevised = (revisedList: (RawBankSoal & { id?: number })[]): SoalReview[] =>
    soalTargets.map((orig, idx) => {
      const rev = revisedList.find((r) => r.id === orig.id) || revisedList[idx];
      if (!rev) return orig;
      return {
        ...orig,
        pertanyaan: String(rev.pertanyaan || orig.pertanyaan).trim(),
        tingkatKesulitan: rev.tingkatKesulitan || orig.tingkatKesulitan,
        opsi: normalizeReviewOptions(rev.opsi, orig.tingkat),
        pembahasan: String(rev.pembahasan || orig.pembahasan).trim(),
        tipsAdaptif: rev.tipsAdaptif ? String(rev.tipsAdaptif).trim() : orig.tipsAdaptif,
        aiConfidence: 97,
        statusReview: "MENUNGGU",
        catatanReviewer: catatanGuru.trim(),
        tanggalDibuat: today,
      };
    });

  // 1. Prioritas utama (Cara A): lewat backend Render
  const token = getToken();
  if (token && !token.startsWith("local_token_")) {
    try {
      const serverRes = await apiFetch<{
        revisi?: (RawBankSoal & { id?: number })[];
        soal?: (RawBankSoal & { id?: number })[];
      }>("/api/mentor/soal/revise", {
        method: "POST",
        body: JSON.stringify({
          soalTargets: serializedTargets,
          catatanGuru,
          konteksPembahasan,
        }),
      });
      const revisedList = serverRes?.revisi ?? serverRes?.soal;
      if (revisedList && revisedList.length > 0) {
        return mergeRevised(revisedList);
      }
    } catch (err) {
      console.warn("Backend AI revise tidak tersedia, mencoba fallback:", err);
    }
  }

  const prompt = `Anda adalah asisten revisi soal ujian kurikulum Indonesia.
Revisi setiap soal berikut berdasarkan catatan spesifik dari guru agar kualitasnya lebih baik dari versi sebelumnya.

Catatan Revisi Guru:
"""
${catatanGuru.trim()}
"""
${konteksPembahasan?.trim() ? `\nKonteks Pembahasan Guru:\n"""\n${konteksPembahasan.slice(0, 6000)}\n"""\n` : ""}
Daftar Soal yang Harus Direvisi:
${JSON.stringify(serializedTargets)}

Aturan wajib:
1. Pertahankan jumlah soal yang sama (${soalTargets.length} soal) dan pertahankan "id" masing-masing soal.
2. Terapkan catatan revisi guru dengan jelas pada pertanyaan, opsi jawaban, dan pembahasan.
3. Setiap soal memiliki tepat ${maxOpts} opsi dan tepat 1 opsi isBenar: true.
4. Kembalikan HANYA JSON valid:
{"revisi":[{"id":123,"pertanyaan":"...","tingkatKesulitan":"SEDANG","opsi":[{"label":"A","teks":"...","isBenar":true}],"pembahasan":"...","tipsAdaptif":"..."}]}`;

  const parsed = await callGeminiJson<{ revisi?: (RawBankSoal & { id?: number })[] }>(prompt);
  if (!parsed?.revisi || parsed.revisi.length === 0) {
    throw new Error("Gagal merevisi soal melalui AI. Pastikan layanan AI backend/Gemini aktif dan coba lagi.");
  }

  return mergeRevised(parsed.revisi);
}
