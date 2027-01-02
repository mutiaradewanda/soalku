import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Camera, ChevronDown, Trash2, User } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { authApi, type BackendProfile } from "../services/authApi";
import { workspaceErrorMessage } from "../services/workspaceIntegrity";
import { emailVerificationStatusText } from "../services/emailVerificationStatus";
import {
  getLegacyProfileAvatar,
  removeLegacyProfileAvatar,
  resizeImageToAvatarDataUrl,
} from "../services/avatarStorage";

const doodleStyle: React.CSSProperties = {
  backgroundColor: "#FDFBF7",
  backgroundImage: 'url("/doodle-pattern.svg")',
  backgroundRepeat: "repeat",
  backgroundSize: "320px 320px",
};

const inputCls =
  "mt-1 block w-full rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] px-3.5 py-2.5 text-sm font-normal text-slate-800 focus:outline-none focus:border-[#84A282] transition";

export function ProfilePage() {
  const { user, updateProfile, updateAvatar, getDashboardRoute, logout } = useAuth();
  const [profile, setProfile] = useState<BackendProfile>(() =>
    user?.role === "guru"
      ? {
        identitas: user.nuptkOrNip,
        jenjang: user.jenjang,
        mapel: user.subject,
        waliKelas: user.isWaliKelas,
        kelasWali: user.kelasWali,
        guruMapel: user.isGuruMapel,
        mapelAjar: user.mapelAjar,
      }
      : user
        ? {
          identitas: user.nisn,
          jenjang: user.role.toUpperCase() as "SD" | "SMP" | "SMA",
          kelas: user.grade,
          ...(user.role === "sd" ? { namaOrtu: user.parentName } : { kontak: user.contact }),
        }
        : {}
  );
  const [avatarSaving, setAvatarSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [changing, setChanging] = useState(false);

  const [emailStatus,setEmailStatus] = useState<{enabled:boolean;verified:boolean}|null>(null);
  const [emailStatusFailed,setEmailStatusFailed] = useState(false);
  const [verificationCode,setVerificationCode] = useState("");
  const [verificationMessage,setVerificationMessage] = useState("");
  const [verifying,setVerifying] = useState(false);
  useEffect(() => {
    let active=true;setEmailStatus(null);setEmailStatusFailed(false);setVerificationCode("");setVerificationMessage("");
    if(user) void authApi.emailVerificationStatus().then(value=>{if(active)setEmailStatus(value);}).catch(()=>{if(active)setEmailStatusFailed(true);});
    return ()=>{active=false;};
  },[user?.id]);
  if (!user) return null;
  const avatarUrl = user.avatarDataUrl ?? null;
  const legacyAvatar = avatarUrl ? null : getLegacyProfileAvatar(user.id);
  const teacher = user.role === "guru";
  const gradeLevel = profile.jenjang;
  const grades =
    gradeLevel === "SD" ? [4, 5, 6] : gradeLevel === "SMP" ? [7, 8, 9] : gradeLevel === "SMA" ? [10, 11, 12] : [];

  const field = (label: string, key: keyof BackendProfile) => (
    <label className="block text-xs sm:text-sm font-semibold text-slate-700">
      {label}
      <input
        value={String(profile[key] ?? "")}
        onChange={(e) => setProfile((p) => ({ ...p, [key]: e.target.value }))}
        className={inputCls}
      />
    </label>
  );

  const persistAvatar = async (prepare: () => Promise<string | null>, legacyImport = false) => {
    if (saving || avatarSaving) return;
    setAvatarSaving(true);
    setMessage("");
    try {
      const dataUrl = await prepare();
      await updateAvatar(dataUrl, legacyImport);
      removeLegacyProfileAvatar(user.id);
      setMessage(dataUrl ? "Foto profil tersimpan di server." : "Foto profil dihapus dari server.");
    } catch (error) {
      setMessage(error instanceof Error ? `Foto profil gagal disimpan: ${error.message}` : "Foto profil gagal diproses. Coba lagi.");
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void persistAvatar(() => resizeImageToAvatarDataUrl(file));
  };

  const handleRemoveAvatar = () => void persistAvatar(async () => null);

  return (
    <main className="min-h-screen relative" style={doodleStyle}>
      <div className="min-h-screen bg-white/55 p-4 sm:p-6 md:p-10">
        <div className="max-w-xl mx-auto space-y-5">
          <Link
            to={getDashboardRoute(user.role)}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#60795e] bg-white border border-[#B8CFB3] px-3.5 py-2 rounded-xl shadow-sm transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke dasbor</span>
          </Link>

          <form
            className="rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] p-6 space-y-4 shadow-md"
            onSubmit={async (e) => {
              e.preventDefault();
              if (avatarSaving) return;
              setSaving(true);
              setMessage("");
              try {
                await updateProfile(profile);
                setMessage("Profil tersimpan di server.");
              } catch (error) {
                setMessage(workspaceErrorMessage(error, "Profil akun"));
              } finally {
                setSaving(false);
              }
            }}
          >
            <h1 className="text-2xl font-black text-slate-900">Profil akun</h1>

            {/* Foto Profil + Identitas di atas Nickname */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-2xl bg-[#FEFAF3] border border-[#B8CFB3] shadow-sm">
              <div className="relative w-16 h-16 rounded-2xl bg-white border border-[#B8CFB3] overflow-hidden flex items-center justify-center shadow-sm shrink-0">
                {avatarUrl ? (
                  <img src={avatarUrl} alt="Foto Profil" className="w-full h-full object-cover" />
                ) : user.profileComplete ? (
                  <img src="/mascot/dragon-head-logo.png" alt="Avatar SoalKu" className="w-full h-full object-contain p-1.5" />
                ) : (
                  <User className="w-7 h-7 text-[#60795e]" />
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div>
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {user.name} · {user.role.toUpperCase()}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Unggah foto profil Anda atau gunakan ikon bawaan.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={avatarSaving || saving}
                    onChange={handleAvatarChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={avatarSaving || saving}
                    onClick={() => avatarInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#F6E2E9]/50 border border-[#B8CFB3] text-xs font-bold text-[#60795e] shadow-sm transition"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{avatarSaving ? "Memproses foto..." : avatarUrl ? "Ganti Foto" : "Pilih Foto Profil"}</span>
                  </button>
                  {legacyAvatar && (
                    <button type="button" disabled={avatarSaving || saving}
                      onClick={() => void persistAvatar(async () => legacyAvatar, true)}
                      className="rounded-xl border border-[#B8CFB3] bg-white hover:bg-[#FEFAF3] px-3 py-1.5 text-xs font-bold text-[#60795e] shadow-sm transition disabled:opacity-50">
                      Simpan foto lama ke akun
                    </button>
                  )}
                  {avatarUrl && (
                    <button
                      type="button"
                      disabled={avatarSaving || saving}
                      onClick={handleRemoveAvatar}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-semibold text-rose-700 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {!user.profileComplete && (
              <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Profil belum tersimpan lengkap di server. Periksa identitas dan jenjang sebelum menyimpan.
              </p>
            )}

            {field(teacher ? "NIP / NUPTK" : "NISN", "identitas")}

            {teacher ? (
              <>
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Jenjang
                  <div className="relative mt-1">
                    <select
                      className="w-full appearance-none rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] pl-3.5 pr-10 py-2.5 text-sm font-normal text-slate-800 focus:outline-none focus:border-[#84A282] cursor-pointer"
                      value={profile.jenjang}
                      onChange={(e) => setProfile((p) => ({ ...p, jenjang: e.target.value as BackendProfile["jenjang"], kelasWali: "" }))}
                    >
                      {["SD", "SMP", "SMA"].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </label>
                {field("Mata pelajaran utama", "mapel")}
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    className="accent-[#60795e] w-4 h-4"
                    checked={!!profile.waliKelas}
                    onChange={(e) => setProfile((p) => ({ ...p, waliKelas: e.target.checked }))}
                  />
                  <span>Wali kelas</span>
                </label>
                {profile.waliKelas && field("Kelas wali", "kelasWali")}
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    className="accent-[#60795e] w-4 h-4"
                    checked={!!profile.guruMapel}
                    onChange={(e) => setProfile((p) => ({ ...p, guruMapel: e.target.checked }))}
                  />
                  <span>Guru mata pelajaran</span>
                </label>
                {profile.guruMapel && field("Mata pelajaran ajar", "mapelAjar")}
              </>
            ) : (
              <>
                <label className="block text-xs sm:text-sm font-semibold text-slate-700">
                  Kelas
                  <div className="relative mt-1">
                    <select
                      className="w-full appearance-none rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] pl-3.5 pr-10 py-2.5 text-sm font-normal text-slate-800 focus:outline-none focus:border-[#84A282] cursor-pointer"
                      value={profile.kelas ?? ""}
                      onChange={(e) => setProfile((p) => ({ ...p, kelas: e.target.value }))}
                    >
                      {profile.kelas && !grades.some((g) => profile.kelas === `Kelas ${g} ${gradeLevel}`) ? (
                        <option>{profile.kelas}</option>
                      ) : null}
                      {grades.map((g) => (
                        <option key={g}>{`Kelas ${g} ${gradeLevel}`}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#60795e] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </label>
                {user.role === "sd" ? field("Nama orang tua", "namaOrtu") : field("Kontak", "kontak")}
              </>
            )}

            {message && (
              <p role="status" className="text-xs sm:text-sm font-medium text-[#60795e] bg-[#FEFAF3] border border-[#B8CFB3] rounded-xl px-3.5 py-2.5">
                {message}
              </p>
            )}

            <button
              type="submit"
              disabled={saving || avatarSaving}
              className="rounded-xl bg-[#60795e] hover:bg-[#4e634d] text-white px-5 py-2.5 text-sm font-bold shadow-sm transition disabled:opacity-50"
            >
              {saving ? "Menyimpan…" : "Simpan profil"}
            </button>
          </form>

          <section className="rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] p-6 space-y-4 shadow-md">
            <h2 className="text-xl font-bold text-slate-900">Email pemulihan</h2>
            <p role="status" className="text-sm text-slate-600">{emailVerificationStatusText(emailStatus,emailStatusFailed)}</p>
            {emailStatus?.enabled&&!emailStatus.verified&&<>
              <button type="button" disabled={verifying} className="rounded-xl border border-[#B8CFB3] bg-white hover:bg-[#FEFAF3] text-[#60795e] px-4 py-2 text-sm font-bold shadow-sm transition disabled:opacity-50" onClick={async()=>{
                setVerifying(true);setVerificationMessage("");
                try{await authApi.requestEmailVerification();setVerificationMessage("Jika alamat email dapat menerima pesan, kode dikirim dan berlaku 15 menit.");}
                catch(e){setVerificationMessage(workspaceErrorMessage(e,"Verifikasi email"));}
                finally{setVerifying(false);}
              }}>Kirim kode</button>
              <form className="space-y-2" onSubmit={async e=>{
                e.preventDefault();setVerifying(true);setVerificationMessage("");
                try{await authApi.confirmEmailVerification(verificationCode.trim());setVerificationCode("");setEmailStatus({enabled:true,verified:true});setVerificationMessage("Email berhasil diverifikasi.");}
                catch(e){setVerificationMessage(workspaceErrorMessage(e,"Verifikasi email"));}
                finally{setVerifying(false);}
              }}>
                <label className="text-xs sm:text-sm font-semibold text-slate-700">Kode verifikasi<input className={inputCls} value={verificationCode} onChange={e=>setVerificationCode(e.target.value)} autoComplete="one-time-code" maxLength={128} required/></label>
                <button disabled={verifying||!verificationCode.trim()} className="rounded-xl bg-[#60795e] hover:bg-[#4e634d] text-white px-4 py-2 text-sm font-bold shadow-sm transition disabled:opacity-50">Verifikasi</button>
              </form>
            </>}
            {verificationMessage&&<p role="status" className="text-xs sm:text-sm font-medium text-[#60795e] bg-[#FEFAF3] border border-[#B8CFB3] rounded-xl px-3.5 py-2.5">{verificationMessage}</p>}
          </section>
          <form
            className="rounded-3xl bg-white border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] p-6 space-y-4 shadow-md"
            onSubmit={async (e) => {
              e.preventDefault();
              setPasswordMessage("");
              if (newPassword !== confirmPassword) {
                setPasswordMessage("Konfirmasi password tidak cocok.");
                return;
              }
              setChanging(true);
              try {
                await authApi.changePassword(oldPassword, newPassword);
                setOldPassword("");
                setNewPassword("");
                setConfirmPassword("");
                logout();
              } catch (error) {
                setPasswordMessage(workspaceErrorMessage(error, "Perubahan password"));
              } finally {
                setChanging(false);
              }
            }}
          >
            <h2 className="text-xl font-bold text-slate-900">Ubah password</h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Setelah berhasil, semua sesi akun berakhir. Masuk kembali dengan password baru.
            </p>
            <label className="block text-xs sm:text-sm font-semibold text-slate-700">
              Password saat ini
              <input
                type="password"
                autoComplete="current-password"
                required
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                maxLength={72}
                className={inputCls}
              />
            </label>
            <label className="block text-xs sm:text-sm font-semibold text-slate-700">
              Password baru
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={72}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="block text-xs sm:text-sm font-semibold text-slate-700">
              Konfirmasi password baru
              <input
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputCls}
              />
            </label>
            {passwordMessage && (
              <p role="status" className="text-xs sm:text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                {passwordMessage}
              </p>
            )}
            <button
              type="submit"
              disabled={changing}
              className="rounded-xl bg-[#60795e] hover:bg-[#4e634d] text-white px-5 py-2.5 text-sm font-bold shadow-sm transition disabled:opacity-50"
            >
              {changing ? "Memperbarui…" : "Ubah password"}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
