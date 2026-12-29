# S061 implementation plan • 2026-12-28

Implement [the specification](spec.md) as one shared React authoring flow and the existing bounded PDF.js writer in a disposable worker. Add the image filter to the native Rust and Android temporary picker. No new dependency, document authority or release activation.

## Constitution check

P1 compact contextual tools. P2 local reads and writes only. P3 one revision contract, native source adapters. P4 validate geometry and pixels, exclude unsupported graphs, fail closed before publishing a revision. P5 record this delta for #237. P6 require [independent inspection](quickstart.md) and label missing manual evidence. P7 reuse the reader and page writer. P8 generated fixtures and existing licensed dependencies only. No exception before or after design.

## Sequence

Implement writer tests, shared command and review controls first, then image import and tagged placement. Exercise both stories against the same rotated pages and mixed edits. Keep limits from [S060](../060-pdf-editing-and-page-organization/plan.md) and avoid persisting raw inputs outside the portable document. Release and parity stay separate.
