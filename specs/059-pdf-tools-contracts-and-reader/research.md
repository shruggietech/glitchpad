# PDF tools reuse decision • 2026-12-28

## Evidence and choice

Retain [Mozilla PDF.js 6.5.438](https://github.com/mozilla/pdf.js/tree/0a4153349) from the locked `pdfjs-dist` package. The installed legacy display and worker identify build `0a4153349`. Coordinates below refer to its unminified `legacy/build/pdf.mjs` (D), `legacy/build/pdf.worker.mjs` (W), and `legacy/web/pdf_viewer.mjs` (V). The distribution's `types/src/display/api.d.ts` declares both save (1124) and extraction (1163). Inspection proves available code paths. Preservation, UI portability and interoperability require the fixtures below.

| Owner outcome | Evidence and licensing group | Decision and remaining proof |
| --- | --- | --- |
| Organize pages #230 | D22933, D23945, W68374 PDFEditor and W71378 ExtractPages (A) | Probe multi-source pageInfos and indices for reorder, delete, merge and export. The worker can reject XFA and return no result. Verify links, forms, shared objects, tagging and page order after reopen. |
| Save signatures #232 | D32511 SignatureExtractor, D33159 SignatureEditor, W59385 (A) | Candidate visible appearances. Supply local opt-in library and accessible alternatives. Test typed, image and drawn examples after restart. |
| Add notes #231 | D10670 Comment, D8694 AnnotationEditorUIManager (A) | Internal editor state alone cannot establish interoperable comments. Verify anchor, author text and editable note objects after round trip. |
| Mark up #231 | D28505 FreeTextEditor, D30959 HighlightEditor, D32253 InkEditor, W59330–59455 (A) | Probe annotation storage and appearances. Verify Unicode, quads and strokes at all rotations. |
| Insert accessible images #233 | D10411 AltText, D33507 StampEditor, D34095, W71468 SaveDocument (A) | Structure tree updates are conditional. Require independent inspection of editable Alt, artifact and unset semantics. |
| Layouts #234 | V13008 PDFViewer, V6318 PDFLinkService (B) | Use existing virtualized Glitchpad viewport and destination handling. Check odd spreads, cover and mixed pages. |
| Present #234 | V13008 viewer (B), browser integration (C) | Keep host lifecycle and accessible controls local. Test native exit and interruption. |
| Details #235 | D22895 getAttachments and existing getMetadata/getOutline (A) | Restrict attachment processing inside the worker before returning data. Verify exact selected bytes, budget refusal and no execution. |

### Distribution boundaries

- A. Existing Mozilla display/worker code, Apache-2.0 per package LICENSE and file headers. Retain headers, [NOTICE](../../NOTICE), Apache terms and platform THIRD_PARTY_NOTICES.txt including existing CMap, symbol font and decoder notices. Mark local worker modifications prominently. Editor internals are version-specific, never a stable host ABI.
- B. Generic viewer reference only, under its own Apache-2.0 header. No imported viewer shell, CSS or bundled localization. Keep existing pinned BrandBuilder recipes and AppFrame.
- C. Firefox preferences, privileged services, ML assistance, signature storage and browser-only integration have no assumed redistribution permission or runtime availability here. No Firefox files copied. Any future import requires a per-file license, provenance and distribution review.

No new engine or writer package. Reusing the existing worker avoids a second parser and duplicate payload. D23926 calls SaveDocument and resets its modified flag even on rejection. Keep history and commit receipts independent. The optional `printToPDF` appearance callback is Firefox-only (api.d.ts lines 1116–1124). Test generic output without that service, especially Unicode text and signatures. The built-in writer and page extractor cover the first experiments, including AcroForm via D22951 getFieldObjects, D13070 AnnotationStorage and W71468. If representative #229 fixtures lose fidelity, block that write and evaluate a compatible writer for the specific gap before enabling it. Do not resolve failure by flattening.

For upgrades, update the lock, engine version, upstream hash in [asset preparation](../../scripts/prepare-pdf-assets.mjs), patch anchors and notices together. Review package deltas, run worker fixtures, runtime journeys, native adapters and the #229–236 preservation cases. No upstream change is automatically trusted.

## S059 fixture evidence

[Five executable probes](../../scripts/pdf-tools-contract.test.mjs) passed with the locked generic distribution on 2026-12-28. Extraction merged two generated pairs into four interleaved pages with the expected unique widths on reopen. Saving an editable text widget preserved the updated field value, appearance text and document title on reopen. Node warned about missing standard font data and OffscreenCanvas. Appearance pixels, independent reader fidelity and WebView parity remain unverified. The other three probes exercise decision tables for scoped save receipts, copy authority and recovery integrity. They supply examples for #229, with no native write or recovery claim.
