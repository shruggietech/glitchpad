//! Exercise archive checks and decoded XML/media separately. Random edits to
//! compressed streams alone rarely reach the semantic reader past the CRC.
use glitchpad_core::odt::{Failure, parse};
use serde_json::Value;
use std::{
    io::{Cursor, Read, Write},
    sync::{LazyLock, atomic::AtomicBool},
};
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

const NATIVE: &[u8] = include_bytes!("../../fixtures/odt/native/reader.odt");

// Only decompress the known fixture here. Fuzz input goes through the bounded
// production parser, never directly through an unbounded archive reader.
static PARTS: LazyLock<Vec<(String, Vec<u8>)>> = LazyLock::new(|| {
    let mut archive = ZipArchive::new(Cursor::new(NATIVE)).unwrap();
    (0..archive.len())
        .map(|index| {
            let mut file = archive.by_index(index).unwrap();
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes).unwrap();
            (file.name().expect("fixture entry name").into_owned(), bytes)
        })
        .collect()
});

fn repack(selector: u8, position: u16, payload: &[u8]) -> Vec<u8> {
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    // Keep the required mimetype intact for the structured path.
    let selected = 1 + usize::from(selector) % (PARTS.len() - 1);
    for (index, (path, data)) in PARTS.iter().enumerate() {
        writer
            .start_file(
                path.as_str(),
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .unwrap();
        if index == selected {
            let offset = usize::from(position) % (data.len() + 1);
            let end = (offset + payload.len()).min(data.len());
            writer.write_all(&data[..offset]).unwrap();
            writer.write_all(payload).unwrap();
            writer.write_all(&data[end..]).unwrap();
        } else {
            writer.write_all(data).unwrap();
        }
    }
    writer.finish().unwrap().into_inner()
}

fn inspect(bytes: &[u8], android: bool) -> Result<Value, Failure> {
    assert_eq!(
        parse(bytes, android, &AtomicBool::new(true)),
        Err(Failure::Unavailable)
    );
    let result = parse(bytes, android, &AtomicBool::new(false))?;
    assert_eq!(result["tree"]["type"], "root");
    let report = &result["report"];
    assert!(report["properties"].as_array().unwrap().len() <= 64);
    assert!(report["omissions"].as_array().unwrap().len() <= 32);
    let media = result["media"].as_array().unwrap();
    assert!(media.len() <= 128);
    for image in media {
        assert!(image.as_str().unwrap().len() <= 4 * (4_usize << 20).div_ceil(3));
    }
    Ok(result)
}

pub fn exercise(input: &[u8]) {
    if input.len() > 65_536 {
        return;
    }
    let android = input.last().is_some_and(|byte| byte & 1 == 1);
    if let [selector, lo, hi, payload @ ..] = input {
        if !input.starts_with(b"PK") {
            let package = repack(*selector, u16::from_le_bytes([*lo, *hi]), payload);
            let _ = inspect(&package, android);
            return;
        }
    }
    let _ = inspect(input, android);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_and_structured_seeds_reach_semantic_output() {
        let doc = inspect(NATIVE, false).unwrap();
        assert_eq!(doc["report"]["headings"], 1);
        assert_eq!(doc["media"].as_array().unwrap().len(), 1);
        for (index, (name, part)) in PARTS.iter().skip(1).enumerate() {
            let selector = u8::try_from(index).unwrap();
            assert_eq!(
                inspect(&repack(selector, 0, &part[..1]), true).unwrap(),
                doc,
                "{name}"
            );
            // A real edit must reach content, not just the outer archive.
            if name == "content.xml" {
                let offset = std::str::from_utf8(part).unwrap().find("Chapter").unwrap();
                let changed = repack(selector, u16::try_from(offset).unwrap(), b"Section");
                let result = inspect(&changed, true).unwrap();
                assert_eq!(
                    result["tree"]["children"][0]["children"][0]["value"],
                    "Section"
                );
            }
        }
    }
}
