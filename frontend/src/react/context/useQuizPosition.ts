import { useCallback, useMemo, useState } from "react";
import type { SesiLatihan } from "../types/quiz";
import { quizPositionIndex, quizPositionKey, readQuizPosition, writeQuizPosition } from "../services/quizPosition";

/** Restore only after we know the server session ID, without overwriting storage on initial render. */
export function useQuizPosition(session: SesiLatihan | null) {
  const key = quizPositionKey(session);
  const scope = key ?? session?.idSesi ?? null;
  const questions = session?.daftarSoal;
  const status = session?.status;
  const [selection, setSelection] = useState<{ scope: string | null; questionId: number } | null>(null);
  const restoredId = useMemo(() => readQuizPosition(key), [key]);
  const questionId = selection && selection.scope === scope ? selection.questionId : restoredId;
  const currentIndex = quizPositionIndex(questions ?? [], questionId);

  const goToQuestion = useCallback((index: number) => {
    const question = questions?.[index];
    if (!question || status !== "BERLANGSUNG") return;
    // Synchronous write also covers an immediate reload after navigating.
    writeQuizPosition(key, question.id);
    setSelection({ scope, questionId: question.id });
  }, [key, scope, questions, status]);

  return { currentIndex, goToQuestion };
}
