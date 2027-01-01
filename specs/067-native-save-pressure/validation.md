# S067 verification

## Blocking review

FR01 → T002–T003. FR02 → T004–T008. FR03 → T002, T004–T009. FR04 → T009 and the PR record. Each story has separate assertions. Reviewed P1–P8 and both checklists, with no unresolved conflict or unmapped requirement. The installed checklist script requires plan.md, so the plan template was initialized before the pressure checklist. No implementation preceded analysis.

## Evidence boundaries

[Issue 236](https://github.com/shruggietech/glitchpad/issues/236) requires platform results and [issue 66](https://github.com/shruggietech/glitchpad/issues/66) retains manual package cases. Distinguish observed limits from loaded success. Leave unresolved cases explicit. No change to the published release.

## Local observations

- The S066 recovery focus regression failed with the body focused for both Control and Command. The corrected App suite passed 91 tests, including cancel, immediately retry with exact text, avoid overwriting the original, and keep focus on the next recovery decision.
- The first isolated Linux decoder attempt reused pre-reserved virtual space. While reporting an unexpected result the child aborted on allocation. Restricting the test child to one glibc arena prevented reuse across worker arenas. The test releases the constraint before asserting and never formats the entire output on failure.
- Across three runs on the revised inputs the 16 MiB decoder refused under a 67,203,072-byte virtual address cap, then decoded the same bytes after release. The isolated 64 MiB filesystem had 1 MiB free. Text and PDF both failed replacement and exclusive creation with `StorageFull`. Originals and the private registry passed inspection. After releasing the filler all four two-MiB retries matched exactly.
- A final directory count caught a fixture collision. Both retries used the same copy name, so the second retry replaced the first copy after its readback. The corrected probe uses separate PDF and text destinations and checks all four files together after retry, including the empty staging registry.
- The Android release evidence validator rejected missing heap readings, inconsistent quota readings and lost cleanup observations. The validator exercises both the older provider reserve and the current descriptor quota. Runtime claims use the installed package observations.

The isolated Linux debug build used a 32-byte file size ceiling to interrupt a real text save. The original remained at 24 bytes. After restart, Return accepted recovery and Control+Shift+S opened Save As immediately. Escape cancelled and the same shortcut reopened the dialog. The 53-byte retry matched the edits exactly. This result applies to the container build. Recheck the hosted package independently.

The first frontend lint pass flagged a method reference in the new test double. Preserving its mock type resolved that finding. The corrected suite passed all 775 app tests. The separate validation suite passed 125 tests including all 14 Android release evidence tests. The two opt-in native pressure tests require the controller. Both passed in the Linux validation container.

Two hosted Windows runs completed storage and memory assertions but failed to detach the temporary volume. Waiting between DiskPart sessions did not resolve the conflict. The revised controller uses the canonical image path with an independent dismount command and requires deletion of the image.

The first packaged restart check on Linux at `8544cbe` restored text focus but a recovered PDF still needed two Tabs. Tracing in an isolated Linux build showed the panel received a focus request and the next keyboard event reached the body. A regression test failed before the change. Retry once on the next animation frame if focus is still lost. The revised shell suite passed 92 tests. Two restarts with the same PDF record in the revised Linux build opened Save As immediately after recovery. Escape and keyboard retry also worked.

## Native evidence matrix

| Target | Storage | Memory | Recovery and readback |
| --- | --- | --- | --- |
| Windows | Disposable NTFS volume | Child job commit cap | Focus, text and PDF replacement and copy, installed and portable output |
| macOS | Disposable HFS+ image | Live 64 MiB reservation, no allocation refusal claim | Text and PDF retries, Intel and ARM64 outputs |
| Linux | Private tmpfs | Child address space cap | Text and PDF retries, keyboard recovery and installed outputs |
| Android | Provider space reserve, plus write-time quota on API 36 | Touched allocation up to 16 MiB and one eighth of available app heap | API 24 and 36 provider decisions, truncation cleanup, text and edited PDF retries |

These are the intended checks. The PR records actual outcomes, build hashes, failures and independent readback. The native volume probes exercise the writer. The package journeys exercise complete edits. They have different scopes. Android storage policy and write errors do not imply a full emulator partition. A retained allocation does not establish out-of-memory recovery. Global memory exhaustion and an exhausted system disk are outside this campaign.

## Remaining coverage

Keep existing manual package rows separate, including native dialogs, drag and drop, keyboard, focus, print, text scaling, increased contrast, reduced motion, Markdown and Mermaid. Preserve the owner's existing exceptions for physical devices, manual screen reader runs and reference hardware. [Issue 239](https://github.com/shruggietech/glitchpad/issues/239) needs unloaded measurements. [Issue 237](https://github.com/shruggietech/glitchpad/issues/237), [epic 227](https://github.com/shruggietech/glitchpad/issues/227) and [roadmap 7](https://github.com/shruggietech/glitchpad/issues/7) retain their conformance and delivery gates. No publication is part of this work.
