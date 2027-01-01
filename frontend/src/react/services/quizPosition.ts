type PositionOwner = { ownerId?: string; syncId?: string };
type PositionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** A position belongs to one authenticated student's server-backed session. */
export function quizPositionKey(session: PositionOwner | null): string | null {
  if (!session?.ownerId || !session.syncId) return null;
  return `soalku:cbt-position:${encodeURIComponent(session.ownerId)}:${encodeURIComponent(session.syncId)}`;
}

export function readQuizPosition(key: string | null, storage?: PositionStorage): number | null {
  if (!key) return null;
  try {
    const value = (storage ?? window.sessionStorage).getItem(key);
    if (value === null || !/^\d+$/.test(value)) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null; // Quiz navigation remains usable even if storage is blocked.
  }
}

export function writeQuizPosition(key: string | null, questionId: number, storage?: PositionStorage): void {
  if (!key || !Number.isSafeInteger(questionId) || questionId <= 0) return;
  try {
    (storage ?? window.sessionStorage).setItem(key, String(questionId));
  } catch {
    // The active QuizPage still maintains the position in React state.
  }
}

export function clearQuizPosition(key: string | null, storage?: PositionStorage): void {
  if (!key) return;
  try {
    (storage ?? window.sessionStorage).removeItem(key);
  } catch {
    // Clearing a UI preference must never block session completion.
  }
}

/** Persist the question ID rather than an index that may become out of bounds. */
export function quizPositionIndex(questions: ReadonlyArray<{ id: number }>, questionId: number | null): number {
  return Math.max(0, questions.findIndex(question => question.id === questionId));
}
