//! PDF-only print handoff. No path, output destination or source mutation is accepted.
use glitchpad_core::contracts::{CoreError, CoreErrorCategory};
use glitchpad_core::source::{ExternalRevision, SourceId};

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PrintSnapshot {
    cursor: uuid::Uuid,
    digest: String,
    // The Android job owner binds the immutable cursor and digest, never the
    // payload. Only begin and handoff need the underlying document bytes.
    #[serde(skip_serializing)]
    bytes_base64: Option<String>,
}

fn matches_snapshot(snapshot: &PrintSnapshot) -> Result<bool, CoreError> {
    use sha2::{Digest, Sha256};
    let encoded = snapshot.bytes_base64.as_deref().ok_or_else(unavailable)?;
    let bytes = crate::pdf_save::decode_pdf(encoded)?;
    Ok(!snapshot.cursor.is_nil() && hex::encode(Sha256::digest(bytes)) == snapshot.digest)
}

fn verify_print_source(
    app: &tauri::AppHandle,
    source_id: Option<&SourceId>,
    revision: Option<&ExternalRevision>,
    snapshot: Option<&PrintSnapshot>,
) -> Result<(), CoreError> {
    let valid = match (source_id, revision, snapshot) {
        (Some(id), Some(expected), None) => {
            crate::images::document_prefix(app, id, expected)?.starts_with(b"%PDF-")
        }
        (None, None, Some(node)) => matches_snapshot(node)?,
        _ => false,
    };
    if valid { Ok(()) } else { Err(unavailable()) }
}

fn unavailable() -> CoreError {
    CoreError::new(
        CoreErrorCategory::Unavailable,
        "PDF printing is unavailable",
        true,
        true,
    )
}
#[tauri::command]
pub(crate) fn pdf_print_available() -> bool {
    cfg!(any(
        target_os = "android",
        target_os = "windows",
        target_os = "macos",
        target_os = "linux"
    ))
}

#[cfg(not(mobile))]
#[tauri::command]
pub(crate) async fn request_pdf_desktop_print(
    app: tauri::AppHandle,
    source_id: Option<SourceId>,
    expected_revision: Option<ExternalRevision>,
    snapshot: Option<PrintSnapshot>,
) -> Result<(), CoreError> {
    use tauri::Manager;
    let verified = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        verify_print_source(
            &verified,
            source_id.as_ref(),
            expected_revision.as_ref(),
            snapshot.as_ref(),
        )
    })
    .await
    .map_err(|_| unavailable())??;
    app.get_webview_window("main")
        .ok_or_else(unavailable)?
        .print()
        .map_err(|_| unavailable())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub(crate) async fn pdf_print_operation(
    app: tauri::AppHandle,
    source_id: Option<SourceId>,
    expected_revision: Option<ExternalRevision>,
    snapshot: Option<PrintSnapshot>,
    mut request: glitchpad_android_source::models::PdfPrintRequest,
) -> Result<glitchpad_android_source::models::PdfPrintResponse, CoreError> {
    use glitchpad_android_source::AndroidSourceExt;
    use sha2::{Digest, Sha256};
    if snapshot.as_ref().is_some_and(|node| {
        node.digest.len() != 64
            || node.bytes_base64.is_some()
                != matches!(request.operation.as_str(), "begin" | "handoff")
    }) {
        return Err(unavailable());
    }
    if uuid::Uuid::parse_str(&request.request_id).is_err()
        || !["begin", "append", "seal", "handoff", "inspect", "cancel"]
            .contains(&request.operation.as_str())
        || request.bytes.len() > 262144
        || request.sha256.len() > 64
    {
        return Err(unavailable());
    }
    request.owner = hex::encode(Sha256::digest(
        serde_json::to_vec(&(&source_id, &expected_revision, &snapshot))
            .map_err(|_| unavailable())?,
    ));
    crate::android_interactive::run(move || {
        if request.operation == "begin" || request.operation == "handoff" {
            verify_print_source(
                &app,
                source_id.as_ref(),
                expected_revision.as_ref(),
                snapshot.as_ref(),
            )?;
        }
        app.android_source()
            .pdf_print(request)
            .map_err(|_| unavailable())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn print_requires_a_matching_bounded_pdf_snapshot() {
        use sha2::{Digest, Sha256};
        let mut snapshot = PrintSnapshot {
            cursor: uuid::Uuid::new_v4(),
            digest: hex::encode(Sha256::digest(b"%PDF-1.4")),
            bytes_base64: Some("JVBERi0xLjQ=".into()),
        };
        assert!(matches_snapshot(&snapshot).unwrap());
        assert!(
            !serde_json::to_string(&snapshot)
                .unwrap()
                .contains("JVBERi0")
        );
        snapshot.bytes_base64 = Some("JVBERi0xLjc=".into());
        assert!(!matches_snapshot(&snapshot).unwrap());
        snapshot.bytes_base64 = Some("ZmFrZQ==".into());
        assert!(matches_snapshot(&snapshot).is_err());
        snapshot.bytes_base64 = None;
        assert!(matches_snapshot(&snapshot).is_err());
    }
}
