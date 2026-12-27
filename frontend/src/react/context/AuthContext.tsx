import React, { createContext, useContext, useState, useEffect } from "react";
import { AuthUser, LoginPayload, RegisterPayload, UserRole } from "../types/auth";
import { authApi, BackendPortal, BackendProfile, BackendUserResponse } from "../services/authApi";
import { ApiError, clearToken, getToken, setToken , TOKEN_KEY, SESSION_INVALIDATED} from "../services/apiClient";

interface AuthContextType {
  user: AuthUser | null; isAuthenticated: boolean; isCheckingSession: boolean;
  login: (payload:LoginPayload)=>Promise<AuthUser>; register:(payload:RegisterPayload)=>Promise<AuthUser>;
  logout:()=>void; getDashboardRoute:(role:UserRole)=>string; updateProfile:(profile:BackendProfile)=>Promise<void>;
}
const AuthContext=createContext<AuthContextType|undefined>(undefined);
const portals:Record<UserRole,BackendPortal>={sd:"SD",smp:"SMP",sma:"SMA",guru:"GURU"};
function accountRole(a:BackendUserResponse):UserRole|null {return a.role==="MENTOR"?"guru":a.jenjangSiswa?a.jenjangSiswa.toLowerCase() as UserRole:null;}
function profileFromLegacy(user:AuthUser):BackendProfile {
  if(user.role==="guru")return {identitas:user.nuptkOrNip,jenjang:user.jenjang,mapel:user.subject,waliKelas:user.isWaliKelas,kelasWali:user.kelasWali,guruMapel:user.isGuruMapel,mapelAjar:user.mapelAjar};
  return {identitas:user.nisn,jenjang:portals[user.role] as "SD"|"SMP"|"SMA",kelas:user.grade,...(user.role==="sd"?{namaOrtu:user.parentName}:{kontak:user.contact})};
}
function legacyProfiles():AuthUser[]{try{return Object.values(JSON.parse(localStorage.getItem("soalku_registered_users")||"{}"));}catch{return [];}}
function matchingLegacy(account:BackendUserResponse):AuthUser|undefined {return legacyProfiles().find(p=>p.id===String(account.id)&&p.role===accountRole(account));}
function profileFromAccount(account:BackendUserResponse,token:string):AuthUser {
  const role=accountRole(account);if(!role)throw new Error("Jenjang akun belum ditetapkan.");const p=account.profil;
  const base={id:String(account.id),name:account.nama,token,portalVerified:true,profileComplete:Boolean(p)};
  if(role==="guru")return {...base,role,guruVerifikasi:account.guruVerifikasi,nuptkOrNip:p?.identitas||"",subject:p?.mapel||"Guru Pembimbing",email:account.email,jenjang:p?.jenjang||"SD",isWaliKelas:p?.waliKelas,kelasWali:p?.kelasWali,isGuruMapel:p?.guruMapel,mapelAjar:p?.mapelAjar};
  const student={...base,nisn:p?.identitas||"",grade:p?.kelas|| (role==="sd"?"Kelas 4 SD":role==="smp"?"Kelas 8 SMP":"Kelas 10 SMA")};
  return role==="sd"?{...student,role,parentName:p?.namaOrtu||""}:{...student,role,contact:p?.kontak||account.email};
}
async function hydrate(account:BackendUserResponse,token:string,cache?:AuthUser|null) {
  if(!account.profil){const candidate=matchingLegacy(account)??(cache?.id===String(account.id)&&cache.role===accountRole(account)?cache:undefined);
    // Only migrate a profile if account identity was verified by the backend.
    if(candidate && !candidate.profileComplete){try{account=await authApi.profile(profileFromLegacy(candidate),token);}catch(error){console.warn("Profil lama belum dapat dimigrasi; lengkapi profil di dasbor.",error);}}
  }
  return profileFromAccount(account,token);
}
export const AuthProvider:React.FC<{children:React.ReactNode}>=({children})=>{
  const [user,setUser]=useState<AuthUser|null>(null);
  const [isCheckingSession,setChecking]=useState(Boolean(getToken()));
  useEffect(()=>{let active=true;const token=getToken();if(!token||token.startsWith("local_token_")){if(token)clearToken();setChecking(false);return;}
    let cache:AuthUser|null=null;try{cache=JSON.parse(localStorage.getItem("soalku_auth_user")||"null");}catch{}
    authApi.me(token).then(a=>hydrate(a,token,cache)).then(u=>{if(active&&getToken()===token)setUser(u);}).catch(error=>{if(active&&getToken()===token){if(error instanceof ApiError&&[401,403,409].includes(error.status))clearToken();console.warn("Sesi belum dapat diverifikasi.",error);}}).finally(()=>{if(active)setChecking(false);});return()=>{active=false;};
  },[]);
  // Invalidating a token via an API response must also invalidate React state.
  useEffect(()=>{
    let live=true;
    const invalidate=()=>{if(!getToken()){setUser(null);setChecking(false);}};
    const syncTabs=(event:StorageEvent)=>{
      if(event.key!==TOKEN_KEY && event.key!==null)return;
      const token=getToken();setUser(null);setChecking(Boolean(token));
      if(token)authApi.me(token).then(a=>hydrate(a,token)).then(u=>{if(live&&getToken()===token)setUser(u);})
        .catch(error=>{if(live&&getToken()===token){if(error instanceof ApiError&&[401,403,409].includes(error.status))clearToken();console.warn("Sesi tab lain belum terverifikasi.",error);}})
        .finally(()=>{if(live&&getToken()===token)setChecking(false);});
    };
    window.addEventListener(SESSION_INVALIDATED,invalidate);window.addEventListener("storage",syncTabs);
    return()=>{live=false;window.removeEventListener(SESSION_INVALIDATED,invalidate);window.removeEventListener("storage",syncTabs);};
  },[]);
  // Keep only the JWT in browser storage; profile lives in the authenticated database.
  useEffect(()=>{if(user?.profileComplete)localStorage.removeItem("soalku_auth_user");},[user]);
  const login=async(p:LoginPayload)=>{
    const identifier=p.identifier.trim();const legacy=legacyProfiles().find(u=>u.role===p.role&&(u.role==="guru"?(u.nuptkOrNip===identifier||u.name===identifier||u.email===identifier):u.nisn===identifier));
    const email=identifier.includes("@")?identifier:legacy?.role==="guru"?legacy.email:legacy&&legacy.role!=="sd"&&legacy.contact.includes("@")?legacy.contact:identifier;
    const {accessToken}=await authApi.login({email,password:p.password,portal:portals[p.role]});
    const a=await authApi.me(accessToken);if(accountRole(a)!==p.role)throw new Error("Pilih portal yang sesuai akun Anda.");
    const u=await hydrate(a,accessToken);setToken(accessToken);setUser(u);return u;
  };
  const register=async(p:RegisterPayload)=>{
    const guru=p.role==="guru";const email=guru?p.email:p.role==="sd"||!p.contact.includes("@")?`${p.nisn}@siswa.soalku.id`:p.contact;
    const profil:BackendProfile=guru?{identitas:p.nipOrNuptk,jenjang:p.jenjang,mapel:p.subject,waliKelas:p.isWaliKelas,kelasWali:p.kelasWali,guruMapel:p.isGuruMapel,mapelAjar:p.mapelAjar}:{identitas:p.nisn,jenjang:portals[p.role] as "SD"|"SMP"|"SMA",kelas:p.grade,...(p.role==="sd"?{namaOrtu:p.parentName}:{kontak:p.contact})};
    const a=await authApi.register({nama:guru?p.fullNameWithTitle:p.fullName,email,password:p.password,role:guru?"MENTOR":"SISWA",jenjangSiswa:guru?undefined:portals[p.role] as "SD"|"SMP"|"SMA",profil});
    const result=await authApi.login({email,password:p.password,portal:portals[p.role]});const u=profileFromAccount(a,result.accessToken);setToken(result.accessToken);setUser(u);return u;
  };
  const updateProfile=async(profile:BackendProfile)=>{if(!user)throw new Error("Masuk kembali.");const token=user.token;const a=await authApi.profile(profile,token);if(getToken()!==token)throw new Error("Akun telah berubah.");setUser(profileFromAccount(a,token));};
  const logout=()=>{authApi.logout();setUser(null);localStorage.removeItem("soalku_auth_user");};
  return <AuthContext.Provider value={{user,isAuthenticated:!!user&&!isCheckingSession,isCheckingSession,login,register,logout,getDashboardRoute:r=>`/dashboard/${r}`,updateProfile}}>{children}</AuthContext.Provider>;
};
export function useAuth(){const value=useContext(AuthContext);if(!value)throw new Error("useAuth harus digunakan di dalam AuthProvider");return value;}
