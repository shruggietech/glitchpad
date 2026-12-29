# Document revision model

A mark has a stable name within its page, kind, bounds in PDF user units, content, color, opacity and size. Stroke samples and selection rectangles follow the bounds. A placed image owns its PDF appearance and optionally a linked description. Only raster insertion and text appearance generation require fresh pixels. A draft belongs to a session revision. Cancel drops it. Applying a valid draft creates one immutable S060 snapshot with unchanged page identities. Reopening reconstructs the list from document objects.
