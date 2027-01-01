# Decisions • 2026-12-31

- The [original native record](../../scripts/lib/pdf-native-record.mjs) qualifies reading and printing. Extend it with observed edits and separate structural readback. A browser with simulated host calls cannot certify installed packages.
- Use the original [form fixture](../../scripts/lib/pdf-signing-fixture.mjs) for isolated edits. Reusing the active-content reading fixture would require weakening writer refusals. Keep existing S049–S062 checks.
- The [failed API 36 job](https://github.com/shruggietech/glitchpad/actions/runs/53081490276/job/164376280544) stopped after a disconnect on unroot. The [unchanged retry](https://github.com/shruggietech/glitchpad/actions/runs/53081490276/job/164378400698) passed. Verify reconnect and actual final state. Avoid a blanket retry or a new timing allowance.
- Use the [S057 candidate boundary](../057-odt-stable-activation/spec.md). Prepare immutable staging inputs and keep actual publication independent. Avoid changing download targets to unpublished assets.
