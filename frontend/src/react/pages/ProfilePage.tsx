import React, {useState} from "react";
import {Link} from "react-router-dom";
import {useAuth} from "../context/AuthContext";
import {authApi, type BackendProfile} from "../services/authApi";
import { workspaceErrorMessage } from "../services/workspaceIntegrity";

export function ProfilePage(){
  const {user,updateProfile,getDashboardRoute,logout}=useAuth();
  const [profile,setProfile]=useState<BackendProfile>(()=>user?.role==="guru"?{
    identitas:user.nuptkOrNip,jenjang:user.jenjang,mapel:user.subject,waliKelas:user.isWaliKelas,kelasWali:user.kelasWali,guruMapel:user.isGuruMapel,mapelAjar:user.mapelAjar
  }:user?{identitas:user.nisn,jenjang:user.role.toUpperCase() as "SD"|"SMP"|"SMA",kelas:user.grade,...(user.role==="sd"?{namaOrtu:user.parentName}:{kontak:user.contact})}:{});
  const [message,setMessage]=useState("");
  const [saving,setSaving]=useState(false);
  const [oldPassword,setOldPassword]=useState("");
  const [newPassword,setNewPassword]=useState("");
  const [confirmPassword,setConfirmPassword]=useState("");
  const [passwordMessage,setPasswordMessage]=useState("");
  const [changing,setChanging]=useState(false);
  if(!user)return null;
  const teacher=user.role==="guru";
  const verification=user.role==="guru"?user.guruVerifikasi:null;
  const pending=verification==="PENDING"||verification==="REJECTED";
  const field=(label:string,key:keyof BackendProfile)=> <label className="block text-sm font-semibold text-slate-700">{label}<input value={String(profile[key]??"")} onChange={e=>setProfile(p=>({...p,[key]:e.target.value}))} className="mt-1 block w-full rounded-xl border border-[#B8CFB3] p-3 font-normal" /></label>;
  const gradeLevel=profile.jenjang;
  const grades=gradeLevel==="SD"?[1,2,3,4,5,6]:gradeLevel==="SMP"?[7,8,9]:gradeLevel==="SMA"?[10,11,12]:[];
  return <main className="min-h-screen p-6 bg-[#FEFAF3]"><div className="max-w-xl mx-auto space-y-4">
    {pending?<button onClick={logout} className="text-[#60795e] font-semibold">Keluar dan masuk kembali</button>:<Link to={getDashboardRoute(user.role)} className="text-[#60795e] font-semibold">← Kembali ke dasbor</Link>}
    <form className="rounded-3xl bg-white border border-[#B8CFB3] p-6 space-y-4" onSubmit={async e=>{e.preventDefault();setSaving(true);setMessage("");try{await updateProfile(profile);setMessage("Profil tersimpan di server.");}catch(error){setMessage(workspaceErrorMessage(error,"Profil akun"));}finally{setSaving(false);}}}>
      <h1 className="text-2xl font-bold text-slate-800">Profil akun</h1>
      <p className="text-sm text-slate-600">{user.name} · {user.role.toUpperCase()}</p>
      {pending&&<p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">{verification==="REJECTED"?"Verifikasi guru belum disetujui. Hubungi pengelola SoalKu.":"Lengkapi profil lalu hubungi pengelola SoalKu untuk verifikasi identitas. Fitur guru aktif setelah disetujui; masuk ulang untuk melihat status terbaru."}</p>}
      {verification==="VERIFIED"&&<p className="text-sm text-[#60795e]">Identitas guru terverifikasi.</p>}
      {verification==="LEGACY"&&<p className="text-sm text-slate-600">Akun guru lama — akses tetap aktif selama peninjauan identitas.</p>}
      {!user.profileComplete&&<p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Profil belum tersimpan lengkap di server. Periksa identitas dan jenjang sebelum menyimpan.</p>}
      {field(teacher?"NIP / NUPTK":"NISN","identitas")}
      {teacher?<><label className="block text-sm font-semibold">Jenjang<select className="mt-1 w-full rounded-xl border border-[#B8CFB3] p-3" value={profile.jenjang} onChange={e=>setProfile(p=>({...p,jenjang:e.target.value as BackendProfile["jenjang"],kelasWali:""}))}>{["SD","SMP","SMA","SEMUA"].map(v=><option key={v}>{v}</option>)}</select></label>
        {field("Mata pelajaran utama","mapel")}
        <label className="flex gap-2"><input type="checkbox" checked={!!profile.waliKelas} onChange={e=>setProfile(p=>({...p,waliKelas:e.target.checked}))}/> Wali kelas</label>
        {profile.waliKelas&&field("Kelas wali","kelasWali")}
        <label className="flex gap-2"><input type="checkbox" checked={!!profile.guruMapel} onChange={e=>setProfile(p=>({...p,guruMapel:e.target.checked}))}/> Guru mata pelajaran</label>
        {profile.guruMapel&&field("Mata pelajaran ajar","mapelAjar")}
      </>:<><label className="block text-sm font-semibold">Kelas<select className="mt-1 w-full rounded-xl border border-[#B8CFB3] p-3" value={profile.kelas??""} onChange={e=>setProfile(p=>({...p,kelas:e.target.value}))}>{profile.kelas&&!grades.some(g=>profile.kelas===`Kelas ${g} ${gradeLevel}`)?<option>{profile.kelas}</option>:null}{grades.map(g=><option key={g}>{`Kelas ${g} ${gradeLevel}`}</option>)}</select></label>{user.role==="sd"?field("Nama orang tua","namaOrtu"):field("Kontak","kontak")}</>}
      {message&&<p role="status" className="text-sm text-slate-700">{message}</p>}
      <button type="submit" disabled={saving} className="rounded-xl bg-[#60795e] text-white px-5 py-3 font-semibold disabled:opacity-50">{saving?"Menyimpan…":"Simpan profil"}</button>
    </form>
    <form className="rounded-3xl bg-white border border-[#B8CFB3] p-6 space-y-4" onSubmit={async e=>{e.preventDefault();setPasswordMessage("");if(newPassword!==confirmPassword){setPasswordMessage("Konfirmasi password tidak cocok.");return;}setChanging(true);try{await authApi.changePassword(oldPassword,newPassword);setOldPassword("");setNewPassword("");setConfirmPassword("");logout();}catch(error){setPasswordMessage(workspaceErrorMessage(error,"Perubahan password"));}finally{setChanging(false);}}}>
      <h2 className="text-xl font-bold">Ubah password</h2>
      <p className="text-sm text-slate-600">Setelah berhasil, semua sesi akun berakhir. Masuk kembali dengan password baru.</p>
      <label className="block text-sm font-semibold">Password saat ini<input type="password" autoComplete="current-password" required value={oldPassword} onChange={e=>setOldPassword(e.target.value)} maxLength={72} className="mt-1 block w-full rounded-xl border p-3" /></label>
      <label className="block text-sm font-semibold">Password baru<input type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={newPassword} onChange={e=>setNewPassword(e.target.value)} className="mt-1 block w-full rounded-xl border p-3" /></label>
      <label className="block text-sm font-semibold">Konfirmasi password baru<input type="password" autoComplete="new-password" required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} className="mt-1 block w-full rounded-xl border p-3" /></label>
      {passwordMessage&&<p role="status" className="text-sm text-slate-700">{passwordMessage}</p>}
      <button type="submit" disabled={changing} className="rounded-xl bg-[#60795e] text-white px-5 py-3 font-semibold disabled:opacity-50">{changing?"Memperbarui…":"Ubah password"}</button>
    </form></div></main>;
}
