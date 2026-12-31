# V18 — Stage C/D hardening

## Changes
- PDF/DOCX: browser uses V17's private signed reservation, immutable PUT and verified finalize. TXT stays multipart with decimal 400 KB and 100,000 character limits. Explicit local-storage mode permits small multipart documents only; cloud failures do not fall back to proxying large files.
- Agent run polling: bounded backoff for transient errors, generation/identity guard, no stale selection, retry key kept until an acknowledged start. Approved selection is paginated and deep links resolve the exact owned approved version.
- Private CBT: compare level/subject/topic with the approved target, serialize scheduling and edits on the same run row, preserve immutable exam questions and V18 id/version/hash reference. Exact request-ID retries return existing exams; conflicting intent returns 409.
- V18 is additive. Existing manual or legacy exams stay unchanged; do not invent historical provenance. The composite FK prevents cross-owner/version/hash mismatches. Approval is enforced by the transactional service gate. The rollback refuses to erase recorded provenance.

## Verification
- `bash backend/scripts/test-agent-v18-sql.sh` from the root: fixed local PostgreSQL fixture only. Tests V1–V18 upgrade, rollback/reapply, legacy row preservation, FK and hash constraints, and refusal to roll back populated provenance.
- `cd frontend && node --experimental-strip-types --test tests/*.test.mjs && npm run build`.
- `cd backend && mvn -B -Ppostgres-it clean verify` against the isolated local testing database. The AgentApprovalIT suite includes dummy TXT upload, mocked Gemini tool selection/output, persisted worker trace, approval, exam scheduling/replay, student CBT/score, owner isolation and scheduling-vs-edit race. Never point the suite at production or provide a real Gemini key.

## Workspace result (1 January 2027)
- PostgreSQL fixture SQL: V17/V18 invariants and safe rollback/reapply passed.
- Frontend: 56 tests passed; TypeScript/Vite production build succeeded.
- Backend: 101 distinct non-network unit/regression tests passed across runs (21 core, 7 extraction, 71 web API plus 2 Avatar tests rerun in headless mode); targeted agent/CBT/Storage run 40 passed. Java 21 compiled the integration sources.
- First full local Terminal `-Ppostgres-it` run: 268/274 passed (21 core, 7 extraction, 14 persistence, 82 web API unit, 144/150 web API integration). The mock Gemini upload-to-CBT-and-score test, owner/role checks, stale-version rejection, and schedule-vs-edit race passed.
- Six failures traced to two test fixtures: repository fixture expected one migration from V16 although V17 and V18 were pending; approval fixture reused account IDs while the in-memory rate limit persisted across tests. Fix: explicitly upgrade V16→V17→V18 and verify no pending V18 migrations; retain account sequences across truncation to isolate test identities. Added a test of the unchanged 12-request/minute agent throttle.
- Revised integration tests compile, and targeted agent unit tests passed. Workspace JDBC still reports `Operation not permitted`; full Terminal rerun is required for a final result. No production or real Gemini smoke test claimed.

## Deployment gate
1. Review changes and manually commit/push; wait for all CI checks.
2. Apply V18 to intended Supabase database using the established Flyway migration workflow **before deploying the new backend** (the new backend reads/writes the V18 columns even for manual exams). Check Flyway checksum and schema.
3. Backend owner deploys new backend; verify readiness and feature flag/storage/Gemini configuration. Frontend deployment must use a backend revision that implements the V18 contracts. Do not expose service-role or Gemini secrets.
4. Perform explicitly authorized dummy-material smoke test with real Gemini and private Storage: upload PDF larger than the proxy limit, verify READY/checksum, agent tool trace, approval, private CBT/score and stored provenance. Validate academic content manually, not by trusting AI alone.
5. If problems occur, disable the agent and/or roll back the application (V18 is backward-compatible with the previous backend). Only use U18 with the service stopped and no recorded exam provenance.

No Git commit, production migration, backend deployment or real Gemini request is part of local verification.
