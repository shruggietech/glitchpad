# Implementation plan for S067

2027-01-01 | [Specification](spec.md) | [Design decisions](research.md)

1. Reproduce the S066 keyboard gap using an accepted record and the actual focused element. Transfer focus once to the document panel when the dialog leaves the shell. Preserve focus on competing surfaces.
2. Run existing Rust persistence and PDF preparation code in isolated native CI. Exhaust only bounded temporary storage. Test both document kinds, replacement and new copies. Exercise memory under a process cap where supported and a bounded live allocation elsewhere. Verify cleanup and exact retries.
3. Extend the installed Android fixture on APIs 24 and 36. Apply a provider limit and a bounded live heap load. Check original, cleanup and independent output. Preserve the existing truncation and cancellation scenarios.
4. Run local gates, package checks and independent readback. Publish results with the reviewed commit on the PR. No merge, release or benchmark change.

## Constitution

P1 retains the file surface and avoids a new control. P2 uses generated local bytes only. P3 keeps provider semantics separate from desktop paths. P4 requires preservation and truthful failure under pressure. P5 records an [unreleased delta](contracts/recovery.md). P6 ties claims to actual builds and test methods. P7 keeps pressure code in test paths. P8 uses existing tools without a product dependency. No exception required.

The existing TypeScript shell, Rust host, Android instrumentation and GitHub Actions workflows are the integration points. Python standard library orchestration is confined to a disposable test host. See [state model](data-model.md) and [validation](quickstart.md).
