# S066 tasks

## Foundation

- [x] T001 Map issues 236 and 66 and document policy in research.md and contracts/persistence.md.

## US1 | Crash recovery

- [x] T002 [US1] Reproduce a named crash and assert cleanup with a fresh desktop host in crates/glitchpad-host/src/source/persistence.rs.
- [x] T003 [US1] Introduce private locked ownership records in crates/glitchpad-host/src/source and wire startup in src/lib.rs.
- [x] T004 [US1] Share named staging and keep anonymous Linux publication in source/persistence.rs and source/mod.rs.

## US2 | Isolation

- [x] T005 [US2] Prove active writer, publication, decoy, substitution, unavailable and link handling in source/persistence tests.

## US3 | Retry and limits

- [x] T006 [P] [US3] Test and correct keyboard Save As in apps/glitchpad/src/App.test.tsx and App.tsx.
- [x] T007 [P] [US3] Extend provider failure and resource coverage in AndroidDeliveryInstrumentedTest.kt and the controlled fixture.
- [x] T008 [US3] Run local gates and record verification in validation.md and CHANGELOG.md.

- [x] T009 [US2] Continue startup cleanup past retained records in source/persistence/journal.rs and verify the 257th record.

T002 precedes T003 and T004. T005 depends on the shared staging transition. T006 and T007 can proceed independently. T008 integrates all three stories. Record the hosted package evidence, unresolved criteria and external review on the PR after push.
