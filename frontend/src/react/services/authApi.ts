import { apiFetch, clearToken } from "./apiClient";

export type BackendStudentLevel = "SD" | "SMP" | "SMA";
export type BackendPortal = BackendStudentLevel | "GURU";

export interface BackendLoginRequest {
  email: string;
  password: string;
  portal: BackendPortal;
}

export interface BackendRegisterRequest {
  nama: string;
  email: string;
  password: string;
  role: "SISWA" | "MENTOR";
  jenjangSiswa?: BackendStudentLevel;
  kodeUndangan?: string;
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

  logout(): void {
    clearToken();
  },
};
