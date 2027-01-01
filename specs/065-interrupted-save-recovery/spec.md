# S065 Interrupted-save recovery and platform limits

2027-01-01 • [PDF conformance](https://github.com/shruggietech/glitchpad/issues/236) and [shared persistence](https://github.com/shruggietech/glitchpad/issues/66). Unreleased follow-up to S064.

## Clarifications

### Session 2027-01-01

- What defines ownership? A matching filename is insufficient. Prevent exposure by construction where supported. Prefer retaining uncertain files to deleting another writer's data.
- Which failures count? Check interruption separately from permission, capacity and budget failures. Android creates provider copies and must not use desktop paths.
- Does a new PR qualify the shipped version? No. Preserve the original release evidence and determine patch needs at handoff.

## User scenarios and testing

### US1 • Preserve a document across termination (P1)

An editor saving a PDF or text document loses the process during a write. The original must still open with its previous bytes if publication had not begun. A partial file must not become a second readable document. Reopening offers any valid private snapshot. A verified retry saves the intended edits.

### US2 • Save with limited storage or memory (P1)

A desktop user runs out of space or an Android provider refuses a write. Keep edits available, preserve the original and report the actual outcome. A rejected over-budget request must not create a destination or consume an unbounded allocation.

### US3 • Confirm a fix (P2)

A maintainer can trace failures and retries separately to a revision and platform. Keep the published v0.6.0 results distinct from the new candidate.

### Edge cases

Check a concurrent writer, similarly named files, permission changes, a cancelled picker, restart, an existing destination, a failed directory sync after commit and a provider that cannot delete a failed copy.

## Requirements

- FR01 Prevent or safely remove abandoned staging files attributable to this save. Keep incomplete content restricted. Preserve final permissions and atomic replacement where supported.
- FR02 Never delete an unrelated file or live save, overwrite a competing destination or mask a revision mismatch. Distinguish committed changes from failures before commit.
- FR03 Verify storage failure, memory limits, recovery and retry on desktop and Android. Use disposable inputs and provider grants. Reject oversized requests before additional copying.
- FR04 Reuse the tests for text and PDF persistence. Record platform, scope, revision, hashes and skipped or failed observations. Reconcile #236 before #237, #227 and #7. Preserve unrelated #66 work and #239.

## Success criteria

The S064 partial-write regression preserves the original and avoids readable partial residue on qualified paths. Existing conflict and successful save cases pass. Every platform has an explicit result for failure and recovery, with missing evidence blocking the corresponding claim. No release or merge.

## Assumptions

Use the existing budgets and physical-device, manual screen-reader and reference-host exceptions. This change does not relax any check.
