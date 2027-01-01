# S063 implementation plan

2026-12-31 • [Spec](spec.md) • [Research](research.md) • [Model](data-model.md) • [Evidence contract](contracts/qualification.md) • [Quickstart](quickstart.md)

## Summary

Prove the combined editing workflow, then prepare the v0.6.0 release candidate on one reviewed revision. Keep production at v0.5.0 pending explicit promotion. Trace each criterion to a case and retain failed attempts.

## Technical context and structure

Use existing TypeScript, Rust, Kotlin, JavaScript and offline PDF.js. Extend the installed reading probes, test provider, browser and writer cases under scripts and crates/glitchpad-host. Exercise the existing PDF 1.x subset, 16 MiB desktop and 8 MiB Android editing limits and provider Save As. Reuse packaging contracts, release assembly and S050 profile validation. No new runtime dependency.

## Constitution check before and after design

P1 no new permanent UI. P2 isolated local generated files only. P3 shared controls on all four platforms, URI grants on Android. P4 verify state and bytes with bounded reads and negative tests. P5 reconcile version and documentation before staging. P6 require linked evidence and record unrun checks. P7 extend existing probes only. P8 original fixtures and existing notices. No exception.

## 2026-12-31 decisions

Keep installed reading, printing, office and disposal checks intact. Use separate editable fixture data because the original PDF contains an action. Check saved content independently, exercise real provider and desktop boundaries and retain discrepancies. Preserve exact radio and identity readback when adbd restarts. Update package workflows and candidate metadata together. No tag, public deployment or publication.

The release checks rejected the previous zbus, ws, minimatch and js-yaml locks. Update both existing Linux plugin pins, lockfiles, provenance and redistributed licenses together. Retain the existing advisory thresholds.
