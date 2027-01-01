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

test("agent storage uploads a 6 MiB PDF directly, finalizes and checks the hash", async () => {
  const { uploadAgentSource } = await import("../src/react/services/agentAssessmentApi.ts");
  const file = new File([new Uint8Array(6*1024*1024)], "materi.pdf");
  const id = "11111111-1111-4111-8111-111111111111";
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())), b=>b.toString(16).padStart(2,"0")).join("");
  const ready = {id,filename:file.name,kind:"PDF",sizeBytes:file.size,sha256:hash,status:"READY"};
  const calls=[];
  const result=await uploadAgentSource(file,()=>{},async(path,options)=>{
    calls.push(path);
    if(path.endsWith("upload-url")){
      assert.deepEqual(JSON.parse(options.body),{filename:file.name,sizeBytes:file.size,sha256:hash});
      return {source:{...ready,status:"UPLOADING"},uploadUrl:"https://example.supabase.co/storage/v1/object/upload/sign/private/agent/9/"+id+"/original.pdf?token=scoped"};
    }
    assert.equal(path,"/api/mentor/agent/sources/"+id+"/finalize");
    return ready;
  },async(url,options)=>{
    calls.push("PUT");
    assert.equal(url.hostname,"example.supabase.co");
    assert.equal(options.method,"PUT");
    assert.equal(options.body,file);
    assert.equal(options.credentials,"omit");
    assert.equal(options.headers["x-upsert"],"false");
    assert.equal(options.headers.Authorization,undefined);
    return new Response(null,{status:200});
  });
  assert.equal(result.status,"READY");
  assert.deepEqual(calls,["/api/mentor/agent/sources/upload-url","PUT","/api/mentor/agent/sources/"+id+"/finalize"]);
});

test("agent TXT limit is 400000 bytes and TXT is multipart",async()=>{
  const { uploadAgentSource } = await import("../src/react/services/agentAssessmentApi.ts");
  let requests=0;
  const request=async(path,options)=>{
    requests++;
    assert.equal(path,"/api/mentor/agent/sources");
    assert.ok(options.body instanceof FormData);
    return {status:"READY"};
  };
  await assert.rejects(uploadAgentSource(new File([new Uint8Array(400001)],"too-big.txt"),()=>{},request),/400 KB/);
  assert.equal(requests,0);
  await uploadAgentSource(new File(["materi"],"ok.txt"),()=>{},request);
  assert.equal(requests,1);
});

test("poll retries transient failures and ignores a stale response after selection changes",async()=>{
  const { ApiError } = await import("../src/react/services/apiClient.ts");
  let calls=0;
  const retries=[];
  const result=await pollAgentRun(async()=>{
    if(++calls===1)throw new ApiError("timeout",408,"TIMEOUT");
    return makeRunView("WAITING_REVIEW");
  },"run-1",{sleep:async()=>{},onRetry:(_,delay)=>retries.push(delay)});
  assert.equal(result.run.state,"WAITING_REVIEW");
  assert.equal(calls,2);
  assert.equal(retries.length,1);
  let cancelled=false;
  let updates=0;
  await assert.rejects(pollAgentRun(async()=>{cancelled=true;return makeRunView("RUNNING");},"run-old",{
    isCancelled:()=>cancelled,sleep:async()=>{},onUpdate:()=>updates++,
  }),/POLL_STOPPED/);
  assert.equal(updates,0);
});

test("signed upload resumes existing object, checks finalize and rejects wrong URL/session", async()=>{
  const { uploadAgentSource }=await import("../src/react/services/agentAssessmentApi.ts");
  const file=new File(["fake PDF fixture"],"materi.pdf");
  const id="11111111-1111-4111-8111-111111111111";
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("");
  const source={id,filename:file.name,kind:"PDF",sizeBytes:file.size,sha256,status:"UPLOADING"};
  const url="https://example.supabase.co/storage/v1/object/upload/sign/private/agent/9/"+id+"/original.pdf?token=scoped";
  let finalizes=0, transfers=0;
  const request=async path=>path.endsWith("upload-url")?{source,uploadUrl:url}:(++finalizes,{...source,status:"READY"});
  const result=await uploadAgentSource(file,()=>{},request,async()=>{transfers++;return new Response(null,{status:409});});
  assert.equal(result.status,"READY"); // Duplicate object must be verified by finalize, not overwritten.
  assert.equal(finalizes,1);
  assert.equal(transfers,1);
  await assert.rejects(uploadAgentSource(file,()=>{},async()=>({source,uploadUrl:url.replace("example.supabase.co","evil.example")}),async()=>{transfers++;}),/Tautan penyimpanan/);
  assert.equal(transfers,1);
  let sessionChanged=false;
  await assert.rejects(uploadAgentSource(file,()=>{if(sessionChanged)throw new Error("Akun berubah");},request,async()=>{
    sessionChanged=true; return new Response(null,{status:200});
  }),/Akun berubah/);
  assert.equal(finalizes,1);
  const reused=await uploadAgentSource(file,()=>{},async()=>({source:{...source,status:"READY"},uploadUrl:null}),async()=>{throw new Error("no transfer");});
  assert.equal(reused.status,"READY");
});

test("poll never retries access errors and bounded retry stops persistent network failure",async()=>{
  const { ApiError }=await import("../src/react/services/apiClient.ts");
  let n=0;
  await assert.rejects(pollAgentRun(async()=>{n++;throw new ApiError("forbidden",403);},"run-1",{sleep:async()=>{}}),/forbidden/);
  assert.equal(n,1);
  n=0;
  await assert.rejects(pollAgentRun(async()=>{n++;throw new ApiError("offline",0);},"run-1",{sleep:async()=>{}}),/offline/);
  assert.equal(n,6);
});

test("start retry reuses one key for same intent across reload until accepted",async()=>{
  const { pendingAgentStart, clearPendingAgentStart }=await import("../src/react/services/agentAssessmentApi.ts");
  const store=new Map();
  globalThis.sessionStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  const input={sourceId:"src",jenjang:"SMA",mapel:"Biologi",topik:"Sel",jumlahSoal:5,consent:true};
  let n=0; const generate=()=>`idem-${++n}`;
  try {
    const a=await pendingAgentStart("teacher-a",input,generate);
    const b=await pendingAgentStart("teacher-a",input,generate);
    assert.equal(a.key,b.key);
    assert.notEqual((await pendingAgentStart("teacher-b",input,generate)).key,a.key);
    assert.notEqual((await pendingAgentStart("teacher-a",{...input,jumlahSoal:6},generate)).key,a.key);
    assert.notEqual((await pendingAgentStart("teacher-a",{...input,ocrConsent:true},generate)).key,a.key);
    assert.equal((await pendingAgentStart("teacher-a",{...input,ocrConsent:false},generate)).key,a.key);
    clearPendingAgentStart(a);
    assert.notEqual((await pendingAgentStart("teacher-a",input,generate)).key,a.key);
  } finally { delete globalThis.sessionStorage; }
});
