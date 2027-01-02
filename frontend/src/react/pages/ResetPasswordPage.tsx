import React,{useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {ArrowLeft, KeyRound} from "lucide-react";
import {apiFetch} from "../services/apiClient";

const doodleStyle: React.CSSProperties = {
  backgroundColor: "#FDFBF7",
  backgroundImage: 'url("/doodle-pattern.svg")',
  backgroundRepeat: "repeat",
  backgroundSize: "320px 320px",
};

const inputCls =
  "mt-1 block w-full rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] px-3.5 py-2.5 text-sm font-normal text-slate-800 focus:outline-none focus:border-[#84A282] transition";

export function ResetPasswordPage(){
  const [token]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get("token")||"");
  const [enabled,setEnabled]=useState<boolean|null>(null);
  const [email,setEmail]=useState("");const [password,setPassword]=useState("");const [confirm,setConfirm]=useState("");
  const [message,setMessage]=useState("");const [busy,setBusy]=useState(false);const [done,setDone]=useState(false);
  useEffect(()=>{if(token)history.replaceState(history.state,"",window.location.pathname);apiFetch<{enabled:boolean}>("/api/auth/password-reset/status").then(v=>setEnabled(v.enabled)).catch(()=>{setEnabled(false);setMessage("Layanan pemulihan belum dapat dihubungi.");});},[token]);
  return (
    <main className="min-h-screen relative" style={doodleStyle}>
      <div className="min-h-screen bg-white/55 p-4 sm:p-6 flex items-center justify-center relative overflow-hidden">
        <div aria-hidden="true" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[460px] h-[460px] bg-[#B8CFB3]/25 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 w-full max-w-md space-y-4">
          <Link
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#60795e] bg-white border border-[#B8CFB3] px-3.5 py-2 rounded-xl shadow-sm transition"
            to="/login"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke login</span>
          </Link>
          <div className="bg-white rounded-3xl border border-[#B8CFB3] border-b-[3px] border-b-[#9BB699] p-6 sm:p-8 shadow-md space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#F6E2E9] border border-[#B8CFB3] text-[#60795e] flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900">{token?"Buat password baru":"Lupa password"}</h1>
                <p className="text-xs text-slate-500">Pemulihan akses akun SoalKu</p>
              </div>
            </div>
            {enabled===null?<p role="status" className="text-sm text-slate-600">Memeriksa layanan…</p>:!enabled?<p role="status" className="rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] px-3.5 py-3 text-xs sm:text-sm text-slate-700">Pemulihan melalui email belum diaktifkan. Hubungi pengelola SoalKu.</p>:!done&&<form className="space-y-4" onSubmit={async e=>{e.preventDefault();setMessage("");if(token&&password!==confirm){setMessage("Konfirmasi password tidak cocok.");return;}setBusy(true);try{if(token){await apiFetch<void>("/api/auth/password-reset/confirm",{method:"POST",body:JSON.stringify({token,password})});setMessage("Password diperbarui. Silakan masuk kembali.");}else{const result=await apiFetch<{message:string}>("/api/auth/password-reset/request",{method:"POST",body:JSON.stringify({email})});setMessage(result.message);}setPassword("");setConfirm("");setDone(true);}catch(error){setMessage(error instanceof Error?error.message:"Permintaan belum berhasil.");}finally{setBusy(false);}}}>
            {token?<><label className="block text-xs sm:text-sm font-semibold text-slate-700">Password baru<input required type="password" autoComplete="new-password" minLength={8} maxLength={72} value={password} onChange={e=>setPassword(e.target.value)} className={inputCls} /></label><label className="block text-xs sm:text-sm font-semibold text-slate-700">Konfirmasi<input required type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} className={inputCls} /></label></>:<label className="block text-xs sm:text-sm font-semibold text-slate-700">Email terdaftar dan terverifikasi<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} className={inputCls} /></label>}
            <button disabled={busy} className="w-full rounded-xl bg-[#60795e] hover:bg-[#4e634d] text-white px-5 py-2.5 text-sm font-bold shadow-sm transition disabled:opacity-50">{busy?"Memproses…":token?"Simpan password":"Kirim tautan reset"}</button></form>}
            {message&&<p role="status" className="rounded-xl border border-[#B8CFB3] bg-[#FEFAF3] px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-700">{message}</p>}
          </div>
        </div>
      </div>
    </main>
  );
}
