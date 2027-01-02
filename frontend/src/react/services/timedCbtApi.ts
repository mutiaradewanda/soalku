import { ApiError, apiFetch, getSessionIdentity } from "./apiClient.ts";
import type { JawabanUser, SesiLatihan, SoalQuiz } from "../types/quiz";

type Draft = Partial<Pick<JawabanUser, "selectedOpsiIndex" | "isRaguRagu">>;
type SessionSource = Pick<SesiLatihan, "tingkat" | "mapel" | "subjek" | "daftarSoal" | "mode">;

export type TimedCbt = SessionSource & {
  id: string;
  ujianPrivatId?: string | null;
  kunciDirilis?: boolean;
  mulaiAt: string;
  berakhirAt: string | null;
  serverTime: string;
  selesaiAt: string | null;
  totalPelanggaran: number;
  isAutoSubmitPelanggaran: boolean;
  jawaban: Record<string, Required<Draft>>;
};

const endpoint = "/api/latihan/cbt";

function put<T>(path: string, body: object) {
  return apiFetch<T>(endpoint + path, { method: "PUT", body: JSON.stringify(body) });
}

export const timedCbtApi = {
  weaknesses: () => apiFetch<{soal:SoalQuiz;mapel:string;countSalah:number;lastSalahAt:string}[]>(endpoint + "/kelemahan"),
  latest: () => apiFetch<TimedCbt|null>(endpoint + "/terakhir"),
  active: () => apiFetch<TimedCbt | null>(endpoint + "/aktif"),
  get: (id: string) => apiFetch<TimedCbt>(endpoint + "/" + id),
  start: (id: string, { tingkat, mapel, subjek, daftarSoal, mode }: SessionSource) =>
    put<TimedCbt>("/" + id, { tingkat, mapel:mapel.slice(0,150), subjek:subjek.slice(0,255), daftarSoal:daftarSoal.map(({kelas:_,mapel:__,...soal})=>soal), mode }),
  violation: (id:string,totalPelanggaran:number) =>
    apiFetch<TimedCbt>(endpoint + "/" + id + "/pelanggaran", { method:"PUT", body:JSON.stringify({totalPelanggaran}), keepalive:true }),
  finish: (id: string, isAutoSubmitPelanggaran: boolean, totalPelanggaran: number) =>
    put<TimedCbt>("/" + id + "/selesai", { isAutoSubmitPelanggaran, totalPelanggaran }),
};

type DraftSession = { ownerId: string; syncId: string };

function draftKey(session: DraftSession) {
  return `soalku_draf_cbt:${session.ownerId}:${session.syncId}`;
}

const pending = new Map<string, Record<string, Draft>>();
const inFlight = new Map<string, Promise<void>>();

function readDrafts(key: string): Record<string, Draft> {
  if (pending.has(key)) return pending.get(key)!;
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch (error) {
    console.warn("Draf CBT di browser tidak dapat dibaca.", error);
    return {};
  }
}

function writeDrafts(key: string, drafts: Record<string, Draft>) {
  if (Object.keys(drafts).length > 0) pending.set(key, drafts);
  else pending.delete(key);
  try {
    if (Object.keys(drafts).length > 0) localStorage.setItem(key, JSON.stringify(drafts));
    else localStorage.removeItem(key);
  } catch (error) {
    console.warn("Cadangan draf CBT tidak dapat disimpan di browser.", error);
  }
}

export function queueDraft(session: DraftSession, questionId: number, draft: Draft) {
  const key = draftKey(session);
  const drafts = readDrafts(key);
  writeDrafts(key, { ...drafts, [questionId]: { ...drafts[questionId], ...draft } });
}

export function pendingAnswers(session: DraftSession) {
  return readDrafts(draftKey(session));
}

export function clearDrafts(session: DraftSession) {
  writeDrafts(draftKey(session), {});
}

export async function flushDrafts(session: DraftSession) {
  const key = draftKey(session);
  const running = inFlight.get(key);
  if (running) {
    await running;
    if (Object.keys(readDrafts(key)).length > 0) await flushDrafts(session);
    return;
  }
  const token = getSessionIdentity();
  if (!token) throw new Error("Masuk kembali untuk menyinkronkan draf CBT.");
  const flush = async () => {
    while (getSessionIdentity() === token) {
      const item = Object.entries(readDrafts(key))[0];
      if (!item) return;
      const [questionId, draft] = item;
      try {
        await put<void>(`/${session.syncId}/jawaban/${questionId}`, draft);
      } catch (error) {
        if (error instanceof ApiError && ["CBT_EXPIRED", "CBT_FINISHED"].includes(error.code ?? "")) {
          clearDrafts(session);
          return;
        }
        throw error;
      }

      const latest = { ...readDrafts(key) };
      // Preserve an edit made while this request was in flight.
      if (JSON.stringify(latest[questionId]) === JSON.stringify(draft)) {
        delete latest[questionId];
        writeDrafts(key, latest);
      }
    }
    throw new Error("Akun berubah sebelum draf CBT tersinkron.");
  };
  const request = flush();
  inFlight.set(key, request);
  try {
    await request;
  } finally {
    inFlight.delete(key);
  }
}

export function answersFromServer(
  daftarSoal: SoalQuiz[], stored: TimedCbt["jawaban"], unsynced: Record<string, Draft>,
): SesiLatihan["jawabanMap"] {
  return Object.fromEntries(daftarSoal.map(({ id }) => {
    const answer = { ...stored[id], ...unsynced[id] };
    return [id, {
      soalId: id,
      selectedOpsiIndex: answer.selectedOpsiIndex ?? null,
      isRaguRagu: answer.isRaguRagu ?? false,
    }];
  }));
}
