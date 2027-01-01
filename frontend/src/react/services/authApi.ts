import { ApiError, apiFetch, clearToken, getToken, getSessionId, getSessionIdentity, setToken, withSessionLock, ensureBackendReady } from "./apiClient.ts";

const PENDING_LOGOUT="soalku_logout_pending";
function markPendingLogout(sid:string|null){try{if(sid)localStorage.setItem(PENDING_LOGOUT,sid);else localStorage.removeItem(PENDING_LOGOUT);}catch{}}
function pendingLogout(){try{return localStorage.getItem(PENDING_LOGOUT);}catch{return null;}}
async function revokeCookie(sid:string){
  try{await apiFetch<void>("/api/auth/logout",{method:"POST",headers:{"X-Requested-With":"SoalKu","X-SoalKu-Session":sid}});}
  catch(error){if(!(error instanceof ApiError&&error.status===401))throw error;/* No matching browser session; never revoke a different login. */}
  if(pendingLogout()===sid)markPendingLogout(null);
}

export type BackendStudentLevel = "SD" | "SMP" | "SMA";
export type BackendPortal = BackendStudentLevel | "GURU";

export interface BackendLoginRequest {
  email: string;
  password: string;
  portal: BackendPortal;
}

export interface BackendProfile {
  identitas?: string; jenjang?: "SD"|"SMP"|"SMA"|"SEMUA"; kelas?: string; namaOrtu?: string; kontak?: string; mapel?: string; waliKelas?: boolean; kelasWali?: string; guruMapel?: boolean; mapelAjar?: string;
}

export interface BackendRegisterRequest {
  nama: string;
  email: string;
  password: string;
  role: "SISWA" | "MENTOR";
  jenjangSiswa?: BackendStudentLevel;
  kodeUndangan?: string;
  profil?: BackendProfile;
}

export interface BackendTokenResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
}

export interface BackendUserResponse {
  id: number;
  nama: string;
  email: string;
  role: "SISWA" | "MENTOR";
  jenjangSiswa: BackendStudentLevel | null;
  profil?: BackendProfile | null;
  avatarDataUrl?: string | null;
}

export const authApi = {
  async login(payload: BackendLoginRequest): Promise<BackendTokenResponse> {
    await ensureBackendReady();
    return withSessionLock(async()=>{
      const result=await apiFetch<BackendTokenResponse>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      markPendingLogout(null);
      setToken(result.accessToken);
      return result;
    });
  },

  async register(payload: BackendRegisterRequest): Promise<BackendUserResponse> {
    await ensureBackendReady();
    return apiFetch<BackendUserResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async me(token?: string): Promise<BackendUserResponse> {
    return apiFetch<BackendUserResponse>("/api/auth/me", {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  },

  async profile(profil: BackendProfile, token?: string): Promise<BackendUserResponse> {
    return apiFetch("/api/auth/me/profile", {method:"PUT", body:JSON.stringify(profil), headers:token?{Authorization:`Bearer ${token}`}:undefined});
  },

  async saveAvatar(dataUrl: string, token: string, legacyImport = false): Promise<{avatarDataUrl: string}> {
    const result = await apiFetch<{avatarDataUrl: string}>("/api/auth/me/avatar", {
      method:"PUT", body:JSON.stringify(legacyImport ? {dataUrl,legacyImport:true} : {dataUrl}), headers:{Authorization:`Bearer ${token}`},
    });
    if (typeof result?.avatarDataUrl !== "string" || !result.avatarDataUrl.startsWith("data:image/jpeg;base64,"))
      throw new ApiError("Respons foto profil tidak valid.", 502, "INVALID_API_RESPONSE");
    return result;
  },

  async deleteAvatar(token: string): Promise<void> {
    await apiFetch<void>("/api/auth/me/avatar", {method:"DELETE", headers:{Authorization:`Bearer ${token}`}});
  },

  async emailVerificationStatus(): Promise<{enabled:boolean;verified:boolean}> {
    return apiFetch("/api/auth/email-verification",{method:"GET"});
  },
  async requestEmailVerification(): Promise<void> {
    return apiFetch("/api/auth/email-verification/request",{method:"POST"});
  },
  async confirmEmailVerification(token:string): Promise<void> {
    return apiFetch("/api/auth/email-verification/confirm",{method:"POST",body:JSON.stringify({token})});
  },
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return apiFetch<void>("/api/auth/me/password", {method:"PUT", body:JSON.stringify({currentPassword,newPassword})});
  },

  async logout(): Promise<void> {
    const identity=getSessionIdentity();
    const sid=getSessionId()??"legacy";
    // Invalidate local access immediately even while an earlier refresh holds the browser lock.
    markPendingLogout(sid);clearToken();
    await withSessionLock(async()=>{
      // A newer login in another tab owns the replacement cookie; do not revoke it.
      const current=getSessionIdentity();if(current&&current!==identity)return;
      if(current)clearToken();await revokeCookie(sid);
    });
  },
  async retryPendingLogout():Promise<void> {
    const pending=pendingLogout();if(!pending)return;
    await withSessionLock(async()=>{if(pendingLogout()!==pending)return;if(getToken()&&getSessionId()!==pending)return;if(getToken())clearToken();await revokeCookie(pending);});
  },
};
