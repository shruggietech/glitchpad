# Verification guide

Use the repository validation image, frozen pnpm install, qpdf and Poppler. Run `node --test scripts/pdf-writer.test.mjs`, `pnpm check:frontend` and `cargo xtask check`.

1. Open a rotated PDF, select a phrase, highlight it, add text, a drawing and an anchored Unicode comment. Jump from the list, move, undo, redo, save and edit again. Inspect appearance independently.
2. Place a transparent raster, edit a description after reopening, switch to decorative and unset, delete and undo. Merge, reorder and export the page. Inspect the image and structure references independently.
3. Repeat with keyboard, touch, pen and screen readers on isolated Windows, Linux, macOS and Android installations. Cancel a stroke and picker, revoke access and interrupt a save. Verify the original file and recovery behavior. Record actual and pending evidence separately.
