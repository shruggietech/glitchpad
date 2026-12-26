# S053 analysis and verification

## Coverage

| Issue | Requirement | Implementation and evidence |
| --- | --- | --- |
| #83 | FR-01 | Versioned package budgets and semantic tree. See the office contract and original Apache-2.0 fixture in `apps/glitchpad/src/test/docx-fixture.ts`. |
| #84 | FR-02 | Directory, inflation, XML, relationship and worker checks in `docx-conversion.test.ts` and `docx-source.test.ts`. Include CRC, ambiguity, blocked resources, stale reads, cancellation and cache release. |
| #85 | FR-03 | Production worker and browser exercise heading focus, bookmark jumps, find, explicit links and accessibility roles. |
| #86 | FR-04 | Assert headers, captions, nested tables, note jumps, real and omitted image paths and retained neighboring text. |
| #87 | FR-05 | Verify inspector observations, disclosure policy, stale contributions and bounded reporting. |
| All | FR-06 | Use the standard cross-platform CI matrix. Include the installed Windows file dialog and unchanged fixture digest. |

## Validation history

- 2026-12-25. Hosted [Spec Kit preflight](https://github.com/shruggietech/glitchpad/actions/runs/51870100369) and [pinned BrandBuilder verification](https://github.com/shruggietech/glitchpad/actions/runs/51870460252/job/160366168482). The hosted environment replaces unavailable local Linux validation.
- 2026-12-25. [Rust workspace](https://github.com/shruggietech/glitchpad/actions/runs/51871867569/job/160370737747) passed formatting, clippy and tests. A separate browser harness returned no receipt after completing its assertions. Corrected the isolated harness.
- 2026-12-25. [Reader tests and browser run](https://github.com/shruggietech/glitchpad/actions/runs/51872055872) passed after normalizing Mammoth browser image buffers for worker transfer. The two Chromium profiles check actual production JavaScript with simulated source, link and image IPC. Accessibility tree checks and axe do not establish live assistive speech or physical-device behavior.
- 2026-12-25. The [maximum-entry run](https://github.com/shruggietech/glitchpad/actions/runs/51872239821) passed both browser profiles and 694 frontend tests. [Guidepup virtual screen reader 0.33.0](https://github.com/shruggietech/glitchpad/actions/runs/51872581727) read the level-one heading, named searchbox and result status in both profiles. This isolated tool is not shipped.
- 2026-12-25. First external review of [PR #302](https://github.com/shruggietech/glitchpad/pull/302) identified the focus offset and background resource retention. The regression journey measures computed focus style, interrupts a live worker, hides a rendered document and requires a new image URL after resume.
- 2026-12-25. [Round one regression checks](https://github.com/shruggietech/glitchpad/actions/runs/51873084381) passed. [Round two](https://github.com/shruggietech/glitchpad/pull/302#discussion_r5058003248) found missing alternative text when the package reader omits image bytes before conversion. A stored image one byte above 4 MiB now exercises the rendered placeholder and neighboring text.
- 2026-12-25. The installed picker exposed an unchanged file being classified as changed after metadata refresh. Desktop and Android now compare newly observed revisions in the caller's representation. Keep native identities inside the source registry and test actual changes. The [oversized image regression](https://github.com/shruggietech/glitchpad/actions/runs/51874015456) and [generated worker encoding check](https://github.com/shruggietech/glitchpad/actions/runs/51874873351/job/160380373911) passed.

The PR tracks final commit checks and external review. The reader does not activate stable platform registrations, change the release version or certify #88 or #89.
