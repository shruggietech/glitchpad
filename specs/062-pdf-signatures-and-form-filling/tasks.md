# S062 tasks

## Setup and foundation

- [x] T001 Confirm prerequisites, S059 boundaries and S061 worker in plan.md.
- [x] T002 Add failing mixed-output tests to scripts/pdf-writer.test.mjs.

## US1 • Visible signatures

- [x] T003 [US1] Implement signature stamps in scripts/lib/pdf-marks.mjs.
- [x] T004 [US1] Integrate creation and placement in apps/glitchpad/src/components/PdfMarkup.tsx.

## US2 • Library

- [x] T005 [P] [US2] Test stale writes, restart and deletion in crates/glitchpad-host/src/app_state.rs.
- [x] T006 [US2] Implement atomic collection storage in the host, backup exclusions and explicit management in PdfMarkup.

## US3 • Fillable forms

- [x] T007 [US3] Implement group validation, values and appearances in scripts/lib/pdf-writer.mjs and labelled controls in PdfMarkup.
- [x] T008 [US3] Exercise failed and combined edits in scripts/check-pdf-runtime.mjs and writer tests.

## Integration

- [x] T009 Record independent readback, CI parity, unreleased changelog and limits in validation.md and CHANGELOG.md.

## Dependencies and execution order

T001 and T002 establish the fixture. T005 can run independently of T003. Integrate T003–T007 before combined checks T008 and T009. Check each story against quickstart.md.
