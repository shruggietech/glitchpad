# Implementation plan for S068

## Summary

Protect document publication before changing navigation. Cover [paste loss](https://github.com/shruggietech/glitchpad/issues/325), [view control](https://github.com/shruggietech/glitchpad/issues/324), [preview retry](https://github.com/shruggietech/glitchpad/issues/326), [command availability](https://github.com/shruggietech/glitchpad/issues/328), [caret](https://github.com/shruggietech/glitchpad/issues/327), [figure inspection](https://github.com/shruggietech/glitchpad/issues/323) and [search](https://github.com/shruggietech/glitchpad/issues/329) in one Windows package campaign.

## Technical context and project structure

Use the shared React shell, existing CodeMirror transactions, Markdown projection and sandboxed diagram pipeline under apps/glitchpad/src. Keep file writes on existing gateways. Extend the installed Windows lifecycle in scripts/windows and existing Android and browser checks. Verify with the repository Linux validation container, native CI and installed artifacts.

## Constitution check

P1 keeps frequent controls compact. P2 retains local processing. P3 shares document behavior across hosts. P4 preserves source bytes, bounded parsing and existing capabilities. P5 records an unreleased delta. P6 requires actual observations by platform. P7 limits changes to existing surfaces and test harnesses. P8 adds no dependencies. No exception.

## Complexity tracking

Keep file edits independent from view state. Test-only Windows automation runs on isolated hosted machines with ephemeral loopback access scoped to the test process. Do not expose a new application command or embed a test server in the product.
