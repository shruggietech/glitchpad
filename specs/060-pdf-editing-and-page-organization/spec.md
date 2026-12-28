# S060 Durable PDF editing and page organization

**Branch** `060-pdf-editing-and-page-organization` • **Created** 2026-12-28 • **Status** Implemented for review • [#229](https://github.com/shruggietech/glitchpad/issues/229) and [#230](https://github.com/shruggietech/glitchpad/issues/230), under #227.

## User Scenarios & Testing

### User Story 1 - Keep edits across save and interruptions (Priority: P1)

I can change a document locally, undo or redo a change and keep a verified copy even if the original is read-only.

**Independent test** Save a generated edited document and reopen it in Glitchpad and a second reader. Interrupt another dirty session and restore against the matching source.

1. Given a writable file, when I save, then only the confirmed version becomes clean. Undo after save is dirty and redo returns to clean.
2. Given interrupted, stale, denied or failed work, when I retry, then my outstanding edits remain available and I see the actual outcome. Closing offers a deliberate save or discard.
3. Given expired or damaged private recovery, when I reopen, then the original is intact and the problem is explained without exposing private details.

### User Story 2 - Assemble or extract pages (Priority: P1)

I can select pages, move or remove them, insert other documents at a chosen position and export a selection using keyboard, pointer or touch.

**Independent test** Combine two labeled documents, move a group, undo removal, save and independently verify the exact order of both the result and a separate selection export.

1. Given selected pages, when I move by drag or buttons, then their relative order and identities survive and removal is reversible.
2. Given multiple imports, when I choose a position, then pages appear there in deterministic order. Cancellation leaves the source untouched.
3. Given an export, when I choose a destination, then the output contains just the requested pages and the active document retains its binding, history and dirty state.

### Edge cases

Reject empty results, invalid references, excessive expansion, unsupported encryption or signatures and lossy conversions before writing. Handle mixed rotations and dimensions, duplicate names, provider revocation, external revisions, quota pressure, low disk, suspension and stale completions.

## Requirements

### Functional requirements

- FR01 (#229) Bind versioned edits and immutable history to stable page identities, a source revision and a tab. Track committed identity separately. Preserve searchable content, editable objects, metadata and accessibility.
- FR02 (#229) Verify staged bytes before atomic desktop replacement or explicit Save As. Respect Android grants and report failed or incomplete writes. Preserve unsaved work on any failure.
- FR03 (#229) Provide bounded, expiring private recovery, validated against the source. Remove matching records on commit or discard. Keep secrets, reusable signature assets, provider identifiers and document contents out of diagnostics.
- FR04 (#230) Offer a compact, accessible page drawer with ranges, multiple selection, drag and non-drag move, removal, undo and redo.
- FR05 (#230) Insert one or more selected PDFs and export selected pages independently. Keep unaffected page relationships or refuse explicitly before loss.
- FR06 (both) Enforce [S059 limits and permissions](../059-pdf-tools-contracts-and-reader/contracts/pdf-tools.md) across desktop and Android. Keep reading and printing available independently.

### Key entities

A document revision owns an ordered set of pages and related objects. A session tracks past, present and future revisions, a committed identity, recovery and pending work. A destination receipt identifies the committed bytes.

## Success criteria

- SC1 (#229) Both readers recover text, drawing, highlight, note, image, visible signature, form and page fixture changes. Failed or cancelled saves produce zero false clean transitions.
- SC2 (#229) Restart restores eligible edits. Corrupt, expired, over-quota and mismatched records cannot overwrite the source.
- SC3 (#230) Both readers report the exact requested page order, contents and preserved references for supported operations. Unsupported relationships prevent writing.
- SC4 (both) Every operation has a keyboard and touch path. Document native and shared checks separately and state platform gaps.

## Assumptions and clarifications

S059 establishes the baseline. Use explicit new destinations where a provider cannot guarantee replacement. Fixture objects exercise persistence here. Authoring controls for annotations, signatures and accessible images belong to #231–233. Combined platform qualification belongs to #236 and release reconciliation to #237. No release or merge is included.
