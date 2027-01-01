export type ManualQuestion = { prompt: string; options: string[]; correct: number; explanation: string };

const optionCount = (level: string) => level === "SD" ? 3 : level === "SMA" ? 5 : 4;

export const newManualQuestion = (level: string): ManualQuestion => ({
  prompt: "", options: Array<string>(optionCount(level)).fill(""), correct: 0, explanation: "",
});

// Grade changes must never silently delete a filled distractor or the selected key.
export function resizeManualQuestions(questions: ManualQuestion[], level: string): ManualQuestion[] | null {
  const count = optionCount(level);
  if (questions.some(q => q.correct >= count || q.options.slice(count).some(option => option.trim()))) return null;
  return questions.map(q => ({
    ...q,
    options: Array.from({length: count}, (_, i) => q.options[i] ?? ""),
  }));
}
