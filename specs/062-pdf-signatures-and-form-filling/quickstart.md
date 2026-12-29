# S062 validation guide

Use the pinned validation environment, run `pnpm install --frozen-lockfile`, `cargo xtask check`, `node --test scripts/pdf-writer.test.mjs` and `node scripts/check-pdf-runtime.mjs` after building. Use generated inputs only.

1. Choose **More PDF tools → Fill, sign and mark up** and create typed, drawn and imported signatures. Preview, retry and position using keyboard, touch and pen at zoom and on rotated pages. Check focus and accessible labels with a screen reader. Undo and redo each placement.
2. Save two entries, leave one unsaved, restart and verify exactly two. Rename, replace, reuse and delete. Verify existing documents are unchanged. Exercise interrupted storage and inaccessible or stale records.
3. Fill text, checks, radios and choices, then add a signature, note and described image. Rearrange pages and save a copy. Reopen in Glitchpad and Poppler. Check searchable content, field values, appearances, links and descriptions with qpdf. Exercise recovery and refused edits on signed, encrypted and unsupported forms.
4. Record platform and reader versions, hashes and unrun steps under #236. Use isolated native runners for interactive checks.
