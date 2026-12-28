# Tasks • S059

## Foundation

- [x] T001 Reconcile #227 and §20 in spec.md and checklists/requirements.md.
- [x] T002 Verify upstream build, notice coverage and editor paths in research.md.

## US1 • #228

- [x] T003 [US1] Establish FR01 identities, budgets and save rules in data-model.md and contracts/.
- [x] T004 [US1] Exercise decision and recovery fixtures in scripts/pdf-tools-contract.test.mjs.

## US2 • #234

- [x] T005 [P] [US2] Add FR02 mixed-page and limit tests in apps/glitchpad/src/domain/pdf-viewport.test.ts.
- [x] T006 [US2] Extend apps/glitchpad/src/domain/pdf-viewport.ts and components/PdfSurface.tsx with session geometry and selection.
- [x] T007 [US2] Exercise and implement FR03 presentation in apps/glitchpad/src/components/PdfPresentation.tsx and scripts/pdf-reading-journey.js.

## US3 • #235

- [x] T008 [P] [US3] Test and enforce FR05 limits in scripts/lib/pdf-worker-compatibility.mjs and apps/glitchpad/src/domain/pdf-attachments.ts.
- [x] T009 [P] [US3] Test and implement FR05 native export in crates/glitchpad-host/ and apps/glitchpad/src/domain/pdf-export.ts.
- [x] T010 [US3] Integrate FR04–06 into apps/glitchpad/src/components/PdfNavigationTools.tsx and domain/pdf-controller.ts with stale-work tests.

## Integration

- [x] T011 Run quickstart.md gates, record evidence and gaps separately in validation.md and update changelog.d/S059.md.

T001–003 precede implementation. T005, T008 and T009 can proceed independently. T010 joins the export and worker contracts. T011 follows all three stories.
