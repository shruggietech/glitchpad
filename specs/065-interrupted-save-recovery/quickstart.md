# Verification

1. In the project validation container install the frozen workspace and run `cargo test -p glitchpad-host --lib --locked -- --test-threads=1 --show-output source::persistence:: pdf_save::tests:: source::tests::stale_session_and_oversized_payloads_fail_before_replacement`.
2. Run `cargo test -p glitchpad-host --test desktop_source_conformance --test recovery_conformance --locked` and `cargo xtask check`.
3. Inspect the three native desktop runs and both Android provider runs. Verify a failed copy, retained edits, a successful retry and independent output checks.
4. With a disposable installed Linux profile edit a copy of s063-form.pdf, wait for private recovery, limit output files to 1024 bytes, save, terminate and compare the source hash and directory. Remove the limit by restarting normally and check recovery and retry. Record filesystem support, platform, package digest and observations separately from injected errors.
