# S061 tasks

## Foundation

- [x] T001 Add failing portable annotation, invalid input and page sequence cases in scripts/pdf-writer.test.mjs.
- [x] T002 Define typed commands and history binding in apps/glitchpad/src/domain/pdf-operations.ts and pdf-writer.ts.

## US1 • #231

- [x] T003 [US1] Add bounded inspection and interoperable markup appearances to scripts/lib/pdf-writer.mjs and the worker adapter.
- [x] T004 [US1] Exercise geometry, notes and cancellation in apps/glitchpad/src/components/PdfMarkup.test.tsx.
- [x] T005 [US1] Implement accessible controls, gestures and navigation in apps/glitchpad/src/components/PdfMarkup.tsx and PdfSurface.tsx.

## US2 • #233

- [x] T006 [P] [US2] Cover and implement temporary raster selection in crates/glitchpad-host/src/pdf_save.rs, the Android plugin and apps/glitchpad/src/domain/pdf-image.ts.
- [x] T007 [P] [US2] Exercise and implement image appearances and structure associations in scripts/pdf-writer.test.mjs and scripts/lib/pdf-writer.mjs.
- [x] T008 [US2] Integrate image placement and description states into PdfMarkup.tsx.

## Verification

- [x] T009 Exercise real edits, failure paths, independent inspection and CI parity. Record results in validation.md and update CHANGELOG.md.

T001–T005 precede image integration. T006 and T007 can proceed independently before T008. Verify US1 by reopening and editing each kind. Verify US2 by inspecting described, decorative and unset outputs after page changes.
