# S056 implementation plan

## Summary and context

2026-12-26. Target `056-odt-viewer-foundation`. Deliver #90 through #94 under #13 as one review. Use the workspace Rust toolchain, Tauri, TypeScript and the existing React reader on Windows, macOS, Linux and Android. No new permissions or persistent storage. Keep candidate-only dialog access separate from OS registration.

## Constitution check

P1 reuse the compact document surface. P2 offline with inert links. P3 common Rust parser behind existing revision-aware desktop and URI streams. P4 preflight package size, check actual output and sanitize after transformation. P5 leave v0.4.0 and the technical specification unchanged. P6 map each requirement to tests and identify any manual gaps. P7 keep parsing and display separate without a new plugin layer. P8 require compatible licenses, original fixtures, notices and lock checks. Design review found no exception.

## Project structure and decisions

1. Keep package parsing in `crates/glitchpad-core/src/odt`, receiving bytes, platform limits and a cancellation flag. Use a controlled ZIP decoder and namespace-aware XML events. Measure decoded bytes and semantic fanout separately.
2. Reuse source grants, blocking pool and cancellation permits in `crates/glitchpad-host/src/images.rs`. A native command takes identifiers and a revision. Recheck at completion. Never accept a renderer path.
3. Map the bounded tree to the sanitized office representation. Separate DOCX conversion and ODT acquisition from common presentation, image disposal and metadata in `apps/glitchpad/src`. Keep format-specific labels and parser facts.
4. Test local parsing with original packages, exercise the frontend with the resulting semantic output, and run the existing cross-platform checks. Full qualification, OS registration, v0.5.0 documentation reconciliation and publication are separate. No version changes.
