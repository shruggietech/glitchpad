# S052 Installed Markdown reliability and document recovery

**Created** 2026-12-25 | **Branch** `052-installed-markdown-recovery` | **Status** In progress

## User scenarios and testing

### US1 Open Markdown on first launch (P0, [#275](https://github.com/shruggietech/glitchpad/issues/275))

A Windows reader opens a Markdown file through Open file and the Markdown category immediately after installation. The active view must render the selected file. Test this independently with an original minimal heading and a representative document, then open another document and compare with a file association launch.

### US2 Recover a failed document (P1, [#276](https://github.com/shruggietech/glitchpad/issues/276))

When preview fails, the reader recognizes a failure, reads the available source and explicitly retries without losing content or access to other tabs. Repeated failures stay scoped. A document without a Markdown source offers only relevant guidance.

### Edge cases

Distinguish blank content, stale headings, raw source, failed rendering, intentional injection, and retry success. A missing original input or unknown installer identity limits attribution. A successful test of another build cannot explain the incident.

## Requirements

- FR-01 Record installer digest, build, OS, WebView2, route, initial state and each observed outcome on an isolated Windows desktop. Test before repair and compare with populated state and another delivery route.
- FR-02 Verify visible active rendered content including headings, lists, links, code, tables and Unicode. Fail on blank, raw or contained output. Minimize a reproduced input, trace the first failing stage and fix a demonstrated cause before resolving the incident.
- FR-03 Keep diagnostic context bounded to approved categories. Exclude source, paths, exception text and stacks. Test with failure injection disabled by default and enabled separately.
- FR-04 Present a clear non-color error cue, truthful task guidance and applicable compact controls in the governed shell. Announce failures without taking focus from unrelated work. Preserve file contents, navigation and retry.
- FR-05 Check the composed screen at ordinary and constrained sizes, light, dark, forced colors, keyboard focus, contrast and scaling. Verify the packaged experience and keep existing delivery and recovery assertions effective.

## Success criteria

- SC-01 Every ordinary case shows expected rendered content or records an explicit failure or unrun result. Resolve #275 only with causal evidence and passing installed retest.
- SC-02 A deliberately failed Markdown preview supports keyboard source and retry, and other documents remain usable. Inapplicable actions are absent. Resolve #276 on its own visual, accessibility and installed evidence.
- SC-03 No private input appears in diagnostics or shared receipts. Keep #66 and release qualification separate.

## Assumptions

Original bytes, build and WebView2 version are unavailable at kickoff. Synthetic files are original test inputs. No release, activation, dependency upgrade, global redesign or change to format policy is intended.

## Clarifications

### Session 2026-12-25

- Q: Which Windows build represents the report? A: Unknown. Use a hashed published control and the actual candidate, keeping observations separate.
- Q: Does an injected failure prove the reported defect? A: No. It qualifies the recovery task only.
- Q: Which design authority applies? A: The pinned Glitchpad 1.1.1 consumer kit. Check the adjacent shell and record any wider gap separately.
