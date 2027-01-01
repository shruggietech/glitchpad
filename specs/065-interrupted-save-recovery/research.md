# Decisions

The [S064 observation](https://github.com/shruggietech/glitchpad/issues/236#issuecomment-8279241230) separates ordinary failure with cleanup from termination without destructors. The replacement library already supports Linux unnamed temporary files. Keep the same-directory rename and guard. A create-only copy requires an exclusive link or no-replace move that fails on collision, since renaming over the selected path can destroy another writer's work.

Do not sweep by age, extension or random-looking name. A directory can contain concurrent saves and user-owned lookalikes. On named fallback filesystems record the residual risk after abrupt termination. Do not promise deletion without ownership evidence.

Android has a separate contract. An empty writable provider document can fail readback after sync. Report an uncertain destination, retain edits, attempt cleanup of the started write and test the next successful save. Check decoded size even when adjacent lengths have identical Base64 lengths.

Independent desktop and provider reviews identified missing native host test execution and a reusable denied-read provider fixture. Use both. Fault injection covers propagation. Resource exhaustion and process memory measurements require separate observations.
