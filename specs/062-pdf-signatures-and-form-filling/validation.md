# S062 validation

## Analysis before implementation • 2026-12-28

All four requirements and four success criteria have test owners. FR01 and SC1 map to T002–004 and T008, FR02 and SC2 to T005–006 and T008, FR03 and SC3 to T002 and T007–008, FR04 and SC4 to T008–009. P1–P8 pass design review. No conflicting requirements or uncovered stories. Keep stale collection writes, shared field states, existing signature invalidation and independent rendering as explicit regression targets. Both checklists complete. No blocking finding.

## Local verification • 2026-12-28

### #232 visible signatures, library and forms

- [Production browser journey](../../scripts/check-pdf-runtime.mjs) in Chromium 156.0.8078.47 and 69.0.3497.0 used simulated host IPC with real renderer and worker code. Filled four field families, typed, drew and imported artwork, saved two entries, renamed and reused one, undid the placement, deleted the entry, saved a new PDF and reopened all three placed copies and values. Keyboard submission, pointer drawing and numeric placement passed. Earlier legacy runs overlapped a second application build and timed out. Rerunning on the stable build passed.
- [Native storage](../../crates/glitchpad-host/src/app_state.rs) opened another instance of the private store, retained two entries and Unicode, rejected stale revisions, invalid dimensions and corrupt bytes, and verified deletion. The library supports 32 entries with 8 MiB total encoded pixels. Artwork fits within 1024 × 512 pixels. There is no separate password. The Android rules exclude the directory from backup and transfer.
- Poppler 22.12.0 rendered the typed name, stroke, imported test pixels, text value, checked box, selected radio and choice display label. qpdf 11.3.0 checked both files and read back all three stamp rectangles and descriptions plus the expected values, including the export value different from the displayed choice. Local example SHA-256 values are `57c539b5ebadd89f17537bdc905727a0c37e0d27ee50e9526e2e0e413ca06db4` (current) and `2dabdf67072cf9c7a5095bed1994361f50436e8953b17c527243e385e5747dc0` (minimum). Fresh runs use new identifiers.

### #236 combined evidence

- [Writer regression](../../scripts/pdf-writer.test.mjs) combines grouped field edits, Unicode, a described signature, note and described image, reordered pages, resizing and deletion. Invalid choices, read-only edits and excess text fail. qpdf checks radio siblings, widget appearances and choice index. The separate page and markup cases retain searchable text and structure.
- Initial typed artwork triggered a real reader failure. [Controller regression](../../apps/glitchpad/src/domain/pdf-controller.test.ts) reproduced two replies to one request. The fix retains 256 KiB provider calls and delivers one buffer. Both browser runs exercised the larger result.
- Visible signatures convey no authentication. Use ordinary writable text, checks, radio and single-selection fields with supported appearances in the S060 PDF 1.x editing envelope. Dynamic or calculated forms, password fields, encrypted files and existing digital signatures are outside that envelope. Physical pen, native picker and provider use, manual assistive technology, packaged restart and complete four-platform qualification remain open in #236. The [manual guide](quickstart.md) describes outstanding checks. No public activation.

### Shared verification

The pinned Linux toolchain completed the frozen install and `cargo xtask check`. Passed 279 Rust tests (one reference-host measurement ignored), 769 frontend tests, 73 site browser tests and 29 PDF checks in the separate CI PDF suite. The advisory threshold passed with one low-severity npm finding. BrandBuilder 2.0.3 passed 31 checks on the shipped tree and the glyph check reported four existing imported geometry warnings and zero failures. Running the verifier inside the temporary validation tree rewrote its generated report. Restored the original report and repeated the full check.

### PR 309 review follow-up

- [Paragraph wrapping](https://github.com/shruggietech/glitchpad/pull/309#discussion_r5081728148) now measures wrapped lines at each candidate font size. [Layout tests](../../apps/glitchpad/src/domain/pdf-field-lines.test.ts) exercise paragraphs, explicit line breaks and long words.
- [Repeated widgets](https://github.com/shruggietech/glitchpad/pull/309#discussion_r5081728155) now use one bounded image per distinct raster size. The writer test checks three widgets with two aspect ratios through qpdf and rejects missing or misordered images.
- The frontend check passed 771 tests and the PDF suite passed 30. Both production browser journeys passed again. qpdf read back the four field families and three stamp descriptions in both files. Poppler rendered both. Type checking, lint and the ten writer tests also passed after refining the message for oversized fields.
