# S056 ODT viewer foundation

**Branch** `056-odt-viewer-foundation` | **Created** 2026-12-26 | **Status** Unreleased | **Epic** #13

## User scenarios and tests

1. **US1 (P1, #90, #91)** Open a local OpenDocument Text package offline. Recognize the supported subset from content. Reject ambiguous, malformed, encrypted, executable and oversized packages with a reason. Cancel reading on tab close, revision change or loss of authority, including Android document URIs.
2. **US2 (P1, #92)** Follow a heading, bookmark and validated link. Find repeated text in headings, styled paragraphs, lists and sections. Preserve readable neighbors when optional styles fail. Use keyboard, touch and accessible names.
3. **US3 (P1, #93)** Read captioned tables with header cells and spans, embedded images with alternatives, and linked footnotes and endnotes. Preserve text and disclose omissions when a resource exceeds its budget.
4. **US4 (P1, #94)** Inspect document and package facts, distinguish author-supplied values from observations, copy permitted facts and see limitations. Refresh or invalidate all contributions on an external change.

## Requirements and success criteria

- FR-01 / SC-01. Version the OpenDocument 1.4 subset and semantic contract. Describe namespaces, required and optional parts, rejection, display, omission and disposal. The parser has no path, network, shell or native command authority.
- FR-02 / SC-02. Verify manifest, names, compression and XML under technical specification §21 limits. Each licensed valid and hostile fixture yields deterministic content or a typed failure. No traversal, entity expansion, implicit fetch, execution or stale publication. Retain minimized regression cases.
- FR-03 / SC-03. Expose readable structure and basic named and automatic styles. A reader can navigate by heading, reach a bookmark, find every repeated term and explicitly confirm a permitted external link. Test focus, labels and touch activation.
- FR-04 / SC-04. Bound repeated cells, spans, nesting, notes and decoded images. Verify table semantics, reference jumps, alternative text and readable text after omissions. Report blocked and unsupported constructs by bounded category.
- FR-05 / SC-05. Show version, type, generator, statistics, authorship, dates, package and structure counts, parser version and omissions when available. Verify inert metadata, provenance, redaction, copy controls and bounded rendering independent of archive size.
- FR-06 / SC-06. Preserve DOCX behavior and other readers. Keep public support declarations, associations, Android intents, product and specification versions unchanged. Retain issue-level evidence and explicit limitations.

## Assumptions and edge cases

Read-only semantic fidelity. ODT editing, page layout parity, external resource loading, formula evaluation and macros are excluded. Unknown namespace content cannot grant behavior. A defective required part fails closed. Omitted optional content remains visible in the report. Full qualification and activation belong to #95 and #96.

## Clarifications

### Session 2026-12-26

- External targets in #90 and #91 are resource dependencies. Only a user-activated hyperlink may pass the existing validated navigation and confirmation flow in #92. Never resolve it during ingestion.
- Formula cells and fields may retain inert displayed text with a disclosure. Never evaluate expressions. Active packages and unsafe references fail with a bounded reason.
- Exercise the candidate in the app. Keep the official DOCX release boundary until #96. Automated accessibility evidence and manual checks are recorded separately.
