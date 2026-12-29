# Design decisions • 2026-12-28

- Use a described stamp with its own normal appearance for each visible signature. Reuse S061 raster conversion and structure association. Flattening would lose editable placement. Certificate signatures have different meaning.
- Update terminal AcroForm values and widget appearances on the disposable graph before extraction. The generic save probe covers text but cannot by itself guarantee complete writer readback. Reuse graph verification and validate reopened values. Button states belong to the group. Choice exports can differ from display text.
- Use a versioned app-local atomic file and check the expected revision under the host lock. Session recovery expires and web storage can be evicted or backed up. Android backup exclusions must cover the private directory. Keep the signature artwork in a placed document independent of the original asset.
