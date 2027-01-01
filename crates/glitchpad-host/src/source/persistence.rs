//! Conflict-safe desktop persistence primitives.

use std::fs;
use std::io::Write;
use std::path::Path;

#[cfg(target_os = "linux")]
use atomic_write_file::AtomicWriteFile;

mod journal;

#[derive(Default)]
enum Registry {
    // Standalone registries have no application profile.
    #[default]
    Standalone,
    Application(Option<std::path::PathBuf>),
}

#[derive(Default)]
pub(super) struct Staging {
    registry: Registry,
    #[cfg(any(test, target_os = "linux"))]
    force_named: bool,
}

impl Staging {
    pub(super) fn open(root: Option<std::path::PathBuf>) -> Self {
        if let Some(directory) = root.clone() {
            // A suspended network mount must not block document recovery or startup.
            #[cfg(not(test))]
            let _ = std::thread::Builder::new()
                .name("save-cleanup".into())
                .spawn(move || journal::recover(&directory));
            #[cfg(test)]
            journal::recover(&directory);
        }
        Self {
            registry: Registry::Application(root),
            #[cfg(any(test, target_os = "linux"))]
            force_named: false,
        }
    }
}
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
    staging: &Staging,
    path: &Path,
    bytes: &[u8],
    expected_revision: &ExternalRevision,
    guard: Option<&dyn Fn() -> Result<(), CoreError>>,
) -> Result<DurabilityGuarantee, CoreError> {
    replace_with_revision_check(staging, path, bytes, expected_revision, |path| {
        if let Some(validate) = guard {
            validate()?;
        }
        observe_revision(path).map(|(_, revision)| revision)
    })
}

fn prepare_replacement(
    staging: &Staging,
    path: &Path,
    original: &fs::Metadata,
    write: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
) -> Result<Pending, CoreError> {
    let pending = Pending::replacement(staging, path)
        .map_err(|error| safe_io_error(&error, "save_open_temporary"))?;
    pending.prepare(Some(original), write)
}

pub(super) fn save_as(
    staging: &Staging,
    path: &Path,
    bytes: &[u8],
) -> Result<DurabilityGuarantee, CoreError> {
    match observe_revision(path) {
        Ok((_, revision)) => replace(staging, path, bytes, &revision, None),
        Err(error) if error.category == CoreErrorCategory::NotFound => {
            export_generated(staging, path, bytes, None, || Ok(()))
        }
        Err(error) => Err(error),
    }
}

struct NamedCopy {
    path: std::path::PathBuf,
    handle: same_file::Handle,
    lease: Option<journal::Lease>,
}

impl NamedCopy {
    fn still_owned(&self) -> bool {
        journal::direct_metadata(&self.path).is_ok_and(|metadata| metadata.is_file())
            && same_file::Handle::from_path(&self.path).is_ok_and(|handle| handle == self.handle)
    }
}

impl Drop for NamedCopy {
    fn drop(&mut self) {
        match journal::direct_metadata(&self.path) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
            Ok(_) if self.still_owned() && fs::remove_file(&self.path).is_ok() => (),
            _ => return, // Leave the ownership record for the next startup.
        }
        if let Some(lease) = &self.lease {
            lease.retire();
        }
    }
}

// The first link to an unnamed inode must be exclusive. Committing an
// AtomicWriteFile here would replace a competing writer's destination.
enum Pending {
    #[cfg(target_os = "linux")]
    Unnamed(fs::File),
    #[cfg(target_os = "linux")]
    Replacement(AtomicWriteFile),
    Named(NamedCopy),
}

impl Pending {
    fn replacement(staging: &Staging, path: &Path) -> std::io::Result<Self> {
        #[cfg(target_os = "linux")]
        if !staging.force_named {
            use atomic_write_file::unix::OpenOptionsExt as _;
            use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
            let pending = AtomicWriteFile::options()
                .mode(0o600)
                .preserve_mode(false)
                .open(path)?;
            if pending.as_file().metadata()?.nlink() == 0 {
                return Ok(Self::Replacement(pending));
            }
            // Drop an empty fallback before writing through our tracked path.
        }
        let parent = path.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
        Self::named(staging, parent)
    }

    fn open(staging: &Staging, parent: &Path) -> std::io::Result<Self> {
        #[cfg(target_os = "linux")]
        if !staging.force_named {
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
        Self::named(staging, parent)
    }

    fn named(staging: &Staging, parent: &Path) -> std::io::Result<Self> {
        let id = uuid::Uuid::new_v4();
        let temporary = journal::stage_path(parent, id);
        let mut options = fs::OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let file = options.write(true).create_new(true).open(&temporary)?;
        let mut copy = NamedCopy {
            path: temporary,
            handle: same_file::Handle::from_file(file)?,
            lease: None,
        };
        if let Registry::Application(root) = &staging.registry {
            let root = root.as_ref().ok_or(std::io::ErrorKind::NotFound)?;
            copy.lease = Some(journal::Lease::register(root, parent, id, &copy.handle)?);
        }
        Ok(Self::Named(copy))
    }

    fn prepare(
        mut self,
        original: Option<&fs::Metadata>,
        write: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
    ) -> Result<Self, CoreError> {
        let file = match &mut self {
            #[cfg(target_os = "linux")]
            Self::Unnamed(file) => file,
            #[cfg(target_os = "linux")]
            Self::Replacement(pending) => pending.as_file_mut(),
            Self::Named(copy) => copy.handle.as_file_mut(),
        };
        write(file)
            .and_then(|()| file.flush())
            .map_err(|error| safe_io_error(&error, "save_write"))?;
        if let Some(original) = original {
            let permissions = original.permissions();
            #[cfg(unix)]
            let permissions = {
                use std::os::unix::fs::{MetadataExt, PermissionsExt, fchown};
                // Match the previous writer's best-effort ownership transfer.
                let _ = fchown(&*file, Some(original.uid()), Some(original.gid()));
                let mut permissions = permissions;
                permissions.set_mode(permissions.mode() & 0o1777);
                permissions
            };
            file.set_permissions(permissions)
                .map_err(|e| safe_io_error(&e, "save_preserve_permissions"))?;
        }
        file.sync_all()
            .map_err(|error| safe_io_error(&error, "save_sync_file"))?;
        Ok(self)
    }

    fn commit(self, path: &Path) -> std::io::Result<()> {
        match self {
            #[cfg(target_os = "linux")]
            Self::Replacement(pending) => pending.commit(),
            Self::Named(copy) if copy.still_owned() => fs::rename(&copy.path, path),
            _ => Err(std::io::ErrorKind::InvalidData.into()),
        }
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
            #[cfg(target_os = "linux")]
            Self::Replacement(_) => Err(std::io::ErrorKind::InvalidInput.into()),
            Self::Named(_) => Err(std::io::ErrorKind::AlreadyExists.into()),
        }
    }
}

pub(super) fn export_generated<F: Fn() -> Result<(), CoreError>>(
    staging: &Staging,
    path: &Path,
    bytes: &[u8],
    destination: Option<&ExternalRevision>,
    validate: F,
) -> Result<DurabilityGuarantee, CoreError> {
    if let Some(revision) = destination {
        return replace_with_revision_check(staging, path, bytes, revision, |path| {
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
    let pending = Pending::open(staging, parent)
        .map_err(|e| safe_io_error(&e, "image_export_stage"))?
        .prepare(None, |file| file.write_all(bytes))?;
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
    if let Pending::Unnamed(file) = &pending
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
    staging: &Staging,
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
        staging,
        path,
        bytes,
        expected_revision,
        observe_destination,
        sync_parent_directory,
    )
}

fn replace_with_revision_check_and_parent_sync<F, S>(
    staging: &Staging,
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
    let pending = prepare_replacement(staging, path, &original, |file| file.write_all(bytes))?;
    if observe_destination(path)? != *expected_revision {
        return Err(CoreError::new(
            CoreErrorCategory::Conflict,
            "The external source changed while the replacement was prepared",
            true,
            true,
        ));
    }
    pending.commit(path).map_err(|error| {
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
                let active = Pending::named(&Staging::default(), parent)
                    .unwrap()
                    .prepare(None, |file| file.write_all(b"other save"))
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
                let permissions = fs::metadata(path).unwrap();
                let error = prepare_replacement(&Staging::default(), path, &permissions, fail)
                    .err()
                    .unwrap();
                assert_eq!(error.category, category);
                for pending in [
                    Pending::open(&Staging::default(), parent),
                    Pending::named(&Staging::default(), parent),
                ] {
                    let error = pending.unwrap().prepare(None, fail).err().unwrap();
                    assert_eq!(error.category, category);
                }
                assert_eq!(fs::read(path).unwrap(), original);
                assert!(!copy.exists());
                assert_eq!(fs::read_dir(parent).unwrap().count(), 2);
                active.install(&copy).unwrap();
                drop(active);
                assert_eq!(fs::read(&copy).unwrap(), b"other save");
                save_as(&Staging::default(), path, b"retry").unwrap();
                assert_eq!(fs::read(path).unwrap(), b"retry");
            }
        }
    }

    #[test]
    fn substituted_staging_path_is_neither_published_nor_deleted() {
        let source = TemporarySource::new(b"original");
        let parent = source.path().parent().unwrap();
        let pending = Pending::named(&Staging::default(), parent)
            .unwrap()
            .prepare(None, |file| file.write_all(b"ours"))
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
        let error = export_generated(&Staging::default(), &copy, b"ours", None, || {
            fs::write(&copy, b"theirs").unwrap();
            Ok(())
        })
        .unwrap_err();
        assert_eq!(error.category, CoreErrorCategory::Conflict);
        assert_eq!(fs::read(&copy).unwrap(), b"theirs");
        assert_eq!(fs::read_dir(copy.parent().unwrap()).unwrap().count(), 2);
    }

    // The controller provisions a disposable volume, observes free space
    // and releases its filler only after both failure paths are checked.
    #[test]
    #[ignore = "run by scripts/test-save-pressure.py on a bounded filesystem"]
    fn full_volume() {
        use std::io::{self, Write as _};
        let volume = std::env::var_os("GLITCHPAD_PRESSURE_VOLUME").unwrap();
        let directory = tempfile::tempdir_in(volume).unwrap();
        let profile = tempfile::tempdir().unwrap();
        let journal = profile.path().join("journal");
        let staging = Staging::open(Some(journal.clone()));
        let root = directory.path();
        let pdf = root.join("original.pdf");
        let text = root.join("original.txt");
        let form = include_bytes!("../../../../fixtures/pdf/s063-form.pdf");
        let note = b"unchanged\r\n";
        fs::write(&pdf, form).unwrap();
        fs::write(&text, note).unwrap();
        let size = 2 * 1024 * 1024;
        let cases = [
            (
                pdf,
                root.join("copy.pdf"),
                form.as_slice(),
                crate::pdf_save::pressure_pdf(size),
            ),
            (
                text,
                root.join("copy.txt"),
                note.as_slice(),
                vec![b'x'; size],
            ),
        ];
        for (path, copy, original, payload) in &cases {
            for destination in [path, copy] {
                let error = save_as(&staging, destination, payload).unwrap_err();
                assert_eq!(error.category, CoreErrorCategory::StorageFull, "{error:?}");
                assert_eq!(fs::read(path).unwrap(), *original);
                assert!(!copy.try_exists().unwrap());
                assert_eq!(fs::read_dir(root).unwrap().count(), 2);
                if journal.try_exists().unwrap() {
                    assert_eq!(fs::read_dir(&journal).unwrap().count(), 0);
                }
            }
        }
        println!("S067 storage refused");
        io::stdout().flush().unwrap();
        let mut message = String::new();
        io::stdin().read_line(&mut message).unwrap();
        assert_eq!(message.trim(), "released");
        for (path, copy, _, payload) in &cases {
            for destination in [path, copy] {
                save_as(&staging, destination, payload).unwrap();
            }
        }
        for (path, copy, _, payload) in &cases {
            for destination in [path, copy] {
                assert_eq!(fs::read(destination).unwrap(), *payload);
            }
        }
        assert_eq!(fs::read_dir(root).unwrap().count(), 4);
        if journal.try_exists().unwrap() {
            assert_eq!(fs::read_dir(&journal).unwrap().count(), 0);
        }
        println!("S067 storage verified");
    }

    #[cfg(unix)]
    #[test]
    fn kernel_file_limit_preserves_documents_and_allows_retry() {
        use std::process::{Command, Stdio};
        const CHILD: &str = "GLITCHPAD_S066_LIMIT";
        let payload = vec![b'x'; 128 * 1024];
        if let Some(directory) = std::env::var_os(CHILD) {
            let parent = Path::new(&directory);
            let mut staging = Staging::open(Some(parent.join("private")));
            staging.force_named = true;
            for name in ["original", "copy"] {
                let failure = save_as(&staging, &parent.join(name), &payload).unwrap_err();
                assert_eq!(failure.context["operation"], "save_write");
                assert_eq!(failure.context["error_kind"], "FileTooLarge");
            }
            return;
        }

        // A real per-process file size ceiling, with no global storage pressure.
        // Pass native paths as arguments and keep the signal policy in the child.
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path();
        let path = parent.join("original");
        fs::write(&path, b"original").unwrap();
        let output = Command::new("/bin/sh")
            .args(["-ec", r#"trap '' XFSZ; ulimit -f 8; exec "$@""#, "limited-save"])
            .arg(std::env::current_exe().unwrap())
            .args(["--exact", "source::persistence::tests::kernel_file_limit_preserves_documents_and_allows_retry"])
            .env(CHILD, parent)
            .stdin(Stdio::null())
            .output().unwrap();
        assert!(output.status.success(), "{output:?}");
        assert_eq!(fs::read(&path).unwrap(), b"original");
        assert!(!parent.join("copy").exists());
        assert_eq!(fs::read_dir(parent).unwrap().count(), 2);
        assert_eq!(fs::read_dir(parent.join("private")).unwrap().count(), 0);
        let mut staging = Staging::open(Some(parent.join("private")));
        staging.force_named = true;
        for destination in [path, parent.join("copy")] {
            save_as(&staging, &destination, &payload).unwrap();
            assert_eq!(fs::read(&destination).unwrap(), payload);
        }
        println!("S066 kernel file size limit rejected both writes, clean retry passed");
    }

    #[test]
    fn unavailable_profile_refuses_named_writes_before_any_payload() {
        let dir = tempfile::tempdir().unwrap();
        assert!(Pending::named(&Staging::open(None), dir.path()).is_err());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn interrupted_save_preserves_source_and_checks_residue() {
        use std::process::{Command, Stdio};

        // Terminate without running destructors after the first KiB. Neither
        // a failed write returning normally nor a panic models this case.
        const CHILD: &str = "GLITCHPAD_S066_CHILD";
        if let Some(path) = std::env::var_os(CHILD) {
            let path = Path::new(&path);
            let root = path.parent().unwrap().join("private");
            let mut staging = Staging::open(Some(root));
            staging.force_named = std::env::var_os("GLITCHPAD_S066_NAMED").is_some();
            let interrupt = |file: &mut fs::File| {
                file.write_all(&[b'x'; 1024])?;
                std::process::exit(66)
            };
            if path.exists() {
                prepare_replacement(&staging, path, &fs::metadata(path).unwrap(), interrupt)
                    .unwrap();
            } else {
                Pending::open(&staging, path.parent().unwrap())
                    .unwrap()
                    .prepare(None, interrupt)
                    .unwrap();
            }
            panic!("commit must never be reached");
        }

        for original in [b"%PDF-original".as_slice(), b"plain text"] {
            let source = TemporarySource::new(original);
            let path = source.path();
            let parent = path.parent().unwrap();
            let root = parent.join("private");
            fs::create_dir(&root).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(&root, fs::Permissions::from_mode(0o700)).unwrap();
            }
            let decoy = parent.join(".source.md.Zq3RJJ");
            fs::write(&decoy, b"unrelated").unwrap();
            let copy = parent.join("copy");
            for (target, named) in [(path, false), (path, true), (&copy, false), (&copy, true)] {
                let mut command = Command::new(std::env::current_exe().unwrap());
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
                }
                if named {
                    command.env("GLITCHPAD_S066_NAMED", "1");
                }
                let output = command.args(["--exact","source::persistence::tests::interrupted_save_preserves_source_and_checks_residue"])
                    .env(CHILD, target).stdin(Stdio::null()).output().unwrap();
                assert_eq!(output.status.code(), Some(66), "{output:?}");
                let after = fs::read_dir(parent).unwrap().count();
                if named {
                    assert_eq!(after, 4);
                    assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
                }
                #[cfg(target_os = "linux")]
                if !named
                    && matches!(
                        Pending::open(&Staging::default(), parent).unwrap(),
                        Pending::Unnamed(_)
                    )
                {
                    assert_eq!(after, 3);
                }
                let _restarted = crate::source::DesktopSourceHost::with_staging(Some(root.clone()));
                assert_eq!(fs::read(path).unwrap(), original);
                assert_eq!(fs::read(&decoy).unwrap(), b"unrelated");
                assert!(!copy.exists());
                assert_eq!(
                    fs::read_dir(parent).unwrap().count(),
                    3,
                    "owned stage survived restart"
                );
                assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
                println!(
                    "S066 replaced={} forced_named={named} before_restart={} after_restart=0",
                    target == path,
                    after - 3
                );
            }
            let mut staging = Staging::open(Some(root));
            staging.force_named = true;
            let (_, revision) = observe_revision(path).unwrap();
            replace(&staging, path, b"complete", &revision, None).unwrap();
            export_generated(&staging, &copy, b"complete", None, || Ok(())).unwrap();
            assert_eq!(fs::read(path).unwrap(), b"complete");
            assert_eq!(fs::read(copy).unwrap(), b"complete");
        }
    }

    #[test]
    fn replacement_commits_complete_content_and_reports_platform_guarantee() {
        let source = TemporarySource::new(b"original");
        let (_, revision) = observe_revision(source.path()).expect("observe source");
        let guarantee = replace(
            &Staging::default(),
            source.path(),
            b"complete replacement",
            &revision,
            None,
        )
        .expect("replace");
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
        let guarantee =
            save_as(&Staging::default(), &destination, b"complete save as").expect("save as");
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
        let error = replace(
            &Staging::default(),
            source.path(),
            b"replacement",
            &revision,
            None,
        )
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
        replace(
            &Staging::default(),
            source.path(),
            b"replacement",
            &revision,
            None,
        )
        .expect("replace source");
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
        let error = replace_with_revision_check(
            &Staging::default(),
            source.path(),
            b"local replacement",
            &expected,
            |path| {
                fs::write(path, b"newer external replacement").expect("external replacement");
                observe_revision(path).map(|(_, revision)| revision)
            },
        )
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
            &Staging::default(),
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
