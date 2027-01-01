# S067 tasks

## Foundation

- [x] T001 Record pressure classifications and focus ownership in research.md and contracts/recovery.md.

## US1 | Keyboard recovery

- [x] T002 [US1] Test accepted and competing recoveries with immediate Save As in apps/glitchpad/src/App.test.tsx.
- [x] T003 [US1] Transfer focus after explicit recovery in apps/glitchpad/src/App.tsx.

## US2 | Storage

- [x] T004 [P] [US2] Verify full destination refusal, cleanup and retry in crates/glitchpad-host/src/source/persistence.rs.
- [x] T005 [P] [US2] Add provider quota observation to FixtureDocumentsProvider.java and AndroidDeliveryInstrumentedTest.kt in the Android test source set.

## US3 | Memory and native qualification

- [x] T006 [P] [US3] Exercise constrained decode and retry in crates/glitchpad-host/src/pdf_save.rs.
- [x] T007 [US3] Orchestrate isolated desktop volumes and process limits in scripts/test-save-pressure.py and .github/workflows/ci.yml.
- [x] T008 [US3] Measure retained heap during Android text and PDF saves in AndroidDeliveryInstrumentedTest.kt.
- [x] T009 Run local gates and record coverage in validation.md and CHANGELOG.md. Attach native results to the PR after push.

T003 follows T002. T007 integrates T004 and T006. T008 extends T005. T009 follows all stories.
