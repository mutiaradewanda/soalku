import React from "react";

interface BannerMiniBook3DProps {
  badge?: string;
}

/**
 * Mini 3D interactive book stack & floating flashcard for dashboard welcome banners.
 */
export const BannerMiniBook3D: React.FC<BannerMiniBook3DProps> = ({ badge = "SoalKu" }) => {
  return (
    <div
      className="hidden sm:flex items-center justify-center shrink-0 select-none group/book"
      style={{ perspective: "900px" }}
      aria-hidden="true"
    >
      <div className="relative w-36 h-28 flex items-center justify-center transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/book:[transform:rotateY(-14deg)_rotateX(6deg)_translateY(-3px)]"
        style={{ transformStyle: "preserve-3d", transform: "rotateY(-6deg) rotateX(4deg)" }}
      >
        {/* Subtle ambient 2D geometric halo */}
        <div className="absolute inset-0 rounded-full bg-white/10 blur-md scale-90 pointer-events-none" />
        <div className="absolute -right-2 -top-2 w-12 h-12 rounded-full border border-white/20 pointer-events-none" />

        {/* Bottom Stacked Book (Blush Pink) */}
        <div
          className="absolute bottom-2 w-28 h-8 rounded-lg bg-[#F6E2E9] border border-[#243E29]/25 shadow-md flex items-center px-2.5"
          style={{ transform: "translateZ(0px) rotate(-3deg)" }}
        >
          <div className="w-2 h-full bg-[#D99BB2] rounded-l -ml-2.5 mr-2 border-r border-[#243E29]/15" />
          <div className="flex-1 h-1.5 rounded-full bg-[#243E29]/15" />
        </div>

        {/* Middle Stacked Book (Warm Cream Pages) */}
        <div
          className="absolute bottom-7 w-28 h-9 rounded-lg bg-[#FEFAF3] border border-[#B8CFB3] shadow-lg flex items-center px-2.5"
          style={{ transform: "translateZ(12px) rotate(2deg)" }}
        >
          <div className="w-2.5 h-full bg-[#84A282] rounded-l -ml-2.5 mr-2" />
          <div className="space-y-1 flex-1">
            <div className="h-1.5 w-3/4 rounded-full bg-[#84A282]/40" />
            <div className="h-1 w-1/2 rounded-full bg-slate-300" />
          </div>
        </div>

        {/* Top Floating Card / Hardcover Badge (Deep Sage) */}
        <div
          className="relative -top-3 right-1 w-24 h-16 rounded-xl bg-[#243E29] border border-white/25 shadow-xl p-2.5 flex flex-col justify-between"
          style={{ transform: "translateZ(26px) rotate(-5deg)" }}
        >
          {/* Gold Bookmark Ribbon */}
          <div className="absolute -top-1 right-2.5 w-3 h-5 bg-[#EAB308] rounded-b-sm shadow-sm" />
          <div className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#B8CFB3]" />
            <span className="text-[8px] font-extrabold uppercase tracking-wider text-[#B8CFB3]">
              {badge}
            </span>
          </div>
          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full bg-white/80" />
            <div className="h-1.5 w-2/3 rounded-full bg-white/40" />
          </div>
        </div>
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
        isDragging ? "-translate-y-1.5 scale-105" : "group-hover/drop:-translate-y-1 group-hover/drop:scale-105"
      }`}
      aria-hidden="true"
    >
      {/* Back Sheet (Blush Pink) */}
      <div
        className={`absolute w-11 h-14 rounded-lg bg-[#F6E2E9] border border-[#243E29]/25 shadow-sm transition-transform duration-300 ${
          isDragging ? "-rotate-12 -translate-x-3" : "-rotate-6 -translate-x-2 group-hover/drop:-rotate-12 group-hover/drop:-translate-x-3"
        }`}
      />
      {/* Right Sheet (Sage Light) */}
      <div
        className={`absolute w-11 h-14 rounded-lg bg-[#E8F0E8] border border-[#84A282]/60 shadow-sm transition-transform duration-300 ${
          isDragging ? "rotate-12 translate-x-3" : "rotate-6 translate-x-2 group-hover/drop:rotate-12 group-hover/drop:translate-x-3"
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
