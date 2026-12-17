import React, { useState, useEffect } from "react";
import {
  BookOpen,
  Sparkles,
  Check,
  FileUp,
  Target,
  GraduationCap,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  RotateCcw,
  Layers,
} from "lucide-react";

interface InteractiveBook3DProps {
  onStartClick?: () => void;
}

export const InteractiveBook3D: React.FC<InteractiveBook3DProps> = ({ onStartClick }) => {
  // flippedCount: 0 = closed cover, 1 = spread 1 (Inside Cover + Ringkasan),
  // 2 = spread 2 (Soal Adaptif + Remedial), 3 = spread 3 (Dasbor Guru + Penutup)
  const [flippedCount, setFlippedCount] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isHovered, setIsHovered] = useState<boolean>(false);

  const totalSheets = 3;

  useEffect(() => {
    if (!isPlaying || isHovered) return;
    const delay = flippedCount === 0 ? 1500 : 2800;
    const timer = setTimeout(() => {
      setFlippedCount((prev) => (prev >= totalSheets ? 0 : prev + 1));
    }, delay);
    return () => clearTimeout(timer);
  }, [flippedCount, isPlaying, isHovered]);

  const handleNext = () => {
    setIsPlaying(false);
    setFlippedCount((prev) => (prev < totalSheets ? prev + 1 : 0));
  };

  const handlePrev = () => {
    setIsPlaying(false);
    setFlippedCount((prev) => (prev > 0 ? prev - 1 : 0));
  };

  const handleReset = () => {
    setIsPlaying(false);
    setFlippedCount(0);
  };

  const isOpen = flippedCount > 0;

  // Z-index calculation so flipping sheets never clip through each other
  const getZIndex = (sheetIndex: number) => {
    if (sheetIndex < flippedCount) {
      return 10 + sheetIndex;
    }
    return 30 - sheetIndex;
  };

  const pageLabels = ["Sampul", "Hal 1–2", "Hal 3–4", "Hal 5–6"];

  return (
    <div
      className="flex flex-col items-center justify-center select-none py-2"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Header badge above book */}
      <div className="mb-4 flex items-center gap-2 text-xs font-bold text-[#4A6B47] bg-white/90 border border-[#B8CFB3] px-3.5 py-1.5 rounded-full shadow-sm">
        <BookOpen className="w-3.5 h-3.5 text-[#84A282]" />
        <span>Modul Interaktif SoalKu</span>
        <span className="text-slate-400">•</span>
        <span className="text-slate-500 font-semibold">{pageLabels[flippedCount]}</span>
      </div>

      {/* 3D Book Stage */}
      <div
        className="relative flex items-center justify-center w-full h-[330px] sm:h-[360px]"
        style={{ perspective: "1800px" }}
      >
        {/* Ambient 3D Shadow under the book */}
        <div
          className="absolute bottom-2 h-8 bg-[#243E29]/20 blur-xl rounded-full transition-all duration-700 ease-out pointer-events-none"
          style={{
            width: isOpen ? "420px" : "220px",
          }}
        />

        {/* Book Spine Anchor Container: centered when closed, shifts right by half-page when opened */}
        <div
          className="relative w-[205px] sm:w-[235px] h-[295px] sm:h-[330px] transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            transformStyle: "preserve-3d",
            transform: isOpen ? "translateX(50%) rotateX(6deg)" : "translateX(0%) rotateX(4deg) rotateY(-8deg)",
          }}
        >
          {/* BASE RIGHT COVER (Underneath all sheets - Page 6 / Back Cover) */}
          <div
            onClick={handleNext}
            className="absolute inset-0 bg-[#FEFAF3] rounded-r-2xl border-2 border-[#B8CFB3] shadow-xl overflow-hidden cursor-pointer flex flex-col justify-between p-4 sm:p-5"
            style={{ zIndex: 1 }}
          >
            <div className="absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-black/10 to-transparent pointer-events-none" />
            <div className="space-y-2.5 relative z-10">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#60795e] bg-[#E8F0E8] px-2 py-0.5 rounded-full">
                  Hasil &amp; Evaluasi
                </span>
                <span className="text-[10px] font-bold text-slate-400">06</span>
              </div>
              <h4 className="text-sm font-black text-slate-900 leading-snug">
                Pantau Progres &amp; Rapor Kelas
              </h4>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="p-2.5 rounded-xl bg-white border border-[#B8CFB3] text-center">
                  <span className="text-base font-black text-[#4A6B47] block">82%</span>
                  <span className="text-[9px] text-slate-500 font-semibold">Akurasi</span>
                </div>
                <div className="p-2.5 rounded-xl bg-[#84A282] text-white text-center">
                  <Check className="w-4 h-4 mx-auto mb-0.5" />
                  <span className="text-[9px] font-bold block">Tuntas</span>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#F6E2E9]/70 border border-[#F6E2E9] text-[10px] text-slate-700 font-medium">
                Filter per mata pelajaran &amp; catatan bimbingan guru real-time.
              </div>
            </div>

            {onStartClick && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onStartClick();
                }}
                className="relative z-10 w-full py-2 rounded-xl bg-[#84A282] hover:bg-[#739071] text-white text-[11px] font-bold shadow-sm transition"
              >
                Mulai Belajar Sekarang →
              </button>
            )}
          </div>

          {/* SHEET 2: Front (Hal 3: Mode Latihan & Remedial) | Back (Hal 4: Dasbor Guru) */}
          <div
            className="absolute inset-0 transition-transform duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transformStyle: "preserve-3d",
              transformOrigin: "left center",
              transform: flippedCount >= 3 ? "rotateY(-178deg)" : "rotateY(0deg)",
              zIndex: getZIndex(2),
            }}
          >
            {/* Front of Sheet 2 (Right Page - Hal 3) */}
            <div
              onClick={handleNext}
              className="absolute inset-0 bg-white rounded-r-2xl border border-[#B8CFB3] shadow-md overflow-hidden cursor-pointer p-4 sm:p-5 flex flex-col justify-between"
              style={{ backfaceVisibility: "hidden" }}
            >
              <div className="absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-black/10 to-transparent pointer-events-none" />
              <div className="space-y-2.5 relative z-10">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#9D174D] bg-[#F6E2E9] px-2 py-0.5 rounded-full">
                    Adaptif &amp; Remedial
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">03</span>
                </div>
                <h4 className="text-sm font-black text-slate-900 leading-snug">
                  3 Mode Latihan Cerdas
                </h4>
                <div className="space-y-1.5">
                  {[
                    { name: "Mode Acak", desc: "Uji pemahaman menyeluruh" },
                    { name: "Mode Berwaktu", desc: "Simulasi CBT dengan timer" },
                    { name: "Fokus Kelemahan", desc: "Remedial otomatis < KKM" },
                  ].map((m) => (
                    <div
                      key={m.name}
                      className="p-2 rounded-xl bg-[#FEFAF3] border border-[#B8CFB3]/70 flex items-center gap-2"
                    >
                      <Target className="w-3.5 h-3.5 text-[#84A282] shrink-0" />
                      <div>
                        <p className="text-[10px] font-bold text-slate-800 leading-none">{m.name}</p>
                        <p className="text-[9px] text-slate-500 mt-0.5">{m.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-[9px] text-slate-400 text-right font-semibold">Klik halaman →</p>
            </div>

            {/* Back of Sheet 2 (Left Page - Hal 5) */}
            <div
              onClick={handlePrev}
              className="absolute inset-0 bg-white rounded-l-2xl border border-[#B8CFB3] shadow-md overflow-hidden cursor-pointer p-4 sm:p-5 flex flex-col justify-between"
              style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
            >
              <div className="absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-black/10 to-transparent pointer-events-none" />
              <div className="space-y-2.5 relative z-10">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400">05</span>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#4A6B47] bg-[#E8F0E8] px-2 py-0.5 rounded-full">
                    Portal Guru
                  </span>
                </div>
                <h4 className="text-sm font-black text-slate-900 leading-snug">
                  Kendali Kelas &amp; Review AI
                </h4>
                <div className="p-2.5 rounded-xl bg-[#FEFAF3] border border-[#B8CFB3] space-y-1">
                  <p className="text-[10px] font-bold text-slate-800">Kode Tiket: GURU-SMP-2026</p>
                  <p className="text-[9px] text-slate-500">Isolasi data terpisah SD &amp; SMP</p>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-[#B8CFB3] space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#4A6B47]">
                    <Layers className="w-3.5 h-3.5" />
                    <span>Dropdown Mapel &amp; Review</span>
                  </div>
                  <p className="text-[9px] text-slate-600">
                    Setujui, edit, atau tolak butir soal AI sebelum masuk bank soal.
                  </p>
                </div>
              </div>
              <p className="text-[9px] text-slate-400 font-semibold">← Kembali</p>
            </div>
          </div>

          {/* SHEET 1: Front (Hal 1: Ringkasan AI) | Back (Hal 2: Latihan Soal) */}
          <div
            className="absolute inset-0 transition-transform duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transformStyle: "preserve-3d",
              transformOrigin: "left center",
              transform: flippedCount >= 2 ? "rotateY(-178deg)" : "rotateY(0deg)",
              zIndex: getZIndex(1),
            }}
          >
            {/* Front of Sheet 1 (Right Page - Hal 2) */}
            <div
              onClick={handleNext}
              className="absolute inset-0 bg-white rounded-r-2xl border border-[#B8CFB3] shadow-md overflow-hidden cursor-pointer p-4 sm:p-5 flex flex-col justify-between"
              style={{ backfaceVisibility: "hidden" }}
            >
              <div className="absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-black/10 to-transparent pointer-events-none" />
              <div className="space-y-2.5 relative z-10">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#4A6B47] bg-[#E8F0E8] px-2 py-0.5 rounded-full">
                    Latihan Soal AI
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">02</span>
                </div>
                <p className="text-xs font-bold text-slate-900 leading-snug">
                  Berapa hasil dari 3/4 + 1/2?
                </p>
                <div className="space-y-1.5">
                  <div className="p-2 rounded-lg border border-slate-200 text-[10px] text-slate-600 bg-[#FEFAF3]">
                    A. 4/6
                  </div>
                  <div className="p-2 rounded-lg border border-[#84A282] bg-[#84A282] text-white font-bold text-[10px] flex items-center justify-between">
                    <span>B. 1 1/4 (Benar)</span>
                    <Check className="w-3.5 h-3.5" />
                  </div>
                  <div className="p-2 rounded-lg border border-slate-200 text-[10px] text-slate-600 bg-[#FEFAF3]">
                    C. 3/8
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-[#E8F0E8]/70 text-[9px] font-bold text-[#4A6B47] flex items-center justify-between">
                  <span>+10 XP • Kesulitan Naik!</span>
                  <span>SD 10 / SMP 20</span>
                </div>
              </div>
              <p className="text-[9px] text-slate-400 text-right font-semibold">Klik halaman →</p>
            </div>

            {/* Back of Sheet 1 (Left Page - Hal 4) */}
            <div
              onClick={handlePrev}
              className="absolute inset-0 bg-[#FEFAF3] rounded-l-2xl border border-[#B8CFB3] shadow-md overflow-hidden cursor-pointer p-4 sm:p-5 flex flex-col justify-between"
              style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
            >
              <div className="absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-black/10 to-transparent pointer-events-none" />
              <div className="space-y-2.5 relative z-10">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400">04</span>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#4A6B47] bg-[#E8F0E8] px-2 py-0.5 rounded-full">
                    Dataset Cloud
                  </span>
                </div>
                <h4 className="text-sm font-black text-slate-900 leading-snug">
                  Pelengkap Kurikulum Otomatis
                </h4>
                <p className="text-[10px] text-slate-600 leading-relaxed">
                  Jika materi yang diunggah singkat, sistem otomatis mengambil soal relevan dari Dataset Kurikulum di Supabase.
                </p>
                <div className="p-2.5 rounded-xl bg-white border border-[#B8CFB3] space-y-1">
                  <p className="text-[10px] font-bold text-[#4A6B47]">100% Sesuai Topik Modul</p>
                  <p className="text-[9px] text-slate-500">Bebas duplikasi • Pembahasan lengkap</p>
                </div>
              </div>
              <p className="text-[9px] text-slate-400 font-semibold">← Kembali</p>
            </div>
          </div>

          {/* SHEET 0: Front Hardcover | Back (Hal 1: Import Modul & Ringkasan AI) */}
          <div
            className="absolute inset-0 transition-transform duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transformStyle: "preserve-3d",
              transformOrigin: "left center",
              transform: flippedCount >= 1 ? "rotateY(-178deg)" : "rotateY(0deg)",
              zIndex: getZIndex(0),
            }}
          >
            {/* HARDCOVER FRONT */}
            <div
              onClick={handleNext}
              className="absolute inset-0 bg-[#243E29] rounded-r-2xl shadow-2xl overflow-hidden cursor-pointer flex flex-col justify-between p-5 border border-[#3B5E41]"
              style={{ backfaceVisibility: "hidden" }}
            >
              {/* Dark Leather Spine */}
              <div className="absolute inset-y-0 left-0 w-5 bg-[#182B1C] border-r border-white/10" />
              {/* Decorative subtle glow */}
              <div className="absolute -right-8 -top-8 w-28 h-28 rounded-full bg-[#84A282]/20 blur-xl pointer-events-none" />

              <div className="pl-4 flex items-center justify-between relative z-10">
                <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center">
                  <GraduationCap className="w-5 h-5 text-[#FEFAF3]" />
                </div>
                <span className="text-[10px] font-bold text-[#B8CFB3] bg-white/10 px-2.5 py-1 rounded-full">
                  Edisi AI
                </span>
              </div>

              <div className="pl-4 space-y-2 relative z-10">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[#B8CFB3]">
                  Modul Belajar Pintar
                </p>
                <h3 className="text-xl sm:text-2xl font-black text-white leading-tight">
                  SoalKu
                  <span className="block text-sm font-semibold text-[#D3E2D0] mt-1">
                    Ringkas &amp; Uji Kemampuan
                  </span>
                </h3>
              </div>

              <div className="pl-4 flex items-center justify-between relative z-10 pt-3 border-t border-white/15">
                <span className="text-[10px] font-semibold text-[#D3E2D0]">SD • SMP • Guru</span>
                <span className="text-[10px] font-bold text-white bg-[#84A282] px-2.5 py-1 rounded-full">
                  Buka →
                </span>
              </div>
            </div>

            {/* INSIDE COVER BACK (Left Page - Hal 1: Import PDF -> Ringkasan AI) */}
            <div
              onClick={handlePrev}
              className="absolute inset-0 bg-[#FEFAF3] rounded-l-2xl border border-[#B8CFB3] shadow-md overflow-hidden cursor-pointer p-4 sm:p-5 flex flex-col justify-between"
              style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
            >
              <div className="absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-black/10 to-transparent pointer-events-none" />
              <div className="space-y-2.5 relative z-10">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400">01</span>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#4A6B47] bg-[#E8F0E8] px-2 py-0.5 rounded-full">
                    Import &amp; AI
                  </span>
                </div>
                <h4 className="text-sm font-black text-slate-900 leading-snug">
                  Upload PDF / Word, AI Langsung Ringkas!
                </h4>
                <div className="p-2.5 rounded-xl border-2 border-dashed border-[#84A282] bg-white text-center space-y-1">
                  <FileUp className="w-4 h-4 text-[#84A282] mx-auto" />
                  <p className="text-[10px] font-bold text-slate-700">Materi_Bab3.pdf</p>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-[#B8CFB3] space-y-1">
                  <div className="flex items-center gap-1 text-[10px] font-bold text-[#4A6B47]">
                    <Sparkles className="w-3 h-3" />
                    <span>Intisari Gemini AI</span>
                  </div>
                  <p className="text-[9px] text-slate-600 leading-relaxed">
                    Membaca isi dokumen asli menjadi poin kunci + latihan soal otomatis.
                  </p>
                </div>
              </div>
              <p className="text-[9px] text-slate-400 font-semibold">← Tutup Sampul</p>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Circular Control Buttons (matching reference video UI) */}
      <div className="mt-4 flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => setIsPlaying((p) => !p)}
          title={isPlaying ? "Jeda Animasi" : "Putar Otomatis"}
          className="w-9 h-9 rounded-full bg-white hover:bg-[#E8F0E8] border border-[#B8CFB3] text-[#4A6B47] flex items-center justify-center shadow-sm transition"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>
        <button
          type="button"
          onClick={handlePrev}
          title="Halaman Sebelumnya"
          className="w-9 h-9 rounded-full bg-white hover:bg-[#E8F0E8] border border-[#B8CFB3] text-slate-700 flex items-center justify-center shadow-sm transition"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleNext}
          title="Halaman Berikutnya"
          className="w-9 h-9 rounded-full bg-[#84A282] hover:bg-[#739071] text-white flex items-center justify-center shadow-sm transition"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleReset}
          title="Tutup ke Sampul"
          className="w-9 h-9 rounded-full bg-white hover:bg-[#F6E2E9] border border-[#B8CFB3] text-slate-700 flex items-center justify-center shadow-sm transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
