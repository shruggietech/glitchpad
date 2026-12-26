# S057 verification

## Analysis before implementation

2026-12-26. FR1 and FR2 map to T002. FR3 maps to T003 and T004. FR4 maps to T004 and T005. FR5 maps to T005 and T006. All eight checklist items pass. There is one cross-contract hazard. The previous release validator selects DOCX evidence by capability, so changing the active capability alone would drop the prior gate. Require cumulative PDF, DOCX and ODT evidence and negative tests. No unresolved critical conflicts. Preserve the current documented limitations and the separate publication decision.

## Local qualification, 2026-12-26

The registration test rejected the previous maps. The assembly test reproduced a missing rejection for ODT without installed profiles. The candidate now checks the shared PDF and office evidence. Chromium caught a note-return selector that also matched links under the outer reader. Scoping the query to the page section restored focus in both browser versions.

Linux validation passed 271 workspace tests with one reference-machine test ignored, eight native ODT tests within that suite, both fuzz seed suites and 712 frontend tests. The production reader passed the two accessibility and layout profiles using native output with simulated host IPC. The combined PDF, DOCX and ODT browser campaign passed on Chromium 69 and 156. The static build and 21 site unit tests passed. The pinned BrandBuilder checks reported zero failures and four existing imported-glyph warnings.

The first installed Ubuntu and Android runs exposed a remount race. A replacement read could encounter the cancelled worker still holding the only decoder permit. An isolated Linux WebView reproduced the failure when a 150 ms delay held the permit during DOCX to ODT delivery. The corrected office commands wait up to two seconds on a blocking worker for actual release, then check cancellation before admission. The same delayed delivery displayed the headings, table and note. The regression covers timeout, mutual exclusion, release and cancellation. All 272 runnable Rust tests passed after the fix. The artificial delay and tracing were confined to the isolated build.

On Windows, a directory list item and the native Open control shared automation ID 1. The first match had no window handle and left the dialog open. Replaying the same installer on a hosted runner with a named, enabled Open control and a nonzero handle passed all five picker cases with unchanged fixture bytes. The macOS lifecycle suite also exposed a collision between parallel tests using clock-based temporary roots. UUID roots passed 12 consecutive parallel runs of all seven lifecycle tests.

Native package and fuzz campaigns, external findings, artifact identities and byte verification belong in the final PR handoff. Record unavailable physical Android, manual screen-reader and reference-machine rows as unrun. Do not infer these results from hosted tests.
