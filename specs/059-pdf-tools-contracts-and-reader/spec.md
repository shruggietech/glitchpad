# S059 • PDF tools contracts and reader

**Feature branch** `059-pdf-tools-contracts-and-reader` · 2026-12-28 · Unreleased, targeting v0.6.0 · [Epic 227](https://github.com/shruggietech/glitchpad/issues/227)

## User scenarios and independent acceptance

### US1 (P1) • Trust a future edit (#228)

An author needs clear guarantees about which changes can be saved and recovered. Given a read-only PDF, editing a supported copy must preserve the original and offer Save As. When permissions or a dynamic form prevent editing, disclose the limitation before accepting changes. Review the decision matrix and exercise the contract fixtures independently.

### US2 (P2) • Read and present (#234)

Given mixed, rotated pages with an odd last sheet, switch axis and layout from a search result. Page, selection, zoom and navigation targets stay aligned. Present, advance by keyboard or touch, jump and exit. The previous reading view and focus return. Interrupt by hiding or rotating the window. No PDF change or unsaved prompt results.

### US3 (P2) • Inspect and extract (#235)

Given a PDF with bookmarks and two attachments, use one dismissible details surface to follow a bookmark, inspect facts and save a chosen attachment locally. The exported bytes match that item. Cancelling or denying access leaves the parent open and unmodified. Empty, encrypted, malformed and over-budget cases are distinguishable.

## Requirements

- FR01 Map all eight requested outcomes to contracts, child issues, license and capability evidence and tests. Define page and annotation identity, history, conflicts, save, recovery, source authority, remapping, encryption, forms and numeric limits before building reader features.
- FR02 Support vertical and horizontal reading, single pages, continuous flow and facing pages with optional separate cover. Keep session-local state and synchronize thumbnails, search, destinations, links, text and annotation coordinates. Preserve bounded virtualization and suspended-tab disposal.
- FR03 Fullscreen presentation must provide previous, next, direct page and obvious exit actions. Escape, native exit, rotation, resize and lifecycle changes must preserve or restore logical position, zoom, selection and focus. Provide an explicit fallback when the host denies fullscreen.
- FR04 Combine document outline, typed properties with availability and provenance, and embedded file metadata in one contextual surface. Refresh on source revision. Support keyboard, touch, screen readers and reduced motion throughout.
- FR05 Allow only explicit individual Save As through desktop or Android provider authority. Bound directory traversal, count, expansion and output before allocation. Handle collisions, reserved names, hostile metadata, malformed streams, cancellation and revoked grants without launching files, actions, scripts or remote requests.
- FR06 Keep all flows offline on Windows, macOS, Linux and Android. Never mutate source bytes, dirty state or history in US2 or US3.

## Edge cases and entities

A reading session belongs to one source revision. Pages have independent sizes and rotations. A spread can have a single member. A destination belongs to a page. Attachment names need not be unique. A stale export must never silently select another item. Large coordinates, cache pressure and hostile name trees require bounded fallback.

## Success criteria

SC1 accounts for 8/8 outcomes and zero blocking inconsistencies. SC2 reaches first, middle and last pages under all advertised view modes within existing memory ceilings. SC3 restores the prior session after presentation. SC4 compares the chosen output digest and unchanged original, with zero implicit launches or network access. Record automated evidence and name any outstanding native checks separately.

## Assumptions and scope

This dated future amendment to technical specification §20 supersedes the editing, signature and modification exclusions for the approved future tools only. The v0.5.0 record remains unchanged. Issues #77, #80 and #82 remain the reading, metadata and activation baseline. S059 implements US2 and US3. Editing persistence, authoring, combined qualification and release activation belong to #229–233 and #236–237.

## Clarifications

### Session 2026-12-28

- Q. Does presentation change the reading position? A. Keep a separate presentation page and restore the original reading position on exit.
- Q. What does export authorize? A. Only a new selected destination for one file. Never replace or rebind the parent.
- Q. Does attachment support permit embedded actions? A. No. Only list and save local embedded bytes.
