# S066 Interrupted-save cleanup

2027-01-01 | `066-interrupted-save-cleanup` | Unreleased | [PDF conformance](https://github.com/shruggietech/glitchpad/issues/236) and [stable-core qualification](https://github.com/shruggietech/glitchpad/issues/66)

## Clarifications

### Session 2027-01-01

- When must cleanup finish? On the next successful startup with access to the relevant storage. Retain ambiguous or unavailable entries without blocking private document recovery.
- Which data can be removed? Only unpublished data demonstrably owned by a finished Glitchpad operation. Historical files without proof stay untouched.
- Which results close issues? Only evidenced criteria. Existing physical-device, screen-reader and reference-host exceptions are unchanged. Report manual gaps separately.

## User scenarios and testing

### US1 • Restart after an interrupted save (P1)

A user saves a PDF or text document in place or to a new destination. The process exits after writing only the first KiB. A fresh launch must preserve the original and recoverable edits, remove any provably abandoned staging data, and allow a verified retry. A complete published document must survive interruption after commit.

### US2 • Keep other writers and unrelated documents intact (P1)

Another editor may be active, a directory may have moved or become unavailable, or a similarly named file may belong to somebody else. Leave uncertain files alone. A competing destination or stale revision must still prevent publication.

### US3 • Recover under pressure (P2)

A user encounters insufficient storage, memory limits or a failed Android provider. Check source bytes and available recovery, exercise keyboard and focus through Save As, retry, then reopen the result. Preserve the distinction between real limits, injected failures, automated interaction and human verification.

## Requirements

- FR01 Cover replacement and exclusive creation on Windows, macOS and named Linux fallback. Preserve anonymous Linux writes. Prevent readable partial files where possible, limit access to staging, and clean abandoned writes on restart where ownership is established.
- FR02 Use positive ownership and liveness checks. Never infer ownership from a name, timestamp or absent PID. Preserve decoys, substitutions, other active saves, redirected paths, unrelated recovery data and published output. Keep persisted data private, bounded and local.
- FR03 Keep atomicity, permissions, conflict checks, directory durability reporting and recovery authority. Exercise both document kinds and successful retry.
- FR04 Qualify actual resource limits where feasible and inject deterministic failures across platforms. Retain Android URI grants, source protection and provider-specific feedback. Preserve all outstanding manual cases.
- FR05 Bind results to fresh builds with input and output hashes. Reconcile #236 and #66 separately before #237, #227 or #7. Leave #239 independent.

## Success criteria

On every supported named path a fresh process leaves zero owned partial documents in accessible test destinations, including a forced named fallback. Originals, active work, unrelated data and committed results remain byte-identical. Recovery followed by Save As produces the intended edits. The handoff identifies missing coverage and keeps release-dependent claims pending. No merge or publication.
