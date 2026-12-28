# S059 implementation plan

2026-12-28 · [Feature](spec.md) · [Research](research.md) · [State](data-model.md) · [Acceptance](quickstart.md)

## Summary and technical context

Use the existing React/TypeScript shell, dedicated PDF.js 6.5.438 worker and Tauri desktop and Android gateways. No user data leaves the device. Use pnpm, Vitest, the packaged PDF journey, host tests and CI from the locked workspace. The four targets share view state, byte ceilings and accessibility expectations. The pinned BrandBuilder React adapter supplies controls and semantic CSS roles.

## Decisions (2026-12-28)

1. #228 keeps generic PDF.js. The research matrix isolates unsupported internals. A second writer requires a demonstrated round-trip gap, distribution review and fixtures. Preserve the release specification until #237.
2. #234 groups pages into rows or columns with measured positions and stable estimates. A CSS wrap of every page would violate virtualization. Clamp scrolling to the WebView ceiling, at most 16 visible pages plus adjacent groups and no speculative neighbors in reduced mode. Keep presentation temporary, with one page and independent navigation, so exit can restore the reader. Use native fullscreen where available and disclose in-window presentation otherwise.
3. #235 extends the outline task and links the existing File information inspector. Enforce limits inside the pinned worker before content crosses the message boundary. Never pipe binary data through text serialization. Use one native picker per explicit extraction, protect original source aliases and preserve provider authority. No automatic file opening.

## Constitution check and structure

P1 compact contextual tools only. P2 offline by construction. P3 one shared reader with separate platform saves. P4 fail closed on unsupported streams, grants and stale work. P5 unreleased delta and changelog only. P6 issue-level tests and manual matrix, no inferred device results. P7 dated decisions above. P8 no additional distributed engine. Check all eight again during analysis.

Source lives under `apps/glitchpad/src/{components,domain}`, the existing worker preparation scripts and native host adapters. Keep unit tests adjacent to each module and runtime evidence in `scripts/`. No product version, associations or release configuration changes.

## Verification-driven amendment, 2026-12-28

The unmodified advisory check blocked the existing Linux plugin graph on RUSTSEC-2026-0724, then identified yanked field-offset 0.3.6. Update both exact zbus pins to 6.9.0, refresh the application lock and vendor provenance, and carry the revised MIT texts to all four notice bundles. The new field-offset 0.3.8, libc and Windows bindings have Apache-2.0 alternatives. No waiver or plugin API change. Recheck the Linux single-instance and workspace gates. This maintenance is independent of the PDF engine.
