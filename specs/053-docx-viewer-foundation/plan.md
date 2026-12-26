# S053 implementation plan

## Decision and scope

Target #83–#87 in one unreleased reader. Keep file ownership in the existing Rust host on Windows, Linux, macOS and Android. Reuse the revision-checked range reader and bounded Android temporary cache for non-seekable documents. Terminate a per-document conversion worker on disposal. Check the central directory before inflating, validate XML and relationships before passing a fresh allowlisted archive to Mammoth, then sanitize semantic output. Render nodes through React and send only bounded raster bytes through the existing image decoder. Reuse the inspector catalog and explicit external-link gateway.

## Constitution check

P1 keeps controls contextual. P2 and P4 require local data, allowlisted parts and no worker network. P3 uses one model and shared WebView UI. P5 records a delta without release registration. P6 requires licensed examples, hostile fixtures and real browser checks. P7 keeps ODT, activation and conformance out. P8 requires auditing new packages, their licenses and notices.

## Delivery

Use the installed Spec Kit scripts and hosted Linux validation because Docker is offline and WSL lacks the toolchain. Run focused tests, production worker/browser smoke, package, policy, docs and normal CI. Use one PR with per-issue evidence. Stop unmerged after no more than two external review rounds.
