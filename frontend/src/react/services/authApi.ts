import { apiFetch, clearToken } from "./apiClient";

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
  guruVerifikasi?: "PENDING"|"LEGACY"|"VERIFIED"|"REJECTED"|null;
}

export const authApi = {
  async login(payload: BackendLoginRequest): Promise<BackendTokenResponse> {
    return apiFetch<BackendTokenResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async register(payload: BackendRegisterRequest): Promise<BackendUserResponse> {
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

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return apiFetch<void>("/api/auth/me/password", {method:"PUT", body:JSON.stringify({currentPassword,newPassword})});
  },

  logout(): void {
    clearToken();
  },
};
