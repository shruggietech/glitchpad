# Save states

- Input holds bounded bytes, a session revision, destination authority and any expected external revision.
- Pending owns an open file or a newly selected provider document. Only the current operation may discard it.
- Rejected means no successful receipt. Retain the edit and its recovery state. A started provider write can leave uncertain output.
- Committed means replacement or exclusive installation finished. A parent sync failure downgrades durability.
- Verified means the readback and revision checks required by that operation passed. A recovered copy never inherits overwrite authority.

No serialized data or recovery schema changes.
