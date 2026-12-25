# S052 tasks

## Foundation

- [x] T001 Record scope, contracts and owner clarifications in `specs/052-installed-markdown-recovery/spec.md`.
- [x] T002 Verify task coverage and constitution alignment against `plan.md`.

## US1 Installed Markdown

- [x] T003 [US1] Add red tests for thematic breaks and hard breaks in `apps/glitchpad/src/components/MarkdownSurface.test.tsx` and the Windows picker control.
- [x] T004 [US1] Trace and repair confirmed projection failures in `apps/glitchpad/src/components/MarkdownSurface.tsx`. Keep redacted stage information in `DocumentSurface.tsx`.
- [x] T005 [US1] Add pre-repair native picker and populated comparisons in `scripts/windows/test-installer-lifecycle.ps1` and its helper. Bind evidence to the actual installer.
- [x] T006 [US1] Prove installed retest and separate association delivery in `.github/workflows/windows-package.yml`.

## US2 Recovery

- [x] T007 [US2] Cover alert semantics, repeated errors and other formats in `apps/glitchpad/src/components/DocumentSurface.test.tsx`.
- [x] T008 [US2] Compose governed controls and accessible messaging in `DocumentSurface.tsx` and `styles.css`. Preserve recovery and update literal failure detection in `scripts/windows/test-portable-lifecycle.ps1`.
- [x] T009 [US2] Exercise the actual shell in browser and packaged tests, including keyboard, sizes, theme, contrast and forced colors in `scripts/`.

## Qualification

- [ ] T010 Run focused and aggregate checks, record the unreleased change in `CHANGELOG.md`, map evidence, review and converge.

## Dependencies and delivery

T001 and T002 precede code. T003 precedes T004 and T005. T007 precedes T008. T006 and T009 share a candidate after both changes. T010 completes the slice. Preserve per-issue dispositions in the PR when external results arrive after source freeze.
