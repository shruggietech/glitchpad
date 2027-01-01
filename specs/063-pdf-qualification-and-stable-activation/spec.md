# S063 PDF qualification and stable activation

2026-12-31 • Proposed v0.6.0 candidate • [#236](https://github.com/shruggietech/glitchpad/issues/236) and pre-publication [#237](https://github.com/shruggietech/glitchpad/issues/237) under #227 and #7.

## Clarifications

### Session 2026-12-31

- What is activated? Stage v0.6.0 in the candidate only, following S057. Leave public promotion to a later authorization.
- Which proof counts? Use exact candidate installs and independent output inspection. Synthetic checks supplement installed evidence. Keep existing physical-device, manual screen-reader and reference-host waivers separate from other unrun checks.

## User Scenarios & Testing

### US1 • Complete a PDF offline (P1)

Open a supported document on Windows, macOS, Linux or Android. Inspect properties, outline and attachments, change layouts and present. Organize pages, mark up text, add a note and a described image, fill a form and place a visible signature. After saving and reopening, verify searchable text, appearance, editability, page relationships and accessible descriptions independently.

### US2 • Preserve the original (P1)

Cancel a destination, revoke access, interrupt a write or exhaust a budget. Verify the saved source remains intact and dirty work is retained or the last recovery snapshot is offered with its limitations. Reopen the private signature library without requiring the original file.

### US3 • Assess the candidate (P1)

Compare the candidate's advertised features, limitations and version with actual installed behavior and the downloadable artifacts under review. Keep the existing published downloads available until separately authorized promotion.

### Edge cases

Include rotated and cropped pages, Unicode, existing fields and annotations, protected or malformed files, missing providers, inaccessible destinations and offline emulator restoration. Retain failed attempts and distinguish missing observations.

## Requirements

### Functional requirements

- FR01 (#236) Trace all eight outcomes and child criteria to versioned fixtures, automated evidence and explicit manual results. Cover keyboard, touch, accessible alternatives, lifecycle and resource limits.
- FR02 (#236) Exercise combined edits in installed packages across the ten existing profiles. Reopen output in Glitchpad and inspect independently. Bind observations to source, runtime and hashes. Reject missing, stale or failed evidence.
- FR03 (#236) Prove refusal before a lossy write, cancellation, conflict handling, recovery and bounded behavior. Keep local data private. Offline setup must restore verified emulator identity and network settings even across a connection restart.
- FR04 (#237) Reconcile candidate version, specifications, capability declarations, help, website, notes, notices and package metadata. Preserve visible signature semantics, local library choice, form boundaries and Android Save As.
- FR05 (#237) Stage all eight payloads with provenance, trust classifications, checksums, SBOMs, budgets and exact installed proof. Keep publication separate.

### Key entities

An outcome maps to cases, fixture identities and attempts. A candidate binds its source revision to package identities, observations and documentation.

## Success criteria

- SC1 All eight outcomes have traceable results. Every required installed profile passes on the submitted candidate. Independent inspection detects any loss of expected values, content or relationships.
- SC2 Failed operations never report success or destroy the source. Recovery and unmeasured behavior are explicit. Every restoration mismatch fails qualification.
- SC3 All staged artifacts agree with the documented version and feature set. Public links retain the published release. Only close #236 with sufficient evidence. Keep #237 and the parent epics open through publication and readback.

## Assumptions

Use the existing S059–S062 editing envelope and S050/S057 owner waivers. No new waiver, public release, deployment or merge.
