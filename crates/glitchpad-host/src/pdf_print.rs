//! PDF-only print handoff. No path, output destination or source mutation is accepted.
use glitchpad_core::contracts::{CoreError, CoreErrorCategory};
use glitchpad_core::source::{ExternalRevision, SourceId};

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct RecoveryPrint {
    record_id: uuid::Uuid,
    cursor: uuid::Uuid,
}

fn matches_snapshot(schema: u16, content: &str, cursor: uuid::Uuid) -> bool {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    #[derive(serde::Deserialize)]
    struct Snapshot<'a> {
        version: u8,
        cursor: uuid::Uuid,
        bytes: &'a str,
    }
    schema == glitchpad_core::recovery::PDF_RECOVERY_SCHEMA_VERSION
        && serde_json::from_str::<Snapshot<'_>>(content).is_ok_and(|snapshot| {
            snapshot.version == 1
                && snapshot.cursor == cursor
                && snapshot
                    .bytes
                    .get(..8)
                    .and_then(|prefix| STANDARD.decode(prefix).ok())
                    .is_some_and(|prefix| prefix.starts_with(b"%PDF-"))
        })
}

// Never infer source authority from a recovery hint. The private store verifies
// the checksum, schema and expiry before we compare the selected cursor.
fn verify_print_source(
    app: &tauri::AppHandle,
    source_id: Option<&SourceId>,
    revision: Option<&ExternalRevision>,
    recovery: Option<&RecoveryPrint>,
) -> Result<(), CoreError> {
    use tauri::Manager;
    let valid = match (source_id, revision, recovery) {
        (Some(id), Some(expected), None) => {
            crate::images::document_prefix(app, id, expected)?.starts_with(b"%PDF-")
        }
        (None, None, Some(snapshot)) => {
            let record = app
                .state::<crate::RecoveryHostState>()
                .store()?
                .load(&snapshot.record_id.to_string())?;
            matches_snapshot(record.schema_version, &record.content, snapshot.cursor)
        }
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
    recovery: Option<RecoveryPrint>,
) -> Result<(), CoreError> {
    use tauri::Manager;
    let verified = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        verify_print_source(
            &verified,
            source_id.as_ref(),
            expected_revision.as_ref(),
            recovery.as_ref(),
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
    recovery: Option<RecoveryPrint>,
    mut request: glitchpad_android_source::models::PdfPrintRequest,
) -> Result<glitchpad_android_source::models::PdfPrintResponse, CoreError> {
    use glitchpad_android_source::AndroidSourceExt;
    use sha2::{Digest, Sha256};
    if uuid::Uuid::parse_str(&request.request_id).is_err()
        || !["begin", "append", "seal", "handoff", "inspect", "cancel"]
            .contains(&request.operation.as_str())
        || request.bytes.len() > 262144
        || request.sha256.len() > 64
    {
        return Err(unavailable());
    }
    request.owner = hex::encode(Sha256::digest(
        serde_json::to_vec(&(&source_id, &expected_revision, &recovery))
            .map_err(|_| unavailable())?,
    ));
    crate::android_interactive::run(move || {
        if request.operation == "begin" || request.operation == "handoff" {
            verify_print_source(
                &app,
                source_id.as_ref(),
                expected_revision.as_ref(),
                recovery.as_ref(),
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
    fn detached_print_requires_a_matching_pdf_snapshot() {
        let cursor = uuid::Uuid::new_v4();
        let data = format!(r#"{{"version":1,"cursor":"{cursor}","bytes":"JVBERi0xLjQ="}}"#);
        assert!(matches_snapshot(2, &data, cursor));
        assert!(!matches_snapshot(1, &data, cursor));
        assert!(!matches_snapshot(2, &data, uuid::Uuid::new_v4()));
        assert!(!matches_snapshot(
            2,
            &data.replace("JVBERi0", "ZmFrZSA"),
            cursor
        ));
        assert!(!matches_snapshot(2, "{}", cursor));
    }
}
