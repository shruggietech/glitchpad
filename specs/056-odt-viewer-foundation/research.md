# Research and decisions

- 2026-12-26. The [OpenDocument 1.4 package specification](https://docs.oasis-open.org/office/OpenDocument/v1.4/os/part2-packages/OpenDocument-v1.4-os-part2-packages.html) and technical specification §21 require a defined subset. Use Rust zip with stored and deflated entries and quick-xml with namespace resolution. Mammoth is an OOXML converter. Adapting ODT to OOXML would lose package provenance and introduce a second conversion.
- Use the host's revision-bound reader on both platforms. Reusing the JS DOCX worker for native ODT input would duplicate a potentially 128 MiB payload. Returning inert data lets the renderer reuse focus, navigation and decode budgets without handing the parser source authority.
- Use the existing office sanitizer and rendering allowlist for both formats. Hardcoded OOXML metadata, labels and parser provenance stay format-specific. Separate document components would duplicate navigation and lifecycle handling.
- A dialog selection can admit an ODT candidate. Keep system associations and Android intents gated. The existing hosted Linux path is required here because Docker is offline and WSL lacks the pinned tools.
