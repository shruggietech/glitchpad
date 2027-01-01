# S062 PDF signatures and form filling

2026-12-28 • Unreleased • [#232](https://github.com/shruggietech/glitchpad/issues/232) and partial [#236](https://github.com/shruggietech/glitchpad/issues/236)

## Clarifications

### Session 2026-12-28

- Which fields qualify? Ordinary writable AcroForm text, check, radio and choice groups per S059. No calculations, XFA, submission or signing credentials.
- Does placing imply retention? No. Saving to the private collection is a separate action. Editing that collection never rewrites documents.

## User Scenarios & Testing

### US1 • Place a visible signature (P1)

Given a supported PDF, type, draw or import a signature. Preview, retry, name and describe it. Place and move it on a rotated page using touch, stylus or keyboard. Undo, redo, save and reopen. The appearance and description stay with the page.

### US2 • Reuse a signature (P1)

Choose whether to save a signature privately. Restart and select one of two entries. Rename, replace and delete it. Old documents keep their placed copies. A one-off entry never appears in the collection.

### US3 • Fill and sign (P1)

Change writable text, checkbox, radio and choice fields. Save with a signature, notes and a described image. Verify values and appearances in two readers after reordering pages.

### Edge Cases

Refuse invalid lengths, unavailable options, unsupported forms, ambiguous permissions and lossy saves. A cancelled picker, stale draft, failed write or missing library must never report success. Keep existing signatures intact.

## Requirements

### Functional Requirements

- FR01 (#232, US1) Support all three sources, preview and retry, Unicode labels, alt text, resizing, repositioning, removal and reversible edits. Include non-drag placement, zoom and crop handling.
- FR02 (#232, US2) Store multiple signatures locally only on request. Support list, reuse, update, rename and delete across restarts. Do not sync, upload or log private assets.
- FR03 (#232, US3) Show labelled fields, validate group and option semantics and retain unedited fields, content and appearances. Explain restrictions for read-only, encrypted, digitally signed and unsupported documents. A visible signature conveys no certificate authentication.
- FR04 (#232 and #236) Verify combined output and recovery with real documents. Preserve dirty work on failure. Record separate native and automated evidence.

### Key Entities

A local signature is reusable artwork with a label and description. A placed copy belongs to a document revision. A field belongs to a form and can have several page controls.

## Success Criteria

### Measurable Outcomes

- SC1 All three signature types survive reopening in two readers with the intended appearance.
- SC2 Two saved entries persist through restart. Deleting both changes zero placed copies. Unsaved signatures leave zero library entries.
- SC3 All four field families retain the expected visible and stored values alongside markup, page changes and the signature. Unsupported changes never overwrite input.
- SC4 Record input, accessibility, failure and independent-reader results separately. Keep missing platform evidence open under #236.

## Assumptions

Use the [existing editing contract](../059-pdf-tools-contracts-and-reader/contracts/pdf-tools.md). Full platform qualification and release activation remain separate.
