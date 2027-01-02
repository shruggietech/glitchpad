# S068 tasks

## Foundation

- [x] T001 Confirm the two 2 MiB fixtures in domain/text-document.ts and record decisions in research.md.

## US1 - Integrity

- [x] T002 [P] [US1] Cover open, paste, prior edits, failure, serialization and undo in text-document.test.ts and TextEditorSurface.test.tsx. Preflight transactions and bound profiling.
- [x] T003 [US1] Distinguish decoding errors in desktop-delivery-gateway.ts and App.tsx.

## US2 - Views

- [x] T004 [P] [US2] Cover defaults and size bands in markdown-modes.test.tsx, update commands.ts and App.tsx.
- [x] T005 [US2] Route visible and keyboard toggles, actual preview recovery, focus and status in App.tsx, MarkdownSurface.tsx and DocumentSurface.tsx with integration tests.

## US3 - Navigation

- [x] T006 [P] [US3] Test and implement local toggles and diagram hits in EmbeddedMermaidSurface.tsx and MarkdownSurface.tsx. Replace old Android and check-app-layout.mjs assertions.
- [x] T007 [US3] Test and preserve deliberate source selections and one-time search transfer in MarkdownSurface.tsx.

## Qualification

- [x] T008 [P] Extend installed package coverage for all stories in scripts/windows. Verify the actual host, clipboard, saves and navigation.
- [x] T009 Run focused and workspace validation, record deviations and update CHANGELOG.md, changelog.d/S068.md and PR evidence.

T002, T004, T006 and native fixture preparation can run together. Integrate T003 after T002. Coordinate distinct edits to MarkdownSurface.tsx before T005 and T007. T009 follows all stories. Independent acceptance follows the three scenarios in spec.md.

## Phase 1: Convergence

- [ ] T010 Record installed Windows 11 x64 evidence for all seven issues, including actual OS, WebView2, clipboard, save, reopen and view navigation per FR01–FR07 and Success Criteria (partial).
