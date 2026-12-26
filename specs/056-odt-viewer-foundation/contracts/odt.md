# OpenDocument Text package subset 1

Target OASIS OpenDocument 1.4 Text. Require a stored first mimetype, a matching root manifest entry and declared content.xml. Support styles.xml, meta.xml, settings.xml and embedded image parts. Resolve expanded namespace names and named and automatic styles. Unknown markup has no rendering authority. Do not execute scripts, macros, embedded programs, formulas or external references. Preserve safe fallback text and count omissions. Reject encrypted, ambiguous, traversing and malformed required data.

Enforce 128 MiB compressed, 10,000 entries, 100:1 aggregate expansion, 512 MiB expanded desktop or 256 MiB Android, and at most 20 reference hops. Bound XML depth, elements, text, table repeats and image payloads before allocation. No entity declarations. Check cancellation between chunks and events.

Present paragraphs, headings, sections, lists, spans, bookmarks, breaks, explicit links, tables with headers and spans, inline images, footnotes and endnotes. Report missing optional content and unsupported structure. No layout, font or editing guarantee. Surface unavailable, changed, blocked, invalid, encrypted and limit failures separately.

## Recognition and limits

Use the filename or provider MIME only to route candidates. Accept UTF-8 XML and the common subset of content versions 1.0 through 1.4 with the OASIS namespace URIs. Require unambiguous ZIP32 local and central headers, a directory no larger than 4 MiB and stored or deflated entries. No symlinks, encoded or ambiguous part paths, external image references or entity declarations. An explicit link is only a navigation request. It must pass the shared target classifier and confirmation.

Each XML part has a 12 MiB ceiling. Limit the package to 100,000 XML elements, depth 48, at most 96 attributes per element and 128 active namespace bindings. Resolve style parents within 20 hops. Apply text emphasis, italics and underline from common and automatic styles. Unknown fields may preserve the inert displayed value. Treat view settings as properties only.

Restrict output to 50,000 work units and 4 MiB of charged text. Limit table nesting to four, row repeats to 1,024, column repeats and spans to 128, and total logical cell area to 20,000. Allow 128 distinct picture attempts, 4 MiB per encoded image, 24 MiB combined and 32 MiB decoded on Android or 64 MiB on desktop. Keep 64 property and 32 disclosure slots. Repeated content consumes the same limits as literal content.

## Host and presentation

The host command `parse_odt_source` accepts only source ID, expected revision and request ID. It reads with the current grant and checks cancellation and revision again before returning. The payload contains a neutral element/text tree, report and base64 media slots. No document-provided path crosses the command boundary. The office sanitizer runs before React constructs elements. Revocation and disposal discard late responses and release object URLs.
