/**
 * Google Apps Script: Sinkronisasi Dataset Soal dari Google Drive -> Supabase Storage
 *
 * Cara pakai:
 * 1. Buka https://script.google.com -> New project -> tempel seluruh isi file ini.
 * 2. Buka Project Settings (ikon gerigi) -> Script Properties -> tambahkan:
 *    - SUPABASE_URL       : https://mapnncqfmcoqlgngwrhw.supabase.co
 *    - SUPABASE_SERVICE_KEY: <service_role key dari Supabase Project Settings -> API>
 *    - GEMINI_API_KEY     : <opsional, hanya dipakai jika ada file PDF/DOCX/Google Doc non-JSON>
 * 3. Pastikan bucket "Soalku-project" sudah dibuat di Supabase Storage (Public bucket).
 * 4. Aktifkan "Drive API" di menu Services (+), lalu jalankan fungsi `syncDriveToSupabase()`.
 */

const DRIVE_FOLDER_ID = "1GBVbpgRJv7K2IA_Yk0wJE1P1O3XkkfcL";
const SUPABASE_BUCKET = "Soalku-project";
const SUPABASE_OBJECT_PATH = "bank_soal_master.json";

function syncDriveToSupabase() {
  const props = PropertiesService.getScriptProperties();
  const supabaseUrl = (props.getProperty("SUPABASE_URL") || "").replace(/\/+$/, "");
  const supabaseKey = props.getProperty("SUPABASE_SERVICE_KEY") || "";
  const geminiKey = props.getProperty("GEMINI_API_KEY") || "";

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Script Properties SUPABASE_URL dan SUPABASE_SERVICE_KEY wajib diisi.");
  }

  const rootFolder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  const fileEntries = collectFilesRecursive(rootFolder, "");
  const questions = [];

  for (let i = 0; i < fileEntries.length; i++) {
    const entry = fileEntries[i];
    const file = entry.file;
    const folderPath = entry.folderPath;
    const mime = file.getMimeType();
    const name = file.getName();

    if (mime === "application/json" || name.toLowerCase().endsWith(".json")) {
      const parsed = JSON.parse(file.getBlob().getDataAsString("UTF-8"));
      const list = Array.isArray(parsed.questions) ? parsed.questions : Array.isArray(parsed) ? parsed : [];
      for (let j = 0; j < list.length; j++) {
        if (isValidQuestionItem(list[j])) questions.push(list[j]);
      }
      continue;
    }

    if (!geminiKey) {
      Logger.log("Melewati file non-JSON (GEMINI_API_KEY belum diisi): " + name);
      continue;
    }

    const text = extractTextFromDriveFile(file);
    if (!text || text.trim().length < 30) continue;

    const extracted = extractQuestionsWithGemini(text, name, folderPath, geminiKey);
    for (let k = 0; k < extracted.length; k++) {
      if (isValidQuestionItem(extracted[k])) questions.push(extracted[k]);
    }
  }

  const payload = JSON.stringify({
    updated_at: new Date().toISOString(),
    total: questions.length,
    questions: questions,
  }, null, 2);

  uploadJsonToSupabase(supabaseUrl, supabaseKey, SUPABASE_BUCKET, SUPABASE_OBJECT_PATH, payload);
  Logger.log("Sukses upload " + questions.length + " soal ke Supabase Storage.");
}

function collectFilesRecursive(folder, prefix) {
  const result = [];
  const fileIter = folder.getFiles();
  while (fileIter.hasNext()) {
    result.push({ file: fileIter.next(), folderPath: prefix });
  }

  const subIter = folder.getFolders();
  while (subIter.hasNext()) {
    const sub = subIter.next();
    const nextPrefix = prefix ? prefix + "/" + sub.getName() : sub.getName();
    const nested = collectFilesRecursive(sub, nextPrefix);
    for (let i = 0; i < nested.length; i++) result.push(nested[i]);
  }
  return result;
}

function extractTextFromDriveFile(file) {
  const mime = file.getMimeType();
  if (mime === MimeType.GOOGLE_DOCS) {
    return DocumentApp.openById(file.getId()).getBody().getText();
  }
  if (mime === MimeType.PLAIN_TEXT) {
    return file.getBlob().getDataAsString("UTF-8");
  }
  // Memerlukan Advanced Drive Service ("Drive") aktif untuk konversi PDF/DOCX ke Google Docs sementara
  if (typeof Drive !== "undefined" && (mime === MimeType.PDF || mime.indexOf("wordprocessingml") !== -1)) {
    const tempDoc = Drive.Files.copy({ title: "_tmp_" + file.getName(), mimeType: MimeType.GOOGLE_DOCS }, file.getId(), { ocr: true });
    try {
      return DocumentApp.openById(tempDoc.id).getBody().getText();
    } finally {
      DriveApp.getFileById(tempDoc.id).setTrashed(true);
    }
  }
  return "";
}

function extractQuestionsWithGemini(text, fileName, folderPath, apiKey) {
  const locationInfo = folderPath ? folderPath + "/" + fileName : fileName;
  const prompt =
    "Ekstrak semua soal pilihan ganda dari teks dokumen berikut (" + locationInfo + ") menjadi JSON array.\n" +
    "Aturan wajib grade (kelas): tentukan field \"grade\" sebagai angka bulat sesuai jenjang/kelas dokumen atau materi (1-6 untuk SD, 7-9 untuk SMP, 10-12 untuk SMA). Jangan menyamaratakan ke grade 4.\n" +
    "Format tiap item: {\"id\":\"...\",\"subject\":\"Matematika|Bahasa Inggris|Bahasa Indonesia|IPA|IPAS|IPS|PAI|PPKn|Informatika|Fisika|Kimia|Biologi|Ekonomi|Geografi|Sosiologi|Sejarah\",\"grade\":<angka_kelas_1_sampai_12>,\"chapter\":\"...\",\"category\":\"...\",\"difficulty\":\"Mudah|Sedang|Sulit\",\"question\":\"...\",\"options\":{\"A\":\"...\",\"B\":\"...\",\"C\":\"...\",\"D\":\"...\"},\"correct_answer\":\"A\",\"explanation\":\"...\"}.\n" +
    "Untuk SMA sertakan opsi E jika tersedia di dokumen.\n" +
    "Kembalikan HANYA JSON array tanpa markdown.\n\nTEKS:\n" + text.slice(0, 24000);

  const res = UrlFetchApp.fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(apiKey),
    {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      muteHttpExceptions: true,
    }
  );
  if (res.getResponseCode() !== 200) return [];
  const body = JSON.parse(res.getContentText());
  const rawText = (((body.candidates || [])[0] || {}).content || {}).parts?.[0]?.text || "[]";
  const cleaned = rawText.replace(/```json|```/g, "").trim();
  try {
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function isValidQuestionItem(item) {
  return Boolean(item && item.question && item.options && item.options.A && item.options.B && item.options.C);
}

function uploadJsonToSupabase(supabaseUrl, supabaseKey, bucket, objectPath, jsonText) {
  const endpoint = supabaseUrl + "/storage/v1/object/" + bucket + "/" + objectPath;
  const res = UrlFetchApp.fetch(endpoint, {
    method: "post",
    contentType: "application/json",
    headers: {
      Authorization: "Bearer " + supabaseKey,
      apikey: supabaseKey,
      "x-upsert": "true",
    },
    payload: jsonText,
    muteHttpExceptions: true,
  });

  if (res.getResponseCode() < 200 || res.getResponseCode() >= 300) {
    throw new Error("Gagal upload ke Supabase Storage (" + res.getResponseCode() + "): " + res.getContentText());
  }
}
