# S062 implementation plan

2026-12-28 • [Specification](spec.md) • Branch `062-pdf-signatures-and-form-filling`

## Summary

Extend the S061 contextual editor with visible signature creation, local reuse and writable form controls. Carry the same generated documents into #236 without claiming platform parity.

## Technical Context

Shared React and TypeScript, the existing isolated PDF.js worker and Rust Tauri host on Windows, macOS, Linux and Android. Preserve the S060 16/8 MiB editing envelope, revision checks and Android Save As behavior. Use only existing dependencies and generated fixtures.

## Constitution Check

Before and after design, P1 uses a dismissible task surface. P2 keeps artwork in app-local storage by explicit action. P3 uses one renderer and existing URI handling. P4 validates bounded inputs, permissions and reopened output. P5 records an unreleased delta. P6 requires real byte readback and explicit evidence limits. P7 limits changes to the existing writer and private state. P8 introduces no new dependencies or third-party artwork. No exception.

## Project Structure

### Documentation

[Research](research.md), [model](data-model.md), [contract](contracts/signing.md), [quickstart](quickstart.md) and [tasks](tasks.md).

### Source Code

Extend `apps/glitchpad/src/components/PdfMarkup.tsx`, the domain writer, `scripts/lib/pdf-writer.mjs` and the host's atomic app state under `crates/glitchpad-host`. Test actual serialized output in the existing writer and browser journeys.

## Range transport decision • 2026-12-28

The signature browser test exposed a reader failure on requests spanning multiple 256 KiB native reads. PDF.js closes its range reader on the first response. Preserve the host limit and assemble one reply per request. Bound aggregate in-flight range buffers by the platform surface budget, refuse short reads and retain cancellation. Reducing signature resolution alone would leave other documents affected.

## Complexity Tracking

One isolated worker and one bounded collection. Do not add another PDF engine or grant arbitrary storage access.
