# Verification

1. Use the repository validation environment and frozen dependencies. Run the app recovery tests and the desktop host unit suite.
2. Run `python3 scripts/test-save-pressure.py` in the disposable Linux validation container with a private 64 MiB `/dev/shm`, or use the native pressure step on isolated CI runners. Confirm measured free space before failure, unchanged bytes, no partial output, released storage and exact retry. Inspect memory results by mechanism.
3. Inspect installed Android API 24 and 36 evidence for source preservation, provider refusal, truncation, removal, live allocation and verified retry.
4. Run `cargo xtask check`. On fresh artifacts verify the hashes, edited PDFs and keyboard-only recovery. Report manual gaps separately.
