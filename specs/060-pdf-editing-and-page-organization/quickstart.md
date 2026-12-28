# Verification guide

1. Run the Rust recovery and native source tests, frontend tests and production build in the validation container. Run the PDF contract fixture and browser runtime checks with independent PDF tooling installed.
2. Open a labeled PDF. Reorder nonadjacent pages by drag and buttons. Undo, redo, remove and undo. Insert two PDFs at a chosen boundary. Inspect search, labels and content. Save, reopen in two readers and repeat with a separate range export.
3. Exercise read-only and revoked access, conflict, cancelled destinations, interrupted writes and unsupported structure. Confirm retained edits, unchanged original and no false receipt.
4. Wait for private snapshot, terminate and restart. Accept as detached, save a new copy, verify matching cleanup. Repeat with corruption, expiry and quota pressure. Check keyboard, touch and screen reader paths on desktop and Android. Record platform gaps explicitly.
