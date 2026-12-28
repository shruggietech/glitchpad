# S060 implementation plan

**Branch** `060-pdf-editing-and-page-organization` • 2026-12-28 • [Spec](spec.md) • [Research](research.md)

## Technical context

TypeScript and React in apps/glitchpad, pinned PDF.js in its own worker, Rust core/host, Kotlin SAF on Android. No new runtime PDF dependency. Use the existing BrandBuilder AppFrame and task surface. Generated documents, Vitest, browser probes, native conformance tests, qpdf and hosted CI cover the boundary. See [model](data-model.md), [contract](contracts/operations.md) and [quickstart](quickstart.md).

## Constitution check before and after design

P1–P4 keep the document dominant, offline, bounded and permission-aware on all hosts. P5–P6 record an unreleased extension to S059, maintain the change record and separate measured results from pending qualification. P7–P8 reuse the private store, native gates and licensed pinned engine. No new privilege, release, signing or public capability claim. Reviewed against §§10–12, 16–17, 20, 23, 25–26 and 31. No exceptions requested.

## Implementation sequence

Test preservation and failure cases. Build the isolated serializer, native transport and private record path. Connect immutable history and leases to tab commands. Add the page drawer. Integrate browser and independent readback, verify changed and shared surfaces, then submit the combined PR.
