/// <reference types="vite/client" />
export class ApiError extends Error {
  status: number;
  code?: string;
  details?: any;

  constructor(message: string, status: number, code?: string, details?: any) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const TOKEN_KEY = "soalku_access_token";
export const SESSION_INVALIDATED = "soalku:session-invalidated";
const API_BASE_URL = import.meta.env.VITE_SOALKU_SAME_ORIGIN === "1"
  ? ""
  : (import.meta.env.VITE_API_BASE_URL?.trim() ?? "").replace(/\/+$/, "");

let warmUpSent = false;

/** Bangunkan backend (Render free tier) di background sebelum user selesai mengisi form login. */
export function warmUpBackend(): void {
  if (warmUpSent || typeof window === "undefined") return;
  warmUpSent = true;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 55000);
  fetch(`${API_BASE_URL}/api/auth/me`, { method: "GET", signal: controller.signal })
    .catch(() => {})
    .finally(() => window.clearTimeout(timer));
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Ignore storage errors in private browsing
  }
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_INVALIDATED));
}

export async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers || {});

  const publicAuth=/^\/api\/auth\/(login|register|password-reset\/(status|request|confirm))$/.test(endpoint.split("?")[0]);
  if (publicAuth) headers.delete("Authorization");
  if (token && !publicAuth && endpoint.startsWith("/api/") && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (options.body && typeof options.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const requestToken = headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const url = endpoint.startsWith("http") ? endpoint : `${API_BASE_URL}${endpoint}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });

    // The timeout also covers body parsing, not only response headers.
    // If unauthorized, clean up token (except when attempting login)
    if (response.status === 401 && requestToken && getToken() === requestToken && !endpoint.includes("/api/auth/login")) {
      clearToken();
    }

    let data: any = null;
    const contentType = response.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
      try {
        data = await response.json();
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error;
        if (response.ok && response.status !== 204) throw new ApiError("Respons JSON API tidak valid.", 502, "INVALID_API_RESPONSE");
      }
    } else {
      if (response.ok && response.status !== 204) {
        throw new ApiError("Respons API tidak valid. Periksa konfigurasi alamat backend SoalKu.", 502, "INVALID_API_RESPONSE");
      }
    }

    if (!response.ok) {
      const errorMsg =
        data?.message ||
        data?.error ||
        `Permintaan gagal dengan status ${response.status} (${response.statusText})`;
      throw new ApiError(errorMsg, response.status, data?.code || data?.error, data);
    }

    return data as T;
  } catch (err: any) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err.name === "AbortError") {
      throw new ApiError("Koneksi ke server timeout (melebihi 60 detik)", 408, "TIMEOUT");
    }
    throw new ApiError(err.message || "Gagal menghubungi server", 0, "NETWORK_ERROR");
  } finally {
    clearTimeout(timeoutId);
  }
}
