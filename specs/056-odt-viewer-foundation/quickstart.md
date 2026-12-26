# S056 validation

Use the pinned Linux validation environment or an isolated hosted runner. Run `cargo test -p glitchpad-core odt`, `pnpm test`, `pnpm check:frontend`, `cargo xtask docs` and the PR matrix. Inspect the generated office fixture in the candidate.

1. Open the valid package offline. Verify headings, styles, search, internal links, confirmation before external navigation, table caption and spans, image alternatives, note and return.
2. Compare the inspector to the fixture, including document version, properties, provenance, redaction and omissions. Replace the source, cancel an open and close the tab. Expect no stale facts or images.
3. Exercise malformed and encrypted packages, rejected references, repeated content, missing or excessive images and revoked grants. Check deterministic reasons and no source mutation.
4. Repeat navigation by keyboard, touch and with a screen reader. Record what was actually run. Open a DOCX control and verify the Word labels and search remain intact.

## Production browser reproduction

In a hosted Linux checkout with the pinned dependencies installed and Chrome Headless Shell available, run the following commands. The second step produces an original Apache-2.0 semantic fixture and its matching native parse result. The browser substitutes host IPC and uses the built application.

```bash
mkdir -p /tmp/odt-reader
ODT_FIXTURE_OUT=/tmp/odt-reader cargo test --locked -p glitchpad-core --test odt
pnpm build
node scripts/check-app-layout.mjs --odt-fixtures /tmp/odt-reader
```

Expect two profiles with no automatic outbound requests or automated accessibility violations. Verify keyboard navigation and focus, touch search, note round trips, confirmed links, embedded image delivery and omission, metadata and narrow layout.
