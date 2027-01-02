# S068 Markdown editing integrity and navigation

2027-01-01 | `068-markdown-editing-integrity` | Unreleased | [Windows reports](https://github.com/shruggietech/glitchpad/issues/325)

## Clarifications

### Session 2027-01-01

- What owns file edits? Only the document editor. Local diagram source is inspection only.
- Does Read succeed when a render is scheduled? No. The visible outcome and active revision determine success.
- What if an edit cannot be accepted? Keep the prior authoritative document intact and give visible feedback. Never silently leave an uncommitted edit in the editor.
- What counts as native evidence? Only checks exercised on the named build. Record incomplete rows explicitly.

## User Scenarios & Testing

### US1 - Keep every edit (P0, #325)

Open or paste two 2 MiB LF fixtures (262,144 lines of seven ASCII characters and 32,768 lines of 63). In both a clean and a dirty tab, switch to Read and back, undo and redo, cancel closing, recover, save and reopen. The entire edit remains available. A failed update cannot be presented as saved, lost on close or misdiagnosed as invalid text.

### US2 - Switch views deliberately (P1, #324, #326, #328)

Use the visible mode action, Tools and Ctrl+E or Cmd+E with keyboard and pointer. Type immediately after Edit and navigate after Read. Repeat across tab changes, Go to line, preferences, restoration, read-only source, transient failure and persistent preview limits. A retry may only affect the issuing document revision.

### US3 - Navigate without overwriting newer choices (P1, #327, #323, #329)

Search prose and diagrams. Jump to a match once in Source. Move the caret, return to Read and Edit, type and undo. Never replay an old selection over the new position. Inspect only the chosen diagram and return locally. Preserve the article and other diagrams throughout.

### Edge cases

Include terminal newlines, CRLF, multibyte text, large rescans, short viewport, scaled UI, 16 and 32 MiB boundaries, failed figures, both fence delimiters, repeated or identical diagrams and source-only terms.

## Requirements

- FR01 (#325) Bound memory and argument count during profiling. Keep authoritative bytes, revision, dirty state, recovery and visible content synchronized. Reject or preserve failed edits with accurate feedback.
- FR02 (#324) Expose a compact accessible action and the documented shortcut via the same command. Retain deliberate keyboard focus, selection, scroll, undo and unsaved source. Check standalone Mermaid.
- FR03 (#326) Share preview retry and command outcomes. Report success only for a usable requested view. Discard late results across edits and tabs.
- FR04 (#328) Derive command availability and defaults from the visible surface, eligibility and permissions. Do not advertise unexecutable editing or switching.
- FR05 (#327) Apply an explicit search jump once. Preserve newer carets and ranges until another navigation request.
- FR06 (#323) Provide a reversible local, keyboard-accessible, selectable source view per figure including failed blocks. Preserve authored text, diagnostic, siblings, viewport, editing history, restored mode and file bytes.
- FR07 (#329) Bring the right figure into view, indicate the hit and expose matching source. Preserve identity over local and document toggles, discarding stale matches.

## Success Criteria

The seven linked issues retain their individual criteria. Verify actual packaged Windows 11 x64 behavior with real clipboard, pointer and keyboard input and record build, WebView2 version, preview and close outcomes. Test shared paths including touch and read-only cases. No unexpected byte changes, silent loss, stale success, replayed selection or invisible active diagram match.

## Assumptions

Preserve the released size bands and file authority. No change to palette, syntax grammars, platform trust or release metadata. Use generated disposable files on isolated runners.
