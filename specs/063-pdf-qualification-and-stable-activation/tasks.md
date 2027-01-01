# S063 tasks

## Foundation

- [x] T001 Test exact reconnect success and failure in scripts/android-offline-mode.test.mjs.
- [x] T002 Require actual restoration after restart in scripts/android-offline-mode.sh.

## US1 • Offline editing

- [x] T003 [P] [US1] Reject incomplete records in scripts/pdf-conformance.test.mjs and verify combined outputs in scripts/pdf-writer.test.mjs.
- [x] T004 [US1] Extend scripts/pdf-reading-journey.js and scripts/run-pdf-native-journey.mjs with installed editing, provider proof and digest validation.
- [x] T005 [US1] Extend scripts/check-pdf-runtime.mjs and .github/workflows/ci.yml for independent checks.

## US2 • Integrity

- [x] T006 [US2] Validate refusal and recovery against scripts/pdf-tools-contract.test.mjs and the installed native cases. Record every child and gap in validation.md.

## US3 • Candidate

- [x] T007 [US3] Update scripts/validate-documentation-pass.mjs and packaging/release/package-contract.json, synchronize manifests and package workflows.
- [x] T008 [US3] Reconcile docs/glitchpad-technical-specification.md, docs/releases, README.md, site, About panel and CHANGELOG.md.
- [ ] T009 [US3] Verify local and hosted checks, stage all packages and verify scripts/accepted-release-inputs.mjs on the reviewed source. Stop at owner merge.

## Dependencies

T001 precedes T002. T003 can run alongside T001. T004 and T005 use T003. T006 needs the installed paths. Complete T007 and T008 before final T009. Keep external receipts outside their own source commit.
