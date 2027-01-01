# S067 Native save pressure and recovery qualification

2027-01-01 | `067-native-save-pressure` | Unreleased | [PDF conformance](https://github.com/shruggietech/glitchpad/issues/236) and [stable core](https://github.com/shruggietech/glitchpad/issues/66)

## Clarifications

### Session 2027-01-01

- What counts as pressure? Use isolated, enforceable limits. Distinguish OS limits from provider policy and product limits. Report unavailable mechanisms explicitly.
- When may the app focus a restored document? Once after explicit acceptance, when the dialog has closed and no other control owns focus.
- Can CI certify a manual result? No. Preserve unperformed rows and leave issues open where obligations remain.

## User scenarios

1. **US1 (P1) • Recover without a pointer.** After a crash, choose Recover by keyboard and immediately use Save As. Cancellation keeps changes editable. Retry to another destination, preserve the original and reopen the edits.
2. **US2 (P1) • Insufficient storage.** Save a text edit or annotated PDF while storage is constrained. An incomplete operation must never report success. After removing the constraint, retry and reopen. Desktop replacement and new copies must preserve atomicity. An Android provider may leave partial data and the user needs accurate feedback.
3. **US3 (P1) • Insufficient memory.** A supported PDF encounters limited memory during preparation. Refuse or recover without corrupting the original, then complete it after releasing pressure. Exercise text recovery in the same platform matrix.

## Requirements

- FR01 Route focus into the active recovered document or shell without stealing focus from another dialog, deliberate user selection or different tab. Support Control or Command with Shift and S. Preserve the original write authority boundary.
- FR02 Test bounded storage and memory constraints on Windows, macOS and Android, with Linux as a control. Bound consumption to disposable volumes, processes and controlled providers. No global drive filling or memory exhaustion. Preserve resource budgets.
- FR03 Prove source integrity with hashes or exact byte comparisons. Verify refused and interrupted writes, cleanup, cancellation, restart where relevant, retry and saved content. Use generated inputs only. Verify edited PDFs independently.
- FR04 Retain platform measurements, build identity, exact outcomes and gaps. Distinguish physical capacity, process limits, provider constraints, injected faults, runtime measurements and manual checks. Reconcile both issues separately.

## Success criteria

One matrix covers four platform families and both document kinds. Each claimed refusal has a measured constraint and failure outcome. Each successful retry is verified against expected content. Zero unexpected original mutations and zero success messages for partial writes. A fresh restored text document accepts Save As without an intervening click or Tab.

## Assumptions

Use isolated native CI and local container tests. Existing exceptions for physical Android devices, manual screen readers and reference hardware stand. Manual package cases retain their own status. No release publication, startup benchmark changes or issue closure by implication.
