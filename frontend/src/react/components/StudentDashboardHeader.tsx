import { Link } from "react-router-dom";
import { Loader2, LogOut, ShieldCheck, Target, UploadCloud, User } from "lucide-react";
import { getProfileAvatar } from "../services/avatarStorage";

interface StudentDashboardHeaderProps {
  userId?: string;
  name?: string;
  profileComplete?: boolean;
  isUploading: boolean;
  onStartCbt: () => void;
  onUpload: () => void;
  onLogout: () => void;
}

const actionClass = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border-b-2 px-3 py-2 text-xs font-bold shadow-sm transition active:translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#40523e] sm:min-h-0 sm:px-3.5";
const secondaryClass = "border border-[#B8CFB3] bg-[#FEFAF3] text-[#4e634d] hover:bg-[#F6E2E9]/50";

export function StudentDashboardHeader({
  userId, name, profileComplete, isUploading, onStartCbt, onUpload, onLogout,
}: StudentDashboardHeaderProps) {
  const customAvatar = getProfileAvatar(userId);

  return (
    <header className="flex flex-col gap-3 rounded-2xl border border-[#B8CFB3] border-b-4 border-b-[#84A282]/50 bg-white p-3.5 shadow-lg shadow-black/8 md:flex-row md:items-center md:justify-between md:p-4">
      <Link
        to="/profil"
        title="Buka Profil Akun"
        className="group flex min-w-0 items-center gap-3 rounded-2xl border border-[#B8CFB3] bg-[#FEFAF3] px-2.5 py-1.5 shadow-sm transition hover:border-[#84A282] hover:shadow-md"
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#B8CFB3] bg-white shadow-sm transition group-hover:border-[#84A282]">
          {customAvatar ? (
            <img src={customAvatar} alt="Foto Profil" className="h-full w-full object-cover" />
          ) : profileComplete ? (
            <img src="/mascot/dragon-head-logo.png" alt="Profil SoalKu" className="h-full w-full object-contain p-0.5" />
          ) : (
            <User className="h-4 w-4 text-[#60795e]" aria-hidden="true" />
          )}
        </div>
        <h2 className="truncate pr-1 text-sm sm:text-base font-bold text-slate-900 group-hover:text-[#60795e] transition" title={name}>
          {name}
        </h2>
      </Link>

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
        <Link to="/ujian-privat" className={`${actionClass} ${secondaryClass}`}>
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#84A282]" aria-hidden="true" />
          <span className="truncate">Ujian Privat</span>
        </Link>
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
