# S056 tasks

## Foundation

- [x] T001 [US1] Record #90 boundaries, limits and failure cases in `contracts/odt.md` and `data-model.md`.
- [x] T002 [US1] Add original packages and refusal, cancellation and semantic assertions under `crates/glitchpad-core/tests`.
- [x] T003 [US1] Implement #91 in `crates/glitchpad-core/src/odt` and update dependency locks and notices.

## Reading and inspection

- [x] T004 [US2] Test routing and revocation in `apps/glitchpad/src/domain/odt.test.ts`. Connect revision-bound reads in `crates/glitchpad-host/src/images.rs` and both host handlers.
- [x] T005 [US2] Map #92 styles, headings, bookmarks, lists, search and confirmed links into `apps/glitchpad/src/components/DocxSurface.tsx` and the shared article.
- [x] T006 [US3] Implement #93 in `crates/glitchpad-core/src/odt` and reuse bounded decoding and disposal in `apps/glitchpad/src/domain/docx-source.ts`.
- [x] T007 [US4] Test and expose #94 bounded fact slots, omissions, provenance and copy policy in `apps/glitchpad/src/domain/metadata.ts` and the office contribution.

## Verification

- [x] T008 Exercise reader integration, DOCX regression, dependency checks, formatting and CI. Record results in `verification.md` and the unreleased delta in `CHANGELOG.md`.

T001 precedes T002 and T003. T004 through T007 share a contract and follow in order. Independent parser and frontend tests can run together before T008.
