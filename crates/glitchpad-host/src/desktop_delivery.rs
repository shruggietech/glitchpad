//! Native-only desktop delivery ingress and path-free interface queue.

use std::collections::{HashSet, VecDeque};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use glitchpad_core::contracts::{CoreError, CoreErrorCategory};
use glitchpad_core::source::{DesktopSourceSummary, ExternalRevision, SourceId};
use serde::Serialize;
#[cfg(target_os = "macos")]
use tauri::Emitter;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

use crate::source::{DesktopDelivery, DesktopDeliveryKind, DesktopSourceHost};

const MAX_QUEUED_DELIVERIES: usize = 128;
const MAX_DELIVERY_DRAIN: usize = 64;
const IMAGE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff", "gif", "svg", "ico",
];
// Shared by the picker, shell associations, command-line delivery and drops.
const GOVERNED_EXTENSIONS: &[&str] = &[
    "cjs", "css", "htm", "html", "js", "json", "jsonc", "jsx", "markdown", "md", "mermaid", "mjs",
    "mmd", "py", "rs", "toml", "ts", "tsx", "txt", "yaml", "yml", "png", "jpg", "jpeg", "webp",
    "bmp", "tif", "tiff", "gif", "svg", "ico", "pdf", "docx", "odt",
];

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DesktopDeliveryStatus {
    Opened,
    Duplicate,
    Rejected,
}

#[derive(Clone, Debug, Serialize)]
pub struct DesktopDeliveryResult {
    pub sequence: u64,
    pub kind: DesktopDeliveryKind,
    pub status: DesktopDeliveryStatus,
    pub source: Option<DesktopSourceSummary>,
    pub error: Option<CoreError>,
}

#[derive(Default)]
struct DeliveryState {
    queued: VecDeque<DesktopDeliveryResult>,
    delivered_sources: HashSet<String>,
    reserved: usize,
    next_sequence: u64,
}

#[derive(Default)]
pub struct DesktopDeliveryQueue {
    state: Mutex<DeliveryState>,
}

impl DesktopDeliveryQueue {
    pub fn new() -> Self {
        Self::default()
    }

    /// Acquires trusted paths and queues only path-free results.
    ///
    /// # Errors
    ///
    /// Returns a safe source acquisition, queue-capacity, or synchronization error.
    pub fn enqueue_paths(
        &self,
        host: &DesktopSourceHost,
        kind: DesktopDeliveryKind,
        paths: impl IntoIterator<Item = PathBuf>,
    ) -> Result<usize, CoreError> {
        self.enqueue_resources(host, kind, paths.into_iter().map(Ok).collect())
    }

    /// Converts local file URLs and queues path-free results for every delivered URL.
    ///
    /// # Errors
    ///
    /// Returns a safe source acquisition, queue-capacity, or synchronization error.
    pub fn enqueue_file_urls(
        &self,
        host: &DesktopSourceHost,
        kind: DesktopDeliveryKind,
        urls: impl IntoIterator<Item = tauri::Url>,
    ) -> Result<usize, CoreError> {
        let resources = urls
            .into_iter()
            .map(|url| {
                url.to_file_path().map_err(|()| {
                    safe_error(
                        CoreErrorCategory::UnsupportedInput,
                        "The delivered resource is not a local file",
                    )
                })
            })
            .collect();
        self.enqueue_resources(host, kind, resources)
    }

    fn enqueue_resources(
        &self,
        host: &DesktopSourceHost,
        kind: DesktopDeliveryKind,
        resources: Vec<Result<PathBuf, CoreError>>,
    ) -> Result<usize, CoreError> {
        {
            let mut state = self.lock()?;
            let occupied = state.queued.len().saturating_add(state.reserved);
            if resources.len() > MAX_QUEUED_DELIVERIES.saturating_sub(occupied) {
                return Err(safe_error(
                    CoreErrorCategory::ResourceLimit,
                    "The desktop delivery queue reached its limit",
                ));
            }
            state.reserved = state.reserved.saturating_add(resources.len());
        }
        let mut accepted = 0;
        for resource in resources {
            let acquired = match resource {
                Ok(path) if governed_extension(&path) => {
                    let delivery = match kind {
                        DesktopDeliveryKind::Dialog => DesktopDelivery::dialog(path),
                        DesktopDeliveryKind::Drop => DesktopDelivery::dropped(path),
                        DesktopDeliveryKind::CommandLine => DesktopDelivery::command_line(path),
                        DesktopDeliveryKind::Association => DesktopDelivery::association(path),
                    };
                    host.acquire(delivery)
                }
                Ok(_) => Err(safe_error(
                    CoreErrorCategory::UnsupportedInput,
                    "The delivered file type is not supported",
                )),
                Err(error) => Err(error),
            };
            let mut state = self.lock()?;
            state.reserved = state.reserved.saturating_sub(1);
            state.next_sequence = state.next_sequence.saturating_add(1);
            let sequence = state.next_sequence;
            let result = match acquired {
                Ok(source) => {
                    let status = if state.delivered_sources.insert(source.source_id.0.clone()) {
                        DesktopDeliveryStatus::Opened
                    } else {
                        DesktopDeliveryStatus::Duplicate
                    };
                    if status == DesktopDeliveryStatus::Opened {
                        accepted += 1;
                    }
                    DesktopDeliveryResult {
                        sequence,
                        kind,
                        status,
                        source: Some(source),
                        error: None,
                    }
                }
                Err(error) => DesktopDeliveryResult {
                    sequence,
                    kind,
                    status: DesktopDeliveryStatus::Rejected,
                    source: None,
                    error: Some(error),
                },
            };
            state.queued.push_back(result);
        }
        Ok(accepted)
    }

    pub(crate) fn register_pdf_copy(&self, source: &SourceId) -> Result<(), CoreError> {
        self.lock()?.delivered_sources.insert(source.0.clone());
        Ok(())
    }

    /// Releases duplicate tracking after its native source is closed.
    ///
    /// # Errors
    ///
    /// Returns unavailable if synchronization fails.
    pub fn release(&self, source_id: &str) -> Result<(), CoreError> {
        self.lock()?.delivered_sources.remove(source_id);
        Ok(())
    }

    /// Resolves secondary-process arguments without reparsing command strings.
    ///
    /// # Errors
    ///
    /// Returns a safe source acquisition, queue-capacity, or synchronization error.
    pub fn enqueue_arguments(
        &self,
        host: &DesktopSourceHost,
        kind: DesktopDeliveryKind,
        arguments: impl IntoIterator<Item = OsString>,
        working_directory: &Path,
    ) -> Result<usize, CoreError> {
        let paths = arguments
            .into_iter()
            .skip(1)
            .filter(|argument| !argument.is_empty())
            .filter(|argument| !argument.to_string_lossy().starts_with('-'))
            .map(PathBuf::from)
            .filter(|path| !looks_like_url(path))
            .map(|path| {
                if path.is_absolute() {
                    path
                } else {
                    working_directory.join(path)
                }
            });
        self.enqueue_paths(host, kind, paths)
    }

    /// Removes up to `maximum` pending results in delivery order.
    ///
    /// # Errors
    ///
    /// Returns invalid input for an unbounded request or unavailable if synchronization fails.
    pub fn drain(&self, maximum: usize) -> Result<Vec<DesktopDeliveryResult>, CoreError> {
        if maximum == 0 || maximum > MAX_DELIVERY_DRAIN {
            return Err(safe_error(
                CoreErrorCategory::InvalidInput,
                "The desktop delivery drain limit is invalid",
            ));
        }
        let mut state = self.lock()?;
        Ok((0..maximum)
            .filter_map(|_| state.queued.pop_front())
            .collect())
    }

    fn lock(&self) -> Result<MutexGuard<'_, DeliveryState>, CoreError> {
        self.state.lock().map_err(|_| {
            safe_error(
                CoreErrorCategory::Unavailable,
                "The desktop delivery queue is unavailable",
            )
        })
    }
}

fn governed_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .is_some_and(|extension| GOVERNED_EXTENSIONS.contains(&extension.as_str()))
}

fn looks_like_url(path: &Path) -> bool {
    let value = path.as_os_str().to_string_lossy();
    value.contains("://") || value.starts_with("file:")
}

#[cfg(target_os = "macos")]
pub(crate) fn enqueue_opened_urls(app: &tauri::AppHandle, urls: Vec<tauri::Url>) {
    if urls.is_empty() {
        return;
    }
    let host = app.state::<DesktopSourceHost>();
    let queue = app.state::<DesktopDeliveryQueue>();
    let _ = queue.enqueue_file_urls(&host, DesktopDeliveryKind::Association, urls);
    let _ = app.emit("desktop-deliveries-ready", ());
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn safe_error(category: CoreErrorCategory, summary: &str) -> CoreError {
    CoreError::new(category, summary, false, true)
}

#[tauri::command]
#[allow(clippy::needless_pass_by_value)]
pub(crate) fn drain_desktop_deliveries(
    queue: tauri::State<'_, DesktopDeliveryQueue>,
    maximum: usize,
) -> Result<Vec<DesktopDeliveryResult>, CoreError> {
    queue.drain(maximum)
}

#[tauri::command]
pub(crate) async fn choose_desktop_sources(
    app: tauri::AppHandle,
) -> Result<Vec<DesktopDeliveryResult>, CoreError> {
    let dialog_app = app.clone();
    let selected = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .add_filter("PDF", &["pdf"])
            .add_filter("Word document", &["docx"])
            .add_filter("OpenDocument Text", &["odt"])
            .add_filter("Images", IMAGE_EXTENSIONS)
            .add_filter("Markdown", &["md", "markdown"])
            .add_filter("Mermaid", &["mmd", "mermaid"])
            .add_filter(
                "Text and source",
                &[
                    "txt", "cjs", "css", "htm", "html", "js", "json", "jsonc", "jsx", "mjs", "py",
                    "rs", "toml", "ts", "tsx", "yaml", "yml",
                ],
            )
            .blocking_pick_files()
    })
    .await
    .map_err(|_| {
        safe_error(
            CoreErrorCategory::Unavailable,
            "The native file dialog failed",
        )
    })?;
    let Some(selected) = selected else {
        return Ok(Vec::new());
    };
    let paths = selected
        .into_iter()
        .filter_map(|path| path.into_path().ok())
        .collect::<Vec<_>>();
    let host = app.state::<DesktopSourceHost>();
    let queue = app.state::<DesktopDeliveryQueue>();
    queue.enqueue_paths(&host, DesktopDeliveryKind::Dialog, paths)?;
    let mut results = queue.drain(MAX_DELIVERY_DRAIN)?;
    results.extend(queue.drain(MAX_DELIVERY_DRAIN)?);
    Ok(results)
}

#[tauri::command]
#[allow(clippy::needless_pass_by_value)]
pub(crate) fn close_desktop_source(
    host: tauri::State<'_, DesktopSourceHost>,
    queue: tauri::State<'_, DesktopDeliveryQueue>,
    source_id: SourceId,
) -> Result<(), CoreError> {
    host.close(&source_id)?;
    queue.release(&source_id.0)
}

#[tauri::command]
pub(crate) async fn save_desktop_source_as(
    app: tauri::AppHandle,
    suggested_name: String,
    bytes: Vec<u8>,
    original_source_id: Option<SourceId>,
    expected_original_revision: Option<ExternalRevision>,
    create_only: Option<bool>,
) -> Result<bool, CoreError> {
    let safe_name = Path::new(&suggested_name)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .unwrap_or("document.txt")
        .to_owned();
    let dialog_app = app.clone();
    let selected = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .set_file_name(safe_name)
            .blocking_save_file()
    })
    .await
    .map_err(|_| {
        safe_error(
            CoreErrorCategory::Unavailable,
            "The native Save As dialog failed",
        )
    })?;
    let Some(selected) = selected else {
        return Ok(false);
    };
    let path = selected.into_path().map_err(|_| {
        safe_error(
            CoreErrorCategory::UnsupportedInput,
            "The selected Save As destination is not a local file",
        )
    })?;
    let host = app.state::<DesktopSourceHost>();
    if create_only.unwrap_or(false) {
        let (Some(source), Some(expected)) = (original_source_id, expected_original_revision)
        else {
            return Err(safe_error(
                CoreErrorCategory::InvalidInput,
                "Attachment export requires the original source and revision",
            ));
        };
        host.save_as_new_copy(&path, &bytes, &source, &expected)?;
    } else {
        host.save_as_with_original(
            &path,
            &bytes,
            original_source_id.as_ref(),
            expected_original_revision.as_ref(),
        )?;
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    struct FixtureRoot(PathBuf);

    impl FixtureRoot {
        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for FixtureRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn fixture(name: &str) -> (FixtureRoot, PathBuf) {
        let root = FixtureRoot(
            std::env::temp_dir().join(format!("glitchpad-s019-{}", uuid::Uuid::new_v4())),
        );
        fs::create_dir(&root.0).expect("tempdir");
        let path = root.path().join(name);
        fs::write(&path, b"hello").expect("fixture");
        (root, path)
    }

    #[test]
    fn arguments_resolve_relative_paths_and_ignore_switches_and_urls() {
        let (root, path) = fixture("hello world.md");
        let queue = DesktopDeliveryQueue::new();
        let host = DesktopSourceHost::new();
        queue
            .enqueue_arguments(
                &host,
                DesktopDeliveryKind::CommandLine,
                [
                    OsString::from("Glitchpad.exe"),
                    OsString::from("--ignored"),
                    OsString::from("https://example.com/a.md"),
                    OsString::from("hello world.md"),
                ],
                root.path(),
            )
            .expect("enqueue");
        let results = queue.drain(64).expect("drain");
        assert_eq!(results.len(), 1);
        assert_eq!(
            results[0]
                .source
                .as_ref()
                .expect("source")
                .descriptor
                .display_name,
            "hello world.md"
        );
        assert_eq!(
            path.file_name().and_then(|name| name.to_str()),
            Some("hello world.md")
        );
    }

    #[test]
    fn macos_opened_urls_decode_local_paths_and_reject_other_schemes() {
        let (root, first) = fixture("hello world.md");
        let second = root.path().join("éclair.mmd");
        fs::write(&second, b"flowchart TB").expect("Unicode fixture");
        let queue = DesktopDeliveryQueue::new();
        let host = DesktopSourceHost::new();
        let accepted = queue
            .enqueue_file_urls(
                &host,
                DesktopDeliveryKind::Association,
                [
                    tauri::Url::from_file_path(first).expect("file URL"),
                    tauri::Url::from_file_path(second).expect("Unicode file URL"),
                    tauri::Url::parse("https://example.com/private.md").expect("remote URL"),
                ],
            )
            .expect("enqueue URLs");
        assert_eq!(accepted, 2);
        let results = queue.drain(3).expect("drain URLs");
        assert_eq!(results.len(), 3);
        assert_eq!(results[0].status, DesktopDeliveryStatus::Opened);
        assert_eq!(results[1].status, DesktopDeliveryStatus::Opened);
        assert_eq!(results[2].status, DesktopDeliveryStatus::Rejected);
        let encoded = serde_json::to_string(&results).expect("serialize results");
        assert!(!encoded.contains(root.path().to_string_lossy().as_ref()));
        assert!(!encoded.contains("private.md"));
    }

    #[test]
    fn duplicate_delivery_is_ordered_and_path_free() {
        let (_root, path) = fixture("secret-name.txt");
        let queue = DesktopDeliveryQueue::new();
        let host = DesktopSourceHost::new();
        queue
            .enqueue_paths(&host, DesktopDeliveryKind::Drop, [path.clone()])
            .expect("first");
        queue
            .enqueue_paths(&host, DesktopDeliveryKind::Association, [path])
            .expect("second");
        let results = queue.drain(64).expect("drain");
        assert_eq!(results[0].status, DesktopDeliveryStatus::Opened);
        assert_eq!(results[1].status, DesktopDeliveryStatus::Duplicate);
        assert!(results[0].sequence < results[1].sequence);
        let encoded = serde_json::to_string(&results).expect("serialize");
        assert!(!encoded.contains(std::env::temp_dir().to_string_lossy().as_ref()));
    }

    #[test]
    fn governed_pdf_deliveries_reach_native_sources() {
        let (_root, path) = fixture("candidate.PDF");
        fs::write(&path, b"%PDF-1.7\nsynthetic candidate").expect("PDF fixture");
        for kind in [
            DesktopDeliveryKind::Dialog,
            DesktopDeliveryKind::Drop,
            DesktopDeliveryKind::CommandLine,
            DesktopDeliveryKind::Association,
        ] {
            let host = DesktopSourceHost::new();
            let queue = DesktopDeliveryQueue::new();
            assert_eq!(
                queue
                    .enqueue_paths(&host, kind, [path.clone()])
                    .expect("explicit candidate"),
                1
            );
            let result = queue
                .drain(1)
                .expect("candidate result")
                .pop()
                .expect("source result");
            assert_eq!(result.status, DesktopDeliveryStatus::Opened);
            let source = result.source.expect("native source");
            assert_eq!(
                &host
                    .read_range(&source.source_id, 0, 5, 5)
                    .expect("bounded signature")
                    .bytes,
                b"%PDF-"
            );
        }
    }

    #[test]
    fn invalid_drain_limits_fail() {
        let queue = DesktopDeliveryQueue::new();
        assert!(queue.drain(0).is_err());
        assert!(queue.drain(65).is_err());
    }

    #[test]
    fn capacity_failure_is_atomic() {
        let (root, path) = fixture("bounded.txt");
        let queue = DesktopDeliveryQueue::new();
        let host = DesktopSourceHost::new();
        let paths = (0..=MAX_QUEUED_DELIVERIES).map(|_| path.clone());
        assert!(
            queue
                .enqueue_paths(&host, DesktopDeliveryKind::Dialog, paths)
                .is_err()
        );
        assert!(queue.drain(MAX_DELIVERY_DRAIN).expect("drain").is_empty());
        drop(root);
    }

    #[test]
    fn released_source_can_be_delivered_again() {
        let (_root, path) = fixture("reopen.txt");
        let queue = DesktopDeliveryQueue::new();
        let host = DesktopSourceHost::new();
        queue
            .enqueue_paths(&host, DesktopDeliveryKind::Dialog, [path.clone()])
            .expect("first");
        let first = queue.drain(1).expect("first drain");
        let source_id = first[0]
            .source
            .as_ref()
            .expect("source")
            .source_id
            .0
            .clone();
        queue.release(&source_id).expect("release");
        queue
            .enqueue_paths(&host, DesktopDeliveryKind::Dialog, [path])
            .expect("second");
        assert_eq!(
            queue.drain(1).expect("second drain")[0].status,
            DesktopDeliveryStatus::Opened
        );
    }

    #[test]
    fn governed_office_deliveries_reach_the_source_queue() {
        for name in ["chapter.ODT", "chapter.DOCX"] {
            let (_root, path) = fixture(name);
            assert!(super::governed_extension(&path));
            for kind in [
                DesktopDeliveryKind::Association,
                DesktopDeliveryKind::Dialog,
                DesktopDeliveryKind::Drop,
                DesktopDeliveryKind::CommandLine,
            ] {
                let queue = DesktopDeliveryQueue::new();
                let host = DesktopSourceHost::new();
                assert_eq!(
                    queue
                        .enqueue_paths(&host, kind, [path.clone()])
                        .expect("enqueue"),
                    1
                );
                let delivery = queue.drain(1).expect("drain").pop().expect("result");
                assert_eq!(delivery.status, DesktopDeliveryStatus::Opened);
                assert!(delivery.source.is_some());
            }
        }
    }

    #[test]
    fn unsupported_extension_is_a_path_free_rejection() {
        let (_root, path) = fixture("rejected.csv");
        let queue = DesktopDeliveryQueue::new();
        let host = DesktopSourceHost::new();
        assert_eq!(
            queue
                .enqueue_paths(&host, DesktopDeliveryKind::Drop, [path])
                .expect("enqueue"),
            0
        );
        let result = queue.drain(1).expect("drain").pop().expect("result");
        assert_eq!(result.status, DesktopDeliveryStatus::Rejected);
        let encoded = serde_json::to_string(&result).expect("serialize");
        assert!(!encoded.contains("rejected.csv"));
    }
}
