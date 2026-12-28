# S059 evidence

## Pre-implementation analysis, 2026-12-28

FR01 maps to T001–004, FR02 to T005–006, FR03 to T007, FR04 to T010, FR05 to T008–010 and FR06 to T005–011. Six requirements, eleven tasks, eight named owner outcomes. No uncovered requirement or orphan task. P1–8 pass design review. No unresolved blockers. Checked identity versus file names, future edit versus released read authority and recovery versus transient navigation. Resolved the ambiguous return page by isolating presentation. The checklist prerequisite needed the plan template staged first. No changes to released behavior claims.

## Focused checks, 2026-12-28

- #228. Five contract probes include merging two sources, reordering four pages, updating an AcroForm field and reopening with the pinned engine. This does not establish independent-reader compatibility. Node reported font and OffscreenCanvas limitations.
- #234. The first three geometry cases failed before implementation. All six passed afterward. Chromium 69 exposed horizontal strips expanding the shell to millions of pixels. Containing the layout fixed the full production journey on both Chromium 69 and 156. The extended journey switches cover and axis, presents, navigates and returns to the original page.
- #235. The combined worker, conformance and contract suite passed 20 tests. Chromium sent the exact 62-byte inert JavaScript fixture to a simulated Android Save As destination, released it and observed no execution. The worker accepts the document EmbeddedFiles tree and catalog AF entries, with a 64 KiB stream header ceiling and raw or single Flate streams without decoding parameters. Encrypted or unsupported streams are unavailable. Page-only file annotations are outside that directory. Desktop export requires a fresh path. Android requires a fresh provider document with verifiable size and readback.
- Manual checks in quickstart.md remain separate. No physical device, manual screen-reader, real picker interaction or authoring interoperability result is implied by the tests.

## Integrated validation, 2026-12-28

Both browser generations completed presentation with keyboard and touch. A direct jump to page 4 initially used the display number as a zero-based index. The corrected test reaches page 4, exits via Escape or touch and checks focus and page restoration. Current Chromium also exercises automated accessibility checks.

The Linux validation environment passed 273 workspace Rust tests (the packaged reference-host measurement remains ignored), the session-bus plugin regression, 727 frontend tests across 87 files, 21 site unit tests and 73 browser tests. BrandBuilder reported zero verification problems and zero glyph failures with four inherited warnings. The advisory update required matching libc 0.2.192 in the fuzz lock. The shared-lock check now passes.

## Platform follow-up, 2026-12-28

The aggregate local check stopped at Android contrast because the validation image lacked coloraide. After installing the pinned 8.12.1 into an isolated Linux virtual environment, the remaining checks passed from Android authoring through public-surface validation, including ten authoring profiles, 96 layout cases and all four package contracts. Both fuzz seed tests passed.

The first [API 24](https://github.com/shruggietech/glitchpad/actions/runs/52233960005/job/161527917744) and [API 36](https://github.com/shruggietech/glitchpad/actions/runs/52233960005/job/161527917589) ordinary emulator runs finished the shared journey but the subsequent native touch sequence still requested the old Outline button. Match Document details in that PDF sequence and keep the native tap, full visibility, destination, keyboard and byte checks intact.
