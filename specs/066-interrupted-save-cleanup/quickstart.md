# Verification

1. In the repository validation container run `pnpm install --frozen-lockfile`, then `cargo test -p glitchpad-host --locked --lib -- --test-threads=1 --show-output source::persistence:: pdf_save::tests::`.
2. Confirm a one-KiB abrupt exit before publication for replacement and copy, restart cleanup, preservation of live and substituted files, and a complete retry. Repeat with a forced named file on Linux and the normal platform backend.
3. Run `pnpm --dir apps/glitchpad exec vitest run src/App.test.tsx` and `cargo xtask check`. Inspect the installed Android provider journey on both APIs. A truncated readback must fail before a verified retry.
4. On an isolated installed desktop, edit text, use keyboard Save As, cancel and retry. Check the untouched source and exact new bytes. Verify saved PDFs independently with qpdf and Poppler. Keep physical or manual coverage separate from automated interaction.
