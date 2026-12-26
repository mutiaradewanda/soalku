import React, {useState} from "react";
import {Link} from "react-router-dom";
import {useAuth} from "../context/AuthContext";
import type {BackendProfile} from "../services/authApi";
import { workspaceErrorMessage } from "../services/workspaceIntegrity";

export function ProfilePage(){
  const {user,updateProfile,getDashboardRoute}=useAuth();
  const [profile,setProfile]=useState<BackendProfile>(()=>user?.role==="guru"?{
    identitas:user.nuptkOrNip,jenjang:user.jenjang,mapel:user.subject,waliKelas:user.isWaliKelas,kelasWali:user.kelasWali,guruMapel:user.isGuruMapel,mapelAjar:user.mapelAjar
  }:user?{identitas:user.nisn,jenjang:user.role.toUpperCase() as "SD"|"SMP"|"SMA",kelas:user.grade,...(user.role==="sd"?{namaOrtu:user.parentName}:{kontak:user.contact})}:{});
  const [message,setMessage]=useState("");
  const [saving,setSaving]=useState(false);
  if(!user)return null;
  const teacher=user.role==="guru";
  const field=(label:string,key:keyof BackendProfile)=> <label className="block text-sm font-semibold text-slate-700">{label}<input value={String(profile[key]??"")} onChange={e=>setProfile(p=>({...p,[key]:e.target.value}))} className="mt-1 block w-full rounded-xl border border-[#B8CFB3] p-3 font-normal" /></label>;
  const gradeLevel=profile.jenjang;
  const grades=gradeLevel==="SD"?[1,2,3,4,5,6]:gradeLevel==="SMP"?[7,8,9]:gradeLevel==="SMA"?[10,11,12]:[];
  return <main className="min-h-screen p-6 bg-[#FEFAF3]"><div className="max-w-xl mx-auto space-y-4">
    <Link to={getDashboardRoute(user.role)} className="text-[#60795e] font-semibold">← Kembali ke dasbor</Link>
    <form className="rounded-3xl bg-white border border-[#B8CFB3] p-6 space-y-4" onSubmit={async e=>{e.preventDefault();setSaving(true);setMessage("");try{await updateProfile(profile);setMessage("Profil tersimpan di server.");}catch(error){setMessage(workspaceErrorMessage(error,"Profil akun"));}finally{setSaving(false);}}}>
      <h1 className="text-2xl font-bold text-slate-800">Profil akun</h1>
      <p className="text-sm text-slate-600">{user.name} · {user.role.toUpperCase()}</p>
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
    </form></div></main>;
}
