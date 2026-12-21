import { Link } from "react-router-dom";
import { KeyRound, Loader2, LogOut, Target, UploadCloud } from "lucide-react";

interface StudentDashboardHeaderProps {
  name?: string;
  connectedCodes: string[];
  isUploading: boolean;
  onStartCbt: () => void;
  onUpload: () => void;
  onInvitation: () => void;
  onLogout: () => void;
}

const actionClass = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-b-2 px-3 py-2 text-xs font-bold shadow-sm transition active:translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#40523e] sm:min-h-0 sm:px-3.5";
const secondaryClass = "border border-[#B8CFB3] bg-[#FEFAF3] text-[#4e634d] hover:bg-[#F6E2E9]/50";

export function StudentDashboardHeader({
  name, connectedCodes, isUploading, onStartCbt, onUpload, onInvitation, onLogout,
}: StudentDashboardHeaderProps) {
  let invitationLabel = "Kode Undangan";
  if (connectedCodes.length === 1) invitationLabel = `Kode: ${connectedCodes[0]}`;
  if (connectedCodes.length > 1) invitationLabel = `Kode (${connectedCodes.length} Guru)`;

  return (
    <header className="flex flex-col gap-3 rounded-2xl border border-[#B8CFB3] border-b-4 border-b-[#84A282]/50 bg-white p-3.5 shadow-lg shadow-black/8 md:flex-row md:items-center md:justify-between md:p-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] p-1 shadow-sm">
          <img src="/mascot/dragon-head-logo.png" alt="Logo SoalKu" className="h-full w-full object-contain" />
        </div>
        <h2 className="truncate text-base font-bold text-slate-900" title={name}>{name}</h2>
      </div>

      <div
        role="group"
        aria-label="Aksi dasbor siswa"
        className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-2"
      >
        <button type="button" onClick={onStartCbt} className={`${actionClass} col-span-2 sm:col-span-1 border-[#60795e] bg-[#84A282] text-[#182e22] hover:bg-[#91ad8e]`}>
          Mulai CBT Adaptif
        </button>
        <button type="button" onClick={onUpload} disabled={isUploading} className={`${actionClass} border-[#40523e] bg-[#60795e] text-white hover:bg-[#4e634d] disabled:opacity-60`}>
          {isUploading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />}
          <span className="truncate">{isUploading ? "Mengunggah..." : "Unggah Modul PDF"}</span>
        </button>
        <button
          type="button"
          onClick={onInvitation}
          className={`${actionClass} ${secondaryClass}`}
          title={connectedCodes.length ? `Terhubung ke ${connectedCodes.length} Guru: ${connectedCodes.join(", ")}` : "Masukkan Kode Undangan Guru"}
        >
          <KeyRound className="h-4 w-4 shrink-0 text-[#84A282]" aria-hidden="true" />
          <span className="truncate">{invitationLabel}</span>
          {connectedCodes.length > 0 && <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 motion-safe:animate-pulse" aria-hidden="true" />}
        </button>
        <Link to="/evaluasi" className={`${actionClass} ${secondaryClass}`}>
          <Target className="h-4 w-4 shrink-0 text-[#84A282]" aria-hidden="true" />
          <span className="truncate">Rapor Evaluasi</span>
        </Link>
        <button type="button" onClick={onLogout} className={`${actionClass} border border-rose-200 border-b-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100`}>
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Keluar</span>
        </button>
      </div>
    </header>
  );
}
