import test from "node:test";
import assert from "node:assert/strict";
import {
  canEditAgentDraft,
  canReviewAgentDraft,
  isAgentRunActive,
  isAgentRunTerminal,
  loadActiveRunId,
  pollAgentRun,
  saveActiveRunId,
} from "../src/react/services/agentAssessmentApi.ts";

const makeRunView = (state, draftStatus = "WAITING_REVIEW") => ({
  run: {
    id: "run-1",
    sourceId: "src-1",
    target: { level: "SMA", subject: "Biologi", topic: "Sel", count: 2 },
    state,
    model: "gemini-3.1-flash-lite",
    attempt: 1,
    currentVersion: draftStatus ? 1 : null,
    errorCode: state === "FAILED" ? "DEADLINE_EXCEEDED" : null,
    deadline: "2026-12-31T12:00:00Z",
    createdAt: "2026-12-31T11:55:00Z",
    updatedAt: "2026-12-31T11:56:00Z",
  },
  steps: [
    { attempt: 1, ordinal: 1, tool: "read_source", outcome: "OK", durationMillis: 12, createdAt: "2026-12-31T11:55:01Z" },
  ],
  draft: draftStatus
    ? {
        id: "draft-1",
        version: 1,
        status: draftStatus,
        hash: "a".repeat(64),
        questions: [
          {
            text: "Apa fungsi mitokondria?",
            options: ["Respirasi sel", "Fotosintesis", "Pembelahan", "Osmosis"],
            answerIndex: 0,
            explanation: "Mitokondria menghasilkan ATP.",
            sectionId: "sec-1",
            sourceQuote: "Mitokondria adalah tempat respirasi sel.",
            level: "SMA",
            subject: "Biologi",
            topic: "Sel",
          },
        ],
        validation: [],
        reviewedAt: null,
        reviewDecision: null,
        note: null,
        editNote: null,
      }
    : null,
});

test("pollAgentRun polls through QUEUED and RUNNING until WAITING_REVIEW", async () => {
  const states = ["QUEUED", "RUNNING", "WAITING_REVIEW"];
  let idx = 0;
  const observed = [];
  const result = await pollAgentRun(
    async () => makeRunView(states[idx++]),
    "run-1",
    {
      intervalMs: 1,
      sleep: async () => {},
      onUpdate: (v) => observed.push(v.run.state),
    },
  );
  assert.deepEqual(observed, ["QUEUED", "RUNNING", "WAITING_REVIEW"]);
  assert.equal(result.run.state, "WAITING_REVIEW");
  assert.equal(isAgentRunActive("QUEUED"), true);
  assert.equal(isAgentRunActive("RUNNING"), true);
  assert.equal(isAgentRunActive("WAITING_REVIEW"), false);
});

test("pollAgentRun stops on CANCELED, FAILED, or explicit cancellation", async () => {
  const canceled = await pollAgentRun(
    async () => makeRunView("CANCELED", null),
    "run-1",
    { sleep: async () => {} },
  );
  assert.equal(canceled.run.state, "CANCELED");
  assert.equal(isAgentRunTerminal("CANCELED"), true);
  assert.equal(isAgentRunTerminal("FAILED"), true);

  await assert.rejects(
    pollAgentRun(async () => makeRunView("RUNNING"), "run-1", {
      isCancelled: () => true,
      sleep: async () => {},
    }),
    /POLL_STOPPED/,
  );
});

test("active run ID survives simulated browser refresh via sessionStorage", () => {
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  saveActiveRunId("mentor:91", "run-abc");
  assert.equal(loadActiveRunId("mentor:91"), "run-abc");
  saveActiveRunId("mentor:91", null);
  assert.equal(loadActiveRunId("mentor:91"), null);
  delete globalThis.sessionStorage;
});

test("approve/reject/edit guards enforce WAITING_REVIEW and APPROVED rules", () => {
  const waiting = makeRunView("WAITING_REVIEW", "WAITING_REVIEW");
  assert.equal(canReviewAgentDraft(waiting), true);
  assert.equal(canEditAgentDraft(waiting), true);

  const approved = makeRunView("APPROVED", "APPROVED");
  assert.equal(canReviewAgentDraft(approved), false);
  assert.equal(canEditAgentDraft(approved), true);

  const rejected = makeRunView("REJECTED", "REJECTED");
  assert.equal(canReviewAgentDraft(rejected), false);
  assert.equal(canEditAgentDraft(rejected), true);

  const failed = makeRunView("FAILED", null);
  assert.equal(canReviewAgentDraft(failed), false);
  assert.equal(canEditAgentDraft(failed), false);
});
