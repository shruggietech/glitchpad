//! Restart evidence for named sibling files only. The private directory is
//! selected by the application, never by a document, a picker or the renderer.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use glitchpad_core::contracts::DocumentIdentity;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::super::identity::observe_identity;

const MAX_RECORD: u64 = 256 * 1024;
const BATCH_SIZE: usize = 256;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Record {
    id: Uuid,
    #[cfg_attr(unix, serde(with = "native_path"))]
    parent: PathBuf,
    directory: DocumentIdentity,
    stage: DocumentIdentity,
    created: Option<SystemTime>,
}

// Paths chosen by a native picker need not be UTF-8.
#[cfg(unix)]
mod native_path {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    use std::os::unix::ffi::{OsStrExt, OsStringExt};
    use std::path::{Path, PathBuf};

    pub(super) fn serialize<S: Serializer>(path: &Path, serializer: S) -> Result<S::Ok, S::Error> {
        path.as_os_str().as_bytes().serialize(serializer)
    }

    pub(super) fn deserialize<'de, D: Deserializer<'de>>(
        deserializer: D,
    ) -> Result<PathBuf, D::Error> {
        Ok(std::ffi::OsString::from_vec(Vec::deserialize(deserializer)?).into())
    }
}

pub(super) fn stage_path(parent: &Path, id: Uuid) -> PathBuf {
    parent.join(format!(".glitchpad-export-{id}.tmp"))
}

pub(super) fn direct_metadata(path: &Path) -> io::Result<fs::Metadata> {
    let metadata = fs::symlink_metadata(path)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            // FILE_ATTRIBUTE_REPARSE_POINT
            return Err(io::ErrorKind::InvalidData.into());
        }
    }
    if metadata.is_symlink() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(metadata)
}

fn identity(path: &Path) -> io::Result<DocumentIdentity> {
    let observed = observe_identity(path);
    observed
        .file_id
        .map(|_| observed.contract)
        .ok_or_else(|| io::ErrorKind::Unsupported.into())
}

fn valid_root(root: &Path) -> io::Result<()> {
    if !direct_metadata(root)?.is_dir() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if fs::metadata(root)?.permissions().mode() & 0o077 != 0 {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
    }
    Ok(())
}

pub(super) struct Lease {
    path: PathBuf,
    // Never lock the document. The OS releases this separate lock on exit.
    lock: same_file::Handle,
}

impl Lease {
    pub(super) fn register(
        root: &Path,
        parent: &Path,
        id: Uuid,
        handle: &same_file::Handle,
    ) -> io::Result<Self> {
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.recursive(true).create(root)?;
        valid_root(root)?;
        let parent = fs::canonicalize(parent)?;
        let stage = stage_path(&parent, id);
        let record = Record {
            id,
            directory: identity(&parent)?,
            parent,
            stage: identity(&stage)?,
            created: direct_metadata(&stage)?.created().ok(),
        };
        if same_file::Handle::from_path(&stage)? != *handle {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let bytes = serde_json::to_vec(&record)?;
        if bytes.len() as u64 > MAX_RECORD {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let path = root.join(id.to_string());
        let mut options = OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let file = options
            .read(true)
            .write(true)
            .create_new(true)
            .open(&path)?;
        file.try_lock()?;
        let mut lease = Self {
            path,
            lock: same_file::Handle::from_file(file)?,
        };
        let record = lease.lock.as_file_mut();
        if let Err(error) = record.write_all(&bytes).and_then(|()| record.sync_all()) {
            lease.retire();
            return Err(error);
        }
        Ok(lease)
    }

    pub(super) fn retire(&self) {
        if direct_metadata(&self.path).is_ok_and(|meta| meta.is_file())
            && same_file::Handle::from_path(&self.path).is_ok_and(|current| current == self.lock)
        {
            let _ = fs::remove_file(&self.path);
        }
    }
}

pub(super) fn recover(root: &Path) {
    if valid_root(root).is_err() {
        return;
    }
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    // Keep one cursor across batches. Restarting at the beginning would
    // starve later entries behind a prefix of live or inaccessible records.
    for (index, entry) in entries.enumerate() {
        if index > 0 && index % BATCH_SIZE == 0 {
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        if let Ok(entry) = entry {
            let _ = recover_one(&entry.path());
        }
    }
}

fn recover_one(path: &Path) -> io::Result<()> {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return Ok(());
    };
    let Ok(id) = Uuid::parse_str(name) else {
        return Ok(());
    };
    let metadata = direct_metadata(path)?;
    if id.to_string() != name || !metadata.is_file() || metadata.len() > MAX_RECORD {
        return Ok(());
    }
    let mut file = File::options().read(true).write(true).open(path)?;
    file.try_lock()?;
    let mut bytes = Vec::new();
    (&mut file).take(MAX_RECORD + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_RECORD {
        return Ok(());
    }
    let record: Record = serde_json::from_slice(&bytes)?;
    if id != record.id
        || !record.parent.is_absolute()
        || !direct_metadata(&record.parent)?.is_dir()
        || fs::canonicalize(&record.parent)? != record.parent
        || identity(&record.parent)? != record.directory
    {
        return Ok(());
    }
    let lease = Lease {
        path: path.to_owned(),
        lock: same_file::Handle::from_file(file)?,
    };
    let stage = stage_path(&record.parent, id);
    match direct_metadata(&stage) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => (),
        Err(e) => return Err(e),
        Ok(meta) => {
            if !meta.is_file()
                || record.created.is_none()
                || meta.created().ok() != record.created
                || identity(&stage)? != record.stage
            {
                return Ok(());
            }
            fs::remove_file(stage)?;
        }
    }
    lease.retire();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Keep the lease independent of the temporary name, as at the instant of
    // abnormal termination or immediately after an atomic publication.
    fn stage(root: &Path, parent: &Path) -> (PathBuf, Lease) {
        let id = Uuid::new_v4();
        let path = stage_path(parent, id);
        fs::write(&path, b"partial").unwrap();
        let handle = same_file::Handle::from_path(&path).unwrap();
        let lease = Lease::register(root, parent, id, &handle).unwrap();
        (path, lease)
    }

    #[test]
    fn restart_skips_live_writer_and_invalid_records_and_preserves_published_copy() {
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path();
        let root = parent.join("private");
        let (live, writer) = stage(&root, parent);
        let (orphan, closed) = stage(&root, parent);
        let (committed, published) = stage(&root, parent);
        let destination = parent.join("saved.txt");
        fs::rename(committed, &destination).unwrap();
        let invalid = root.join(Uuid::new_v4().to_string());
        fs::write(&invalid, b"bad record").unwrap();
        drop((published, closed));
        recover(&root);
        assert!(live.exists());
        assert!(writer.path.exists());
        assert!(!orphan.exists());
        assert_eq!(fs::read(&destination).unwrap(), b"partial");
        assert_eq!(fs::read(&invalid).unwrap(), b"bad record");
        drop(writer);
        recover(&root);
        assert!(!live.exists());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
    }

    #[test]
    fn restart_continues_past_a_full_batch_of_retained_records() {
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path();
        let root = parent.join("private");
        // Select the final entry in actual enumeration order, independent of
        // whether this filesystem orders names, hashes, or insertion times.
        let mut stages = std::collections::HashMap::new();
        for _ in 0..=BATCH_SIZE {
            let (path, lease) = stage(&root, parent);
            stages.insert(lease.path.clone(), path);
        }
        let last = fs::read_dir(&root).unwrap().last().unwrap().unwrap().path();
        let abandoned = stages.remove(&last).unwrap();
        for record in stages.keys() {
            fs::write(record, b"invalid").unwrap();
        }
        recover(&root);
        assert!(
            !abandoned.exists(),
            "retained records blocked an abandoned save"
        );
        assert!(!last.exists());
        for (record, path) in stages {
            assert!(path.exists() && record.exists());
        }
    }

    #[test]
    fn replaced_file_and_moved_directory_never_authorize_deletion() {
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path().join("docs");
        fs::create_dir(&parent).unwrap();
        let root = dir.path().join("private");
        let (first, lease) = stage(&root, &parent);
        drop(lease);
        fs::rename(&first, parent.join("renamed")).unwrap();
        fs::write(&first, b"another writer").unwrap();
        recover(&root);
        assert_eq!(fs::read(&first).unwrap(), b"another writer");

        let (second, lease) = stage(&root, &parent);
        drop(lease);
        let moved = dir.path().join("moved");
        fs::rename(&parent, &moved).unwrap();
        recover(&root);
        fs::create_dir(&parent).unwrap();
        let original = moved.join(second.file_name().unwrap());
        fs::hard_link(&original, &second).unwrap();
        recover(&root);
        assert!(second.exists());
        fs::remove_file(&second).unwrap();
        fs::remove_dir(&parent).unwrap();
        fs::rename(&moved, &parent).unwrap();
        recover(&root);
        assert!(!second.exists());
        assert_eq!(fs::read(&first).unwrap(), b"another writer");
    }

    #[cfg(unix)]
    #[test]
    fn redirected_stage_and_private_root_are_left_alone() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path();
        let root = parent.join("private");
        let (path, lease) = stage(&root, parent);
        drop(lease);
        let link = parent.join("link");
        symlink(&root, &link).unwrap();
        recover(&link);
        assert!(path.exists());
        let moved = parent.join("moved");
        fs::rename(&path, &moved).unwrap();
        symlink(&moved, &path).unwrap();
        recover(&root);
        assert!(path.is_symlink());
        assert_eq!(fs::read(&moved).unwrap(), b"partial");
    }
}
