# Changelog

All notable changes to Glitchpad are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and releases use [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- S068 keeps large Markdown pastes in sync with the saved document, adds a direct Read or Edit action and lets you inspect and search individual Mermaid diagrams without leaving the page.

- S067 restores keyboard access after accepting recovery, so Save As works immediately when the dialog closes.

- S066 reclaims verified partial desktop saves after restart. Ctrl+Shift+S or Command+Shift+S opens Save As for editable text. Android checks the PDF byte limit before opening the destination picker.

- S065 keeps interrupted PDF and text writes out of the directory on Linux filesystems supporting unnamed temporary files. Android warns when a started provider write cannot be verified and keeps edits available for retry.

### Decisions

2027-01-01. S065 exercises partial writes, save limits and recovery in native CI. Use exclusive creation for new copies, recheck named staging identity and keep the published v0.6.0 evidence separate from the corrected candidate.

2027-01-01. S066 records named writes in private application storage before writing document bytes. A restart skips live writers and uncertain matches. Save As retains exclusive creation and in-place saves keep their revision checks.

2027-01-01. S067 uses isolated desktop volumes and process limits, Android provider quotas and retained heap measurements to distinguish failed writes from successful saves under load.

2027-01-01. S068 checks edits before displaying them. Preview success requires a current render. Search can select source once per explicit navigation, preserving subsequent caret changes.

## [0.6.0] - Unreleased

- S059 adds horizontal PDF reading, facing pages, fullscreen presentation and document details with individual attachment export.

- S060 adds a PDF page organizer with range selection, drag and keyboard movement, removal, multi-file insertion, selection export, undo, redo, verified saves and private recovery.

- S061 adds editable PDF text, highlights, drawings, anchored notes and local images with editable alternative text, decorative or unset status.

- S062 adds visible PDF signatures, an optional on-device signature library and ordinary fillable form controls.

- S063 adds installed editing and independent PDF output checks to candidate qualification. It also updates the Linux D-Bus client and JavaScript tooling dependencies to pass advisory checks.

### Decisions

2026-12-28. S059 retains the pinned PDF.js worker, enforces attachment limits before export and reuses native destination pickers. The PDF compatibility job now checks writer contracts and the reader journey. Editing and release activation remain future work.

2026-12-28. The unchanged advisory gate required zbus 6.9.0 in both vendored Linux Tauri plugins for RUSTSEC-2026-0724 and replacement of yanked field-offset 0.3.6 with 0.3.8. The application lock, vendor checksums and notices follow the new resolution.

2026-12-28. S060 reopens staged PDF output before commit and refuses changes that would lose unsupported relationships. Edits use bounded snapshots (16 MiB desktop and 8 MiB Android per writer input set or output). Android uses a new provider document. Restart restores the current snapshot as a detached copy with no overwrite authority.

2026-12-28. S061 extends the pinned PDF.js worker adapter to write standard annotations and appearances. It links image descriptions through the PDF structure tree, keeps the existing snapshot and recovery limits and reuses temporary native imports. Other readers' annotations remain read-only in Glitchpad. Qualification and release documentation remain with #236 and #237.

2026-12-28. S062 writes visible signature stamps separately from certificate signing. The bounded, opt-in local library is excluded from Android backup and transfer. The isolated writer updates supported AcroForm values and appearances before verification. The browser journey now includes fill and sign. Full platform evidence and release activation remain with #236 and #237.

2026-12-31. S063 binds the ten native profiles to the generated editing fixture and saved PDF bytes. Package workflows stage v0.6.0 under the existing trust policy. The emulator controller retains a closed unroot reply and requires reconnection plus exact identity and radio readback. Publication stays separate.

## [0.5.0] - 2026-12-28

S056 adds read-only OpenDocument Text (ODT) viewing with search, headings, tables, images, notes, document properties and omission reports. S057 adds desktop file associations and Android document delivery for the supported OASIS subset.

### Decisions

2026-12-26. S056 parses revision-bound packages in Rust and renders the sanitized office tree without executing document content. S057 adds a bounded ODT fuzz campaign, native delivery and reader checks alongside PDF and DOCX, and v0.5.0 package and site preparation. The reviewed candidate stays unpublished until the owner authorizes promotion.

## [0.4.0] - 2026-12-26

S053 adds read-only DOCX viewing, heading navigation, search, pictures, tables, linked notes and file information. S054 adds licensed compatibility fixtures, package and resource checks, and native registration for Windows, macOS, Linux and Android. Word layout is approximate. ODT remains planned.

### Fixed

- Markdown previews now render thematic breaks and hard line breaks without failing the entire document. Failed previews offer keyboard-accessible source and retry actions with a clear error heading. Other formats receive relevant guidance.

### Decisions

- 2026-12-25 (S052) Exercise the installed Windows Markdown picker before repair and verify document recovery at two window sizes. Retain the existing source, association and portable checks. Update dependencies flagged by the required advisory gate and refresh DOMPurify and serde_json notices.

## [0.3.1] - 2026-11-10

Maintenance for the S049/S050 PDF release: dependency convergence in #265 and #267, preserved native print and Android task contracts, stable integrity encoding, fallible memory sampling, refreshed notices, and bounded test-readiness allowances. Fresh packages and accepted staging evidence are required before publication.

## [0.3.0]

### Added

- S049 adds the isolated PDF.js worker viewer, bounded ranged/stream sources, virtualized pages, selectable text, search, outline/thumbnails, page controls, explicit links, metadata and selected/all native printing.
- S050 activates governed desktop PDF associations and exact Android PDF VIEW/SEND delivery, and adds original codec/Unicode/RTL/geometry/hostile and inclusive 10,000-page conformance inputs while retaining prior fixture hashes.

### Changed

- S050 binds staged native PDF operation, scoped timings/process memory/render/range/cache observations and actual minified Android installed/output captures to current source/package identities.
- S050 prepares version 0.3.0/code 1006, reconciles specification/help/site claims and adds machine-readable documentation-pass plus later observed-merge bindings to accepted-byte publication. DOCX, ODT and advanced PDF editing remain planned.

### Fixed

- S050 stages and verifies the actual release test reading-journey asset, preserves native acquisition/uninstall declarations, and rejects stale/incomplete/newer-failed conformance evidence.
- S050 restores asynchronous static JPX/JBIG2 decoder initialization and reports failed image decoding as an explicit malformed-document state instead of silently displaying missing images.

### Decisions

- 2026-11-08 (S049): Keep the bundled PDF viewer read only, preserve source/session ownership, deny document scripts/submission/attachment launch and automatic external resources, and defer stable native activation to its release gate.
- 2026-11-09 (S050): Reuse the viewer and accepted-byte release pipeline, original licensed fixtures and existing resource/manual/reference policy. Front-load actual signed/minified Android PDF proof, retain failed attempts, require complete fresh final staging, resolve findings within two external rounds and stop unmerged for owner review. Later owner authorization is required for tag/publication.

## [0.2.1]

### Fixed

- S047 makes Android document tools and search usable in bounded task surfaces, adds installed About/offline notices, accepts the documented inert SVG profile, and corrects image/diagram viewport actions. Large text copies preserve complete UTF-8 text through Android content-URI clipboard items, avoiding the Binder transaction limit while retaining ordinary inline copies. Qualification uses separate ordinary/probe APKs and per-journey evidence. Closing Search or Go to line no longer allows a delayed callback to focus the background editor after a newer task opens.

- S046 restores Android standalone New/Open/edit/save/copy/recovery flows, verified diagnostic Save/Share, visible Markdown/root recovery and actual command outcomes; qualification remains bound to the tested candidate artifact.

- Production deployment verification follows the approved homepage release destination and requires its redirect to the exact published tag, while retaining source, version, documentation and brand checks.

### Decisions

- 2026-11-03 (S045): Reconcile the production verifier with the approved releases/latest homepage destination by requiring its redirect to the exact published tag. Preserve the deployed f6a1515 site, immutable product bytes and all version/source/content checks; retain the automatic Pages rejection and stale-verifier failure with their recovery evidence.

- 2026-11-04 (S046): Reuse guarded source-independent native destination writes and existing bounded recovery; retain exact installed/tested APK and runtime identity, every failed attempt and the owner-controlled final merge/release boundary. Keep unavailable original incident inputs explicit.

- 2026-11-05 (S047): Compose controlled product task surfaces with the pinned Radix adapter and existing AppFrame/native frame ownership; retain generated brand bytes and editor history. Validate parsed SVG presentation/local references under existing limits, propagate typed outcomes, and measure effective Fit scale. Separate API24/API36 ordinary/probe candidates with passive observation of the existing Back callback and strict byte-bound journey receipts. Preserve retry limits, failed attempts, owner waivers and the final owner merge/release boundary.

- 2026-11-05 (S047): Keep Mermaid12.0.0 pinned and patch its private stylesheet construction for the minimum Android WebView using a disabled stylesheet in an isolated document. Preserve generated styles, sanitization, bounds and resource ownership; retain the original dependency license and patch provenance.

- 2026-11-06 (S047): Bind the existing Android Back callback to activity lifecycle ownership and retain dispatcher fallback when no application listener is running. Preserve native focus and original action errors in Windows package qualification. Keep actual installed role/API results distinct from source, synthetic-browser and diagnostic evidence.

- 2026-11-08 (S048): Share target-release identity, reconcile product recovery documentation, qualify actual minified Android release operation, and stage accepted payloads before native receipt capture. Later owner-authorized publication consumes the accepted source/artifact identities without rebuilding; preparation stops at an unmerged PR.

## [0.2.0] - 2026-11-03

### Changed

- S045 publishes official v0.2.0 from its qualified source and independently verifies every public asset and the deployed site.
- S044 converges compatible Cargo and application patch dependencies for the v0.2.0 candidate, including the SVG parser patch, while preserving existing admission limits and licensed Linux plugin patches.

### Fixed

- Linux and macOS package receipts require a separate installed-app read/edit/save/metadata/recovery round trip, exact saved bytes, isolated recovery cleanup and source closure. Official mode cannot promote unperformed operations to passing evidence.
- Linux package provenance reuses the complete locked Cargo inputs across containers and generates final metadata offline, avoiding a fresh registry connection after final package assembly.
- Native macOS qualification retains startup failures before gating and cleans processes discovered before readiness completes. Paired baseline/candidate measurements preserve first-launch samples and identify later restarts with warm OS caches.
- Windows portable and Android AppFrame readiness failures include bounded content-free diagnostics without relaxing assertions or timeouts.

### Decisions

- 2026-11-02 (S044): Resolve the complete JavaScript advisory graph and add its moderate-or-higher audit to aggregate/shared CI. Keep Puppeteer25.16.0 and its validation-image browser synchronized; retain current product/brand/runtime contracts.

- 2026-11-02 (S044): Align the reusable Docker validation browser with the workspace Puppeteer25.12.0 pin after aggregate validation exposed a missing executable.
- 2026-11-02 (S044): Extend existing package workflows with an exact-byte historical macOS comparison and always-upload failure evidence. Keep reference and hosted-smoke performance classifications separate. Publication remains owner-authorized after review/merge; #76/#10 remain open until actual release readback.

- 2026-11-02 (S045): Under explicit owner authorization, publish v0.2.0 from the exact reviewed and qualified S045 source before final PR merge; leave the PR open for owner merge. Preserve full SBOM graphs, immutable tags/bytes, failed campaign evidence, existing community trust, and remaining #66/#239 limitations.

- 2026-11-03 (S045): Qualification exposed inherited Linux/macOS workflow rows that had not exercised the installed app. Block publication, add a one-shot fixed-fixture JS/native proof outside startup samples, and require it in platform validators and release assembly. Preserve the two-round external review cap; the evidence repair receives internal review and fresh source qualification, with the earlier bot coverage identified explicitly.

- 2026-11-03 (S045): The owner retires the unavailable reference-hardware startup prerequisite for v0.2.0. Preserve the 1500/2500 ms classifications, unchanged 10000 ms hosted ceiling and open #239; qualify with the existing automated hosted platform checks.

## [0.1.4] - 2026-09-29

### Added

- Included the S039 and S040 image preview, metadata, animation, SVG, and selected ICO export implementations for in-app use. Stable image support and operating-system associations remain at the v0.2.0 conformance gate.

### Changed

- Adopted the pinned BrandBuilder AppFrame as Glitchpad's single web-shell owner, including generated safe-area and IME geometry, exact agent governance, and Android WebView evidence across the governed API profiles.
- Imported the formally released Glitchpad brand 1.1.1 kit in S042 from BrandBuilder 2.0.3, with separate maskable web icons and refreshed Android launcher artwork.
- Updated compatible npm, Cargo, and Gradle wrapper dependencies with platform validation.

## [0.1.3] - 2026-09-11

### Changed

- Published the technical specification as navigable section pages while preserving one normative source and validating every generated section against it.
- Automated post-merge documentation publication and merged-branch cleanup with explicit concurrency, provenance, and failure-reporting controls.
- Bound desktop practical-use receipts to the exact final package manifests, including packaged Markdown failure recovery and separate 100, 125, 150, and 200 percent shell-geometry results, and required content-free evidence before release assembly.

### Fixed

- S035 (#171) restored Markdown recovery for every file-opening path, including native association delivery, and prevented stale or failed render work from blanking the document.
- S035 (#172) reserved shell chrome so the compact application menu and document controls no longer overlap scrollable content.

## [0.1.2] - 2026-09-09

### Changed

- Corrected repository and website branding, ownership attribution, release claims, calls to action, navigation, and specification document control.
- Kept the application menu fixed outside document layout and removed the redundant README platforms badge.
- Expanded Android package declarations and delivery handling for released exact media types supplied through scoped content-provider URIs.

### Fixed

- Kept Markdown documents usable when rendering fails and prevented stale, superseded, or pending previews from exposing source or replacing current content.
- Restored Android resolver eligibility plus cold-start and warm-intent delivery for supported provider-backed files on API 24 and API 36.
- S033 (#167) patched Next.js 16.3.3 and the development-only transitive `smol-toml` 1.7.1 resolution to clear known pre-release dependency advisories.

## [0.1.1] - 2026-09-08

### Changed

- Reworked the production shell around a content-first layout with a compact application menu, capability-backed commands, coherent secondary panels, and styled editor search controls.
- Limited tabs to multi-document sessions and added a close control to every visible tab.

### Fixed

- Removed synthetic first-run documents so a normal launch starts empty and opening a TXT or Markdown file displays the requested content immediately.
- Strengthened packaged Windows smoke coverage for launch, native file-open delivery, and visible document content.
- Kept delivery errors visible beneath the tab strip instead of allowing them to obscure the active document.

## [0.1.0] - 2026-09-07

### Added

- Added capability-scoped desktop file acquisition, bounded reading and streaming, native change observation, authoritative revalidation, conflict-safe durable replacement, and explicit external-link authorization for Windows, macOS, and Linux.
- Added the versioned document contract foundation, bounded text-format detection, in-memory document sessions, compact accessible tabs, deterministic overflow, and renderer-driven document commands.
- Established the v0.0.0 technical specification, Spec Kit workflow, repository foundation, shared application shell, native host boundary, Android scaffold, contributor tooling, and public project documentation.

### Changed

- Defined unsigned Windows and ad-hoc, non-notarized macOS community distribution, repository-attested Linux packages, and stable project-key Android packages without paid trust programs.

### Fixed

- Replaced focus-stealing Windows validation launchers with bounded hidden container execution and corrected public brand presentation.

Release changes are authored as fragments under `changelog.d` and reconciled into this file during each mandatory release documentation pass.

S043 image activation is part of the reviewed candidate.
