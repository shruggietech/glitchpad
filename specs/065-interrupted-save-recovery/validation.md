# S065 verification

## Pre-implementation review

FR01 and FR02 map to T003-T004. FR03 maps to T005-T007. FR04 maps to T007-T008. All three stories have independent checks. No blocking specification or constitution conflicts. Failure injection does not measure process memory or prove manual platform parity. Review the final commit and artifacts on the PR.

## Local observations

- In the validation container the pre-change subprocess test found three directory entries after exit where the original and a decoy accounted for two. With unnamed staging the same volume retains only those two entries after writing a 1024-byte prefix. Retry publishes the complete bytes.
- The host suite injects storage-full, permission and allocation errors after a successful prefix. It checks cleanup, concurrent work, decoys and retry separately from actual termination. The desktop source suite has 16 passing tests and Linux recovery has seven. Run the budget test serially to observe process RSS with the decoded output alive. These samples exclude the renderer and do not establish peak usage.
- The Android fixture admits the write, denies readback, checks the warning and cleanup, then resumes the existing successful provider journey. Both installed profiles must confirm the new path.
- Existing locked packages supply the Linux file-descriptor link, named-file identity and exclusive move. The Linux anonymous-file feature also applies to existing atomic private state and recovery writers. A working procfs is needed to link an anonymous inode. On named fallback filesystems normal errors run cleanup, while termination can leave a sibling. Unix staging starts owner-only. Windows inherits directory permissions. A successful save is not evidence of crash cleanup on these filesystems.

The corrected workflow passed `cargo xtask check` in the project container (284 Rust tests, 771 frontend tests, 73 site browser tests, 123 validation checks and the remaining project gates). The packaged reference working-set test retained its existing explicit skip. The earlier run caught a YAML error in a Rust test filter before publication. A folded command fixed parsing. The serial run passed all 14 focused tests. Linux host RSS was 30,879,744 bytes before the 16 MiB decode and 48,336,896 with the decoded bytes resident. For the subsequent 8 MiB case both samples were 48,615,424 bytes.

## Release dependency

Keep [#236](https://github.com/shruggietech/glitchpad/issues/236) open for outstanding platform evidence. Revisit #237, #227 and #7 only against a qualifying build. [#66](https://github.com/shruggietech/glitchpad/issues/66) retains other package-flow obligations. #239 remains independent. Published v0.6.0 does not include this change.
