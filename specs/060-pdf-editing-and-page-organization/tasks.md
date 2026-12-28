# S060 tasks

## Foundation

- [x] T001 Verify scope, pinned contracts and architecture in specs/060-pdf-editing-and-page-organization/.

## US1 • #229

- [x] T002 [P] [US1] Test representative objects and failed extraction, implement guarded worker in apps/glitchpad/src/domain/pdf-writer* and scripts/lib/.
- [x] T003 [P] [US1] Test failure and receipt boundaries, implement apps/glitchpad/src/domain/pdf-save.ts and native crates/ transport.
- [x] T004 [P] [US1] Exercise immutable history and integrate revision leases in apps/glitchpad/src/domain/pdf-edits.ts and pdf-source-gateway.ts.
- [x] T005 [US1] Test corruption and restart, integrate crates/glitchpad-core/src/recovery.rs, crates/glitchpad-host/src/recovery.rs and apps/glitchpad/src/domain/use-recovery.ts.
- [x] T006 [US1] Bind save, conflict and close transitions in apps/glitchpad/src/App.tsx and domain/tabs.ts.

## US2 • #230

- [x] T007 [P] [US2] Test and implement page selection, movement, removal and destinations in apps/glitchpad/src/components/PdfOrganizer* and PdfSurface.tsx.
- [x] T008 [US2] Connect multi-import and independent export to writer and native gateways in apps/glitchpad/src/domain/.
- [x] T009 [US2] Exercise built UI in scripts/check-pdf-runtime.mjs and independent output in scripts/pdf-tools-contract.test.mjs.

## Integration

- [x] T010 Verify shared gates, record platform evidence, limitations and change notes in validation.md and CHANGELOG.md.

T002–T005 and T007 use the shared model. T006 and T008 integrate their results before T009 and T010.
