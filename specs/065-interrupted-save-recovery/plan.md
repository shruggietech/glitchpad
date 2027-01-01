# S065 implementation plan

2027-01-01 | 065-interrupted-save-recovery | [Specification](spec.md)

## Sequence

1. Reproduce the S064 partial file with a disposable process, save target, decoy and known bytes. Exercise independent create-only and replacement paths.
2. Keep partial bytes unnamed on supporting Linux filesystems. Restrict named Unix staging, preserve supported final permissions, check revisions before replacement and preserve exclusive creation for new copies.
3. Inject storage and allocation failures at the writer boundary, verify exact PDF limits and run recovery and retry checks on each desktop. Fail Android provider readback in the installed journey and retry to a new document.
4. Run the project gates and inspect candidate outputs. Keep release qualification separate.

## Constitution check

I. No viewport or interaction change. II. Local files and granted URIs only, no document telemetry. III. Desktop host tests on three operating systems and installed Android provider checks. IV. Preserve conflict, cancellation, private recovery and truthful commit outcomes. V. [Unreleased contract](contracts/persistence.md), changelog and test evidence travel together. VI. Attribute measured results to the correct build. VII. Reuse the existing writer and test fixtures. VIII. Verify dependency and license checks with the workspace gate.

## Context

Rust desktop source adapter, Kotlin DocumentsProvider bridge, hosted native jobs, generated PDF and disposable text. Linux validation uses the project container. No migration, new persistent index or UI framework. See [research](research.md), [model](data-model.md) and [verification](quickstart.md).
