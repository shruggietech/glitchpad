# S066 implementation plan

2027-01-01 | `066-interrupted-save-cleanup` | [Specification](spec.md)

## Delivery

1. Add failing restart cases in the desktop writer, including forced named storage and a second process. Reproduce the documented keyboard shortcut on an editable original.
2. Keep Linux anonymous staging. Give named saves a private, locked ownership record before writing any content. Reconcile abandoned operations during desktop startup independently of recovery. Reuse the same publication rules for new copies and replacement.
3. Route keyboard Save As distinctly from Save. Test provider truncation, cleanup, budget boundaries and retained edits. Inspect newly built packages and report unperformed manual checks.
4. Run the frozen workspace gates, the native CI matrix and independent saved-file checks. Hold for the owner's merge.

## Constitution check

P1 keeps the document surface unchanged. P2 stores minimal local evidence without telemetry. P3 keeps Android providers separate from desktop paths. P4 requires strong identities, liveness, safe failure and atomic publication. P5 uses an [unreleased delta](contracts/persistence.md). P6 ties claims to the tested build. P7 reuses host primitives and profile storage. P8 requires license and advisory checks without new libraries.

Rust and Tauri host, TypeScript command routing, Android provider instrumentation, existing native jobs. No migrations to document recovery or release metadata. See [research](research.md), [state model](data-model.md) and [verification](quickstart.md).
