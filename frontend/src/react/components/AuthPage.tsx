import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import {
  Sparkles,
  School,
  BookOpen,
  GraduationCap,
  Lock,
  User,
  Mail,
  Eye,
  EyeOff,
  Zap,
  ArrowRight,
  ArrowLeft,
  Phone,
  AlertCircle,
  X,
  CheckCircle2,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { AuthMode, UserRole } from "../types/auth";
import { warmUpBackend } from "../services/apiClient";

interface AuthPageProps {
  initialMode?: AuthMode;
  initialRole?: UserRole;
  isModal?: boolean;
  onClose?: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode,
  initialRole,
  isModal = false,
  onClose,
}) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, register, getDashboardRoute } = useAuth();

  const roleParam = searchParams.get("role") as UserRole | null;
  const modeParam = searchParams.get("mode") as AuthMode | null;

  const validRole =
    initialRole && ["sd", "smp", "sma", "guru"].includes(initialRole)
      ? initialRole
      : roleParam && ["sd", "smp", "sma", "guru"].includes(roleParam)
        ? roleParam
        : "sd";
  const [role, setRole] = useState<UserRole>(validRole);
  const [roleSlideDir, setRoleSlideDir] = useState<"left" | "right">("right");
  const [mode, setMode] = useState<AuthMode>(initialMode || (modeParam === "register" ? "register" : "login"));
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    warmUpBackend();
  }, []);

  const ROLE_TABS: { id: UserRole; label: string }[] = [
    { id: "sd", label: "Siswa SD" },
    { id: "smp", label: "Siswa SMP" },
    { id: "sma", label: "Siswa SMA" },
    { id: "guru", label: "Guru" },
  ];
  const activeRoleIndex = Math.max(0, ROLE_TABS.findIndex((t) => t.id === role));

  useEffect(() => {
    if (!isModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isModal]);

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
    }
  }, [initialMode]);

  useEffect(() => {
    if (initialRole && ["sd", "smp", "sma", "guru"].includes(initialRole)) {
      setRole(initialRole);
    } else if (roleParam && ["sd", "smp", "sma", "guru"].includes(roleParam)) {
      setRole(roleParam);
    }
  }, [initialRole, roleParam]);

  // Form Fields State
  const [form, setForm] = useState({
    identifier: "",
    password: "",
    // SD
    sdName: "",
    sdNisn: "",
    sdGrade: "Kelas 4 SD",
    sdParentName: "",
    // SMP
    smpName: "",
    smpNisn: "",
    smpGrade: "Kelas 8 SMP",
    smpContact: "",
    // SMA
    smaName: "",
    smaNisn: "",
    smaGrade: "Kelas 10 SMA",
    smaContact: "",
    // Guru
    guruNameWithTitle: "",
    guruNip: "",
    guruSubject: "Matematika",
    guruEmail: "",
    guruJenjang: "SD" as "SD" | "SMP" | "SMA",
    isWaliKelas: true,
    kelasWali: "Kelas 4",
    isGuruMapel: true,
    mapelAjar: "Matematika",
  });

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value, ...(e.target.name === "guruJenjang" ? { kelasWali: e.target.value === "SMA" ? "Kelas 10" : e.target.value === "SMP" ? "Kelas 7" : "Kelas 4" } : {}) }));
    if (errorMessage) setErrorMessage(null);
  };

  const themeConfig = {
    sd: {
      headerBg: "bg-gradient-to-r from-[#B8CFB3] via-[#84A282] to-[#739071]",
      accentButton: "bg-[#84A282] hover:bg-[#739071] text-white shadow-[#84A282]/25",
      activeTab: "bg-[#84A282] text-white shadow-md shadow-[#84A282]/30",
      focusRing: "focus:ring-[#84A282]",
      badge: "Siswa SD (Kelas 4 - 6)",
      icon: <School className="w-5 h-5 text-[#FEFAF3]" />,
      subtext: "Portal Belajar Ceria & Latihan Adaptif",
    },
    smp: {
      headerBg: "bg-gradient-to-r from-[#739071] via-[#84A282] to-[#60795e]",
      accentButton: "bg-[#84A282] hover:bg-[#739071] text-white shadow-[#84A282]/25",
      activeTab: "bg-[#84A282] text-white shadow-md shadow-[#84A282]/30",
      focusRing: "focus:ring-[#84A282]",
      badge: "Siswa SMP (Kelas 7 - 9)",
      icon: <BookOpen className="w-5 h-5 text-[#FEFAF3]" />,
      subtext: "Portal Belajar & Latihan CBT Adaptif Terukur",
    },
    sma: {
      headerBg: "bg-gradient-to-r from-[#60795e] via-[#739071] to-[#4e634d]",
      accentButton: "bg-[#84A282] hover:bg-[#739071] text-white shadow-[#84A282]/25",
      activeTab: "bg-[#84A282] text-white shadow-md shadow-[#84A282]/30",
      focusRing: "focus:ring-[#84A282]",
      badge: "Siswa SMA (Kelas 10 - 12)",
      icon: <BookOpen className="w-5 h-5 text-[#FEFAF3]" />,
      subtext: "Portal Belajar & Latihan CBT 5 Opsi (A-E)",
    },
    guru: {
      headerBg: "bg-gradient-to-r from-[#60795e] via-[#4e634d] to-[#3d4e3c]",
      accentButton: "bg-[#84A282] hover:bg-[#739071] text-white shadow-[#84A282]/25",
      activeTab: "bg-[#60795e] text-white shadow-md shadow-[#60795e]/30",
      focusRing: "focus:ring-[#84A282]",
      badge: "Pendidik & Pengajar",
      icon: <GraduationCap className="w-5 h-5 text-[#B8CFB3]" />,
      subtext: "Portal Manajemen Bank Soal & Evaluasi Pengajar",
    },
  }[role];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      if (form.password.length < 8) {
        throw new Error("Kata sandi minimal 8 karakter.");
      }

      if (mode === "login") {
        if (!form.identifier.trim() || !form.password) {
          throw new Error("Lengkapi kredensial akun dan kata sandi.");
        }
        const loggedUser = await login({
          role,
          identifier: form.identifier,
          password: form.password,
          jenjang: role === "guru" ? form.guruJenjang : undefined,
        });
        navigate(getDashboardRoute(loggedUser.role));
      } else {
        // Mode Register Dinamis
        if (role === "sd") {
          if (!form.sdName.trim() || !form.sdNisn.trim() || !form.sdParentName.trim() || !form.password) {
            throw new Error("Nama lengkap, NISN/ID, Kelas, dan Nama Orang Tua wajib diisi.");
          }
          const newUser = await register({
            role: "sd",
            fullName: form.sdName,
            nisn: form.sdNisn,
            grade: form.sdGrade,
            parentName: form.sdParentName,
            password: form.password,
          });
          navigate(getDashboardRoute(newUser.role));
        } else if (role === "smp") {
          if (!form.smpName.trim() || !form.smpNisn.trim() || !form.smpContact.trim() || !form.password) {
            throw new Error("Nama lengkap, NISN, Kelas, dan Email/No HP wajib diisi.");
          }
          const newUser = await register({
            role: "smp",
            fullName: form.smpName,
            nisn: form.smpNisn,
            grade: form.smpGrade,
            contact: form.smpContact,
            password: form.password,
          });
          navigate(getDashboardRoute(newUser.role));
        } else if (role === "sma") {
          if (!form.smaName.trim() || !form.smaNisn.trim() || !form.smaContact.trim() || !form.password) {
            throw new Error("Nama lengkap, NISN, Kelas, dan Email/No HP wajib diisi.");
          }
          const newUser = await register({
            role: "sma",
            fullName: form.smaName,
            nisn: form.smaNisn,
            grade: form.smaGrade,
            contact: form.smaContact,
            password: form.password,
          });
          navigate(getDashboardRoute(newUser.role));
        } else {
          if (
            !form.guruNameWithTitle.trim() ||
            !form.guruNip.trim() ||
            !form.guruSubject.trim() ||
            !form.guruEmail.trim() ||
            !form.password
          ) {
            throw new Error("Lengkapi nama, NIP/NUPTK, email, dan kata sandi guru.");
          }
          const newUser = await register({
            role: "guru",
            fullNameWithTitle: form.guruNameWithTitle,
            nipOrNuptk: form.guruNip,
            subject: form.guruSubject,
            email: form.guruEmail,
            jenjang: form.guruJenjang,
            isWaliKelas: form.isWaliKelas,
            kelasWali: form.kelasWali,
            isGuruMapel: form.isGuruMapel,
            mapelAjar: form.mapelAjar,
            password: form.password,
          });
          navigate(getDashboardRoute(newUser.role));
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Gagal memproses autentikasi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      navigate("/");
    }
  };

  const content = (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      style={
        isModal
          ? undefined
          : {
              backgroundColor: "#FDFBF7",
              backgroundImage: 'url("/doodle-pattern.svg")',
              backgroundRepeat: "repeat",
              backgroundSize: "320px 320px",
            }
      }
      className={
        isModal
          ? "fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
          : "min-h-screen flex items-center justify-center p-4 sm:p-6 relative py-8 overflow-hidden"
      }
    >
      {/* Lapisan putih transparan hanya saat bukan modal overlay */}
      {!isModal && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 bg-white/50" />
      )}

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-[940px] bg-white rounded-[28px] shadow-2xl overflow-hidden border border-[#B8CFB3]/50 flex flex-col md:flex-row md:min-h-[600px] transition-all my-auto"
      >
        {/* PANEL KIRI: Ilustrasi Bertema SoalKu (Deep Forest Sage) */}
        <div className="md:w-[44%] bg-[#243E29] text-white relative overflow-hidden flex flex-col justify-between gap-6 p-7 sm:p-8 pb-8 sm:pb-9">
          <img
            src="/auth-illustration.jpg"
            alt="Ilustrasi Meja Belajar Editorial SoalKu"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#243E29]/80 via-transparent to-[#1A2E1E]/45" />

          {/* Brand & Headline */}
          <div className="relative z-10 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/15 backdrop-blur-md border border-white/20 flex items-center justify-center overflow-hidden p-1 shrink-0">
                <img
                  src="/mascot/dragon-head-logo.png"
                  alt="Logo SoalKu"
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-lg font-extrabold tracking-tight text-white">SoalKu</span>
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl sm:text-[28px] font-extrabold leading-[1.18] tracking-tight text-white">
                {mode === "login"
                  ? "Kuasai materi sulit, tanpa bingung."
                  : "Mulai belajar adaptif, lebih terarah."}
              </h1>
              <p className="text-xs text-[#D3E2D0] leading-relaxed">
                {themeConfig.subtext}
              </p>
            </div>
          </div>

          {/* Floating Feature Pills (Desktop) */}
          <div className="relative z-10 hidden md:flex flex-col gap-3 mt-4 pb-1">
            <div className="self-start flex items-center gap-2.5 bg-white/95 backdrop-blur-sm text-slate-800 px-3.5 py-2.5 rounded-2xl shadow-lg border border-white/60">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] font-medium text-slate-500 leading-none">
                  {mode === "login" ? "Mulai dari" : "Langkah pertama"}
                </p>
                <p className="text-xs font-bold text-slate-900 mt-0.5">
                  {mode === "login" ? "Import Modul AI" : "Buat akunmu"}
                </p>
              </div>
            </div>

            <div className="self-end flex items-center gap-2.5 bg-white/95 backdrop-blur-sm text-slate-800 px-3.5 py-2.5 rounded-2xl shadow-lg border border-white/60">
              <div className="w-8 h-8 rounded-xl bg-[#E8F0E8] text-[#4A6B47] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] font-medium text-slate-500 leading-none">Latihan adaptif</p>
                <p className="text-xs font-bold text-slate-900 mt-0.5">Siap Hadapi Ujian</p>
              </div>
            </div>
          </div>
        </div>

        {/* PANEL KANAN: Form Login & Register */}
        <div className="md:w-[56%] p-6 sm:p-9 relative flex flex-col justify-center bg-white">
          {/* Tombol Kembali ke Beranda (X) */}
          <button
            type="button"
            onClick={handleClose}
            title="Tutup / Kembali ke Beranda"
            className="absolute top-5 right-5 w-8 h-8 rounded-full bg-[#FEFAF3] hover:bg-slate-100 border border-slate-200/70 text-slate-500 hover:text-slate-800 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="space-y-4">
            {/* Switcher Portal (SD / SMP / SMA / Guru) dengan Sliding Pill */}
            <div className="relative grid grid-cols-4 p-1 rounded-full bg-[#FEFAF3] border border-[#B8CFB3]/60 max-w-sm">
              <div
                aria-hidden="true"
                className="absolute top-1 bottom-1 left-1 rounded-full bg-[#84A282] shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  width: "calc((100% - 8px) / 4)",
                  transform: `translateX(${activeRoleIndex * 100}%)`,
                }}
              />
              {ROLE_TABS.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === role) return;
                    setRoleSlideDir(idx > activeRoleIndex ? "right" : "left");
                    setRole(item.id);
                    setErrorMessage(null);
                  }}
                  className={`relative z-10 px-2 py-1.5 rounded-full text-[11px] font-bold transition-colors duration-200 whitespace-nowrap ${
                    role === item.id ? "text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Heading */}
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                {mode === "login"
                  ? "Selamat datang kembali"
                  : `Daftar Akun ${role === "sd" ? "Siswa SD" : role === "smp" ? "Siswa SMP" : role === "sma" ? "Siswa SMA" : "Guru"}`}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {mode === "login"
                  ? `Masuk ke ${themeConfig.badge} untuk lanjut ke dasbor.`
                  : "Mulai perjalanan belajarmu di SoalKu secara gratis."}
              </p>
            </div>

            {/* Notifikasi Error */}
            {errorMessage && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2.5 text-xs text-rose-700">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* 2 & 3. Form Input (Smooth Slide Samping saat pindah tab Role atau Login <-> Register) */}
            <form
              key={`${mode}-${role}`}
              onSubmit={handleSubmit}
              className={`space-y-3.5 ${
                roleSlideDir === "right" ? "animate-slide-in-right" : "animate-slide-in-left"
              }`}
            >
              {mode === "login" ? (
                /* LOGIN */
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {role === "sd"
                        ? "NISN / ID Siswa SD"
                        : role === "smp"
                          ? "Email Siswa / NISN SMP"
                          : role === "sma"
                            ? "Email Siswa / NISN SMA"
                            : "Email Resmi Guru / NIP / NUPTK"}
                    </label>
                    <div className="relative">
                      {role === "guru" ? (
                        <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      ) : (
                        <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      )}
                      <input
                        type="text"
                        name="identifier"
                        value={form.identifier}
                        onChange={handleInputChange}
                        placeholder={
                          role === "sd"
                            ? "Contoh: 0012345678"
                            : role === "guru"
                              ? "nama.guru@sekolah.sch.id atau NIP"
                              : "nama@sekolah.sch.id atau 10 digit NISN"
                        }
                        className={`w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Kata Sandi</label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type={showPassword ? "text" : "password"}
                        name="password"
                        value={form.password}
                        onChange={handleInputChange}
                        placeholder="Masukkan kata sandi akun"
                        className={`w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                /* REGISTER DINAMIS PER ROLE */
                <>
                  {/* FIELD SISWA SD */}
                  {role === "sd" && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap Siswa</label>
                        <input
                          type="text"
                          name="sdName"
                          value={form.sdName}
                          onChange={handleInputChange}
                          maxLength={80}
                          placeholder="Contoh: Aditya Bintang Pratama"
                          className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">NISN / ID Siswa</label>
                          <input
                            type="text"
                            name="sdNisn"
                            value={form.sdNisn}
                            onChange={handleInputChange}
                            placeholder="0012345678"
                            className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Kelas (4 - 6)</label>
                          <div className="relative">
                            <select
                              name="sdGrade"
                              value={form.sdGrade}
                              onChange={handleInputChange}
                              className={`w-full appearance-none pl-3 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 cursor-pointer ${themeConfig.focusRing}`}
                            >
                              {[4, 5, 6].map((k) => (
                                <option key={k} value={`Kelas ${k} SD`}>
                                  Kelas {k} SD
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="w-4 h-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Nama Orang Tua / Wali</label>
                        <input
                          type="text"
                          name="sdParentName"
                          value={form.sdParentName}
                          onChange={handleInputChange}
                          maxLength={80}
                          placeholder="Nama lengkap ayah / ibu / wali"
                          className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                        />
                      </div>
                    </>
                  )}

                  {/* FIELD SISWA SMP */}
                  {role === "smp" && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap Siswa</label>
                        <input
                          type="text"
                          name="smpName"
                          value={form.smpName}
                          onChange={handleInputChange}
                          maxLength={80}
                          placeholder="Contoh: Arya Pratama Putra"
                          className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">NISN Siswa</label>
                          <input
                            type="text"
                            name="smpNisn"
                            value={form.smpNisn}
                            onChange={handleInputChange}
                            placeholder="10 digit NISN"
                            className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Kelas (7 - 9)</label>
                          <div className="relative">
                            <select
                              name="smpGrade"
                              value={form.smpGrade}
                              onChange={handleInputChange}
                              className={`w-full appearance-none pl-3 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 cursor-pointer ${themeConfig.focusRing}`}
                            >
                              <option value="Kelas 7 SMP">Kelas 7 SMP</option>
                              <option value="Kelas 8 SMP">Kelas 8 SMP</option>
                              <option value="Kelas 9 SMP">Kelas 9 SMP</option>
                            </select>
                            <ChevronDown className="w-4 h-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Email / No. HP Aktif</label>
                        <div className="relative">
                          <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                          <input
                            type="text"
                            name="smpContact"
                            value={form.smpContact}
                            onChange={handleInputChange}
                            placeholder="email@sekolah.sch.id atau 0812xxxx"
                            className={`w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {/* FIELD SISWA SMA */}
                  {role === "sma" && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap Siswa</label>
                        <input
                          type="text"
                          name="smaName"
                          value={form.smaName}
                          onChange={handleInputChange}
                          maxLength={80}
                          placeholder="Contoh: Raka Pratama"
                          className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">NISN</label>
                          <input
                            type="text"
                            name="smaNisn"
                            value={form.smaNisn}
                            onChange={handleInputChange}
                            placeholder="006xxxxxxx"
                            className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
                          <div className="relative">
                            <select
                              name="smaGrade"
                              value={form.smaGrade}
                              onChange={handleInputChange}
                              className={`w-full appearance-none pl-3.5 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 cursor-pointer ${themeConfig.focusRing}`}
                            >
                              <option value="Kelas 10 SMA">Kelas 10 SMA</option>
                              <option value="Kelas 11 SMA">Kelas 11 SMA</option>
                              <option value="Kelas 12 SMA">Kelas 12 SMA</option>
                            </select>
                            <ChevronDown className="w-4 h-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Email / No. HP Aktif</label>
                        <div className="relative">
                          <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                          <input
                            type="text"
                            name="smaContact"
                            value={form.smaContact}
                            onChange={handleInputChange}
                            placeholder="email@sekolah.sch.id atau 0812xxxx"
                            className={`w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {/* FIELD GURU */}
                  {role === "guru" && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap & Gelar</label>
                        <input
                          type="text"
                          name="guruNameWithTitle"
                          value={form.guruNameWithTitle}
                          onChange={handleInputChange}
                          maxLength={80}
                          placeholder="Contoh: Dra. Ratna Kumalasari, M.Pd."
                          className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Jenjang Guru</label>
                          <div className="relative">
                            <select
                              name="guruJenjang"
                              value={form.guruJenjang}
                              onChange={handleInputChange}
                              className={`w-full appearance-none pl-3.5 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 cursor-pointer ${themeConfig.focusRing}`}
                            >
                              <option value="SD">Guru SD (Sekolah Dasar)</option>
                              <option value="SMP">Guru SMP (Sekolah Menengah Pertama)</option>
                              <option value="SMA">Guru SMA (Sekolah Menengah Atas)</option>
                            </select>
                            <ChevronDown className="w-4 h-4 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Mata Pelajaran Diampu</label>
                          <input
                            type="text"
                            name="guruSubject"
                            value={form.guruSubject}
                            onChange={(e) => {
                              handleInputChange(e);
                              setForm((prev) => ({ ...prev, mapelAjar: e.target.value }));
                            }}
                            placeholder={form.guruJenjang === "SD" ? "Contoh: Matematika / IPAS" : "Contoh: Matematika"}
                            className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                          />
                        </div>
                      </div>

                      {/* Spesifikasi Wali Kelas & Guru Mapel */}
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <span className="text-xs font-bold text-slate-800 block">Peran Guru di Sekolah:</span>
                        <div className="space-y-2">
                          <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700">
                            <input
                              type="checkbox"
                              checked={form.isWaliKelas}
                              onChange={(e) => setForm((prev) => ({ ...prev, isWaliKelas: e.target.checked }))}
                              className="rounded border-slate-300 text-[#84A282] focus:ring-[#84A282]"
                            />
                            <span>Merangkap sebagai <strong>Wali Kelas</strong> (semua mata pelajaran)</span>
                          </label>
                          {form.isWaliKelas && (
                            <div className="pl-6 pt-1 flex items-center gap-2">
                              <span className="text-xs text-slate-500">Kelas Wali:</span>
                              <div className="relative">
                                <select
                                  name="kelasWali"
                                  value={form.kelasWali}
                                  onChange={handleInputChange}
                                  className="appearance-none pl-2.5 pr-7 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#84A282] cursor-pointer"
                                >
                                  {form.guruJenjang === "SD" ? (
                                    <>
                                      <option value="Kelas 4">Kelas 4 SD</option>
                                      <option value="Kelas 5">Kelas 5 SD</option>
                                      <option value="Kelas 6">Kelas 6 SD</option>
                                    </>
                                  ) : form.guruJenjang === "SMP" ? (
                                    <>
                                      <option value="Kelas 7">Kelas 7 SMP</option>
                                      <option value="Kelas 8">Kelas 8 SMP</option>
                                      <option value="Kelas 9">Kelas 9 SMP</option>
                                    </>
                                  ) : (
                                    <>
                                      <option value="Kelas 10">Kelas 10 SMA</option>
                                      <option value="Kelas 11">Kelas 11 SMA</option>
                                      <option value="Kelas 12">Kelas 12 SMA</option>
                                    </>
                                  )}
                                </select>
                                <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                              </div>
                            </div>
                          )}

                          <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 pt-1 border-t border-slate-200/60">
                            <input
                              type="checkbox"
                              checked={form.isGuruMapel}
                              onChange={(e) => setForm((prev) => ({ ...prev, isGuruMapel: e.target.checked }))}
                              className="rounded border-slate-300 text-[#84A282] focus:ring-[#84A282]"
                            />
                            <span>Sebagai <strong>Guru Mata Pelajaran</strong> ({form.guruSubject || "Matematika"})</span>
                          </label>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">NIP / NUPTK</label>
                          <input
                            type="text"
                            name="guruNip"
                            value={form.guruNip}
                            onChange={handleInputChange}
                            placeholder="Nomor NIP / NUPTK"
                            className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Email Resmi Sekolah</label>
                          <input
                            type="email"
                            name="guruEmail"
                            value={form.guruEmail}
                            onChange={handleInputChange}
                            placeholder="nama.guru@sekolah.sch.id"
                            className={`w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {/* Password Input */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Kata Sandi Baru</label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type={showPassword ? "text" : "password"}
                        name="password"
                        value={form.password}
                        onChange={handleInputChange}
                        placeholder="Minimal 8 karakter"
                        minLength={8}
                        className={`w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 ${themeConfig.focusRing}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition"
                        aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Tombol Submit */}
              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full py-3 px-4 rounded-xl font-semibold text-sm shadow-lg flex items-center justify-center gap-2 transition-all ${themeConfig.accentButton} disabled:opacity-60`}
              >
                <span>
                  {isSubmitting
                    ? "Menyiapkan server / memproses..."
                    : mode === "login"
                      ? `Masuk Sebagai ${role === "sd" ? "Siswa SD" : role === "smp" ? "Siswa SMP" : role === "sma" ? "Siswa SMA" : "Guru"}`
                      : `Daftar Akun ${role === "sd" ? "Siswa SD" : role === "smp" ? "Siswa SMP" : role === "sma" ? "Siswa SMA" : `Guru ${form.guruJenjang}`}`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {mode === "login" && <div className="text-center"><a href="/reset-password" className="text-xs font-semibold text-[#60795e] hover:underline">Lupa password?</a></div>}
            {/* Toggle Switch Mode */}
            <div className="pt-2 border-t border-slate-100 text-center">
              {mode === "login" ? (
                <p className="text-xs text-slate-500">
                  Belum punya akun {role.toUpperCase()}?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("register");
                      setErrorMessage(null);
                    }}
                    className="font-bold text-[#60795e] hover:text-[#4e634d] hover:underline ml-1"
                  >
                    Daftar sekarang
                  </button>
                </p>
              ) : (
                <p className="text-xs text-slate-500">
                  Sudah memiliki akun?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("login");
                      setErrorMessage(null);
                    }}
                    className="font-bold text-[#60795e] hover:text-[#4e634d] hover:underline ml-1"
                  >
                    Masuk di sini
                  </button>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (isModal && typeof document !== "undefined") {
    return createPortal(content, document.body);
  }

  return content;
};
