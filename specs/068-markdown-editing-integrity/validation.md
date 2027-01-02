# S068 verification record

## Pre-implementation analysis

FR01 maps to T001–T003 and T008. FR02–04 map to T004–T005 and T008. FR05–07 map to T006–T008. T009 covers the integrated workflow. All seven issues retain their original acceptance criteria. P1 through P8 and both checklists were reviewed. No blocking contradiction, duplicate ownership or unmapped requirement remains. The installed checklist script expects plan.md, so setup-plan initialized the template before checklist generation.

The pre-change model reproduced both short-line failures on the merged base. The equal-byte control passed. The integrated tests reproduced all nine initial view regressions. A further tab-switch test found the caret at zero instead of offset ten. Rebuilding the editor from the same open text model now restores the immutable CodeMirror selection, scroll snapshot and undo history without retaining a detached view.

Both CodeMirror paste shapes, exact serialized bytes, the prior dirty buffer and failure rejection passed focused tests. A disposable Chromium 156 rehearsal exercised the browser clipboard, preview digests, dirty close cancellation, caret changes, local diagram lookup and persistent retry. This does not establish Windows clipboard or native save results.

Installed package checks run only on isolated hosted Windows runners. Record the actual host, WebView2 and artifact hashes with observed results in the PR. A Windows Server run leaves the Windows 11 client criterion open.

## Integration and convergence

The initial workspace run exposed a stale conformance assertion requiring Undo and Redo in a rendered document. The revised assertion checks that both actions are available in writable Source and absent from the reader. A separate recovery fixture exposed a hard-coded full preview in recovered Markdown and draft copies. A shared initializer now applies the byte limits to both paths. At 320 CSS pixels and double text size, a text-only toolbar exceeded the available width. The compact actions retain their accessible names and 48-pixel targets.

The final frontend suite passed 807 tests in 96 files. All 12 Markdown browser profiles passed on the production build, including narrow, landscape and enlarged text. The installed journey also checks a fresh reopen after the last-line edit. Its receipt records a result per case. See the PR for the tested commit, platform runs and any later corrections.

Reviewed seven requirements, 24 acceptance items, three implementation tracks and eight constitutional principles. The remaining evidence item T010 requires a Windows 11 x64 client. Keep the issue references open for any missing native observations. No release action is part of this slice.

## Hosted validation

On the first candidate the Windows Server 2025 host reported WebView2 158.0.4370.61. No journey reached the application because the test controller could not locate the automatic port file. The controller now supplies an OS-assigned loopback port to its isolated process and checks the browser endpoint before connecting. A local headless Chromium session verified the connection and page readback. The second hosted run could not connect to that explicit port either. Neither attempt exercised a Markdown action. The final harness removes the debugger connection entirely. It uses the installed lifecycle's Windows UI Automation helpers with separate temporary files and profiles. It reads rendered content through Copy, compares the whitespace-folded search entries, hashes exact saved bytes and reopens the files. The two fixture hashes matched the browser rehearsal during local PowerShell validation.

## Review follow-up

On the first successful native run, all nine installed cases passed on Windows Server 2025 Datacenter x64 with WebView2 158.0.4370.61. This leaves T010 open. The second review identified that returning to Read could scroll back to a retained match. The regression reproduced 500 pixels instead of the newer 127. Each explicit search navigation now consumes its scroll separately from its highlight and editor selection. The test verifies the newer position survives Edit and Read and that F3 intentionally navigates back to the same hit. Both focused suites passed (71 tests). The PR records the final hosted verification.
