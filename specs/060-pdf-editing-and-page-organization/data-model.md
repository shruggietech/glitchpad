# PDF edit session

- An immutable snapshot holds a node ID, stable ordered page IDs and verified PDF bytes. The original uses a local namespace. Insertions allocate a new namespace even when a document is chosen twice.
- History version 1 stores nodes, cursor, independent committed ID and base digest. Compare identities to derive dirty state. Undo and redo advance tab revision, branching discards redo and successful save moves the checkpoint. Evict oldest history with notice under the S059 transaction and retained-byte limits.
- An operation captures tab ID, revision and abort signal. Only a matching completion may update the tab. Imports and selection exports never acquire its authority.
- Recovery stores the materialized current node and digest, without a reusable signature library, passwords, paths or permissions. Restore as a detached dirty document with Save As only. Never replay against a changed source.
