import { ApiError, apiFetch, getSessionIdentity } from "./apiClient.ts";
import { validateUploadUrl } from "./materialSource.ts";
import type {
  AgentRunState,
  AgentRunSummary,
  AgentRunView,
  AgentSourceInfo,
  ApprovedAgentDraftSummary,
  ReviewAgentDraftInput,
  StartAgentRunInput,
} from "../types/agentAssessment.ts";

const ACTIVE_RUN_KEY_PREFIX = "soalku_agent_active_run:";

export function isAgentRunActive(state: AgentRunState): boolean {
  return state === "QUEUED" || state === "RUNNING";
}

export function isAgentRunTerminal(state: AgentRunState): boolean {
  return (
    state === "APPROVED" ||
    state === "REJECTED" ||
    state === "NEEDS_INPUT" ||
    state === "FAILED" ||
    state === "CANCELED"
  );
}

export function canReviewAgentDraft(view: AgentRunView | null): boolean {
  if (!view?.draft) return false;
  return view.run.state === "WAITING_REVIEW" && view.draft.status === "WAITING_REVIEW";
}

export function canEditAgentDraft(view: AgentRunView | null): boolean {
  if (!view?.draft) return false;
  return (
    view.run.state === "WAITING_REVIEW" ||
    view.run.state === "APPROVED" ||
    view.run.state === "REJECTED"
  );
}

export function saveActiveRunId(identity: string, runId: string | null): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    const key = `${ACTIVE_RUN_KEY_PREFIX}${identity}`;
    if (runId) sessionStorage.setItem(key, runId);
    else sessionStorage.removeItem(key);
  } catch {
    // Ignore storage quota / private mode issues
  }
}

export function loadActiveRunId(identity: string): string | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    return sessionStorage.getItem(`${ACTIVE_RUN_KEY_PREFIX}${identity}`);
  } catch {
    return null;
  }
}

type PendingStart = { storageKey: string; key: string };
const pendingStartMemory = new Map<string, string>();

/** Retain the same request ID across timeouts and reloads, scoped to an exact session and intent. */
export async function pendingAgentStart(identity: string, payload: StartAgentRunInput,
  generate: () => string): Promise<PendingStart> {
  const encoded = new TextEncoder().encode(JSON.stringify([
    identity, payload.sourceId, payload.jenjang, payload.mapel, payload.topik, payload.jumlahSoal, payload.consent, payload.ocrConsent === true,
  ]));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoded)),
    b => b.toString(16).padStart(2, "0")).join("");
  const storageKey = "soalku_agent_pending_start:" + hash;
  let key = pendingStartMemory.get(storageKey);
  try { key = sessionStorage.getItem(storageKey) || key; } catch { /* Private mode uses memory */ }
  if (!key || !/^[A-Za-z0-9._:-]{1,100}$/.test(key)) key = generate();
  if (pendingStartMemory.size >= 100) pendingStartMemory.delete(pendingStartMemory.keys().next().value!);
  pendingStartMemory.set(storageKey, key);
  try { sessionStorage.setItem(storageKey, key); } catch { /* Private mode uses memory */ }
  return { storageKey, key };
}

export function clearPendingAgentStart(pending: PendingStart): void {
  if (pendingStartMemory.get(pending.storageKey) === pending.key) pendingStartMemory.delete(pending.storageKey);
  try {
    if (sessionStorage.getItem(pending.storageKey) === pending.key) sessionStorage.removeItem(pending.storageKey);
  } catch { /* Private mode uses memory */ }
}

export async function pollAgentRun(
  fetchRun: (id: string) => Promise<AgentRunView>,
  runId: string,
  options: {
    intervalMs?: number;
    maxPolls?: number;
    isCancelled?: () => boolean;
    onUpdate?: (view: AgentRunView) => void;
    onRetry?: (error: unknown, delayMs: number) => void;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<AgentRunView> {
  const intervalMs = options.intervalMs ?? 2000;
  const maxPolls = options.maxPolls ?? 630;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const check = () => {
    if (options.isCancelled?.()) throw new Error("POLL_STOPPED");
  };
  let failures = 0;
  for (let i = 0; i < maxPolls; i++) {
    check();
    let view: AgentRunView;
    try {
      view = await fetchRun(runId);
    } catch (error) {
      check();
      const transient = error instanceof ApiError &&
        (error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500);
      if (!transient || ++failures > 5) throw error;
      const delay = Math.min(20000, intervalMs * 2 ** (failures - 1));
      options.onRetry?.(error, delay);
      await sleep(delay);
      continue;
    }
    check();
    failures = 0;
    options.onUpdate?.(view);
    if (!isAgentRunActive(view.run.state)) return view;
    await sleep(intervalMs);
  }
  check();
  throw new Error("Pemantauan dijeda. Pilih pekerjaan dari riwayat untuk melanjutkan.");
}

type SourceReservation = { source: AgentSourceInfo; uploadUrl: string | null };
const SOURCE_ENDPOINT = "/api/mentor/agent/sources";

/** The browser transfers documents straight to a scoped, private object, never through Vercel. */
export async function uploadAgentSource(
  file: File, checkSession: () => void, request: typeof apiFetch = apiFetch, send: typeof fetch = fetch,
): Promise<AgentSourceInfo> {
  const ext = file.name.toLowerCase().split(".").pop();
  if (!ext || !["pdf", "docx", "txt"].includes(ext) || !file.size ||
      file.name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(file.name)) {
    throw new Error("Pilih PDF, DOCX atau TXT yang valid.");
  }
  const multipart = async () => {
    checkSession();
    const form = new FormData();
    form.append("file", file);
    const source = await request<AgentSourceInfo>(SOURCE_ENDPOINT, { method: "POST", body: form });
    checkSession();
    return source;
  };
  if (ext === "txt") {
    if (file.size > 400000) throw new Error("Materi TXT maksimal 400 KB.");
    const contents = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    if (!contents.trim() || contents.length > 100000 || contents.includes("\0")) {
      throw new Error("TXT harus berisi teks UTF-8 dengan maksimal 100.000 karakter.");
    }
    return multipart();
  }
  if (file.size > 10 * 1024 * 1024) throw new Error("PDF/DOCX maksimal 10 MB.");

  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
    byte => byte.toString(16).padStart(2, "0")).join("");
  checkSession();
  let reservation: SourceReservation;
  try {
    reservation = await request<SourceReservation>(SOURCE_ENDPOINT + "/upload-url", {
      method: "POST",
      body: JSON.stringify({ filename: file.name, sizeBytes: file.size, sha256: hash }),
    });
  } catch (error) {
    // Explicit local-storage deployment only; never route a large file through the gateway.
    if (error instanceof ApiError && error.code === "DIRECT_UPLOAD_UNSUPPORTED" && file.size <= 4 * 1024 * 1024) {
      return multipart();
    }
    throw error;
  }
  checkSession();
  const { source, uploadUrl } = reservation;
  const kind = ext === "pdf" ? "PDF" : "DOCX";
  if (!source || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(source.id) ||
      source.sha256 !== hash || source.sizeBytes !== file.size || source.kind !== kind) {
    throw new Error("Metadata penyimpanan materi tidak cocok.");
  }
  if (source.status === "READY" && uploadUrl === null) return source;
  if (source.status !== "UPLOADING" || !uploadUrl) throw new Error("Reservasi unggahan tidak valid.");
  const url = validateUploadUrl(uploadUrl);
  if (!url.pathname.endsWith("/" + source.id + "/original." + ext) ||
      !/\/agent\/[1-9][0-9]*\//.test(url.pathname)) {
    throw new Error("Identitas unggahan tidak sesuai.");
  }
  try {
    // A retry may find an already uploaded immutable object. Finalize is the authority
    // on checksum and size even if the PUT response was lost or non-successful.
    await send(url, {
      method: "PUT",
      headers: { "Content-Type": kind === "PDF" ? "application/pdf" :
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Cache-Control": "max-age=0", "x-upsert": "false" },
      body: file, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    // No URL/token in logs. The server checks whether the reserved object actually exists.
  }
  checkSession();
  const ready = await request<AgentSourceInfo>(SOURCE_ENDPOINT + "/" + source.id + "/finalize", { method: "POST" });
  checkSession();
  if (ready.id !== source.id || ready.status !== "READY" || ready.sha256 !== hash ||
      ready.sizeBytes !== file.size || ready.kind !== kind) throw new Error("Materi belum terverifikasi.");
  return ready;
}

export const agentAssessmentApi = {
  listSources: () => apiFetch<AgentSourceInfo[]>("/api/mentor/agent/sources"),

  uploadSource: (file: File): Promise<AgentSourceInfo> => {
    const identity = getSessionIdentity();
    return uploadAgentSource(file, () => {
      if (!identity || getSessionIdentity() !== identity) throw new ApiError("Akun telah berubah.", 401, "SESSION_CHANGED");
    });
  },

  deleteSource: (id: string) =>
    apiFetch<void>(`/api/mentor/agent/sources/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  startRun: (payload: StartAgentRunInput, idempotencyKey: string) =>
    apiFetch<AgentRunSummary>("/api/mentor/agent/runs", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    }),

  listRuns: (page = 0) =>
    apiFetch<AgentRunSummary[]>(`/api/mentor/agent/runs?page=${page}`),

  getRun: (id: string) =>
    apiFetch<AgentRunView>(`/api/mentor/agent/runs/${encodeURIComponent(id)}`),

  cancelRun: (id: string) =>
    apiFetch<AgentRunSummary>(`/api/mentor/agent/runs/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
    }),

  reviewRun: (id: string, payload: ReviewAgentDraftInput) =>
    apiFetch<AgentRunView>(`/api/mentor/agent/runs/${encodeURIComponent(id)}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getApprovedDraft: (id: string, version: number) =>
    apiFetch<ApprovedAgentDraftSummary>(`/api/mentor/agent/drafts/approved/${encodeURIComponent(id)}?version=${version}`),

  listApprovedDrafts: (page = 0) =>
    apiFetch<ApprovedAgentDraftSummary[]>(`/api/mentor/agent/drafts/approved?page=${page}`),
};
