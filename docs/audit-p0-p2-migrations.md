# Migration readiness: V19–V22 (local, not deployed)

Apply only with app writers and workers paused, an encrypted DB + private material Storage backup, and a validated isolated restore drill. Flyway retains transactional migration history; do not manually mark a version applied.

| Migration | Compatibility and recovery |
| --- | --- |
| V19 | Adds explicit consent and durable counters. Legacy queued/running runs become FAILED / AGENT_UPGRADE_RESTART because historical external usage cannot be safely reclaimed. Teachers may explicitly start a new run (new consent + budget). Keep approval history. |
| V20 | Adds archived source tombstones; same source hash can be uploaded again after archival. Owner requests remove originals, not historical draft/extraction evidence; object deletion waits for signed-upload expiry. Archived text/object payloads are not recoverable from metadata alone. |
| V21 | All legacy addresses start unverified; unused old password-reset tokens are invalidated. Users verify from an authenticated profile with a code; no retroactive proof. Do not enable recovery until provider delivery is tested. |
| V22 | Optional server-generated trace details; historical steps remain readable with null details. |

Preferred rollback is a **forward fix** with the new columns preserved. An older application cannot safely process V19 consent/budget, V20 source tombstones, or V21 verified reset policy; do not roll back only the app while keeping agent/reset features enabled. A full rollback requires restoring matched pre-migration DB and Storage copies to an isolated environment first, comparing affected rows/assets, and obtaining owner authorization; this may lose post-backup writes. Never recreate invalidated credentials, re-grant OCR consent, or fabricate archived source content. No production migration or restore was performed by this audit.
