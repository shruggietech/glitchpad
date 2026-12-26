# S056 data model

- Source identity consists of the live source grant, request ID and expected revision. Pending work transitions to a verified document, a typed refusal or cancellation. A stale operation cannot publish a contribution.
- A document holds a tree, bounded media in reference order, a format version, counts, typed properties and categorized omissions. IDs are document-local. References are fragments, validated user actions or embedded media slots.
- Properties carry name, type, source and value. Sensitive values require confirmation to copy. Counts and warnings have bounded inspector slots. Closing or changing the document drops facts, decoded URLs and pending work.
