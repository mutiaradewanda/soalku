import React from "react";

interface BannerMiniBook3DProps {
  badge?: string;
}

/**
 * Mini 3D interactive book stack & floating flashcard for dashboard welcome banners.
 */
export const BannerMiniBook3D: React.FC<BannerMiniBook3DProps> = ({ badge = "SoalKu" }) => {
  const artworkSrc =
    badge === "Rapor"
      ? "/banner-rapor-art.png"
      : badge === "Mode CBT"
        ? "/banner-cbt-art.png"
        : "/banner-study-art.png";

  return (
    <div
      className="hidden sm:flex items-center justify-center shrink-0 select-none"
      aria-hidden="true"
    >
      <div className="relative w-36 md:w-44 flex items-center justify-center">
        <div className="absolute inset-2 rounded-full bg-white/15 blur-xl pointer-events-none" />
        <img
          src={artworkSrc}
          alt={`Ilustrasi ${badge} SoalKu`}
          className="relative z-10 w-full h-auto object-contain drop-shadow-[0_10px_16px_rgba(24,43,28,0.28)]"
          loading="eager"
          decoding="async"
        />
      </div>
    </div>
  );
};

interface UploadStackIllustrationProps {
  isDragging?: boolean;
}

/**
 * Layered 2D editorial paper/folder illustration for PDF/DOCX dropzones.
 */
export const UploadStackIllustration: React.FC<UploadStackIllustrationProps> = ({ isDragging }) => {
  return (
    <div
      className={`relative w-20 h-16 flex items-center justify-center transition-transform duration-300 ease-out ${
        isDragging
          ? "-translate-y-1.5 scale-105"
          : "group-hover/drop:-translate-y-1 group-hover/drop:scale-105 group-active/drop:-translate-y-1.5 group-active/drop:scale-105 group-focus-visible/drop:-translate-y-1 group-focus-visible/drop:scale-105"
      }`}
      aria-hidden="true"
    >
      {/* Back Sheet (Blush Pink) */}
      <div
        className={`absolute w-11 h-14 rounded-lg bg-[#F6E2E9] border border-[#243E29]/25 shadow-sm transition-transform duration-300 ${
          isDragging
            ? "-rotate-12 -translate-x-3"
            : "-rotate-6 -translate-x-2 group-hover/drop:-rotate-12 group-hover/drop:-translate-x-3 group-active/drop:-rotate-12 group-active/drop:-translate-x-3 group-focus-visible/drop:-rotate-12 group-focus-visible/drop:-translate-x-3"
        }`}
      />
      {/* Right Sheet (Sage Light) */}
      <div
        className={`absolute w-11 h-14 rounded-lg bg-[#E8F0E8] border border-[#84A282]/60 shadow-sm transition-transform duration-300 ${
          isDragging
            ? "rotate-12 translate-x-3"
            : "rotate-6 translate-x-2 group-hover/drop:rotate-12 group-hover/drop:translate-x-3 group-active/drop:rotate-12 group-active/drop:translate-x-3 group-focus-visible/drop:rotate-12 group-focus-visible/drop:translate-x-3"
        }`}
      />
      {/* Front Main Sheet (Warm Cream) */}
      <div className="relative z-10 w-12 h-14 rounded-xl bg-[#FEFAF3] border-2 border-[#84A282] shadow-md flex flex-col items-center justify-center p-1.5">
        <div className="w-6 h-1 rounded-full bg-[#B8CFB3] mb-1" />
        <div className="w-7 h-1 rounded-full bg-[#B8CFB3]/70 mb-1.5" />
        <span className="px-1.5 py-0.5 rounded bg-[#84A282] text-white text-[8px] font-black tracking-wide">
          PDF
        </span>
      </div>
    </div>
  );
};

/**
 * 2D editorial paperclip accent for teacher guidance / sticky note cards.
 */
export const PaperClipPin: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className="w-5 h-5 text-[#60795e] opacity-85"
    aria-hidden="true"
  >
    <path
      d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * 2D corner bookmark ribbon accent for study module cards.
 */
export const BookmarkRibbon: React.FC = () => (
  <svg
    viewBox="0 0 24 32"
    className="w-4 h-6 text-[#84A282] drop-shadow-sm"
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M2 0h20a2 2 0 012 2v28.5a1 1 0 01-1.58.81L12 24l-10.42 7.31A1 1 0 010 30.5V2a2 2 0 012-2z" />
  </svg>
);
