# Unreleased persistence delta

This refines the [technical specification](../../../docs/glitchpad-technical-specification.md) for issues [236](https://github.com/shruggietech/glitchpad/issues/236) and [66](https://github.com/shruggietech/glitchpad/issues/66).

A partial Linux save on an unnamed-file capable volume has no directory entry during writing. Publication may briefly require a name for complete bytes. Named fallbacks retain normal error cleanup. Never delete a file based on its name alone during restart. Restrict new Unix staging to the owner. Preserve ordinary source permissions on replacement. A new copy must fail if another writer creates the destination.

Keep PDF limits of 16 MiB on desktop and 8 MiB on Android. A provider failure after writing must warn of potentially incomplete output and leave the edit available. No source URI, content or path enters diagnostics. Keep unsupported or unmeasured outcomes explicit.
