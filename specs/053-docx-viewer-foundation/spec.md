# S053 DOCX viewer foundation

**Branch** `053-docx-viewer-foundation` · **Created** 2026-12-25 · **Status** Unreleased

**Input** The owner approved a single implementation session for #83, #84, #85, #86 and #87 under epic #12. The feature remains planned pending #88 and #89.

## User scenarios

1. **US1 (P1, #83 and #84)** A reader opens a local Word document in a candidate build. Only supported package contents reach conversion. Reject damaged, encrypted, ambiguous, executable and oversized sources with a bounded explanation. Closing the tab or losing access releases the work. A ZIP with another purpose stays binary.
2. **US2 (P1, #85)** A reader scans headings, follows a bookmark and finds repeated text. Preserve paragraphs, lists, emphasis, inline code and breaks. Reading and navigation work offline with keyboard, touch and accessible names. A link leaves the document only after a deliberate action through the existing gateway.
3. **US3 (P1, #86)** A reader uses embedded pictures, tables and linked notes. Preserve text around omissions. Keep tables usable on a narrow display. Reject dangerous references and avoid loading external assets.
4. **US4 (P1, #87)** A reader checks the existing inspector for package, structure and property facts, provenance and missing features. A changed source invalidates previous facts. Custom properties are inert and subject to redaction.

## Requirements and success criteria

- FR-01 / SC-01. Version the shared semantic model and package budgets. Original licensed fixtures must give deterministic results across valid and rejected inputs.
- FR-02 / SC-02. Enforce §21 before and during expansion. Restrict reads to the current source and revision. Bound XML, part traversal, resources and output. Cancellation, suspension and disposal must prevent late publication.
- FR-03 / SC-03. Use Mammoth behind a sanitized, inert semantic representation with heading and search navigation. Verify order, focus, bookmarks, links, keyboard and accessible semantics.
- FR-04 / SC-04. Verify image bounds, alternative text, table headers, captions, notes and omission reporting. Never execute macros, formulas, scripts or objects.
- FR-05 / SC-05. Verify typed metadata, privacy, revision binding, deterministic categories and bounded counts. Keep the inspector independent of package size.
- FR-06 / SC-06. Preserve other formats and keep stable associations, claims, release version and platform registrations unchanged. Record evidence for each issue separately.

## Edge cases and assumptions

No promise of pagination, editing, exact fonts or drawing placement. A malformed essential part refuses the document. Optional unsupported content gets a report. Platform package gates, publication and ODT remain separate.

## Clarifications

### Session 2026-12-25

- Q: How should valid hyperlinks coexist with the external-reference prohibition? A: Only human-activated, validated links may navigate. Never dereference a target while reading. Refuse external resources.
- Q: Which delivery boundary applies? A: Exercise the candidate through the app and keep stable claims gated by #89. Use isolated hosted runners for UI work.
