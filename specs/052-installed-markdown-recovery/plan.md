# S052 implementation plan

## Summary

Exercise the Windows native picker before repair. Use the same installed binary for a separate forced-failure journey. Keep application changes in the shared document boundary and its immediate shell. Investigate ordinary failures independently of the recovery probe.

## Technical context and structure

Tauri supplies the native picker in `crates/glitchpad-host/src/desktop_delivery.rs`. The React document boundary, Markdown view and styles live under `apps/glitchpad/src`. Extend `scripts/windows` lifecycle tests and browser verification. Reuse the existing CI runner, browser, diagnostics and fixtures. Keep package receipts outside the source tree.

## Constitution check

P1 and P3 retain compact shared UI and platform-specific acquisition. P2 and P4 restrict observations to synthetic data and enumerated failure stages. P5 records an unreleased delta here and in the changelog. P6 requires real installed and browser checks, separate incident attribution and explicit omissions. P7 limits work to both tasks. P8 uses original fixtures and existing dependencies. No exception or new storage schema.

## Decisions on 2026-12-25

Prefer actual picker selection with Windows UI Automation to simulating a dialog result. Test before the current repair step. Compare a published control against the compiled candidate. Use production components for visual checks because a static approximation cannot prove actual behavior. Keep the preexisting failure probe isolated. The local Docker daemon is offline and WSL lacks tools. Run prerequisites on a temporary hosted Linux branch, then platform validation on hosted runners. No changes to release authority.

## Analysis gate

FR-01 maps to T005 and T006, FR-02 to T003 through T006, FR-03 to T004 and T007, FR-04 to T007 and T008, FR-05 to T006 and T009. All ten tasks map to requirements or governance. No conflicting definitions, uncovered requirements or constitution exceptions. Keep enough independent evidence to distinguish unobserved original input from a demonstrated supported-input failure.

## Verification adjustment on 2026-12-25

The [required audit](https://github.com/shruggietech/glitchpad/actions/runs/51850062721/job/160300533068) rejected existing versions. Preserve the moderate threshold, refresh only flagged dependency families and verify the resulting lockfile, sanitizer licenses, production build and rendering tests. This supersedes the initial no-upgrade assumption. The [full frontend suite](https://github.com/shruggietech/glitchpad/actions/runs/51850287513) passed 670 tests. The [composed recovery audit](https://github.com/shruggietech/glitchpad/actions/runs/51850435885) passed four browser profiles with synthetic host responses. The adjacent menu glyph and active identity now use the theme focus role. Broader shell palette literals remain outside this correction. The final PR records platform and review results against the tested revision.

The [Rust policy run](https://github.com/shruggietech/glitchpad/actions/runs/51850651144/job/160302460643) flagged serde_json advisories and yanked serde and pin-project-lite releases. Use the current compatible patches in both applicable locks and refresh the registry checksum and notices. Leave all policy thresholds intact.
