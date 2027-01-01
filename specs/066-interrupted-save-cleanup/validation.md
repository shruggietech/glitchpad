# S066 verification

## Blocking analysis

FR01 maps to T002–T004. FR02 and FR03 map to T003–T005. FR04 maps to T006–T007. FR05 maps to T008 and the PR evidence. All stories have independent checks. Reviewed P1–P8, no blocking ambiguity, conflicting requirements or unassigned tasks. No legacy orphan sweeps. Staging reclamation never authorizes document restoration or overwrite.

## Boundaries

[#236](https://github.com/shruggietech/glitchpad/issues/236) requires native outcomes and explicit gaps. [#66](https://github.com/shruggietech/glitchpad/issues/66) retains independent manual coverage. Do not credit unperformed human checks, classify synthetic faults as physical exhaustion, or transfer candidate results to v0.6.0. #237, #227 and #7 retain their release gates. #239 remains separate.

## Local qualification

The workspace run passed the native, advisory, frontend (773 tests), site (73 browser checks), layout, validation, configuration and Markdown checks. The final link check identified an incorrect relative path in research.md. Corrected the path and reran document checks and the Rust gates including the added file limit case.

- Before the fix, a forced named crash left one partial file after restart. Both writable text shortcut cases failed to reach Save As. Afterward all 89 App tests passed, including Ctrl and Command with Shift, cancellation, focus and unchanged edit content at retry.
- The 16 Linux persistence tests passed. For both PDF and text inputs the child exited after writing 1,024 bytes, skipping destructors. Both in-place and create-only paths left zero named files on anonymous storage and one on forced named storage. Fresh host reconciliation reduced all eight cases to zero. Original bytes and the unrelated sibling survived. Complete replacement and copy retries succeeded.
- A per-process Unix file size limit rejected both 128 KiB writes with `FileTooLarge` at the write step. No partial or unretired record remained. Both retries matched all bytes. See the [native tests](../../crates/glitchpad-host/src/source/persistence.rs).
- In a separate Linux host probe, a 63 MiB filler on a private 64 MiB tmpfs forced `StorageFull` for both 2 MiB writes. The source and decoy survived, no copy appeared, and both retries matched the payload after releasing space. In an isolated harness using the [PDF decoder](../../crates/glitchpad-host/src/pdf_save.rs), a virtual address limit of the current size plus 1 MiB rejected a 16 MiB decoded payload with `ResourceLimit`. Removing the cap allowed an exact retry. These probes did not exhaust the workstation or test a whole-device Android memory shortage.

## Operational limits

Application startup schedules cleanup off the UI thread. The worker pauses between batches of 256 entries, keeps the directory cursor and reads at most 256 KiB per private record plus one overflow byte. The [first review](https://github.com/shruggietech/glitchpad/pull/313#discussion_r5118104874) identified starvation after a full batch of retained records. A 257-entry regression reproduced the failure and now checks continued progress without disturbing the preceding files. A locked record, missing creation time, identity mismatch, inaccessible parent or redirect prevents reclamation. Active private recovery remains separate. Untracked historical files, storage that cannot establish ownership, a process exiting before registration of an empty stage and concurrent filesystem changes during the final native pathname operation are outside the restart guarantee. An unavailable profile prevents the application from writing an untracked named payload. Standalone source registries without an application profile have no restart service.

The PR records checks for the pushed revision, native package evidence, review and remaining manual work. Provider truncation models a short readback after a real write. A file size ceiling, application byte budget and injected I/O errors each test different conditions.
