# S061 verification

## Analysis before implementation • 2026-12-28

FR01 and FR02 map to T001–T005 and SC1. FR03 and FR05 map to T001–T009 and SC3. FR04 maps to T006–T008 and SC2. T009 owns the combined evidence. The two independent stories, acceptance criteria and boundaries agree. P1–P8 pass design review. No uncovered requirement or blocking conflict. Both checklists complete. The checklist helper required the empty plan template before it could resolve the checklist template.

The highest risks are lost structure links after page extraction, stale drafts after revision changes and unbounded image expansion. Require regression cases before claiming support.

## Local evidence • 2026-12-28

### Markup and notes (#231)

- [Writer cases](../../scripts/pdf-writer.test.mjs) exercise both highlight types, free text, ink, a note, editable Unicode, reopening, rearranging, changing and deleting marks, and preservation of original searchable text and foreign marks. A 16,384-character RTL note survives. Oversized text and strokes, invalid geometry, missing targets, empty notes and duplicate identifiers fail. [Geometry tests](../../apps/glitchpad/src/components/PdfMarkup.test.tsx) check the four quarter turns, crop offsets, resize and boundary padding.
- [Production browser checks](../../scripts/check-pdf-runtime.mjs) exercised the actual reader and writer with simulated native IPC at 480 × 800 in Chromium 156.0.8078.47 and 69.0.3497.0. Selected text, anchored a comment, placed text by keyboard, rejected an empty note, created a note and drew a stroke. The initial gesture raced the reader resize. The test waits for layout before measuring pointer coordinates.
- Poppler rendered a document produced by the browser journey. The selection highlight, added text, note marker, ink and image were visible and the original text extracted. Text uses a local raster appearance and Unicode FreeText contents. The original text remains searchable. A reader's ability to edit a newly created annotation may vary.

### Accessible images (#233)

- The same [browser journey](../../scripts/check-pdf-runtime.mjs) imported an RGBA fixture, assigned a description, undid and redid insertion, saved a copy and reopened it as a fresh source. Touch selection returned the saved description. Delete and undo restored the mark. [Picker cases](../../apps/glitchpad/src/domain/pdf-save.test.ts) cover malformed and revoked temporary sources on both host paths.
- The writer suite independently checks RGB values, soft mask bytes, placement, annotation appearance and structure associations using qpdf after merge, export and repeated description changes. Decorative output has an Artifact marked-content sequence. Unset output omits it and the description. Deletion leaves no old figure text. The test for a new structure tree covers two pages, reordering and deletion of one figure. Poppler initially warned about a top-level Figure. Newly tagged documents now have a Document parent. Both final browser files passed qpdf and Poppler reported the Document, Figure and object reference.
- SHA-256 of the local generated examples in `artifacts/pdf-runtime` was `c4a57e9bb3718e33efc23fdb409dd326c05a998bdf7343c98aff58ee7481d770` for current and `e9f7cb44d7ceaddbcd406d7c47b91eb5542b9245d6d9210fa1f66a01a78d3bdd` for Chrome 69. The CI journey creates fresh files with new identifiers.

### Boundaries

Editing uses S060's PDF 1.x subset and bounded document snapshots. Foreign annotations remain read-only. Selection highlights use one page. Notes are stored in the document. Image import uses full raster previews of PNG, JPEG, WebP, BMP or TIFF. Decoded pixels and serialized output must each fit the editing envelope (16 MiB desktop, 8 MiB Android). Encrypted or digitally signed files, incompatible form resources and changes that fail the relationship checks are refused. No release, signature authoring or alteration to the public capability matrix.

The [manual guide](quickstart.md) remains applicable to installed systems. Physical provider pickers, real pen hardware, manual screen-reader checks and complete platform parity were not exercised locally. Retain them for [#236](https://github.com/shruggietech/glitchpad/issues/236). The documentation pass belongs to [#237](https://github.com/shruggietech/glitchpad/issues/237).

### Shared gates

The Linux validation container used the frozen install, Node 24.22.2 and Rust 1.96.0. The Rust suite passed 278 tests with one packaged reference-host measurement ignored. All 766 frontend tests and 28 PDF worker and contract tests passed. The advisory gate passed with one low-severity npm finding. The first site run lacked the pinned browser executable. After installation all 73 site browser checks passed. The pinned BrandBuilder verifier passed 31 checks on the shipped kit with its tooling staged separately. The glyph validator reported four existing imported-geometry warnings and zero failures.

## Review round one • 2026-12-28

[Stroke clipping](https://github.com/shruggietech/glitchpad/pull/308#discussion_r5081043523) occurred because the old annotation rectangle still clipped a thicker pen. Recompute from the centerline and final half-width on thickness change and application. Clamp at the crop boundary. Added tests for ink and freehand highlights including increases, decreases and cropped edges. All 12 targeted tests, frontend lint, type checking, production build and both browser journeys passed. For a stroke increased from 3 to 24, qpdf confirmed the same 24-unit annotation height, 24-unit appearance height and 12-unit centerline offset in both outputs.
