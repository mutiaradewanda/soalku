import React,{useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {apiFetch} from "../services/apiClient";

export function ResetPasswordPage(){
  const [token]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get("token")||"");
  const [enabled,setEnabled]=useState<boolean|null>(null);
  const [email,setEmail]=useState("");const [password,setPassword]=useState("");const [confirm,setConfirm]=useState("");
  const [message,setMessage]=useState("");const [busy,setBusy]=useState(false);const [done,setDone]=useState(false);
  useEffect(()=>{if(token)history.replaceState(history.state,"",window.location.pathname);apiFetch<{enabled:boolean}>("/api/auth/password-reset/status").then(v=>setEnabled(v.enabled)).catch(()=>{setEnabled(false);setMessage("Layanan pemulihan belum dapat dihubungi.");});},[token]);
  return <main className="min-h-screen bg-[#FEFAF3] p-6 flex items-center justify-center"><div className="bg-white rounded-3xl border p-6 w-full max-w-md space-y-4"><Link className="text-[#60795e] font-semibold" to="/login">← Kembali ke login</Link><h1 className="text-2xl font-bold">{token?"Buat password baru":"Lupa password"}</h1>
  {enabled===null?<p role="status">Memeriksa layanan…</p>:!enabled?<p role="status">Pemulihan melalui email belum diaktifkan. Hubungi pengelola SoalKu.</p>:!done&&<form className="space-y-4" onSubmit={async e=>{e.preventDefault();setMessage("");if(token&&password!==confirm){setMessage("Konfirmasi password tidak cocok.");return;}setBusy(true);try{if(token){await apiFetch<void>("/api/auth/password-reset/confirm",{method:"POST",body:JSON.stringify({token,password})});setMessage("Password diperbarui. Silakan masuk kembali.");}else{const result=await apiFetch<{message:string}>("/api/auth/password-reset/request",{method:"POST",body:JSON.stringify({email})});setMessage(result.message);}setPassword("");setConfirm("");setDone(true);}catch(error){setMessage(error instanceof Error?error.message:"Permintaan belum berhasil.");}finally{setBusy(false);}}}>
  {token?<><label className="block">Password baru<input required type="password" autoComplete="new-password" minLength={8} maxLength={72} value={password} onChange={e=>setPassword(e.target.value)} className="block border rounded-xl p-3 w-full" /></label><label className="block">Konfirmasi<input required type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} className="block border rounded-xl p-3 w-full" /></label></>:<label className="block">Email terdaftar dan terverifikasi<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} className="block border rounded-xl p-3 w-full" /></label>}
  <button disabled={busy} className="rounded-xl bg-[#60795e] text-white px-5 py-3 disabled:opacity-50">{busy?"Memproses…":token?"Simpan password":"Kirim tautan reset"}</button></form>}{message&&<p role="status" className="text-sm">{message}</p>}</div></main>;
}
