# S063 qualification

## Analysis • 2026-12-31

Five requirements mapped. FR01 and FR02 use T003–T005 and T009, FR03 uses T001–T002 and T006, FR04 uses T007–T008, FR05 uses T009. Both checklists pass. Constitution P1–P8 reviewed against plan and tasks. No unresolved conflicts, orphan tasks or critical ambiguity. Keep transient emulator loss distinct from verified state mismatch. A merge does not complete publication.

## Coverage on the candidate

| Outcome and issue | Repeatable checks and retained evidence |
| --- | --- |
| Session, save and recovery (#229) | pdf-tools-contract.test.mjs checks revision, integrity and changed work after provider receipts. Host PDF save tests cover conflict and interrupted replacement. The native output is s063-edited.pdf. |
| Page organization (#230) | pdf-writer.test.mjs covers remapped destinations and mixed inputs. check-pdf-outputs.mjs reads the exact order and searchable content of merged.pdf and exported.pdf. |
| Markup (#231) | Browser editing and writer tests cover editable text, highlights and paths in authored.pdf. The installed journey adds a note and exercises history. |
| Visible signatures (#232) | Browser library lifecycle and independent appearance checks in signed.pdf and edited.pdf. The installed journey places a typed signature. |
| Accessible images (#233) | Writer cases round-trip figure structure, pixels and alternative text through merge and export. Inspect authored.pdf with qpdf and Poppler. |
| Layout and presentation (#234) | Shared reading journey, browser compatibility receipts and native reading observations. |
| Details, outline and attachments (#235) | Shared panel journey and inert attachment byte and text preservation test. |
| Forms (#227, S062) | Field family tests and independent checks in signed.pdf. Verify the installed text field, note and signature in the same saved document. |

## Evidence boundaries

Use the generated corpus and refusal cases in pdf-writer.test.mjs, including encrypted, signed, malformed and oversized input. The Android reconnect regression initially failed on the exact unroot disconnect. The revised shell checks require reconnection, identity and radio readback. Keep the original reading, print, cancellation, lifecycle, recovery and resource checks. Inspect browser outputs with qpdf and Poppler and retain the source-bound native output hashes. Browser tests use controlled host responses. Android instrumentation selects a test provider destination programmatically.

T009 is external to this snapshot. Record exact CI, package profiles, attempts, hashes, size and exceptions in the pull request. Distinguish installed measurements from browser or unit tests. No new physical device, stylus, manual screen reader, reference host or per-platform disk and memory exhaustion result is asserted here. Keep #236 open for outstanding observations, #237 for release completion and #227 and #7 for subsequent publication and readback.
