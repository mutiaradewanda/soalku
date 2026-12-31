import { apiFetch } from "./apiClient.ts";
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

export async function pollAgentRun(
  fetchRun: (id: string) => Promise<AgentRunView>,
  runId: string,
  options: {
    intervalMs?: number;
    maxPolls?: number;
    isCancelled?: () => boolean;
    onUpdate?: (view: AgentRunView) => void;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<AgentRunView> {
  const intervalMs = options.intervalMs ?? 2000;
  const maxPolls = options.maxPolls ?? 160;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  for (let i = 0; i < maxPolls; i++) {
    if (options.isCancelled?.()) {
      throw new Error("POLL_STOPPED");
    }
    const view = await fetchRun(runId);
    options.onUpdate?.(view);
    if (!isAgentRunActive(view.run.state)) {
      return view;
    }
    await sleep(intervalMs);
  }
  return fetchRun(runId);
}

export const agentAssessmentApi = {
  listSources: () => apiFetch<AgentSourceInfo[]>("/api/mentor/agent/sources"),

  uploadSource: async (file: File): Promise<AgentSourceInfo> => {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<AgentSourceInfo>("/api/mentor/agent/sources", {
      method: "POST",
      body: form,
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

  listApprovedDrafts: (page = 0) =>
    apiFetch<ApprovedAgentDraftSummary[]>(`/api/mentor/agent/drafts/approved?page=${page}`),
};
