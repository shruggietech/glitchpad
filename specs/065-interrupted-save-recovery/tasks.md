# S065 tasks

## Setup and foundation

- [x] T001 Bind the S064 failure and issue criteria in research.md and contracts/persistence.md.
- [x] T002 Identify the native writer, provider fixture and recovery test entry points in quickstart.md.

## US1 | Interrupted save

- [x] T003 [US1] Add red interruption, sibling, copy and retry tests in crates/glitchpad-host/src/source/persistence.rs.
- [x] T004 [US1] Update desktop staging and commit handling in crates/glitchpad-host/src/source/persistence.rs and the host manifest.

## US2 | Pressure

- [x] T005 [US2] Exercise partial writer errors, file modes and save budgets in source/persistence.rs and pdf_save.rs.
- [x] T006 [P] [US2] Deny provider readback, verify failure and retry in AndroidDeliveryInstrumentedTest.kt and AndroidSourcePlugin.kt.

## US3 | Qualification

- [x] T007 [US3] Run host failure and recovery suites on three platforms in .github/workflows/ci.yml.
- [x] T008 [US3] Check local gates and document results in validation.md and CHANGELOG.md.

T003 precedes T004. T006 is independent of desktop work. T007 and T008 integrate both paths. Record hosted checks, package readback, review and unresolved release gates on the PR after pushing the candidate.
