import React, { createContext, useCallback, useContext, useState, useEffect, useRef } from "react";
import { ModeLatihan, SesiLatihan, SoalQuiz, JawabanUser } from "../types/quiz";
import { uniqueQuestions } from "../services/learningIntegrity";
import { useAuth } from "./AuthContext";
import { kirimHasilTertunda } from "../services/bimbinganApi";
import { getRemoteMathQuestions } from "../services/referenceQuestionBank";
import { getToken } from "../services/apiClient";
import { newRequestId } from "../services/sessionId";
import { answersFromServer, clearDrafts, flushDrafts, pendingAnswers, queueDraft, timedCbtApi, type TimedCbt } from "../services/timedCbtApi";

interface QuizContextType {
  currentSession: SesiLatihan | null;
  isRestoringSession: boolean;
  draftError: string | null;
  syncDraft: () => Promise<void>;
  startTimedSession: (jumlahSoal: number, tingkat: SesiLatihan["tingkat"], source?: SesiLatihan) => Promise<SesiLatihan>;
  startSession: (
    mode: ModeLatihan,
    jumlahSoal?: number,
    tingkat?: "SD" | "SMP" | "SMA",
    customQuestions?: SoalQuiz[],
    customMapel?: string,
    customSubjek?: string
  ) => SesiLatihan;
  startRemedialSession: (tingkat?: "SD" | "SMP" | "SMA", customTopik?: string) => SesiLatihan;
  answerQuestion: (soalId: number, opsiIndex: number) => void;
  toggleRaguRagu: (soalId: number) => void;
  decrementTimer: () => void;
  finishSession: (isViolationAutoSubmit?: boolean, totalPelanggaran?: number) => Promise<SesiLatihan>;
  restartSession: () => Promise<SesiLatihan>;
  clearSession: () => void;
}

// Bank Soal Standard SMP sesuai PRD dan DataRepository
// Bank soal Biologi lokal dihapus; soal default mengacu ke dataset remote Matematika
const STORAGE_KEY_MISTAKES = "soalku_mistake_history";
const STORAGE_KEY_WRONG_QUESTIONS = "soalku_wrong_questions_bank";

const generateVocabularyDrills = (tingkat: "SD" | "SMP" | "SMA"): SoalQuiz[] => {
  if (tingkat === "SD") {
    return [
      {
        id: 70001,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Benda Sekitar",
        pertanyaan: "What is the English word for 'buku catatan'?",
        opsi: [
          { label: "A", teks: "Notebook" },
          { label: "B", teks: "Eraser" },
          { label: "C", teks: "Ruler" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Buku catatan dalam Bahasa Inggris adalah notebook.",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Mengingat kosa kata alat tulis.",
      },
      {
        id: 70002,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Hewan",
        pertanyaan: "Which animal can swim gracefully in the river?",
        opsi: [
          { label: "A", teks: "A fish" },
          { label: "B", teks: "A cat" },
          { label: "C", teks: "A rabbit" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Ikan (fish) berenang di air.",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Mengingat kosa kata hewan.",
      },
      {
        id: 70003,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Lawan Kata",
        pertanyaan: "What is the opposite (lawan kata) of 'big'?",
        opsi: [
          { label: "A", teks: "Small" },
          { label: "B", teks: "Tall" },
          { label: "C", teks: "Heavy" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Lawan kata dari big (besar) adalah small (kecil).",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Pasangan antonim dasar.",
      },
      {
        id: 70004,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Ungkapan Santun",
        pertanyaan: "When your mother gives you a delicious cake, you say...",
        opsi: [
          { label: "A", teks: "Thank you, Mom" },
          { label: "B", teks: "Good night" },
          { label: "C", teks: "I am sorry" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Ucapkan 'Thank you' ketika menerima kebaikan atau hadiah.",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Ungkapan terima kasih sehari-hari.",
      },
      {
        id: 70005,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Anggota Tubuh",
        pertanyaan: "We use our ears to...",
        opsi: [
          { label: "A", teks: "Hear sounds" },
          { label: "B", teks: "See colors" },
          { label: "C", teks: "Smell soup" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Telinga (ears) digunakan untuk mendengar suara (hear sounds).",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Fungsi panca indra.",
      },
      {
        id: 70006,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Profesi",
        pertanyaan: "A person who helps sick people in a clinic or hospital is a...",
        opsi: [
          { label: "A", teks: "Doctor" },
          { label: "B", teks: "Farmer" },
          { label: "C", teks: "Pilot" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Dokter (doctor) merawat orang yang sakit di rumah sakit.",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Kosa kata profesi pekerjaan.",
      },
      {
        id: 70007,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Warna",
        pertanyaan: "The color of fresh healthy grass is...",
        opsi: [
          { label: "A", teks: "Green" },
          { label: "B", teks: "Purple" },
          { label: "C", teks: "Orange" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Rumput segar berwarna hijau (green).",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Kosa kata warna alam.",
      },
      {
        id: 70008,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Buah",
        pertanyaan: "Which of the following is a delicious sweet fruit?",
        opsi: [
          { label: "A", teks: "Banana" },
          { label: "B", teks: "Table" },
          { label: "C", teks: "Pencil" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Pisang (banana) adalah buah.",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Kosa kata makanan dan buah.",
      },
      {
        id: 70009,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Emosi",
        pertanyaan: "The opposite of 'sad' is...",
        opsi: [
          { label: "A", teks: "Happy" },
          { label: "B", teks: "Angry" },
          { label: "C", teks: "Sleepy" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Lawan kata dari sad (sedih) adalah happy (gembira).",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Kata sifat perasaan/emosi.",
      },
      {
        id: 70010,
        tingkat: "SD",
        bagianMateriId: 701,
        topik: "Vocabulary - Waktu",
        pertanyaan: "When meeting a teacher at 10:00 AM, you say...",
        opsi: [
          { label: "A", teks: "Good morning" },
          { label: "B", teks: "Good night" },
          { label: "C", teks: "Goodbye" },
        ],
        kunciJawabanIndex: 0,
        pembahasan: "Pukul 10:00 pagi menggunakan sapaan Good morning.",
        kesulitan: "MUDAH",
        insightKelemahan: "Target Remedial Vocabulary: Sapaan berdasarkan waktu.",
      },
    ];
  }

  return [
    {
      id: 80001,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Contextual Meaning",
      pertanyaan: "The city experienced rapid industrial growth. The word 'rapid' is closest in meaning to...",
      opsi: [
        { label: "A", teks: "fast and quick" },
        { label: "B", teks: "very slow" },
        { label: "C", teks: "boring and dull" },
        { label: "D", teks: "extremely heavy" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "'Rapid' berarti cepat atau pesat (fast and quick).",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Pemahaman sinonim kontekstual.",
    },
    {
      id: 80002,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Antonyms",
      pertanyaan: "What is the antonym (opposite meaning) of the word 'generous'?",
      opsi: [
        { label: "A", teks: "Stingy" },
        { label: "B", teks: "Polite" },
        { label: "C", teks: "Honest" },
        { label: "D", teks: "Helpful" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Generous (dermawan) berlawanan dengan stingy (pelit).",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Pasangan antonim kata sifat kepribadian.",
    },
    {
      id: 80003,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Phrasal Verbs",
      pertanyaan: "The school committee had to ___ the sports tournament because of heavy rainfall.",
      opsi: [
        { label: "A", teks: "postpone" },
        { label: "B", teks: "continue" },
        { label: "C", teks: "celebrate" },
        { label: "D", teks: "applaud" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Postpone berarti menunda kegiatan (put off).",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Kata kerja formal dalam konteks.",
    },
    {
      id: 80004,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Phrasal Verbs",
      pertanyaan: "She always helps her mother to 'look after' her younger siblings. 'Look after' means...",
      opsi: [
        { label: "A", teks: "to take care of" },
        { label: "B", teks: "to search for" },
        { label: "C", teks: "to ignore" },
        { label: "D", teks: "to look at mirror" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "'Look after' berarti merawat atau mengasuh (to take care of).",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Pemahaman makna idiomatis phrasal verb.",
    },
    {
      id: 80005,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Adjectives",
      pertanyaan: "After climbing the mountain for seven hours, the hikers were completely 'exhausted'. 'Exhausted' means...",
      opsi: [
        { label: "A", teks: "extremely tired and fatigued" },
        { label: "B", teks: "very energetic" },
        { label: "C", teks: "cheerful and happy" },
        { label: "D", teks: "feeling cold" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "'Exhausted' berarti sangat lelah (extremely tired).",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Kata sifat intensitas tinggi.",
    },
    {
      id: 80006,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Everyday Expressions",
      pertanyaan: "Which of the following is the most polite expression to request someone's assistance?",
      opsi: [
        { label: "A", teks: "Could you please assist me with this calculation?" },
        { label: "B", teks: "Hey, do this right now!" },
        { label: "C", teks: "Give me your work!" },
        { label: "D", teks: "I demand your help immediately!" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "'Could you please assist me...' adalah permohonan bantuan paling santun.",
      kesulitan: "MUDAH",
      insightKelemahan: "Target Remedial Vocabulary: Politeness and polite requests.",
    },
    {
      id: 80007,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Synonyms",
      pertanyaan: "The visitors marveled at the 'enormous' ancient stone temple. 'Enormous' is synonymous with...",
      opsi: [
        { label: "A", teks: "gigantic and huge" },
        { label: "B", teks: "tiny and miniature" },
        { label: "C", teks: "narrow and deep" },
        { label: "D", teks: "rough and sharp" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Enormous bermakna luar biasa besar / raksasa (gigantic / huge).",
      kesulitan: "MUDAH",
      insightKelemahan: "Target Remedial Vocabulary: Kosa kata deskriptif ukuran.",
    },
    {
      id: 80008,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Apology Expressions",
      pertanyaan: "You accidentally spilled water on your classmate's notebook. What should you immediately say?",
      opsi: [
        { label: "A", teks: "I am terribly sorry, let me help you dry it." },
        { label: "B", teks: "You are welcome!" },
        { label: "C", teks: "Congratulations on your notes!" },
        { label: "D", teks: "Good afternoon, nice to meet you." },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Ungkapan permohonan maaf atas ketidaksengajaan adalah 'I am terribly sorry'.",
      kesulitan: "MUDAH",
      insightKelemahan: "Target Remedial Vocabulary: Ungkapan permintaan maaf sosial.",
    },
    {
      id: 80009,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Professions",
      pertanyaan: "A professional who designs blueprints for modern houses and bridges is an...",
      opsi: [
        { label: "A", teks: "architect" },
        { label: "B", teks: "author" },
        { label: "C", teks: "artist" },
        { label: "D", teks: "accountant" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Architect (arsitek) adalah profesi yang merancang denah dan konstruksi bangunan.",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Kosa kata seputar profesi keahlian.",
    },
    {
      id: 80010,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Context Clues",
      pertanyaan: "A delivery box marked with 'FRAGILE' warning sticker indicates that the contents are...",
      opsi: [
        { label: "A", teks: "easily broken or damaged" },
        { label: "B", teks: "extremely heavy in weight" },
        { label: "C", teks: "dangerous and poisonous" },
        { label: "D", teks: "delicious to consume" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "'Fragile' berarti barang mudah pecah atau rusak jika terjatuh.",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Membaca tanda petunjuk kemasan publik.",
    },
    {
      id: 80011,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Synonyms",
      pertanyaan: "The young soldier showed a 'courageous' attitude during the rescue mission. 'Courageous' means...",
      opsi: [
        { label: "A", teks: "brave and fearless" },
        { label: "B", teks: "timid and shy" },
        { label: "C", teks: "proud and arrogant" },
        { label: "D", teks: "weak and nervous" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Courageous adalah sinonim dari brave (pemberani / berani).",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Kata sifat keberanian.",
    },
    {
      id: 80012,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Antonyms",
      pertanyaan: "The train will 'depart' from platform 3 at 08:30 AM. What is the antonym of 'depart'?",
      opsi: [
        { label: "A", teks: "Arrive" },
        { label: "B", teks: "Leave" },
        { label: "C", teks: "Move" },
        { label: "D", teks: "Travel" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Depart (berangkat) berlawanan dengan arrive (tiba / sampai).",
      kesulitan: "MUDAH",
      insightKelemahan: "Target Remedial Vocabulary: Istilah transportasi umum.",
    },
    {
      id: 80013,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Adjectives",
      pertanyaan: "The fresh morning air in the pine forest is invigorating and clean. The opposite of 'fresh' is...",
      opsi: [
        { label: "A", teks: "polluted and stale" },
        { label: "B", teks: "sweet" },
        { label: "C", teks: "warm" },
        { label: "D", teks: "breezy" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Lawan dari fresh (segar) adalah polluted (tercemar / basi).",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Kosa kata lingkungan dan kondisi alam.",
    },
    {
      id: 80014,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Public Places",
      pertanyaan: "A public building where valuable artifacts and historic artworks are curated is a...",
      opsi: [
        { label: "A", teks: "museum" },
        { label: "B", teks: "pharmacy" },
        { label: "C", teks: "warehouse" },
        { label: "D", teks: "gymnasium" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Museum adalah tempat memamerkan benda bersejarah dan artefak seni.",
      kesulitan: "MUDAH",
      insightKelemahan: "Target Remedial Vocabulary: Kosa kata fasilitas umum bersejarah.",
    },
    {
      id: 80015,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Verbs",
      pertanyaan: "Regular exercise and adequate sleep can 'enhance' your immune system. 'Enhance' means...",
      opsi: [
        { label: "A", teks: "improve and strengthen" },
        { label: "B", teks: "destroy and weaken" },
        { label: "C", teks: "replace" },
        { label: "D", teks: "prevent" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "'Enhance' berarti meningkatkan atau memperkuat (improve and strengthen).",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Kata kerja kognitif tingkat lanjut.",
    },
    {
      id: 80016,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Response Expressions",
      pertanyaan: "Rian: 'Could I borrow your pencil sharpener?' - Dina: 'Sure, ___.'",
      opsi: [
        { label: "A", teks: "here you are" },
        { label: "B", teks: "I disagree" },
        { label: "C", teks: "no way at all" },
        { label: "D", teks: "see you next time" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "'Here you are' adalah frasa santun saat menyerahkan benda yang dipinjam.",
      kesulitan: "MUDAH",
      insightKelemahan: "Target Remedial Vocabulary: Ungkapan transaksi meminjam barang.",
    },
    {
      id: 80017,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Historical Context",
      pertanyaan: "Archaeologists discovered ancient pottery dating back two thousand years. 'Ancient' means...",
      opsi: [
        { label: "A", teks: "belonging to very distant past" },
        { label: "B", teks: "brand new model" },
        { label: "C", teks: "futuristic and digital" },
        { label: "D", teks: "cheap and worthless" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Ancient berarti kuno / berasal dari masa lampau ribuan tahun lalu.",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Kosa kata kronologis waktu sejarah.",
    },
    {
      id: 80018,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Community Helpers",
      pertanyaan: "A brave public worker whose primary duty is combating hazardous blazes and fires is a...",
      opsi: [
        { label: "A", teks: "firefighter" },
        { label: "B", teks: "mechanic" },
        { label: "C", teks: "carpenter" },
        { label: "D", teks: "fisherman" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Firefighter (pemadam kebakaran) bertugas memadamkan api.",
      kesulitan: "MUDAH",
      insightKelemahan: "Target Remedial Vocabulary: Nama profesi pelayanan darurat.",
    },
    {
      id: 80019,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Idiomatic Expressions",
      pertanyaan: "'The English quiz was a piece of cake for Anita because she had studied well.' The idiom 'a piece of cake' means...",
      opsi: [
        { label: "A", teks: "very easy and effortless" },
        { label: "B", teks: "delicious sweet bakery" },
        { label: "C", teks: "confusing and difficult" },
        { label: "D", teks: "taking too much time" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "Idiom 'a piece of cake' berarti sesuatu yang sangat mudah dikerjakan.",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Idiom umum Bahasa Inggris.",
    },
    {
      id: 80020,
      tingkat: "SMP",
      bagianMateriId: 801,
      topik: "Vocabulary - Contextual Adjectives",
      pertanyaan: "Students must always be ___ and attentive when conducting chemical experiments in the laboratory.",
      opsi: [
        { label: "A", teks: "cautious and careful" },
        { label: "B", teks: "reckless and noisy" },
        { label: "C", teks: "careless" },
        { label: "D", teks: "sleepy and lazy" },
      ],
      kunciJawabanIndex: 0,
      pembahasan: "'Cautious and careful' (berhati-hati) adalah sikap yang wajib saat praktikum.",
      kesulitan: "SEDANG",
      insightKelemahan: "Target Remedial Vocabulary: Kata sifat kewaspadaan kontekstual.",
    },
  ];
};

// Data awal kelemahan adaptif siswa (Use Case 3 & 10 PRD)
const INITIAL_MISTAKE_MAP: Record<number, { countSalah: number; lastSalahAt: number }> = {
  // SMP: Enzim Lambung (ID 7), Bilik Kiri (ID 9), Katup Aorta (ID 10)
  7: { countSalah: 3, lastSalahAt: Date.now() - 1000 * 60 * 60 },
  9: { countSalah: 2, lastSalahAt: Date.now() - 1000 * 60 * 120 },
  10: { countSalah: 2, lastSalahAt: Date.now() - 1000 * 60 * 180 },
  // SD: Bagian Tumbuhan (ID 101, 102), Matematika (ID 105)
  101: { countSalah: 3, lastSalahAt: Date.now() - 1000 * 60 * 30 },
  102: { countSalah: 2, lastSalahAt: Date.now() - 1000 * 60 * 60 },
  105: { countSalah: 2, lastSalahAt: Date.now() - 1000 * 60 * 90 },
};

const QuizContext = createContext<QuizContextType | undefined>(undefined);

function timedOwner(session: SesiLatihan | null) {
  return session?.waktuBerakhir !== undefined && session.ownerId && session.syncId
    ? { ownerId: session.ownerId, syncId: session.syncId }
    : null;
}

function secondsLeft(session: SesiLatihan) {
  const deadline = session.waktuBerakhir ?? (session.waktuMulai + session.totalDetik * 1000);
  return Math.max(0, Math.ceil((deadline - Date.now() - (session.selisihWaktuServer ?? 0)) / 1000));
}

function fromTimedServer(data: TimedCbt, ownerId: string): SesiLatihan {
  const { id, tingkat, mapel, subjek, daftarSoal } = data;
  const owner = { ownerId, syncId: id };
  if (data.selesaiAt) clearDrafts(owner);
  const jawabanMap = answersFromServer(daftarSoal, data.jawaban, data.selesaiAt ? {} : pendingAnswers(owner));
  const started = Date.parse(data.mulaiAt);
  const deadline = Date.parse(data.berakhirAt);
  const offset = Date.parse(data.serverTime) - Date.now();
  const totalBenar = data.selesaiAt ? daftarSoal.filter(({ id, kunciJawabanIndex }) =>
    jawabanMap[id].selectedOpsiIndex === kunciJawabanIndex).length : 0;

  return {
    ...owner,
    idSesi: `#CBT-${tingkat}-${id.slice(0, 8)}`,
    mode: "BERWAKTU",
    tingkat, mapel, subjek, daftarSoal, jawabanMap,
    waktuMulai: started,
    waktuBerakhir: deadline,
    selisihWaktuServer: offset,
    waktuDetikSisa: Math.max(0, Math.ceil((deadline - Date.now() - offset) / 1000)),
    totalDetik: (deadline - started) / 1000,
    waktuSelesai: data.selesaiAt ? Date.parse(data.selesaiAt) : undefined,
    status: data.selesaiAt ? "SELESAI" : "BERLANGSUNG",
    totalDijawab: Object.values(jawabanMap).filter((answer) => answer.selectedOpsiIndex !== null).length,
    totalRagu: Object.values(jawabanMap).filter((answer) => answer.isRaguRagu).length,
    totalBenar,
    totalSalah: data.selesaiAt ? daftarSoal.length - totalBenar : 0,
    skor: Math.round((totalBenar / daftarSoal.length) * 100),
    streakBenar: 4,
    xpDidapat: data.selesaiAt && !data.isAutoSubmitPelanggaran ? 50 + totalBenar * 30 : 0,
    totalPelanggaran: data.totalPelanggaran,
    isAutoSubmitPelanggaran: data.isAutoSubmitPelanggaran,
  };
}

export const QuizProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const siswaId = user && user.role !== "guru" ? user.id : undefined;

  useEffect(() => {
    if (!siswaId) return;
    const sync = () => { void kirimHasilTertunda(siswaId); };
    sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [siswaId]);

  const [storedSession, setCurrentSession] = useState<SesiLatihan | null>(() => {
    try {
      const saved = localStorage.getItem("soalku_active_session");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const currentSession = user && (!storedSession?.ownerId || storedSession.ownerId === user.id)
    ? storedSession : null;

  const sessionRef = useRef(currentSession);
  sessionRef.current = currentSession;
  const studentRef = useRef(siswaId);
  studentRef.current = siswaId;
  const [restoredFor, setRestoredFor] = useState<string>();
  const [draftError, setDraftError] = useState<string | null>(null);
  const isRestoringSession = Boolean(siswaId && restoredFor !== siswaId);

  const syncDraft = useCallback(async () => {
    const key = timedOwner(sessionRef.current);
    if (!key || key.ownerId !== studentRef.current) return;
    try {
      await flushDrafts(key);
      if (sessionRef.current?.syncId === key.syncId) setDraftError(null);
    } catch (error) {
      if (sessionRef.current?.syncId === key.syncId) {
        setDraftError("Draf belum tersinkron. Coba lagi saat koneksi tersedia.");
      }
      throw error;
    }
  }, []);

  useEffect(() => {
    setDraftError(null);
    if (!siswaId || getToken()?.startsWith("local_token_")) {
      setRestoredFor(siswaId);
      return;
    }
    let active = true;
    const resume = async () => {
      try {
        const saved = sessionRef.current;
        if (saved && saved.mode !== "BERWAKTU") return;
        let remote = await timedCbtApi.active();
        const key = timedOwner(saved);
        if (!remote && key && saved?.status === "BERLANGSUNG") remote = await timedCbtApi.get(key.syncId);
        if (remote && active) {
          setCurrentSession(fromTimedServer(remote, siswaId));
          if (!remote.selesaiAt) {
            await flushDrafts({ ownerId: siswaId, syncId: remote.id }).catch((error) => {
              console.warn("Draf CBT tersimpan lokal tetapi belum tersinkron.", error);
              if (active) setDraftError("Draf belum tersinkron. Coba lagi saat koneksi tersedia.");
            });
          }
        }
      } catch (error) {
        console.warn("Sesi CBT Berwaktu belum dapat dimuat dari server.", error);
      } finally {
        if (active) setRestoredFor(siswaId);
      }
    };
    void resume();
    const syncOnConnect = () => void syncDraft().catch(() => {});
    window.addEventListener("online", syncOnConnect);
    return () => {
      active = false;
      window.removeEventListener("online", syncOnConnect);
    };
  }, [siswaId, syncDraft]);

  useEffect(() => {
    if (currentSession) {
      try {
        localStorage.setItem("soalku_active_session", JSON.stringify(currentSession));
      } catch (e) {
        console.error("Gagal menyimpan sesi ke localStorage", e);
      }
    } else {
      localStorage.removeItem("soalku_active_session");
    }
  }, [currentSession]);

  const prepareSession = (
    mode: ModeLatihan,
    jumlahSoal?: number,
    tingkat: "SD" | "SMP" | "SMA" = "SMP",
    customQuestions?: SoalQuiz[],
    customMapel?: string,
    customSubjek?: string
  ): SesiLatihan => {
    // Default jumlah butir soal: SD = 10 soal, SMP = 20 soal, SMA = 25 soal
    const targetCount = jumlahSoal ?? (tingkat === "SD" ? 10 : tingkat === "SMP" ? 20 : 25);
    if (targetCount < 1) throw new Error("Belum ada soal untuk latihan ini.");

    let pool: SoalQuiz[] = [];
    let detectedMapel = customMapel;
    let detectedSubjek = customSubjek;

    if (customQuestions && customQuestions.length > 0) {
      pool = [...customQuestions];
      if (!detectedMapel && pool[0]?.topik) {
        detectedMapel = pool[0].topik;
      }
    } else {
      // Periksa apakah siswa memiliki modul yang diunggah di localStorage
      try {
        const savedMateri = localStorage.getItem("soalku_materi_list");
        if (savedMateri) {
          const parsedList: any[] = JSON.parse(savedMateri);
          const relevantMateri = parsedList.filter(
            (m) => m.tingkat === tingkat && m.bagianMateri && m.bagianMateri.length > 0
          );
          if (relevantMateri.length > 0) {
            const extractedQuestions: SoalQuiz[] = [];
            relevantMateri.forEach((m) => {
              (m.bagianMateri || []).forEach((bm: any) => {
                (bm.generatedSoal || []).forEach((s: any) => {
                  extractedQuestions.push({
                    id: s.id,
                    tingkat: m.tingkat,
                    bagianMateriId: bm.id,
                    topik: bm.judulBagian || m.judul,
                    pertanyaan: s.pertanyaan,
                    opsi: (s.opsi || []).map((o: any) => ({ label: o.label, teks: o.teks })),
                    kunciJawabanIndex:
                      (s.opsi || []).findIndex((o: any) => o.isBenar) !== -1
                        ? (s.opsi || []).findIndex((o: any) => o.isBenar)
                        : 0,
                    pembahasan: s.pembahasan || `Pembahasan materi ${m.judul}.`,
                    kesulitan: s.tingkatKesulitan || "SEDANG",
                  });
                });
              });
            });

            if (extractedQuestions.length > 0) {
              pool = extractedQuestions;
              if (!detectedMapel) {
                detectedMapel = relevantMateri[0].mataPelajaran || relevantMateri[0].judul;
              }
            }
          }
        }
      } catch (err) {
        console.warn("Gagal membaca modul tersimpan untuk bank soal:", err);
      }

      if (pool.length === 0) {
        // Ambil soal Matematika langsung dari dataset remote (Google Drive / Supabase)
        const remoteMath = getRemoteMathQuestions(tingkat, targetCount, user && user.role !== "guru" ? user.grade : undefined);
        if (remoteMath.length > 0) {
          pool = remoteMath.map((ref, idx) => {
            const opsiList =
              tingkat === "SD" && ref.opsi.length > 3 ? ref.opsi.slice(0, 3) : ref.opsi;
            const correctIdx = opsiList.findIndex((o) => o.isBenar);
            return {
              id: 90000 + idx + 1,
              tingkat,
              bagianMateriId: 900,
              topik: ref.topikUtama || "Matematika",
              pertanyaan: ref.pertanyaan,
              opsi: opsiList.map((o) => ({ label: o.label, teks: o.teks })),
              kunciJawabanIndex: correctIdx !== -1 ? correctIdx : 0,
              pembahasan: ref.pembahasan,
              kesulitan: ref.tingkatKesulitan,
            };
          });
        }
        if (!detectedMapel) detectedMapel = "Matematika";
      }
    }

    // Jangan mengulang soal untuk mengisi kuota. Jumlah aktual dapat lebih sedikit.
    pool = uniqueQuestions(pool);

    // Ambil riwayat kesalahan siswa untuk mode FOKUS_KELEMAHAN
    const mistakeMap: Record<number, { countSalah: number; lastSalahAt: number }> = (() => {
      try {
        const raw = localStorage.getItem(`${STORAGE_KEY_MISTAKES}:${user?.id ?? "anonymous"}`);
        if (raw) return JSON.parse(raw);
        localStorage.setItem(`${STORAGE_KEY_MISTAKES}:${user?.id ?? "anonymous"}`, JSON.stringify(INITIAL_MISTAKE_MAP));
        return INITIAL_MISTAKE_MAP;
      } catch {
        return INITIAL_MISTAKE_MAP;
      }
    })();

    // Algoritma Strategi PRD Section 10:
    if (mode === "ACAK") {
      pool = pool.sort(() => Math.random() - 0.5);
    } else if (mode === "FOKUS_KELEMAHAN") {
      // Prioritaskan soal yang paling sering salah dijawab oleh siswa
      pool = pool.sort((a, b) => {
        const aMistake = mistakeMap[a.id]?.countSalah || 0;
        const bMistake = mistakeMap[b.id]?.countSalah || 0;
        if (bMistake !== aMistake) {
          return bMistake - aMistake; // Paling banyak salah ditaruh paling depan
        }
        const aWeak = a.insightKelemahan || a.bagianMateriId === 103 ? 1 : 0;
        const bWeak = b.insightKelemahan || b.bagianMateriId === 103 ? 1 : 0;
        if (bWeak !== aWeak) {
          return bWeak - aWeak;
        }
        const aTime = mistakeMap[a.id]?.lastSalahAt || 0;
        const bTime = mistakeMap[b.id]?.lastSalahAt || 0;
        return bTime - aTime;
      });
    }

    if (pool.length === 0) {
      throw new Error("Belum ada soal untuk sesi ini. Muat modul yang berisi soal, lalu coba lagi.");
    }
    const selectedQuestions = pool.slice(0, targetCount);

    // Timer hanya untuk mode ujian berwaktu.
    const totalWaktu = mode === "BERWAKTU" ? 900 : 0;

    const initialJawaban: Record<number, JawabanUser> = {};
    selectedQuestions.forEach((q) => {
      initialJawaban[q.id] = {
        soalId: q.id,
        selectedOpsiIndex: null,
        isRaguRagu: false,
      };
    });

    const session: SesiLatihan = {
      syncId: newRequestId(),
      ownerId: user?.id,
      idSesi: `#CBT-${tingkat}-${Math.floor(1000 + Math.random() * 9000)}`,
      mode,
      tingkat,
      mapel:
        detectedMapel ||
        (tingkat === "SD" ? "IPAS & Matematika" : "IPA Terpadu • Biologi Sistem Pencernaan"),
      subjek:
        detectedSubjek || (tingkat === "SD" ? "Kelas 4 SD" : tingkat === "SMA" ? "Kelas 10 SMA" : "Kelas 8 SMP"),
      waktuDetikSisa: totalWaktu,
      totalDetik: totalWaktu,
      daftarSoal: selectedQuestions,
      jawabanMap: initialJawaban,
      status: "BERLANGSUNG",
      skor: 0,
      totalBenar: 0,
      totalSalah: 0,
      totalRagu: 0,
      totalDijawab: 0,
      streakBenar: 4, // Initial display streak
      xpDidapat: 0,
      waktuMulai: Date.now(),
    };

    return session;
  };

  const startSession: QuizContextType["startSession"] = (...args) => {
    const session = prepareSession(...args);
    setCurrentSession(session);
    return session;
  };

  const startTimedSession: QuizContextType["startTimedSession"] = async (jumlahSoal, tingkat, source) => {
    const token = getToken();
    const args = ["BERWAKTU", jumlahSoal, tingkat, source?.daftarSoal, source?.mapel, source?.subjek] as const;
    if (token?.startsWith("local_token_")) return startSession(...args);
    if (!siswaId || !token) throw new Error("Masuk sebagai siswa untuk memulai CBT Berwaktu.");
    // A browser with no local question bank must still be able to resume a server session.
    let remote = await timedCbtApi.active();
    if (!remote) {
      const session = prepareSession(...args);
      remote = await timedCbtApi.start(session.syncId!, session);
    }
    if (siswaId !== studentRef.current) throw new Error("Akun siswa telah berubah.");
    const session = fromTimedServer(remote, siswaId);
    setCurrentSession(session);
    const key = timedOwner(session);
    if (key && Object.keys(pendingAnswers(key)).length > 0) {
      void flushDrafts(key).catch((error) => {
        console.warn("Gagal menyinkronkan draf CBT.", error);
        if (studentRef.current === key.ownerId) setDraftError("Draf belum tersinkron. Coba lagi saat koneksi tersedia.");
      });
    } else {
      setDraftError(null);
    }
    return session;
  };

  const answerQuestion = (soalId: number, opsiIndex: number) => {
    const session = sessionRef.current;
    if (!session || session.status === "SELESAI" || (session.mode === "BERWAKTU" && secondsLeft(session) === 0)) return;
    const owner = timedOwner(session);
    if (owner) {
      queueDraft(owner, soalId, { selectedOpsiIndex: opsiIndex });
      void syncDraft().catch(() => {});
    }
    setCurrentSession((prev) => {
      if (!prev || prev.status === "SELESAI") return prev;

      const currentJawaban = prev.jawabanMap[soalId] || {
        soalId,
        selectedOpsiIndex: null,
        isRaguRagu: false,
      };

      const updatedJawabanMap = {
        ...prev.jawabanMap,
        [soalId]: {
          ...currentJawaban,
          selectedOpsiIndex: opsiIndex,
        },
      };

      const totalDijawab = Object.values(updatedJawabanMap).filter(
        (j) => j.selectedOpsiIndex !== null
      ).length;

      return {
        ...prev,
        jawabanMap: updatedJawabanMap,
        totalDijawab,
      };
    });
  };

  const toggleRaguRagu = (soalId: number) => {
    const session = sessionRef.current;
    if (!session || session.status === "SELESAI" || (session.mode === "BERWAKTU" && secondsLeft(session) === 0)) return;
    const owner = timedOwner(session);
    const isRaguRagu = !session.jawabanMap[soalId]?.isRaguRagu;
    if (owner) {
      queueDraft(owner, soalId, { isRaguRagu });
      void syncDraft().catch(() => {});
    }
    setCurrentSession((prev) => {
      if (!prev || prev.status === "SELESAI") return prev;

      const current = prev.jawabanMap[soalId] || {
        soalId,
        selectedOpsiIndex: null,
        isRaguRagu: false,
      };

      const updated = {
        ...current,
        isRaguRagu,
      };

      const updatedMap = {
        ...prev.jawabanMap,
        [soalId]: updated,
      };

      const totalRagu = Object.values(updatedMap).filter((j) => j.isRaguRagu).length;

      return {
        ...prev,
        jawabanMap: updatedMap,
        totalRagu,
      };
    });
  };

  const decrementTimer = useCallback(() => {
    setCurrentSession((prev) => {
      if (!prev || prev.status === "SELESAI" || prev.mode !== "BERWAKTU") return prev;
      const remaining = secondsLeft(prev);
      return remaining === prev.waktuDetikSisa ? prev : { ...prev, waktuDetikSisa: remaining };
    });
  }, []);

  const finishSessionInternal = (
    session: SesiLatihan,
    isViolationAutoSubmit?: boolean,
    totalPelanggaran?: number
  ): SesiLatihan => {
    let benar = 0;
    let salah = 0;

    const mistakeMap: Record<number, { countSalah: number; lastSalahAt: number }> = (() => {
      try {
        const raw = localStorage.getItem(`${STORAGE_KEY_MISTAKES}:${user?.id ?? "anonymous"}`);
        return raw ? JSON.parse(raw) : { ...INITIAL_MISTAKE_MAP };
      } catch {
        return { ...INITIAL_MISTAKE_MAP };
      }
    })();

    const studentGrade = user && user.role !== "guru" ? user.grade : undefined;
    const wrongQuestions: SoalQuiz[] = [];
    session.daftarSoal.forEach((soal) => {
      const jawaban = session.jawabanMap[soal.id];
      if (jawaban && jawaban.selectedOpsiIndex === soal.kunciJawabanIndex) {
        benar++;
      } else {
        salah++;
        wrongQuestions.push({ ...soal, kelas: soal.kelas ?? studentGrade, mapel: session.mapel });
        // Soal salah atau belum dijawab dicatat ke riwayat kelemahan siswa
        const curr = mistakeMap[soal.id]?.countSalah || 0;
        mistakeMap[soal.id] = {
          countSalah: curr + 1,
          lastSalahAt: Date.now(),
        };
      }
    });

    try {
      localStorage.setItem(`${STORAGE_KEY_MISTAKES}:${user?.id ?? "anonymous"}`, JSON.stringify(mistakeMap));
      localStorage.setItem(`${STORAGE_KEY_WRONG_QUESTIONS}:${user?.id ?? "anonymous"}`, JSON.stringify(wrongQuestions));
    } catch (e) {
      console.error("Gagal menyimpan riwayat kesalahan soal", e);
    }

    const total = session.daftarSoal.length;
    const skor = total > 0 ? Math.round((benar / total) * 100) : 0;
    const xp = isViolationAutoSubmit ? 0 : benar * 30 + 50;

    const completedSession: SesiLatihan = {
      ...session,
      status: "SELESAI",
      skor,
      totalBenar: benar,
      totalSalah: salah,
      totalDijawab: Object.values(session.jawabanMap).filter((j) => j.selectedOpsiIndex !== null).length,
      totalRagu: Object.values(session.jawabanMap).filter((j) => j.isRaguRagu).length,
      xpDidapat: xp,
      waktuSelesai: Date.now(),
      isAutoSubmitPelanggaran: isViolationAutoSubmit || false,
      totalPelanggaran: totalPelanggaran !== undefined ? totalPelanggaran : (session.totalPelanggaran || 0),
    };

    return completedSession;
  };

  const finishSession: QuizContextType["finishSession"] = async (isViolationAutoSubmit = false, totalPelanggaran = 0) => {
    const session = sessionRef.current;
    if (!session) throw new Error("Tidak ada sesi ujian aktif");
    if (session.status === "SELESAI") return session;
    const owner = timedOwner(session);
    let finished: SesiLatihan;
    if (owner) {
      const token = getToken();
      await syncDraft();
      if (!token || token !== getToken() || owner.ownerId !== studentRef.current) {
        throw new Error("Masuk kembali untuk mengumpulkan CBT.");
      }
      const remote = await timedCbtApi.finish(owner.syncId, isViolationAutoSubmit, totalPelanggaran);
      if (owner.ownerId !== studentRef.current) throw new Error("Akun siswa telah berubah.");
      finished = fromTimedServer(remote, owner.ownerId);
      // Record weakness history from the answers the server accepted.
      finishSessionInternal(finished, finished.isAutoSubmitPelanggaran, finished.totalPelanggaran);
    } else {
      finished = finishSessionInternal(session, isViolationAutoSubmit, totalPelanggaran);
    }
    setCurrentSession(finished);
    return finished;
  };

  const restartSession = async (): Promise<SesiLatihan> => {
    if (!currentSession) throw new Error("Tidak ada sesi untuk diulang");
    if (currentSession.mode === "BERWAKTU") {
      return startTimedSession(currentSession.daftarSoal.length, currentSession.tingkat, currentSession);
    }
    return startSession(
      currentSession.mode,
      currentSession.daftarSoal.length,
      currentSession.tingkat,
      currentSession.daftarSoal,
      currentSession.mapel,
      currentSession.subjek
    );
  };

  const startRemedialSession = (
    tingkat: "SD" | "SMP" | "SMA" = "SMP",
    customTopik?: string
  ): SesiLatihan => {
    let wrongQuestions: SoalQuiz[] = [];
    try {
      const raw = localStorage.getItem(`${STORAGE_KEY_WRONG_QUESTIONS}:${user?.id ?? "anonymous"}`);
      if (raw) {
        wrongQuestions = JSON.parse(raw);
      }
    } catch (e) {
      console.warn("Gagal membaca soal salah:", e);
    }

    // Filter ketat per jenjang dan kelas siswa agar soal dari kelas lain tidak bercampur
    const studentGrade = user && user.role !== "guru" ? user.grade : undefined;
    const byLevel = wrongQuestions.filter(
      (q) => q.tingkat === tingkat && (!studentGrade || !q.kelas || q.kelas === studentGrade)
    );
    const topicLower = (customTopik || "").trim().toLowerCase();
    const byTopic = topicLower
      ? byLevel.filter(
          (q) =>
            (q.topik || "").toLowerCase().includes(topicLower) ||
            topicLower.includes((q.topik || "").toLowerCase())
        )
      : [];
    const matchedWrong = topicLower ? byTopic : byLevel;

    let detectedTopic = customTopik || "";
    if (!detectedTopic && matchedWrong.length > 0) {
      detectedTopic = matchedWrong[0].topik || "";
    }

    const combinedWrongText = (
      detectedTopic + " " + matchedWrong.map((q) => q.pertanyaan + " " + q.topik).join(" ")
    ).toLowerCase();

    const isVocabWeakness =
      combinedWrongText.includes("vocab") ||
      combinedWrongText.includes("meaning") ||
      combinedWrongText.includes("synonym") ||
      combinedWrongText.includes("antonym") ||
      combinedWrongText.includes("greeting") ||
      combinedWrongText.includes("expression") ||
      combinedWrongText.includes("kosa kata") ||
      combinedWrongText.includes("inggris");

    // Gunakan tepat sejumlah soal yang keliru agar jumlah dan mapel remedial sesuai kesalahan siswa
    let remedialPool: SoalQuiz[] = matchedWrong.map((q, idx) => ({
      ...q,
      id: q.id + 50000 + idx,
      insightKelemahan: `Target Remedial: Evaluasi butir soal yang sebelumnya belum tepat dijawab.`,
    }));

    // Hanya tambahkan latihan vocab Bahasa Inggris jika topik remedialnya memang Bahasa Inggris dan pool kosong
    if (remedialPool.length === 0 && isVocabWeakness) {
      remedialPool = generateVocabularyDrills(tingkat);
    }

    if (remedialPool.length === 0) throw new Error("Belum ada soal salah untuk topik ini di perangkat ini. Coba latihan materi terlebih dahulu.");
    const targetCount = remedialPool.length;
    const subjectTitle = isVocabWeakness
      ? "Vocabulary & Daily Expressions (Bahasa Inggris)"
      : detectedTopic || "Materi Remedial Adaptif";
    const kelasLabel =
      tingkat === "SD" ? "Kelas 4 SD" : tingkat === "SMP" ? "Kelas 8 SMP" : "Kelas 10 SMA";

    return startSession(
      "FOKUS_KELEMAHAN",
      targetCount,
      tingkat,
      remedialPool,
      matchedWrong[0]?.mapel || (isVocabWeakness ? "Bahasa Inggris" : currentSession?.mapel || "Latihan Adaptif"),
      `${kelasLabel} • Remedial ${subjectTitle}`
    );
  };

  const clearSession = () => {
    setCurrentSession(null);
    localStorage.removeItem("soalku_active_session");
  };

  return (
    <QuizContext.Provider
      value={{
        currentSession,
        isRestoringSession,
        draftError,
        syncDraft,
        startTimedSession,
        startSession,
        startRemedialSession,
        answerQuestion,
        toggleRaguRagu,
        decrementTimer,
        finishSession,
        restartSession,
        clearSession,
      }}
    >
      {children}
    </QuizContext.Provider>
  );
};

export const useQuiz = () => {
  const context = useContext(QuizContext);
  if (!context) {
    throw new Error("useQuiz harus digunakan di dalam QuizProvider");
  }
  return context;
};
