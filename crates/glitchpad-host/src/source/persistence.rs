//! Conflict-safe desktop persistence primitives.

use std::fs;
use std::io::Write;
use std::path::Path;

use atomic_write_file::AtomicWriteFile;
use glitchpad_core::contracts::{CoreError, CoreErrorCategory};
use glitchpad_core::source::{DurabilityGuarantee, ExternalRevision};

use super::{identity::observe_revision, safe_io_error};

pub(super) fn platform_guarantee() -> DurabilityGuarantee {
    if cfg!(unix) {
        DurabilityGuarantee::AtomicFileAndDirectory
    } else {
        DurabilityGuarantee::AtomicFile
    }
}

pub(super) fn replace(
    path: &Path,
    bytes: &[u8],
    expected_revision: &ExternalRevision,
    guard: Option<&dyn Fn() -> Result<(), CoreError>>,
) -> Result<DurabilityGuarantee, CoreError> {
    replace_with_revision_check(path, bytes, expected_revision, |path| {
        if let Some(validate) = guard {
            validate()?;
        }
        observe_revision(path).map(|(_, revision)| revision)
    })
}

// A pending replacement never needs a visible directory entry while bytes
// are being written on Linux filesystems supporting O_TMPFILE.
fn prepare_replacement(
    path: &Path,
    permissions: fs::Permissions,
    write: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
) -> Result<AtomicWriteFile, CoreError> {
    let options = &mut AtomicWriteFile::options();
    #[cfg(unix)]
    {
        use atomic_write_file::unix::OpenOptionsExt as _;
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600).preserve_mode(false);
    }
    let mut pending = options
        .open(path)
        .map_err(|error| safe_io_error(&error, "save_open_temporary"))?;
    write(pending.as_file_mut())
        .and_then(|()| pending.flush())
        .map_err(|error| safe_io_error(&error, "save_write"))?;
    {
        // Never reintroduce privilege bits that a write would normally clear.
        #[cfg(unix)]
        let permissions = {
            use std::os::unix::fs::PermissionsExt;
            let mut permissions = permissions;
            permissions.set_mode(permissions.mode() & 0o1777);
            permissions
        };
        pending
            .set_permissions(permissions)
            .map_err(|error| safe_io_error(&error, "save_preserve_permissions"))?;
    }
    pending
        .sync_all()
        .map_err(|error| safe_io_error(&error, "save_sync_file"))?;
    Ok(pending)
}

pub(super) fn save_as(path: &Path, bytes: &[u8]) -> Result<DurabilityGuarantee, CoreError> {
    match observe_revision(path) {
        Ok((_, revision)) => replace(path, bytes, &revision, None),
        Err(error) if error.category == CoreErrorCategory::NotFound => {
            export_generated(path, bytes, None, || Ok(()))
        }
        Err(error) => Err(error),
    }
}

struct NamedCopy {
    path: std::path::PathBuf,
    handle: same_file::Handle,
}

impl NamedCopy {
    fn still_owned(&self) -> bool {
        fs::symlink_metadata(&self.path).is_ok_and(|metadata| metadata.is_file())
            && same_file::Handle::from_path(&self.path).is_ok_and(|handle| handle == self.handle)
    }
}

impl Drop for NamedCopy {
    fn drop(&mut self) {
        if self.still_owned() {
            let _ = fs::remove_file(&self.path);
        }
    }
}

// The first link to an unnamed inode must be exclusive. Committing an
// AtomicWriteFile here would replace a competing writer's destination.
enum PendingCopy {
    #[cfg(target_os = "linux")]
    Unnamed(fs::File),
    Named(NamedCopy),
}

impl PendingCopy {
    fn open(parent: &Path) -> std::io::Result<Self> {
        #[cfg(target_os = "linux")]
        {
            use nix::{
                errno::Errno,
                fcntl::{OFlag, open},
                sys::stat::Mode,
            };
            let flags = OFlag::O_TMPFILE | OFlag::O_WRONLY | OFlag::O_CLOEXEC;
            match open(parent, flags, Mode::S_IRUSR | Mode::S_IWUSR) {
                Ok(fd) => return Ok(Self::Unnamed(fd.into())),
                Err(Errno::EOPNOTSUPP | Errno::EISDIR) => (),
                Err(error) => return Err(error.into()),
            }
        }
        Self::named(parent)
    }

    fn named(parent: &Path) -> std::io::Result<Self> {
        let temporary = parent.join(format!(".glitchpad-export-{}.tmp", uuid::Uuid::new_v4()));
        let mut options = fs::OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let file = options.write(true).create_new(true).open(&temporary)?;
        Ok(Self::Named(NamedCopy {
            path: temporary,
            handle: same_file::Handle::from_file(file)?,
        }))
    }

    fn prepare(
        mut self,
        write: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
    ) -> Result<Self, CoreError> {
        let file = match &mut self {
            #[cfg(target_os = "linux")]
            Self::Unnamed(file) => file,
            Self::Named(copy) => copy.handle.as_file_mut(),
        };
        write(file)
            .and_then(|()| file.flush())
            .and_then(|()| file.sync_all())
            .map_err(|e| safe_io_error(&e, "image_export_stage_write"))?;
        Ok(self)
    }

    fn install(&self, path: &Path) -> std::io::Result<()> {
        match self {
            #[cfg(target_os = "linux")]
            Self::Unnamed(file) => {
                use nix::{
                    fcntl::{AT_FDCWD, AtFlags},
                    unistd::linkat,
                };
                use std::os::fd::AsRawFd;
                let fd = format!("/proc/self/fd/{}", file.as_raw_fd());
                linkat(
                    AT_FDCWD,
                    fd.as_str(),
                    AT_FDCWD,
                    path,
                    AtFlags::AT_SYMLINK_FOLLOW,
                )?;
                Ok(())
            }
            Self::Named(copy) if copy.still_owned() => {
                // Use the platform's exclusive move when available, including
                // on volumes without hard links. NamedCopy owns cleanup.
                let mut staging = tempfile::TempPath::try_from_path(&copy.path)?;
                staging.disable_cleanup(true);
                staging.persist_noclobber(path).map_err(|error| error.error)
            }
            Self::Named(_) => Err(std::io::ErrorKind::AlreadyExists.into()),
        }
    }
}

pub(super) fn export_generated<F: Fn() -> Result<(), CoreError>>(
    path: &Path,
    bytes: &[u8],
    destination: Option<&ExternalRevision>,
    validate: F,
) -> Result<DurabilityGuarantee, CoreError> {
    if let Some(revision) = destination {
        return replace_with_revision_check(path, bytes, revision, |path| {
            validate()?;
            observe_revision(path).map(|(_, revision)| revision)
        });
    }
    // Publication must fail if another writer creates the chosen name.
    let parent = path.parent().ok_or_else(|| {
        CoreError::new(
            CoreErrorCategory::InvalidInput,
            "The export destination has no parent",
            false,
            true,
        )
    })?;
    let pending = PendingCopy::open(parent)
        .map_err(|e| safe_io_error(&e, "image_export_stage"))?
        .prepare(|file| file.write_all(bytes))?;
    validate()?;
    pending.install(path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            CoreError::new(
                CoreErrorCategory::Conflict,
                "The export destination was created by another writer",
                true,
                true,
            )
        } else {
            safe_io_error(&e, "image_export_commit")
        }
    })?;
    // Some filesystems defer sync of an unnamed file until it has a link.
    // Publication is already visible, so only downgrade the durability receipt.
    #[cfg(target_os = "linux")]
    if let PendingCopy::Unnamed(file) = &pending
        && file.sync_all().is_err()
    {
        return Ok(DurabilityGuarantee::AtomicFile);
    }
    drop(pending);
    #[cfg(unix)]
    if sync_parent_after_commit(path).is_err() {
        return Ok(DurabilityGuarantee::AtomicFile);
    }
    Ok(platform_guarantee())
}

fn replace_with_revision_check<F>(
    path: &Path,
    bytes: &[u8],
    expected_revision: &ExternalRevision,
    observe_destination: F,
) -> Result<DurabilityGuarantee, CoreError>
where
    F: FnOnce(&Path) -> Result<ExternalRevision, CoreError>,
{
    #[cfg(unix)]
    let sync_parent_directory = sync_parent_after_commit;
    #[cfg(not(unix))]
    let sync_parent_directory = |_path: &Path| Ok(());
    replace_with_revision_check_and_parent_sync(
        path,
        bytes,
        expected_revision,
        observe_destination,
        sync_parent_directory,
    )
}

fn replace_with_revision_check_and_parent_sync<F, S>(
    path: &Path,
    bytes: &[u8],
    expected_revision: &ExternalRevision,
    observe_destination: F,
    sync_parent_directory: S,
) -> Result<DurabilityGuarantee, CoreError>
where
    F: FnOnce(&Path) -> Result<ExternalRevision, CoreError>,
    S: FnOnce(&Path) -> Result<(), CoreError>,
{
    let original = fs::metadata(path).map_err(|error| safe_io_error(&error, "save_metadata"))?;
    let pending = prepare_replacement(path, original.permissions(), |file| file.write_all(bytes))?;
    if observe_destination(path)? != *expected_revision {
        return Err(CoreError::new(
            CoreErrorCategory::Conflict,
            "The external source changed while the replacement was prepared",
            true,
            true,
        ));
    }
    pending.commit().map_err(|error| {
        CoreError::new(
            CoreErrorCategory::PartialWritePrevented,
            "The replacement did not complete; the original source was preserved",
            true,
            true,
        )
        .with_context("operation", "save_commit")
        .with_context("error_kind", format!("{:?}", error.kind()))
    })?;

    // The file replacement has already committed. A late directory-sync failure
    // must not claim that the original was preserved, so truthfully downgrade
    // the receipt while keeping the caller's dirty/recovery coverage intact.
    Ok(if sync_parent_directory(path).is_ok() {
        platform_guarantee()
    } else {
        DurabilityGuarantee::AtomicFile
    })
}

#[cfg(unix)]
fn sync_parent_after_commit(path: &Path) -> Result<(), CoreError> {
    let parent = path.parent().ok_or_else(|| {
        CoreError::new(
            CoreErrorCategory::InvalidInput,
            "The source does not have a parent directory",
            false,
            false,
        )
    })?;
    let directory =
        fs::File::open(parent).map_err(|error| safe_io_error(&error, "save_open_parent"))?;
    directory
        .sync_all()
        .map_err(|error| safe_io_error(&error, "save_sync_parent"))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::source::tests::TemporarySource;

    #[test]
    fn partial_writes_fail_cleanly_and_allow_retry() {
        use std::io::ErrorKind;
        for (kind, category) in [
            (ErrorKind::StorageFull, CoreErrorCategory::StorageFull),
            (ErrorKind::OutOfMemory, CoreErrorCategory::Unavailable),
            (
                ErrorKind::PermissionDenied,
                CoreErrorCategory::PermissionRevoked,
            ),
        ] {
            for original in [b"%PDF-original".as_slice(), b"plain text"] {
                let source = TemporarySource::new(original);
                let path = source.path();
                let parent = path.parent().unwrap();
                let copy = parent.join("copy");
                let active = PendingCopy::named(parent)
                    .unwrap()
                    .prepare(|file| file.write_all(b"other save"))
                    .unwrap();
                let fail = |file: &mut fs::File| {
                    file.write_all(&[b'x'; 1024])?;
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::PermissionsExt;
                        assert_eq!(file.metadata()?.permissions().mode() & 0o077, 0);
                    }
                    Err(std::io::Error::from(kind))
                };
                let permissions = fs::metadata(path).unwrap().permissions();
                let error = prepare_replacement(path, permissions, fail).err().unwrap();
                assert_eq!(error.category, category);
                for pending in [PendingCopy::open(parent), PendingCopy::named(parent)] {
                    let error = pending.unwrap().prepare(fail).err().unwrap();
                    assert_eq!(error.category, category);
                }
                assert_eq!(fs::read(path).unwrap(), original);
                assert!(!copy.exists());
                assert_eq!(fs::read_dir(parent).unwrap().count(), 2);
                active.install(&copy).unwrap();
                drop(active);
                assert_eq!(fs::read(&copy).unwrap(), b"other save");
                save_as(path, b"retry").unwrap();
                assert_eq!(fs::read(path).unwrap(), b"retry");
            }
        }
    }

    #[test]
    fn substituted_staging_path_is_neither_published_nor_deleted() {
        let source = TemporarySource::new(b"original");
        let parent = source.path().parent().unwrap();
        let pending = PendingCopy::named(parent)
            .unwrap()
            .prepare(|file| file.write_all(b"ours"))
            .unwrap();
        let staging = fs::read_dir(parent)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|path| path != source.path())
            .unwrap();
        fs::rename(&staging, parent.join("moved")).unwrap();
        fs::write(&staging, b"unrelated").unwrap();
        let target = parent.join("destination");
        assert!(pending.install(&target).is_err());
        drop(pending);
        assert!(!target.exists());
        assert_eq!(fs::read(staging).unwrap(), b"unrelated");
    }

    #[test]
    fn copy_never_replaces_a_concurrent_creation() {
        let source = TemporarySource::new(b"original");
        let copy = source.path().with_extension("pdf");
        let error = export_generated(&copy, b"ours", None, || {
            fs::write(&copy, b"theirs").unwrap();
            Ok(())
        })
        .unwrap_err();
        assert_eq!(error.category, CoreErrorCategory::Conflict);
        assert_eq!(fs::read(&copy).unwrap(), b"theirs");
        assert_eq!(fs::read_dir(copy.parent().unwrap()).unwrap().count(), 2);
    }

    #[test]
    fn interrupted_save_preserves_source_and_checks_residue() {
        use std::process::{Command, Stdio};

        // Terminate without running destructors after the first KiB. Neither
        // a failed write returning normally nor a panic models this case.
        const CHILD: &str = "GLITCHPAD_S065_CHILD";
        if let Some(path) = std::env::var_os(CHILD) {
            let path = Path::new(&path);
            let interrupt = |file: &mut fs::File| {
                file.write_all(&[b'x'; 1024])?;
                std::process::exit(65)
            };
            if path.exists() {
                let permissions = fs::metadata(path).unwrap().permissions();
                prepare_replacement(path, permissions, interrupt).unwrap();
            } else {
                PendingCopy::open(path.parent().unwrap())
                    .unwrap()
                    .prepare(interrupt)
                    .unwrap();
            }
            panic!("commit must never be reached");
        }

        for original in [b"%PDF-original".as_slice(), b"plain text"] {
            let source = TemporarySource::new(original);
            let path = source.path();
            let parent = path.parent().unwrap();
            let decoy = parent.join(".source.md.Zq3RJJ");
            fs::write(&decoy, b"unrelated").unwrap();
            let copy = parent.join("copy");
            for target in [path, &copy] {
                let mut command = Command::new(std::env::current_exe().unwrap());
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
                }
                let before = fs::read_dir(parent).unwrap().count();
                let output = command
                    .args([
                        "--exact",
                        "source::persistence::tests::interrupted_save_preserves_source_and_checks_residue",
                    ])
                    .env(CHILD, target)
                    .stdin(Stdio::null())
                    .output()
                    .unwrap();
                assert_eq!(output.status.code(), Some(65), "{output:?}");
                assert_eq!(fs::read(path).unwrap(), original);
                assert_eq!(fs::read(&decoy).unwrap(), b"unrelated");
                assert!(!copy.exists());
                let after = fs::read_dir(parent).unwrap().count();
                println!(
                    "S065 interruption replacement={} added_entries={}",
                    target == path,
                    after - before
                );
                #[cfg(target_os = "linux")]
                if matches!(PendingCopy::open(parent).unwrap(), PendingCopy::Unnamed(_)) {
                    assert_eq!(after, before, "abandoned staging file");
                }
                // Named files can survive abrupt exit. Never clean by
                // pattern. This entire disposable fixture is removed at drop.
                assert!((before..=before + 1).contains(&after));
            }
            let (_, revision) = observe_revision(path).unwrap();
            replace(path, b"complete", &revision, None).unwrap();
            export_generated(&copy, b"complete", None, || Ok(())).unwrap();
            assert_eq!(fs::read(path).unwrap(), b"complete");
            assert_eq!(fs::read(copy).unwrap(), b"complete");
        }
    }

    #[test]
    fn replacement_commits_complete_content_and_reports_platform_guarantee() {
        let source = TemporarySource::new(b"original");
        let (_, revision) = observe_revision(source.path()).expect("observe source");
        let guarantee =
            replace(source.path(), b"complete replacement", &revision, None).expect("replace");
        assert_eq!(
            fs::read(source.path()).expect("read replacement"),
            b"complete replacement"
        );
        assert_eq!(guarantee, platform_guarantee());
    }

    #[test]
    fn save_as_commits_complete_content_to_a_new_destination() {
        let source = TemporarySource::new(b"placeholder");
        let destination = source.path().with_extension("saved.txt");
        let guarantee = save_as(&destination, b"complete save as").expect("save as");
        assert_eq!(
            fs::read(&destination).expect("read destination"),
            b"complete save as"
        );
        assert_eq!(guarantee, platform_guarantee());
        fs::remove_file(destination).expect("remove destination");
    }

    #[test]
    fn missing_destination_fails_without_recreating_it() {
        let source = TemporarySource::new(b"original");
        fs::remove_file(source.path()).expect("remove source before replacement");
        let revision = ExternalRevision {
            identity: glitchpad_core::contracts::DocumentIdentity {
                authority: glitchpad_core::contracts::IdentityAuthority::Synthetic,
                scope: "missing".into(),
                token: "missing".into(),
                strength: glitchpad_core::contracts::IdentityStrength::Unavailable,
            },
            byte_length: Some(0),
            modified_unix_nanos: None,
            change_token: None,
        };
        let error = replace(source.path(), b"replacement", &revision, None)
            .expect_err("replacement must fail");
        assert_eq!(error.category, CoreErrorCategory::NotFound);
        assert!(!source.path().exists());
    }

    #[cfg(unix)]
    #[test]
    fn replacement_preserves_supported_unix_permissions() {
        use std::os::unix::fs::PermissionsExt;

        let source = TemporarySource::new(b"original");
        fs::set_permissions(source.path(), fs::Permissions::from_mode(0o640))
            .expect("set source permissions");
        let (_, revision) = observe_revision(source.path()).expect("observe source");
        replace(source.path(), b"replacement", &revision, None).expect("replace source");
        let mode = fs::metadata(source.path())
            .expect("read replacement metadata")
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o640);
    }

    #[test]
    fn destination_change_during_preparation_aborts_commit_and_cleans_temporary_file() {
        let source = TemporarySource::new(b"original");
        let (_, expected) = observe_revision(source.path()).expect("observe source");
        let error =
            replace_with_revision_check(source.path(), b"local replacement", &expected, |path| {
                fs::write(path, b"newer external replacement").expect("external replacement");
                observe_revision(path).map(|(_, revision)| revision)
            })
            .expect_err("stale prepared replacement must fail");
        assert_eq!(error.category, CoreErrorCategory::Conflict);
        assert_eq!(
            fs::read(source.path()).expect("read destination"),
            b"newer external replacement"
        );
        assert_eq!(
            fs::read_dir(source.path().parent().expect("source parent"))
                .expect("read source directory")
                .count(),
            1
        );
    }

    #[test]
    fn platform_guarantee_is_never_silent_non_atomic() {
        assert!(!platform_guarantee().requires_acknowledgement());
    }

    #[test]
    fn late_parent_sync_failure_reports_the_committed_file_truthfully() {
        let source = TemporarySource::new(b"original");
        let (_, expected) = observe_revision(source.path()).expect("observe source");
        let guarantee = replace_with_revision_check_and_parent_sync(
            source.path(),
            b"complete replacement",
            &expected,
            |path| observe_revision(path).map(|(_, revision)| revision),
            |_| {
                Err(CoreError::new(
                    CoreErrorCategory::Unavailable,
                    "Injected directory synchronization failure",
                    true,
                    true,
                ))
            },
        )
        .expect("replacement itself committed");

        assert_eq!(guarantee, DurabilityGuarantee::AtomicFile);
        assert_eq!(
            fs::read(source.path()).expect("read committed replacement"),
            b"complete replacement"
        );
    }
}
