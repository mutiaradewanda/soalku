import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, KeyRound, Loader2, LogOut, Target, UploadCloud } from "lucide-react";

interface StudentDashboardHeaderProps {
  name?: string;
  connectedCodes: string[];
  isUploading: boolean;
  onStartCbt: () => void;
  onUpload: () => void;
  onInvitation: () => void;
  onLogout: () => void;
}

const actionClass = "inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border-b-2 px-3.5 py-2 text-xs font-bold shadow-sm transition active:translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#40523e] min-[700px]:max-[979px]:px-2 min-[700px]:max-[979px]:text-[11px] min-[980px]:min-h-0";
const secondaryClass = "border border-[#B8CFB3] bg-[#FEFAF3] text-[#4e634d] hover:bg-[#F6E2E9]/50";
const scrollButtonClass = "flex h-11 w-11 items-center justify-center rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] text-[#4e634d] hover:bg-[#B8CFB3]/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#40523e] disabled:opacity-40";

export function StudentDashboardHeader({
  name, connectedCodes, isUploading, onStartCbt, onUpload, onInvitation, onLogout,
}: StudentDashboardHeaderProps) {
  const actionsId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollForward, setCanScrollForward] = useState(false);

  useEffect(() => {
    const viewport = viewportRef.current;
    const actions = actionsRef.current;
    if (!viewport || !actions) return;

    const updateScrollButtons = () => {
      const end = viewport.scrollWidth - viewport.clientWidth;
      setCanScrollBack(viewport.scrollLeft > 1);
      setCanScrollForward(end - viewport.scrollLeft > 1);
    };

    const observer = new ResizeObserver(updateScrollButtons);
    observer.observe(viewport);
    observer.observe(actions);
    viewport.addEventListener("scroll", updateScrollButtons, { passive: true });
    updateScrollButtons();
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", updateScrollButtons);
    };
  }, []);

  function scrollActions(direction: -1 | 1) {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollBy({
      left: direction * viewport.clientWidth * 0.85,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  let invitationLabel = "Kode Undangan";
  if (connectedCodes.length === 1) invitationLabel = `Kode: ${connectedCodes[0]}`;
  if (connectedCodes.length > 1) invitationLabel = `Kode (${connectedCodes.length} Guru)`;

  return (
    <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-2xl border border-[#B8CFB3] border-b-4 border-b-[#84A282]/50 bg-white p-3 shadow-lg shadow-black/8 min-[700px]:flex min-[700px]:flex-wrap min-[700px]:justify-between min-[700px]:gap-3 min-[700px]:p-4">
      <div className="relative flex min-h-11 min-w-0 items-center pl-12 min-[700px]:max-w-full min-[700px]:flex-[1_1_9rem] min-[700px]:gap-3 min-[700px]:pl-0">
        <div className="absolute left-0 top-1/2 flex h-10 w-10 -translate-y-1/2 shrink-0 items-center justify-center rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] p-1 shadow-sm min-[700px]:static min-[700px]:translate-y-0">
          <img src="/mascot/dragon-head-logo.png" alt="Logo SoalKu" className="h-full w-full object-contain" />
        </div>
        <h2 className="truncate text-base font-bold text-slate-900" title={name}>{name}</h2>
      </div>

      {(canScrollBack || canScrollForward) && (
        <div className="flex gap-1 min-[700px]:hidden">
          <button type="button" className={scrollButtonClass} aria-label="Geser aksi ke kiri" aria-controls={actionsId} disabled={!canScrollBack} onClick={() => scrollActions(-1)}>
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" className={scrollButtonClass} aria-label="Geser aksi ke kanan" aria-controls={actionsId} disabled={!canScrollForward} onClick={() => scrollActions(1)}>
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div
        id={actionsId}
        ref={viewportRef}
        role="group"
        aria-label="Aksi dasbor siswa"
        className="col-span-2 min-w-0 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden min-[700px]:max-w-full min-[700px]:overflow-visible"
      >
        <div ref={actionsRef} className="flex w-max items-center gap-2 p-0.5 min-[700px]:w-auto min-[700px]:flex-wrap min-[700px]:gap-1.5 min-[980px]:gap-3">
          <button type="button" onClick={onStartCbt} className={`${actionClass} border-[#60795e] bg-[#84A282] text-[#182e22] hover:bg-[#91ad8e]`}>
            Mulai CBT Adaptif
          </button>
          <button type="button" onClick={onUpload} disabled={isUploading} className={`${actionClass} border-[#40523e] bg-[#60795e] text-white hover:bg-[#4e634d] disabled:opacity-60`}>
            {isUploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <UploadCloud className="h-4 w-4" aria-hidden="true" />}
            {isUploading ? "Mengunggah..." : "Unggah Modul PDF"}
          </button>
          <button
            type="button"
            onClick={onInvitation}
            className={`${actionClass} ${secondaryClass}`}
            title={connectedCodes.length ? `Terhubung ke ${connectedCodes.length} Guru: ${connectedCodes.join(", ")}` : "Masukkan Kode Undangan Guru"}
          >
            <KeyRound className="h-4 w-4 text-[#84A282]" aria-hidden="true" />
            {invitationLabel}
            {connectedCodes.length > 0 && <span className="h-2 w-2 rounded-full bg-emerald-500 motion-safe:animate-pulse" aria-hidden="true" />}
          </button>
          <Link to="/evaluasi" className={`${actionClass} ${secondaryClass}`}>
            <Target className="h-4 w-4 text-[#84A282]" aria-hidden="true" />
            Rapor Evaluasi
          </Link>
          <button type="button" onClick={onLogout} className={`${actionClass} border border-rose-200 border-b-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100`}>
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Keluar
          </button>
        </div>
      </div>
    </header>
  );
}
