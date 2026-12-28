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

pub(super) fn save_as(path: &Path, bytes: &[u8]) -> Result<DurabilityGuarantee, CoreError> {
    let existing_permissions = fs::metadata(path)
        .ok()
        .map(|metadata| metadata.permissions());
    let mut pending = AtomicWriteFile::options()
        .open(path)
        .map_err(|error| safe_io_error(&error, "save_as_open_temporary"))?;
    if let Some(permissions) = existing_permissions {
        pending
            .set_permissions(permissions)
            .map_err(|error| safe_io_error(&error, "save_as_preserve_permissions"))?;
    }
    pending
        .write_all(bytes)
        .map_err(|error| safe_io_error(&error, "save_as_write"))?;
    pending
        .flush()
        .map_err(|error| safe_io_error(&error, "save_as_flush"))?;
    pending
        .sync_all()
        .map_err(|error| safe_io_error(&error, "save_as_sync_file"))?;
    pending.commit().map_err(|error| {
        CoreError::new(
            CoreErrorCategory::PartialWritePrevented,
            "Save As did not complete; no partial destination was exposed",
            true,
            true,
        )
        .with_context("operation", "save_as_commit")
        .with_context("error_kind", format!("{:?}", error.kind()))
    })?;
    #[cfg(unix)]
    sync_parent_after_commit(path)?;
    Ok(platform_guarantee())
}

struct Cleanup(std::path::PathBuf);
impl Drop for Cleanup {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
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
    // Linking an independent staged file creates a complete destination atomically and
    // fails if another writer creates the chosen name. Rename would silently overwrite it.
    let parent = path.parent().ok_or_else(|| {
        CoreError::new(
            CoreErrorCategory::InvalidInput,
            "The export destination has no parent",
            false,
            true,
        )
    })?;
    let temporary = parent.join(format!(".glitchpad-export-{}.tmp", uuid::Uuid::new_v4()));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)
        .map_err(|e| safe_io_error(&e, "image_export_stage"))?;
    let cleanup = Cleanup(temporary);
    file.write_all(bytes)
        .and_then(|()| file.flush())
        .and_then(|()| file.sync_all())
        .map_err(|e| safe_io_error(&e, "image_export_stage_write"))?;
    validate()?;
    fs::hard_link(&cleanup.0, path).map_err(|e| {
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
    drop(file);
    drop(cleanup);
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
    let permissions = original.permissions();
    let mut pending = AtomicWriteFile::options()
        .open(path)
        .map_err(|error| safe_io_error(&error, "save_open_temporary"))?;
    pending
        .set_permissions(permissions)
        .map_err(|error| safe_io_error(&error, "save_preserve_permissions"))?;
    pending
        .write_all(bytes)
        .map_err(|error| safe_io_error(&error, "save_write"))?;
    pending
        .flush()
        .map_err(|error| safe_io_error(&error, "save_flush"))?;
    pending
        .sync_all()
        .map_err(|error| safe_io_error(&error, "save_sync_file"))?;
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
