/// <reference types="vite/client" />
import { createBackendReadiness } from "./backendReadiness.ts";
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
export const SESSION_REFRESHED = "soalku:session-refreshed";
// Session cookies must be first-party: browser API traffic goes through Vercel's
// same-origin gateway in production and the Vite proxy in development/preview.
const API_BASE_URL = "";

export const ensureBackendReady = createBackendReadiness();

/** Start warming in the background; login/register share the same bounded read-only probe. */
export function warmUpBackend(): void {
  if (typeof window !== "undefined") void ensureBackendReady().catch(()=>{ /* submission can retry */ });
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

function claims(token: string | null): {sid?:string;sub?:string;role?:string;ver?:number;exp?:number} | null {
  try { return token ? JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))) : null; }
  catch { return null; }
}

/** Stable across access-token rotation, different for every successful new login. Not an authorization check. */
export function getSessionIdentity(token: string | null = getToken()): string | null {
  if (!token) return null;
  const c=claims(token);
  if (typeof c?.sid==='string' && typeof c.sub==='string') return `${c.sid}:${c.sub}:${c.role}:${c.ver}`;
  return token; // V12 access tokens can finish their existing TTL but cannot be renewed.
}
export function getSessionId(token:string|null=getToken()):string|null {const id=claims(token)?.sid;return typeof id==='string'?id:null;}

function refreshable(token:string|null):boolean { return typeof claims(token)?.sid==='string'; }
function expiring(token:string):boolean { const exp=claims(token)?.exp; return typeof exp==='number' && exp*1000-Date.now() <= 60000; }

let localSessionQueue:Promise<unknown>=Promise.resolve();
/** Serialize cookie mutations; Web Locks extends this to other tabs of the same origin. */
export function withSessionLock<T>(action:()=>Promise<T>):Promise<T> {
  const next=localSessionQueue.catch(()=>{}).then(async():Promise<T>=>{
    if(typeof navigator!=='undefined' && navigator.locks) return await navigator.locks.request("soalku-auth-session",action);
    return await action();
  });
  localSessionQueue=next.catch(()=>{});
  return next;
}

let refreshing:{identity:string;promise:Promise<string>}|null=null;
async function renewAccessToken(token:string):Promise<string> {
  const identity=getSessionIdentity(token)!;
  if (!refreshable(token)) throw new ApiError("Sesi masuk telah berakhir. Masuk kembali untuk melanjutkan.",401,"SESSION_EXPIRED");
  if(refreshing?.identity===identity)return refreshing.promise;
  const promise=withSessionLock(async()=>{
    const current=getToken();
    if(!current || getSessionIdentity(current)!==identity)throw new ApiError("Akun telah berubah.",401,"SESSION_CHANGED");
    // Another tab may have refreshed while this request waited for the browser lock.
    if(current!==token && !expiring(current))return current;
    try {
      const response=await apiFetch<{accessToken:string}>("/api/auth/refresh",{method:"POST",headers:{"X-Requested-With":"SoalKu","X-SoalKu-Session":getSessionId(current)!}});
      if(getSessionIdentity()!==identity)throw new ApiError("Akun telah berubah.",401,"SESSION_CHANGED");
      if(typeof response?.accessToken!=="string" || getSessionIdentity(response.accessToken)!==identity)
        throw new ApiError("Respons sesi tidak sesuai dengan akun aktif.",502,"INVALID_API_RESPONSE");
      setToken(response.accessToken);
      if(typeof window!=='undefined')window.dispatchEvent(new Event(SESSION_REFRESHED));
      return response.accessToken;
    } catch(error) {
      if(error instanceof ApiError && error.status===401 && error.code!=="SESSION_CHANGED" && getSessionIdentity()===identity) clearToken();
      throw error; // Network/5xx/429: keep the session and drafts; the next request can retry.
    }
  });
  refreshing={identity,promise};
  try{return await promise;}finally{if(refreshing?.promise===promise)refreshing=null;}
}

export async function refreshIfNeeded():Promise<void> {
  const token=getToken();if(token&&refreshable(token)&&expiring(token))await renewAccessToken(token);
}

export async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers || {});

  const publicAuth=/^\/api\/auth\/(login|register|refresh|logout|password-reset\/(status|request|confirm))$/.test(endpoint.split("?")[0]);
  if (publicAuth) headers.delete("Authorization");
  if (token && !publicAuth && endpoint.startsWith("/api/") && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (options.body && typeof options.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let requestToken = headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const requestIdentity=getSessionIdentity(requestToken??null);
  const boundSession = Boolean(!publicAuth && requestIdentity && requestIdentity === getSessionIdentity());
  const mayRenew=Boolean(!publicAuth && endpoint.startsWith("/api/") && requestToken && requestIdentity===getSessionIdentity() && refreshable(requestToken));
  if(mayRenew && requestToken) {
    const current=getToken()!;
    requestToken=expiring(current)?await renewAccessToken(current):current;
    if(getSessionIdentity()!==requestIdentity)throw new ApiError("Akun telah berubah.",401,"SESSION_CHANGED");
    headers.set("Authorization",`Bearer ${requestToken}`);
  }
  const url = endpoint.startsWith("http") ? endpoint : `${API_BASE_URL}${endpoint}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  try {
    const send=()=>fetch(url, {
      ...options,
      headers,
      credentials: "same-origin",
      signal: controller.signal,
    });
    let response = await send();

    if(response.status===401 && mayRenew && requestToken && requestIdentity===getSessionIdentity()) {
      // Authentication is rejected before the request reaches application logic. Retry at most once.
      const replacement=await renewAccessToken(requestToken);
      if(getSessionIdentity()!==requestIdentity)throw new ApiError("Akun telah berubah.",401,"SESSION_CHANGED");
      headers.set("Authorization",`Bearer ${replacement}`);requestToken=replacement;
      response=await send();
    }

    // The timeout also covers body parsing, not only response headers.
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

    if (boundSession && requestIdentity !== getSessionIdentity()) {
      throw new ApiError("Akun telah berubah.", 401, "SESSION_CHANGED");
    }

    if (response.status === 401 && requestToken && getToken() === requestToken && !publicAuth) {
      clearToken();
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
