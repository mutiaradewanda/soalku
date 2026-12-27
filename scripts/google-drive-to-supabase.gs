/**
 * Retired legacy writer: `syncDriveToSupabase()` tetap dinonaktifkan agar tidak
 * menimpa `bank_soal_master.json` atau `bank_soal_verified.json` secara langsung.
 *
 * Untuk mencoba sinkronisasi incremental langsung dari Google Apps Script tanpa
 * mengganggu bank soal produksi, jalankan `syncNewDriveModulesToStaging()` yang
 * hanya memproses file baru/berubah dan menulis ke `bank_soal_staging.json`.
 */
function syncDriveToSupabase() {
  throw new Error("Sinkronisasi legacy dinonaktifkan. Gunakan pipeline audit scripts/dataset/README.md atau jalankan syncNewDriveModulesToStaging() untuk staging.");
}

const DRIVE_FOLDERS = {
  ROOT: "1GBVbpgRJv7K2IA_Yk0wJE1P1O3XkkfcL",
  SD: "17pwq5Pugtkx7Fo9rec5ozveaJ86tQkZn",
  SMP: "1pLvmjComx1ZsNmcPFJJEQCazL2AzwIw8",
  SMA: "1z21IDs7nXZuoENLHhf355ccuMX7cPeIE",
};

const SUPABASE_BUCKET = "Soalku-project";
const STAGING_OBJECT_PATH = "bank_soal_staging.json";

const MAX_EXECUTION_MS = 240000; // 4 menit (aman sebelum batas 6 menit Apps Script)

/**
 * Sinkronisasi incremental (aman untuk trigger berkala di Apps Script):
 * - Hanya memproses file baru atau yang tanggal modifikasinya berubah.
 * - Otomatis menyimpan checkpoint setiap ~4 menit agar tidak kena batas 6 menit.
 * - Menyimpan hasil ke `bank_soal_staging.json` (tidak menimpa `bank_soal_verified.json`).
 */
function syncNewDriveModulesToStaging() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) {
    Logger.log("Sync sebelumnya masih berjalan. Melewati siklus ini agar tidak tumpang tindih.");
    return;
  }

  try {
    const startedAt = Date.now();
    const props = PropertiesService.getScriptProperties();
  const supabaseUrl = (props.getProperty("SUPABASE_URL") || "").replace(/\/+$/, "");
  const supabaseKey = props.getProperty("SUPABASE_SERVICE_KEY") || "";
  const geminiKey = props.getProperty("GEMINI_API_KEY") || "";

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Script Properties SUPABASE_URL dan SUPABASE_SERVICE_KEY wajib diisi.");
  }

  const existingPayload = fetchExistingStaging(supabaseUrl, SUPABASE_BUCKET, STAGING_OBJECT_PATH);
  const existingQuestions = existingPayload.questions || [];
  const prevSyncedFiles = existingPayload.synced_files || {};

  const rootFolder = DriveApp.getFolderById(DRIVE_FOLDERS.ROOT);
  const fileEntries = collectFilesRecursive(rootFolder, "");
  const nextSyncedFiles = {};
  const activeFileIds = {};
  const finalQuestions = [];
  let changedCount = 0;
  let stoppedEarly = false;

  for (let i = 0; i < fileEntries.length; i++) {
    const entry = fileEntries[i];
    const file = entry.file;
    const fileId = file.getId();
    const updatedMs = file.getLastUpdated().getTime();
    activeFileIds[fileId] = true;

    if (prevSyncedFiles[fileId] === updatedMs) {
      nextSyncedFiles[fileId] = updatedMs;
      const kept = existingQuestions.filter(function (q) {
        return q.source_file_id === fileId;
      });
      for (let k = 0; k < kept.length; k++) finalQuestions.push(kept[k]);
      continue;
    }

    if (Date.now() - startedAt > MAX_EXECUTION_MS && changedCount > 0) {
      stoppedEarly = true;
      Logger.log("Mendekati batas 6 menit. Menyimpan checkpoint setelah " + changedCount + " file baru/ubah...");
      // Pertahankan file sisa yang sudah pernah ter-sync sebelumnya agar tidak hilang
      for (let r = i; r < fileEntries.length; r++) {
        const remId = fileEntries[r].file.getId();
        if (prevSyncedFiles[remId]) {
          nextSyncedFiles[remId] = prevSyncedFiles[remId];
          const keptRem = existingQuestions.filter(function (q) { return q.source_file_id === remId; });
          for (let kr = 0; kr < keptRem.length; kr++) finalQuestions.push(keptRem[kr]);
        }
      }
      break;
    }

    changedCount++;
    nextSyncedFiles[fileId] = updatedMs;
    const folderPath = entry.folderPath;
    const meta = parseFolderMetadata(folderPath, file.getName());
    const mime = file.getMimeType();
    const name = file.getName();

    if (mime === "application/json" || name.toLowerCase().endsWith(".json")) {
      const parsed = JSON.parse(file.getBlob().getDataAsString("UTF-8"));
      const list = Array.isArray(parsed.questions) ? parsed.questions : Array.isArray(parsed) ? parsed : [];
      for (let j = 0; j < list.length; j++) {
        if (isValidQuestionItem(list[j])) {
          const q = applyFolderGrade(list[j], meta);
          q.source_file_id = fileId;
          finalQuestions.push(q);
        }
      }
      continue;
    }

    if (!geminiKey) {
      Logger.log("Melewati file non-JSON (GEMINI_API_KEY belum diisi): " + folderPath + "/" + name);
      continue;
    }

    const text = extractTextFromDriveFile(file);
    if (!text || text.trim().length < 30) continue;

    const extracted = extractQuestionsWithGemini(text, name, folderPath, meta, geminiKey);
    for (let m = 0; m < extracted.length; m++) {
      if (isValidQuestionItem(extracted[m])) {
        const item = applyFolderGrade(extracted[m], meta);
        item.source_file_id = fileId;
        finalQuestions.push(item);
      }
    }
  }

  let deletedFiles = false;
  if (!stoppedEarly) {
    const prevIds = Object.keys(prevSyncedFiles);
    for (let p = 0; p < prevIds.length; p++) {
      if (!activeFileIds[prevIds[p]]) {
        deletedFiles = true;
        break;
      }
    }
  }

  if (changedCount === 0 && !deletedFiles && existingQuestions.length > 0) {
    Logger.log("Tidak ada modul baru atau perubahan di Drive. Melewati upload.");
    return;
  }

  const payload = JSON.stringify({
    updated_at: new Date().toISOString(),
    total: finalQuestions.length,
    synced_files: nextSyncedFiles,
    questions: finalQuestions,
  }, null, 2);

  uploadJsonToSupabase(supabaseUrl, supabaseKey, SUPABASE_BUCKET, STAGING_OBJECT_PATH, payload);
  Logger.log(
    (stoppedEarly ? "Checkpoint tersimpan (" : "Selesai sync incremental (") +
    changedCount + " file baru/ubah, total " + finalQuestions.length + " soal) ke " + STAGING_OBJECT_PATH +
    (stoppedEarly ? ". Jalankan lagi untuk melanjutkan sisa file." : ".")
  );
  } finally {
    lock.releaseLock();
  }
}

function fetchExistingStaging(supabaseUrl, bucket, objectPath) {
  const publicUrl = supabaseUrl + "/storage/v1/object/public/" + bucket + "/" + objectPath;
  const res = UrlFetchApp.fetch(publicUrl, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return { questions: [], synced_files: {} };
  try {
    const parsed = JSON.parse(res.getContentText());
    return {
      questions: Array.isArray(parsed.questions) ? parsed.questions : [],
      synced_files: parsed.synced_files && typeof parsed.synced_files === "object" ? parsed.synced_files : {},
    };
  } catch (e) {
    return { questions: [], synced_files: {} };
  }
}

function parseFolderMetadata(folderPath, fileName) {
  const combined = (folderPath + " " + fileName).toUpperCase();
  let level = "";
  if (combined.indexOf("SMA") !== -1) level = "SMA";
  else if (combined.indexOf("SMP") !== -1) level = "SMP";
  else if (combined.indexOf("SD") !== -1) level = "SD";

  const grades = [];
  const rangeMatch = combined.match(/KELAS\s*(\d{1,2})\s*[-–]\s*(\d{1,2})/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    for (let g = Math.min(start, end); g <= Math.max(start, end); g++) {
      if (g >= 1 && g <= 12) grades.push(g);
    }
  } else {
    const singleMatch = combined.match(/KELAS\s*(\d{1,2})/);
    if (singleMatch) {
      const g = parseInt(singleMatch[1], 10);
      if (g >= 1 && g <= 12) grades.push(g);
    }
  }

  if (!level && grades.length > 0) {
    const first = grades[0];
    level = first <= 6 ? "SD" : first <= 9 ? "SMP" : "SMA";
  }

  return { level: level, grades: grades };
}

function applyFolderGrade(item, meta) {
  const copy = Object.assign({}, item);
  const rawSubj = String(copy.subject || "").toLowerCase();
  const rawCat = String(copy.category || "").toLowerCase();
  if (rawCat.indexOf("jawa") !== -1 || rawSubj.indexOf("jawa") !== -1) copy.subject = "Bahasa Jawa";
  else if (rawCat.indexOf("arab") !== -1 || rawSubj.indexOf("arab") !== -1) copy.subject = "Bahasa Arab";
  else if (rawCat.indexOf("pjok") !== -1 || rawCat.indexOf("penjas") !== -1 || rawSubj.indexOf("pjok") !== -1) copy.subject = "PJOK";
  else if (rawCat.indexOf("seni") !== -1 || rawSubj.indexOf("seni") !== -1) copy.subject = "Seni Budaya";
  else if (rawCat.indexOf("prakarya") !== -1 || rawSubj.indexOf("prakarya") !== -1) copy.subject = "Prakarya";

  if (meta.grades.length > 0) {
    copy.grades = meta.grades;
    const rawGrade = parseInt(copy.grade, 10);
    copy.grade = meta.grades.indexOf(rawGrade) !== -1 ? rawGrade : meta.grades[0];
  } else if (meta.level) {
    const rawGrade = parseInt(copy.grade, 10);
    if (meta.level === "SD" && (isNaN(rawGrade) || rawGrade < 1 || rawGrade > 6)) copy.grade = 4;
    if (meta.level === "SMP" && (isNaN(rawGrade) || rawGrade < 7 || rawGrade > 9)) copy.grade = 8;
    if (meta.level === "SMA" && (isNaN(rawGrade) || rawGrade < 10 || rawGrade > 12)) copy.grade = 10;
  }
  if (meta.level) copy.level = meta.level;
  return copy;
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

function extractQuestionsWithGemini(text, fileName, folderPath, meta, apiKey) {
  const locationInfo = folderPath ? folderPath + "/" + fileName : fileName;
  const gradeHint = meta.grades.length > 0 ? meta.grades.join(", ") : (meta.level === "SD" ? "1-6" : meta.level === "SMP" ? "7-9" : meta.level === "SMA" ? "10-12" : "1-12");
  const prompt =
    "Ekstrak semua soal pilihan ganda dari teks dokumen berikut (" + locationInfo + ") menjadi JSON array.\n" +
    "Aturan wajib grade (kelas): tentukan field \"grade\" sebagai angka bulat di kisaran [" + gradeHint + "] sesuai lokasi folder dan materi.\n" +
    "Aturan wajib subject: pilih nama mata pelajaran yang paling akurat sesuai isi soal (jika soal berbahasa Jawa/aksara Jawa, wajib isi \"Bahasa Jawa\", bukan \"Bahasa Indonesia\").\n" +
    "Format tiap item: {\"id\":\"...\",\"subject\":\"Matematika|Bahasa Inggris|Bahasa Indonesia|Bahasa Jawa|Bahasa Arab|IPA|IPAS|IPS|PAI|PPKn|PJOK|Seni Budaya|Prakarya|Informatika|Fisika|Kimia|Biologi|Ekonomi|Geografi|Sosiologi|Sejarah\",\"grade\":" + (meta.grades[0] || 8) + ",\"chapter\":\"...\",\"category\":\"...\",\"difficulty\":\"Mudah|Sedang|Sulit\",\"question\":\"...\",\"options\":{\"A\":\"...\",\"B\":\"...\",\"C\":\"...\",\"D\":\"...\"},\"correct_answer\":\"A\",\"explanation\":\"...\"}.\n" +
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