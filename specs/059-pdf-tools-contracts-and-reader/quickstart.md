# S059 validation guide

Run `pnpm install --frozen-lockfile`, `node --test scripts/pdf-tools-contract.test.mjs scripts/prepare-pdf-assets.test.mjs`, `pnpm check:frontend` and `cargo xtask check` in the validation environment. Use the composed reading journey from CI. Record any gaps in validation.md.

## Acceptance matrix

Repeat the following on Windows (keyboard/Narrator), macOS (VoiceOver), Linux (Orca) and Android (touch/TalkBack, SAF). Include reduced motion and narrow windows. Use the mixed PDF, an odd rotated document, a 10,000-page fixture and reduced cache.

1. FR01 / #228. Trace each outcome and test the decision fixtures. Before #229 activation, save an edited read-only copy, reopen independently, force a crash and conflict, and verify unsupported permissions, encrypted and form cases. Defer authoring UI qualification to each named child.
2. FR02 / #234. Select text, follow an outline, find a match, use thumbnails and inspect link alignment. Exercise both axes, one page, continuous, pairs and separate cover. Visit first, middle and last. Rotate, resize, zoom, scroll and switch tabs. Check index, selection, target alignment, suspension and 200 MiB desktop / 96 MiB Android surface ceilings.
3. FR03 / #234. Present, navigate by buttons and keys, enter a page, exit via control, Escape and system exit. Interrupt, background, resume and deny fullscreen. Confirm no keyboard trap and restoration of reader page, zoom, scroll and focus.
4. FR04–06 / #235. Check empty and populated details, refresh after revision and verify availability and provenance. Export one of two same-name files to a fresh destination. Compare SHA-256 to the chosen bytes and verify unchanged parent digest and dirty state. Test malformed and encrypted entries, expansion overflow, missing grants, cancellation, alias and reserved names, revoked provider and failed write. Confirm no file launch, script, embedded action or network request.
