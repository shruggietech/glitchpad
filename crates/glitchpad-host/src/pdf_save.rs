//! Single native writer boundary and temporary, non-restorable import sources.

use base64::{Engine as _, engine::general_purpose::STANDARD};
use glitchpad_core::contracts::{CoreError, CoreErrorCategory};
use glitchpad_core::source::{ExternalRevision, MAX_SAVE_BYTES, SourceId};
use tauri::Manager;
use uuid::Uuid;
#[cfg(target_os = "android")]
use {
    crate::android_source::AndroidSourceHost,
    glitchpad_core::source::AndroidSourceSummary as Summary,
};
#[cfg(not(mobile))]
use {
    crate::{
        desktop_delivery::DesktopDeliveryQueue,
        source::{DesktopDelivery, DesktopSourceHost},
    },
    glitchpad_core::source::{DesktopSourceSummary as Summary, SaveOperationId, SaveRequest},
    tauri_plugin_dialog::DialogExt,
};

#[derive(serde::Deserialize)]
pub(crate) struct PdfWrite {
    request_id: Uuid,
    session_revision: u64,
    replace: Option<(SourceId, ExternalRevision)>,
    export: bool,
    bytes_base64: String,
}

#[derive(serde::Serialize)]
pub(crate) struct PdfReceipt {
    request_id: Uuid,
    session_revision: u64,
    byte_count: usize,
    source: Summary,
}

fn failure() -> CoreError {
    CoreError::new(
        CoreErrorCategory::Unavailable,
        "PDF host operation did not complete",
        true,
        true,
    )
}

fn decode(request: &PdfWrite) -> Result<Vec<u8>, CoreError> {
    if request.replace.is_some() && (request.export || cfg!(target_os = "android")) {
        return Err(failure());
    }
    decode_pdf(&request.bytes_base64)
}

pub(crate) fn decode_pdf(encoded: &str) -> Result<Vec<u8>, CoreError> {
    let max = if cfg!(target_os = "android") {
        MAX_SAVE_BYTES / 2
    } else {
        MAX_SAVE_BYTES
    };
    decode_with_limit(encoded, max)
}

fn decode_with_limit(encoded: &str, max: u64) -> Result<Vec<u8>, CoreError> {
    let limit = || {
        CoreError::new(
            CoreErrorCategory::BudgetExceeded,
            "The PDF exceeds the save budget",
            true,
            true,
        )
    };
    if encoded.len() as u64 > max.div_ceil(3) * 4 {
        return Err(limit());
    }
    let mut bytes = Vec::new();
    bytes
        .try_reserve_exact(base64::decoded_len_estimate(encoded.len()))
        .map_err(|_| {
            CoreError::new(
                CoreErrorCategory::ResourceLimit,
                "Insufficient memory to prepare the PDF",
                true,
                true,
            )
        })?;
    STANDARD
        .decode_vec(encoded, &mut bytes)
        .map_err(|_| failure())?;
    if bytes.len() as u64 > max {
        return Err(limit());
    }
    if !bytes.starts_with(b"%PDF-") {
        return Err(failure());
    }
    Ok(bytes)
}

#[cfg(not(mobile))]
static CANCELLED: std::sync::Mutex<std::collections::VecDeque<Uuid>> =
    std::sync::Mutex::new(std::collections::VecDeque::new());

#[tauri::command]
pub(crate) async fn cancel_pdf_save(
    app: tauri::AppHandle,
    request_id: Uuid,
) -> Result<(), CoreError> {
    #[cfg(not(mobile))]
    {
        drop(app);
        let mut pending = CANCELLED.lock().map_err(|_| failure())?;
        if pending.len() >= 64 {
            pending.pop_front();
        }
        pending.push_back(request_id);
        Ok(())
    }
    #[cfg(target_os = "android")]
    {
        crate::android_interactive::run(move || {
            app.state::<AndroidSourceHost>()
                .cancel_pdf_save(&request_id.to_string());
            Ok(())
        })
        .await
    }
}

#[cfg(not(mobile))]
fn active(id: Uuid) -> Result<(), CoreError> {
    let mut pending = CANCELLED.lock().map_err(|_| failure())?;
    if let Some(index) = pending.iter().position(|entry| *entry == id) {
        pending.remove(index);
        return Err(failure().with_context("reason", "picker_cancelled"));
    }
    Ok(())
}

#[cfg(not(mobile))]
fn replace(
    host: &DesktopSourceHost,
    request: &PdfWrite,
    bytes: Vec<u8>,
) -> Result<Summary, CoreError> {
    let (source_id, expected_external_revision) = request.replace.clone().ok_or_else(failure)?;
    active(request.request_id)?;
    host.note_session_revision(&source_id, request.session_revision)?;
    let receipt = host.save_checked(
        SaveRequest {
            operation_id: SaveOperationId(request.request_id.as_u64_pair().1),
            source_id,
            expected_external_revision,
            expected_session_revision: request.session_revision,
            bytes,
            durability_acknowledgement: None,
            overwrite_authorization: None,
        },
        Some(&|| active(request.request_id)),
    )?;
    host.committed_pdf(&receipt)
}

#[cfg(not(mobile))]
fn write_desktop(
    app: &tauri::AppHandle,
    request: &PdfWrite,
    bytes: Vec<u8>,
) -> Result<Option<Summary>, CoreError> {
    let host = app.state::<DesktopSourceHost>();
    if let Some((id, _)) = &request.replace {
        let probe = app.state::<crate::lifecycle_probe::LifecycleProbeState>();
        if probe.pdf_probe_root()?.is_some() {
            host.verify_probe_form(id, &probe)?;
        }
        return replace(&host, request, bytes).map(Some);
    }
    active(request.request_id)?;
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("PDF", &["pdf"])
        .set_file_name(if request.export {
            "pages.pdf"
        } else {
            "edited.pdf"
        })
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|_| failure())?;
    let summary = host.create_pdf_copy(&path, &bytes, || active(request.request_id))?;
    if !request.export {
        app.state::<DesktopDeliveryQueue>()
            .register_pdf_copy(&summary.source_id)?;
    }
    Ok(Some(summary))
}

#[tauri::command]
pub(crate) async fn save_pdf(
    app: tauri::AppHandle,
    request: PdfWrite,
) -> Result<Option<PdfReceipt>, CoreError> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = decode(&request)?;
        let byte_count = bytes.len();
        #[cfg(not(mobile))]
        let result = write_desktop(&app, &request, bytes)?;
        #[cfg(target_os = "android")]
        let result = {
            drop(bytes);
            Some(app.state::<AndroidSourceHost>().save_pdf_copy(
                &request.request_id.to_string(),
                &request.bytes_base64,
                byte_count,
                request.export,
            )?)
        };
        Ok(result.map(|source| PdfReceipt {
            request_id: request.request_id,
            session_revision: request.session_revision,
            byte_count,
            source,
        }))
    })
    .await
    .map_err(|_| failure())?
}

#[cfg(not(mobile))]
fn choose_desktop(app: &tauri::AppHandle, image: bool) -> Result<Vec<Summary>, CoreError> {
    let picker = app.dialog().file();
    let Some(files) = (if image {
        picker
            .add_filter(
                "Image",
                &["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff"],
            )
            .blocking_pick_file()
            .map(|file| vec![file])
    } else {
        picker.add_filter("PDF", &["pdf"]).blocking_pick_files()
    }) else {
        return Ok(Vec::new());
    };
    if files.len() > 64 {
        return Err(CoreError::new(
            CoreErrorCategory::BudgetExceeded,
            "Choose at most 64 documents",
            true,
            true,
        ));
    }
    let host = app.state::<DesktopSourceHost>();
    let mut sources = Vec::new();
    for file in files {
        let result = file
            .into_path()
            .map_err(|_| failure())
            .and_then(|path| host.acquire_pdf_import(DesktopDelivery::dialog(path)));
        match result {
            Ok(source) => sources.push(source),
            Err(error) => {
                for source in sources {
                    let _ = host.close(&source.source_id);
                }
                return Err(error);
            }
        }
    }
    Ok(sources)
}

#[tauri::command]
pub(crate) async fn choose_pdf_imports(
    app: tauri::AppHandle,
    image: Option<bool>,
) -> Result<Vec<Summary>, CoreError> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(not(mobile))]
        {
            choose_desktop(&app, image.unwrap_or(false))
        }
        #[cfg(target_os = "android")]
        {
            app.state::<AndroidSourceHost>()
                .choose_pdf_imports(image.unwrap_or(false))
        }
    })
    .await
    .map_err(|_| failure())?
}

#[cfg(all(test, not(mobile)))]
pub(crate) fn pressure_pdf(size: usize) -> Vec<u8> {
    // Pad between trailer and startxref so every object offset stays valid.
    let form = include_bytes!("../../../fixtures/pdf/s063-form.pdf");
    let marker = b"startxref";
    let offset = form
        .windows(marker.len())
        .rposition(|window| window == marker)
        .unwrap();
    let mut bytes = Vec::with_capacity(size);
    bytes.extend_from_slice(&form[..offset]);
    bytes.resize(size - (form.len() - offset), b' ');
    bytes.extend_from_slice(&form[offset..]);
    bytes
}

#[cfg(all(test, not(mobile)))]
mod tests {
    use super::*;
    use crate::source::{DesktopDelivery, DesktopSourceHost};
    use std::fs;

    #[test]
    fn desktop_and_android_pdf_budgets_check_decoded_bytes() {
        for max in [MAX_SAVE_BYTES, MAX_SAVE_BYTES / 2] {
            let mut input = vec![0; usize::try_from(max).unwrap()];
            input[..5].copy_from_slice(b"%PDF-");
            let exact = STANDARD.encode(&input);
            let before = crate::performance::current_working_set_bytes().unwrap();
            let decoded = decode_with_limit(&exact, max).unwrap();
            let during = crate::performance::current_working_set_bytes().unwrap();
            assert_eq!(decoded, input);
            drop(decoded);
            println!(
                "S065 decoded_bytes={max} test_process_rss_before={before} test_process_rss_with_output={during}"
            );
            let encoded_len = exact.len();
            drop(exact);
            input.push(0);
            let over = STANDARD.encode(&input);
            assert_eq!(over.len(), encoded_len);
            assert_eq!(
                decode_with_limit(&over, max).unwrap_err().category,
                CoreErrorCategory::BudgetExceeded
            );
            drop(over);
            let invalid = "!".repeat(encoded_len + 1);
            assert_eq!(
                decode_with_limit(&invalid, max).unwrap_err().category,
                CoreErrorCategory::BudgetExceeded
            );
        }
    }

    #[test]
    #[ignore = "run by scripts/test-save-pressure.py in a dedicated process"]
    fn constrained_decode() {
        let input = pressure_pdf(usize::try_from(MAX_SAVE_BYTES).unwrap());
        let encoded = STANDARD.encode(&input);
        let before = crate::performance::current_working_set_bytes().unwrap();
        #[cfg(target_os = "macos")]
        {
            // Resident load, not an address-space refusal on Darwin.
            let held = vec![0x5au8; 64 * 1024 * 1024];
            assert_eq!(decode_pdf(&encoded).unwrap(), input);
            let during = crate::performance::current_working_set_bytes().unwrap();
            assert!(std::hint::black_box(&held).iter().all(|&byte| byte == 0x5a));
            println!(
                "S067 retained={} rss_before={before} rss_loaded={during}",
                held.len()
            );
        }
        #[cfg(not(target_os = "macos"))]
        {
            use std::io::{self, Write as _};
            let synchronize = |event: &str, expected: &str| {
                println!("S067 {event}");
                io::stdout().flush().unwrap();
                let mut line = String::new();
                io::stdin().read_line(&mut line).unwrap();
                assert_eq!(line.trim(), expected);
            };
            println!("S067 rss_before={before}");
            synchronize("memory ready", "limited");
            let result = decode_pdf(&encoded);
            synchronize("decode finished", "released");
            let Err(failure) = result else {
                panic!("OS limit did not reject allocation");
            };
            assert_eq!(failure.category, CoreErrorCategory::ResourceLimit);
            println!("S067 memory refused");
        }
        assert_eq!(decode_pdf(&encoded).unwrap(), input);
        println!("S067 memory verified");
    }

    #[test]
    fn desktop_save_conflict_import_and_create_only_copy() {
        let directory = std::env::temp_dir().join(format!("gp-pdf-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&directory).unwrap();
        let original = directory.join("original.pdf");
        let copy = directory.join("copy.pdf");
        fs::write(&original, b"%PDF-old").unwrap();
        let host = DesktopSourceHost::new();
        let source = host.acquire(DesktopDelivery::dialog(&original)).unwrap();
        let import = host
            .acquire_pdf_import(DesktopDelivery::dialog(&original))
            .unwrap();
        assert_ne!(import.source_id, source.source_id);
        assert!(!import.descriptor.capabilities.write);
        host.close(&import.source_id).unwrap();
        let bytes = b"%PDF-new";
        let mut request = PdfWrite {
            request_id: uuid::Uuid::new_v4(),
            session_revision: 2,
            replace: Some((source.source_id.clone(), source.external_revision.clone())),
            export: false,
            bytes_base64: STANDARD.encode(bytes),
        };
        CANCELLED.lock().unwrap().push_back(request.request_id);
        assert!(replace(&host, &request, bytes.to_vec()).is_err());
        assert_eq!(fs::read(&original).unwrap(), b"%PDF-old");
        let saved = replace(&host, &request, decode(&request).unwrap()).unwrap();
        assert_eq!(saved.source_id, source.source_id);
        assert_eq!(fs::read(&original).unwrap(), bytes);
        assert_ne!(saved.external_revision, source.external_revision);
        request.replace = Some((source.source_id.clone(), saved.external_revision));
        fs::write(&original, b"%PDF-external").unwrap();
        assert!(replace(&host, &request, bytes.to_vec()).is_err());
        assert!(host.create_pdf_copy(&original, bytes, || Ok(())).is_err());
        assert_eq!(fs::read(&original).unwrap(), b"%PDF-external");
        assert!(
            host.create_pdf_copy(&copy, bytes, || Err(failure()))
                .is_err()
        );
        assert!(!copy.exists());
        let new = host.create_pdf_copy(&copy, bytes, || Ok(())).unwrap();
        assert_ne!(source.source_id, new.source_id);
        assert_eq!(fs::read(&copy).unwrap(), bytes);
        host.close(&source.source_id).unwrap();
        host.close(&new.source_id).unwrap();
        assert_eq!(host.resource_snapshot().unwrap().sources, 0);
        fs::remove_dir_all(&directory).unwrap();
    }
}
