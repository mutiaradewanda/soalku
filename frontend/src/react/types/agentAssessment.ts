export type AgentLevel = "SD" | "SMP" | "SMA";

export type AgentRunState =
  | "QUEUED"
  | "RUNNING"
  | "WAITING_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "NEEDS_INPUT"
  | "FAILED"
  | "CANCELED";

export interface AgentSourceInfo {
  id: string;
  filename: string;
  kind: "PDF" | "DOCX" | "TEXT";
  sizeBytes: number;
  pages: number;
  sha256: string;
  status: "UPLOADING" | "READY" | "DELETE_PENDING";
  createdAt: string;
}

export interface AgentTarget {
  level: AgentLevel;
  subject: string;
  topic: string;
  count: number;
}

export interface AgentRunSummary {
  id: string;
  sourceId: string;
  target: AgentTarget;
  state: AgentRunState;
  model: string;
  attempt: number;
  currentVersion: number | null;
  errorCode: string | null;
  deadline: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentStepView {
  attempt: number;
  ordinal: number;
  tool: string;
  outcome: string;
  durationMillis: number;
  detail?: string | null;
  createdAt: string;
}

export interface AgentQuestion {
  text: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  sectionId: string;
  sourceQuote: string;
  level: string;
  subject: string;
  topic: string;
}

export interface AgentValidationIssue {
  id: string;
  question: number;
  code: string;
}

export interface AgentDraftView {
  id: string;
  version: number;
  status: "INVALID" | "SUPERSEDED" | "WAITING_REVIEW" | "APPROVED" | "REJECTED";
  hash: string;
  questions: AgentQuestion[];
  validation: AgentValidationIssue[];
  reviewedAt: string | null;
  reviewDecision: string | null;
  note: string | null;
  editNote: string | null;
}

export interface AgentRunView {
  run: AgentRunSummary;
  steps: AgentStepView[];
  draft: AgentDraftView | null;
  versions?: {version:number;status:string;hash:string;questionCount:number;issueCount:number;reviewDecision:string|null}[];
  extraction?: {mode:"LOCAL"|"OCR";sourceHash:string;sections:{id:string;label:string;text:string}[]} | null;
}

export interface ApprovedAgentDraftSummary {
  draftId: string;
  version: number;
  runId: string;
  level: AgentLevel;
  subject: string;
  topic: string;
  questionCount: number;
  reviewedAt: string | null;
}

export interface StartAgentRunInput {
  sourceId: string;
  jenjang: AgentLevel;
  mapel: string;
  topik: string;
  jumlahSoal: number;
  consent: boolean;
  ocrConsent?: boolean;
}

export interface ReviewAgentDraftInput {
  decision: "APPROVE" | "REJECT" | "EDIT";
  version: number;
  questions?: AgentQuestion[];
  note?: string;
}
