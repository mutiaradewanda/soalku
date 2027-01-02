import React, { useState, useEffect } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { DragonMascot } from "../components/DragonMascot";
import { AuthPage } from "../components/AuthPage";
import { InteractiveBook3D } from "../components/InteractiveBook3D";
import { AuthMode, UserRole } from "../types/auth";

interface LandingPageProps {
  initialAuthMode?: AuthMode;
}

export const LandingPage: React.FC<LandingPageProps> = ({ initialAuthMode }) => {
  const { user, isAuthenticated, getDashboardRoute } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const roleParam = searchParams.get("role") as UserRole | null;
  const modeParam = searchParams.get("mode") as AuthMode | null;

  const [authModalOpen, setAuthModalOpen] = useState<boolean>(
    Boolean(initialAuthMode || modeParam || roleParam)
  );
  const [authModalMode, setAuthModalMode] = useState<AuthMode>(
    initialAuthMode || (modeParam === "register" ? "register" : "login")
  );
  const [authModalRole, setAuthModalRole] = useState<UserRole>(
    roleParam && ["sd", "smp", "guru"].includes(roleParam) ? roleParam : "sd"
  );

  useEffect(() => {
    if (initialAuthMode) {
      setAuthModalMode(initialAuthMode);
      setAuthModalOpen(true);
    }
  }, [initialAuthMode]);

  const openAuthModal = (mode: AuthMode, role: UserRole = "sd") => {
    setAuthModalMode(mode);
    setAuthModalRole(role);
    setAuthModalOpen(true);
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-800 selection:bg-[#B8CFB3] selection:text-slate-900">
      {/* Navigation Bar */}
      <header className="relative z-20 border-b border-[#B8CFB3] border-b-2 border-b-[#84A282]/30 bg-[#FEFAF3]/95 backdrop-blur-md sticky top-0 shadow-lg shadow-black/8">
        <div className="max-w-6xl mx-auto px-6 sm:px-8 lg:px-10 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 group">
            <span className="text-xl font-black tracking-tight text-slate-900">
              Soal<span className="text-[#84A282]">Ku</span>
            </span>
            <DragonMascot
              variant="logo"
              className="w-8 h-8 group-hover:scale-110 transition-transform"
            />
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-sm text-slate-600 font-medium">
            {[
              { id: "portal", label: "Portal" },
              { id: "fitur", label: "Fitur" },
              { id: "keunggulan", label: "Keunggulan" },
            ].map((nav) => (
              <a
                key={nav.id}
                href={`#${nav.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(nav.id)?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                }}
                className="hover:text-[#84A282] transition-colors"
              >
                {nav.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3">
            {isAuthenticated && user ? (
              <Link
                to={getDashboardRoute(user.role)}
                className="flex items-center gap-2 px-5 py-2 rounded-xl bg-[#84A282] hover:bg-[#739071] text-white text-sm font-semibold transition-colors border-b-2 border-b-[#60795e] shadow-md shadow-[#84A282]/30 active:translate-y-0.5"
              >
                <span>Dashboard ({user.name.split(" ")[0]})</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openAuthModal("login")}
                  className="px-4 py-2 text-sm text-slate-700 hover:text-[#84A282] font-semibold transition-colors rounded-xl bg-white/70 hover:bg-[#F6E2E9]/40 shadow-sm border border-[#B8CFB3]/40 border-b-2 border-b-[#B8CFB3] active:translate-y-0.5"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => openAuthModal("register")}
                  className="px-5 py-2 text-sm font-bold rounded-xl bg-[#84A282] hover:bg-[#739071] text-white transition-colors border-b-2 border-b-[#60795e] shadow-md shadow-[#84A282]/30 active:translate-y-0.5"
                >
                  Daftar
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative z-10 pt-12 pb-20 lg:pt-16 lg:pb-28 overflow-hidden">
        <div className="max-w-6xl mx-auto px-6 sm:px-8 lg:px-10">
          <div className="grid lg:grid-cols-12 gap-12 items-center">
            {/* Left Column: Hero Copy & Actions */}
            <div className="lg:col-span-7">
              <h1 className="text-4xl sm:text-5xl lg:text-[3.25rem] font-black tracking-tight leading-[1.15] text-slate-900">
                Kuasai Materi Sulit dengan{" "}
                <span className="text-[#84A282]">
                  Latihan Adaptif Cerdas
                </span>
              </h1>

              <p className="mt-6 text-base sm:text-lg text-slate-600 max-w-xl leading-relaxed">
                SoalKu secara otomatis mendeteksi topik kelemahan belajar siswa SD, SMP,
                dan SMA, menyajikan soal berjenjang presisi, serta membantu guru
                menyusun draf penilaian melalui agen AI yang menjalankan alat dan menunggu validasi guru.
              </p>

              <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
                <button
                  type="button"
                  onClick={() => openAuthModal("register")}
                  className="px-7 py-3.5 rounded-xl bg-[#84A282] hover:bg-[#739071] text-white font-bold text-sm flex items-center justify-center gap-2.5 transition-colors shadow-sm"
                >
                  <span>Mulai Latihan Sekarang</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => openAuthModal("login")}
                  className="px-6 py-3.5 rounded-xl border border-[#B8CFB3] bg-white hover:bg-[#FEFAF3] text-slate-700 hover:text-slate-900 text-sm font-bold text-center transition-colors shadow-sm"
                >
                  Masuk ke Akun
                </button>
              </div>

              {/* 3 Metric Stats */}
              <div className="mt-12 pt-6 border-t border-[#B8CFB3]/50 grid grid-cols-3 gap-6 max-w-md">
                <div>
                  <p className="text-2xl font-black text-slate-900">3 Jenjang</p>
                  <p className="mt-0.5 text-xs text-slate-500 font-semibold">SD, SMP, SMA</p>
                </div>
                <div>
                  <p className="text-2xl font-black text-slate-900">AI</p>
                  <p className="mt-0.5 text-xs text-slate-500 font-semibold">Ringkasan &amp; Soal</p>
                </div>
                <div>
                  <p className="text-2xl font-black text-slate-900">3 Mode</p>
                  <p className="mt-0.5 text-xs text-slate-500 font-semibold">Acak, Timer, Kelemahan</p>
                </div>
              </div>
            </div>

            {/* Right Column: Interactive 3D Flipbook Animation */}
            <div className="lg:col-span-5 relative mt-6 lg:mt-0">
              <InteractiveBook3D onStartClick={() => openAuthModal("register")} />
            </div>
          </div>
        </div>
      </section>

      {/* Portal Section */}
      <section id="portal" className="py-24 border-t border-[#B8CFB3]/40 bg-white/50 relative z-10">
        <div className="max-w-6xl mx-auto px-6 sm:px-8 lg:px-10">
          <div className="max-w-2xl mb-16">
            <h2 className="text-3xl font-black text-slate-900 tracking-tight">
              Dirancang untuk Setiap Kebutuhan Belajar
            </h2>
            <p className="mt-4 text-slate-600 leading-relaxed font-medium">
              Setiap portal dirancang dengan tampilan dan fitur yang tepat sesuai
              tahapan perkembangan belajar.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Card SD */}
            <div className="rounded-3xl bg-[#FEFAF3] border border-[#B8CFB3] hover:border-[#84A282] p-8 flex flex-col justify-between transition-colors shadow-sm">
              <div>
                <h3 className="text-xl font-bold text-slate-900 mb-3">
                  Portal Siswa SD
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed mb-6">
                  Lingkungan belajar ramah anak, dilengkapi visual gambar materi
                  serta keterlibatan pendampingan orang tua.
                </p>
                <ul className="space-y-2.5 text-sm text-slate-600 mb-8 font-medium">
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    3 Pilihan Opsi Sederhana (A, B, C)
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    Pendampingan Data Orang Tua
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    Gamifikasi Bintang &amp; XP
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => openAuthModal("login", "sd")}
                className="w-full py-3 rounded-xl border border-[#B8CFB3] bg-white hover:bg-[#F6E2E9] text-slate-800 text-sm text-center font-bold transition-colors shadow-sm"
              >
                Masuk Portal SD
              </button>
            </div>

            {/* Card SMP */}
            <div className="rounded-3xl bg-white border-2 border-[#84A282] p-8 flex flex-col justify-between transition-colors shadow-md relative">
              <div className="absolute -top-3 left-8 bg-[#84A282] text-white text-[11px] font-bold px-3 py-0.5 rounded-full uppercase tracking-wider">
                Populer
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900 mb-3">
                  Portal Siswa SMP
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed mb-6">
                  Simulasi CBT sesungguhnya dengan 4 opsi pilihan ganda,
                  jembatan keledai AI, dan target fokus kelemahan.
                </p>
                <ul className="space-y-2.5 text-sm text-slate-600 mb-8 font-medium">
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    Latihan Berwaktu &amp; Ragu-ragu
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    Jembatan Keledai &amp; Tips Cepat
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    Analisis Akurasi Topik Otomatis
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => openAuthModal("login", "smp")}
                className="w-full py-3 rounded-xl bg-[#84A282] hover:bg-[#739071] text-white text-sm text-center font-bold transition-colors shadow-sm"
              >
                Masuk Portal SMP
              </button>
            </div>

            {/* Card SMA */}
            <div className="rounded-3xl bg-[#FEFAF3] border border-[#B8CFB3] hover:border-[#84A282] p-8 flex flex-col justify-between transition-colors shadow-sm">
              <div>
                <h3 className="text-xl font-bold text-slate-900 mb-3">Portal Siswa SMA</h3>
                <p className="text-sm text-slate-600 leading-relaxed mb-6">Latihan adaptif untuk kelas 10–12, dengan materi mandiri dan evaluasi penguasaan topik.</p>
                <ul className="space-y-2.5 text-sm text-slate-600 mb-8 font-medium">
                  {['Latihan dan simulasi berwaktu', 'Unggah materi dan soal AI', 'Remedial & rapor belajar'].map(item => <li key={item} className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-[#84A282]" />{item}</li>)}
                </ul>
              </div>
              <button type="button" onClick={() => openAuthModal("login", "sma")} className="w-full py-3 rounded-xl border border-[#B8CFB3] bg-white hover:bg-[#F6E2E9] text-slate-800 text-sm text-center font-bold transition-colors shadow-sm">Masuk Portal SMA</button>
            </div>

            {/* Card Guru */}
            <div className="rounded-3xl bg-[#FEFAF3] border border-[#B8CFB3] hover:border-[#84A282] p-8 flex flex-col justify-between transition-colors shadow-sm">
              <div>
                <h3 className="text-xl font-bold text-slate-900 mb-3">
                  Portal Guru
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed mb-6">
                  Agen penilaian memilih alat ekstraksi, penyusunan, validasi dan revisi. Guru meninjau draf sebelum soal dipakai dalam ujian privat.
                </p>
                <ul className="space-y-2.5 text-sm text-slate-600 mb-8 font-medium">
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    Trace alat & tinjauan draf agen
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    Generator Kode Undangan Kelas
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#84A282]"></span>
                    Evaluasi Analisis Rapor Siswa
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => openAuthModal("login", "guru")}
                className="w-full py-3 rounded-xl border border-[#B8CFB3] bg-white hover:bg-[#F6E2E9] text-slate-800 text-sm text-center font-bold transition-colors shadow-sm"
              >
                Masuk Portal Guru
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="fitur" className="py-24 border-t border-[#B8CFB3]/40 relative z-10">
        <div className="max-w-6xl mx-auto px-6 sm:px-8 lg:px-10">
          <div className="max-w-2xl mb-16">
            <h2 className="text-3xl font-black text-slate-900 tracking-tight">
              Kecerdasan Buatan yang Benar-benar Membantu
            </h2>
            <p className="mt-4 text-slate-600 leading-relaxed font-medium">
              Mulai dari deteksi kelemahan hingga ekstraksi modul dokumen untuk
              mempermudah belajar mengajar.
            </p>
          </div>

          <div id="keunggulan" className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="p-6 rounded-3xl bg-white border border-[#B8CFB3] hover:border-[#84A282] transition-colors shadow-sm">
              <h4 className="font-bold text-slate-900 text-base mb-3">
                Algoritma Fokus Kelemahan
              </h4>
              <p className="text-sm text-slate-600 leading-relaxed">
                Secara adaptif menghitung rasio salah dan menyajikan soal
                penguatan di materi yang paling butuh perbaikan.
              </p>
            </div>

            <div className="p-6 rounded-3xl bg-white border border-[#B8CFB3] hover:border-[#84A282] transition-colors shadow-sm">
              <h4 className="font-bold text-slate-900 text-base mb-3">
                Simulasi CBT Responsif
              </h4>
              <p className="text-sm text-slate-600 leading-relaxed">
                Navigasi butir nomor cepat, status ragu-ragu, hitung mundur
                timer, serta shortcut keyboard praktis.
              </p>
            </div>

            <div className="p-6 rounded-3xl bg-white border border-[#B8CFB3] hover:border-[#84A282] transition-colors shadow-sm">
              <h4 className="font-bold text-slate-900 text-base mb-3">
                Agen Penilaian Berbantuan AI
              </h4>
              <p className="text-sm text-slate-600 leading-relaxed">
                Guru mengunggah materi privat, agen menjalankan alat berdasarkan kebutuhan, lalu guru menyetujui atau merevisi draf sebelum publikasi.
              </p>
            </div>

            <div className="p-6 rounded-3xl bg-white border border-[#B8CFB3] hover:border-[#84A282] transition-colors shadow-sm">
              <h4 className="font-bold text-slate-900 text-base mb-3">
                Rapor Evaluasi Komprehensif
              </h4>
              <p className="text-sm text-slate-600 leading-relaxed">
                Grafik akurasi, perbandingan topik remedial, dan histori
                kemajuan belajar yang terstruktur.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Bottom Banner */}
      <section className="py-20 border-t border-[#B8CFB3]/40 bg-[#F6E2E9]/40 relative z-10 overflow-hidden">
        <div className="max-w-6xl mx-auto px-6 sm:px-8 lg:px-10">
          <div className="max-w-3xl mx-auto bg-white border border-[#B8CFB3] rounded-3xl p-8 sm:p-12 shadow-md relative">
            <div className="flex flex-col sm:flex-row items-center gap-6 sm:gap-10">
              <div className="space-y-3 text-center sm:text-left flex-1">
                <h3 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                  Siap Meningkatkan Nilai &amp; Pemahaman Belajarmu?
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed font-medium">
                  Ayo bergabung sekarang bersama platform belajar cerdas SoalKu. Cukup
                  daftar akun baru atau masuk ke akun Anda dalam hitungan detik!
                </p>
                <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openAuthModal("register")}
                    className="w-full sm:w-auto px-6 py-3 bg-[#84A282] hover:bg-[#739071] text-white font-bold rounded-xl text-xs transition-colors shadow-sm text-center"
                  >
                    Daftar Sekarang — Gratis
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuthModal("login")}
                    className="w-full sm:w-auto px-6 py-3 border border-[#B8CFB3] bg-white hover:bg-[#FEFAF3] text-slate-700 rounded-xl text-xs font-bold transition-colors shadow-sm text-center"
                  >
                    Masuk Portal
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#B8CFB3]/40 py-10 text-sm text-slate-600 relative z-10 bg-[#FEFAF3]">
        <div className="max-w-6xl mx-auto px-6 sm:px-8 lg:px-10 flex flex-col sm:flex-row items-center justify-center gap-4">
          <div className="flex items-center gap-6">
            <button type="button" onClick={() => openAuthModal("login", "sd")} className="hover:text-[#84A282] transition-colors">
              Portal SD
            </button>
            <button type="button" onClick={() => openAuthModal("login", "smp")} className="hover:text-[#84A282] transition-colors">
              Portal SMP
            </button>
            <button type="button" onClick={() => openAuthModal("login", "sma")} className="hover:text-[#84A282] transition-colors">Portal SMA</button>
            <button type="button" onClick={() => openAuthModal("login", "guru")} className="hover:text-[#84A282] transition-colors">
              Portal Guru
            </button>
            <button type="button" onClick={() => openAuthModal("login")} className="hover:text-[#84A282] transition-colors">
              Login / Register
            </button>
          </div>
        </div>
      </footer>

      {/* Modal Overlay Login & Register langsung di atas Landing Page */}
      {authModalOpen && (
        <AuthPage
          isModal
          initialMode={authModalMode}
          initialRole={authModalRole}
          onClose={() => {
            setAuthModalOpen(false);
            if (location.pathname !== "/") {
              navigate("/", { replace: true });
            }
          }}
        />
      )}
    </div>
  );
};

export default LandingPage;
