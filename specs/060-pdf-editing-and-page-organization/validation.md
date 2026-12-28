# S060 verification

## Pre-implementation analysis • 2026-12-28

FR01 maps to T002/T004, FR02 to T003/T006, FR03 to T005, FR04 to T007, FR05 to T002/T008/T009 and FR06 to T002–T010. SC1–4 require distinct readback, interruption, page order and interaction evidence. Both checklists complete. No missing story, conflicting scope or constitutional blocker. Check the worker envelope and detached recovery behavior against the design during integration.

## Issue evidence • 2026-12-28

### #229 • Durable edits

- [Writer fixtures](../../scripts/pdf-writer.test.mjs) reopen generated page changes with PDF.js and qpdf. Both check searchable text, FreeText, ink, highlight, note, stamp appearance, image description, field value and appearance, labels, mixed geometry, links, outlines and metadata. The test uses document objects for later authoring features. It makes no visual parity or cryptographic signing claim.
- [Host tests](../../crates/glitchpad-host/src/pdf_save.rs) on Linux check isolated import authority, cancelled replacement, verified atomic replacement, external changes, independent destinations and cleanup. [Gateway probes](../../apps/glitchpad/src/domain/pdf-save.test.ts) exercise cancellation, stale revisions, provider failures and receipts. The Android source plugin compiled with SDK 36 and Tauri 2.12.5 in an isolated two-module Gradle harness. All 44 unit tests passed across nine suites.
- [History](../../apps/glitchpad/src/domain/pdf-edits.test.ts) and [operations](../../apps/glitchpad/src/domain/pdf-operations.test.ts) cover save, undo, branch, eviction, conflicting close, cancelled Save As, retry and non-mutating export. [Restart tests](../../apps/glitchpad/src/domain/pdf-recovery.test.ts) combine pagehide, a fresh controller and detached recovery. [Private storage tests](../../crates/glitchpad-host/src/recovery.rs) reopen the committed file, check the distinct v2 checksum domain and exercise quota and expiry.
- On termination before the first snapshot, unsaved edits may be lost. Later termination recovers the last committed snapshot, without undo history or overwrite authority. The shared store snapshots after two idle seconds, every 30 seconds while dirty and on suspension. The seven-day expiry, 256/128 MiB shared quota and existing cleanup apply. At quota or write failure, keep the previous record and warn. Corrupt records are isolated. The materialized snapshot avoids replay against an unverified base. No passwords, provider handles or signature library entries are required.

### #230 • Page organization

- The [production browser journey](../../scripts/check-pdf-runtime.mjs) uses an Android-shaped simulated host, a real worker and a four-page generated PDF. Keyboard selection and movement, undo/redo, removal and undo, touch selection, selection export, two imports at one chosen location and Save As produce exactly pages 2, 1, 3 and pages 2, 5, 6, 4, 1, 3 respectively. qpdf checks the content streams in tree order. Glitchpad reopens each destination independently. Chromium 156 and Chromium 69 passed after using the reader's classic-worker startup.
- The [organizer tests](../../apps/glitchpad/src/components/PdfOrganizer.test.tsx) exercise range selection, non-drag and drag alternatives and cancellation. An isolated browser harness also exercised pointer group movement, touch, Escape, focus return and automated accessibility at widths of 320, 480 and 1280 pixels.
- Comparing appearances alone missed a mismatched default font in two merged forms. The regression test now requires refusal when inherited editing resources would change. Ordinary page resources may reuse names. The writer checks page-specific properties and structure, preserves the primary document's metadata and refuses invalidated references, incompatible forms, unsupported catalogs, conformance declarations, encryption and digital signatures.

### Documentation impact and limits

This is an unreleased extension of [S059](../059-pdf-tools-contracts-and-reader/contracts/pdf-tools.md). The writer supports a verified PDF 1.x subset. Limit combined inputs and staged output separately to 16 MiB on desktop and 8 MiB on Android. Larger documents retain the reader's limits. Android uses a new document for every save. No provider replacement guarantee is assumed. Release documentation and capability reconciliation belong to #237. Native interactive pickers, physical Android providers, assistive technology, packaged process termination and four-platform visual fidelity remain for #236. No release or deployment is included.

## Shared verification

The Linux validation container ran the frozen install and `cargo xtask check`. The final native and frontend reruns passed 277 Rust tests (one packaged reference-host measurement ignored) and 757 frontend tests. Also passed 24 Node PDF tests, 73 site browser tests and 96 layout checks. The pinned kit verifier reported zero problems. The glyph validator reported four existing warnings for imported geometry and zero failures. The first encoding scan included an extra local browser build directory from a parallel probe. Moved that generated directory outside the validation checkout and repeated the final checks on the intended tree.

## Review follow-up • 2026-12-28

[Round one](https://github.com/shruggietech/glitchpad/pull/307#discussion_r5073978434) identified that recovered copies could only print after Save As. The print flow now persists the current recovery cursor before preparing a job. The host checks the private record, type, PDF prefix and cursor at desktop handoff and Android begin and handoff. Ordinary files retain their existing source and revision checks. The restored document receives no overwrite credentials. Rechecked 98 native host tests, the focused PDF suite including recovered desktop and Android handoffs, lint, type checking, 24 Node PDF tests and both browser journeys. Native system print dialogs and physical printing were not exercised.
