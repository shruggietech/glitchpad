# Unreleased delta for issues 236 and 66

The [file lifecycle contract](../../../docs/glitchpad-technical-specification.md) retains atomic same-directory replacement, conflict refusal, exclusive new copies, private recovery and truthful durability. A desktop restart checks outstanding named saves without searching user directories. Cleanup must match the original native identities, reject links or redirects, and skip locked or ambiguous records. Historical temporary names alone confer no authority. No URI cleanup runs on desktop.

Ctrl or Command with Shift and S selects Save As on an editable text document. Cancellation must preserve the edit and original bytes. Provider write verification includes output length and exact bytes. Users must be able to retry an unverified save.
