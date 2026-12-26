# DOCX compatibility corpus

These original Apache-2.0 fixtures model Word 2007, 2010 and 2013 compatibility modes 12, 14 and 15. They exercise OOXML Transitional features and do not establish coverage of Microsoft Office exports or page layout. The [repository license](../../LICENSE) applies.

Run `node scripts/generate-docx-corpus.mjs` to compare the exact ZIP bytes and manifest. Add `--write` only to deliberately update them. The semantic test covers all profiles on both resource policies. The native probes use the last profile and require visible heading geometry, notes, an embedded image, table text, search and focus transfer. Revisions and an unsupported equation exercise preservation of adjacent content. The browser checks cover accessible names, keyboard and touch interaction, omitted media, cancellation and network isolation.
