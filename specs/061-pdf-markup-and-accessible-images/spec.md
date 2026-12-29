# S061 • PDF markup and accessible images

**Branch** `061-pdf-markup-and-accessible-images` • **Created** 2026-12-28 • **Scope** [#231](https://github.com/shruggietech/glitchpad/issues/231) and [#233](https://github.com/shruggietech/glitchpad/issues/233) under [#227](https://github.com/shruggietech/glitchpad/issues/227). Unreleased amendment to §§16–20, 23–26 and 31.

## User scenarios and testing

### US1 • Mark up and discuss a page (P1)

A reviewer needs to add text, highlight a phrase, draw attention to an area and leave an anchored reminder. Given rotated, cropped pages, when the reviewer changes layout, navigates from the notes list, moves or deletes a mark and undoes it, the correct object and page remain targeted. Save and reopen independently to inspect the appearance and underlying searchable text. Reopen in Glitchpad and edit again.

### US2 • Insert a described image (P2)

A writer places a local image, changes its dimensions, edits its description after reopening and exports the page. Inspect the saved image and association independently. Change between described, decorative and unset and verify that deletion, undo and reordering leave no stale description.

### Edge cases

Cancel a partial stroke, empty note or picker. Exercise Unicode and RTL, denied permissions, changed sources, excessive points, dimensions or bytes, invalid images, unsupported markup, stale page selections, interrupted saves and multiple tabs. No failure may overwrite unrelated work or claim a successful save.

## Functional requirements

- FR01 (#231) Add and edit positioned text, selection and freehand highlights, drawings and notes on text, highlights or page positions. Offer color, size, stroke and opacity where applicable. Keep the document dominant.
- FR02 (#231) Provide visible page markers, a dismissible accessible list with jump, edit and delete, keyboard placement alternatives, touch and pen interaction. Respect zoom, crop, rotation and layout.
- FR03 (#231, #233) Preserve unrelated text, author metadata, appearances and supported relationships. Serialize each accepted change into the document with undo, redo, recovery, save, reopen and page operations. Classify unsupported cases before loss. Preserve existing execution and source authority boundaries.
- FR04 (#233) Import bounded local raster data offline, place, resize, move and remove it with pointer or keyboard. Inspect and revise Unicode descriptions. Express meaningful, decorative and unset choices distinctly in the PDF and accessible controls.
- FR05 (#231, #233) Bind changes to their originating revision, respect resource and permission limits and preserve dirty work on denial, cancellation, conflict or failed persistence.

## Key entities

A page owns marks with geometry, content and appearance. An inserted image also has pixels and accessibility intent. A document revision owns the serialized result.

## Success criteria

- SC1 (#231) Every authored kind can be changed after reopening. Independent inspection finds the expected geometry and readable appearance. Notes remain reachable after page movement.
- SC2 (#233) All three description choices survive reopening, merge and export. One undo restores deleted content and its accessible association together.
- SC3 (both) Rejected operations commit zero revisions. Keyboard and touch paths, assistive technology, save failures and interruption checks have explicit evidence or a recorded manual gap for each platform.

## Clarifications

### Session 2026-12-28

- Q: What is editable? A: Reopen and edit Glitchpad marks. Preserve foreign annotations as read-only and indicate that distinction. Place reminders in the PDF with no scheduling service.
- Q: How should images enter a PDF? A: Use an explicit temporary native selection and the existing full raster decoder. Preserve alpha. Do not embed source metadata. Never generate descriptions remotely.
- Q: What happens on an unsupported change? A: Keep the previous revision and report refusal, with no destructive fallback.

## Assumptions

Use S060's supported editing envelope and [the advanced tools contract](../059-pdf-tools-contracts-and-reader/contracts/pdf-tools.md). Signatures, cross-platform qualification and public activation remain #232, #236 and #237 respectively.
