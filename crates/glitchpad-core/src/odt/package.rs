use super::{Failure, MIB, MIME, Node, Report, Result, check, limit, require, xml};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{Cursor, Read},
    sync::atomic::AtomicBool,
};
use zip::{CompressionMethod, ZipArchive};

pub(super) struct Package<'a> {
    archive: ZipArchive<Cursor<&'a [u8]>>,
    entries: BTreeMap<String, usize>,
    cancel: &'a AtomicBool,
    remaining: u64,
    pictures: BTreeSet<String>,
}
pub(super) fn path(name: &str) -> Result<()> {
    let key = name.strip_suffix('/').unwrap_or(name);
    if key.len() > 1024
        || key.contains(['\\', ':', '%', '?', '#'])
        || key.chars().any(char::is_control)
        || key.split('/').any(|p| matches!(p, "" | "." | ".."))
    {
        return Err(Failure::Blocked);
    }
    Ok(())
}
// Bound the central directory before the ZIP library allocates its index.
// The subset deliberately excludes multipart, prefixed and ZIP64 archives.
fn directory(bytes: &[u8]) -> Result<usize> {
    limit(bytes.len() <= 128 * MIB)?;
    require(bytes.starts_with(b"PK\x03\x04") && bytes.len() >= 38 + MIME.len())?;
    require(
        bytes[26..30] == [8, 0, 0, 0]
            && &bytes[30..38] == b"mimetype"
            && bytes[38..].starts_with(MIME.as_bytes()),
    )?;
    let tail = &bytes[bytes.len().saturating_sub(65557)..];
    let start = tail
        .windows(4)
        .rposition(|w| w == b"PK\x05\x06")
        .ok_or(Failure::Invalid)?;
    let end = &tail[start..];
    require(end.len() >= 22)?;
    let small = |i: usize| usize::from(u16::from_le_bytes([end[i], end[i + 1]]));
    let large =
        |i: usize| u32::from_le_bytes([end[i], end[i + 1], end[i + 2], end[i + 3]]) as usize;
    require(
        small(4) == 0 && small(6) == 0 && small(8) == small(10) && end.len() == 22 + small(20),
    )?;
    limit(small(10) <= 10_000 && large(12) <= 4 * MIB)?;
    require(large(16).checked_add(large(12)) == Some(bytes.len() - end.len()))?;
    Ok(small(10))
}
impl<'a> Package<'a> {
    pub(super) fn open(bytes: &'a [u8], android: bool, cancel: &'a AtomicBool) -> Result<Self> {
        let count = directory(bytes)?;
        let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|_| Failure::Invalid)?;
        require(archive.len() == count && archive.offset() == 0 && !archive.has_duplicate_names())?;
        archive
            .validate_header_consistency()
            .map_err(|_| Failure::Invalid)?;
        require(
            !archive
                .has_overlapping_entries()
                .map_err(|_| Failure::Invalid)?,
        )?;
        let mut entries = BTreeMap::new();
        let mut names = BTreeSet::new();
        let mut expanded = 0u64;
        let mut compressed = 0u64;
        let cap = if android { 256u64 } else { 512 } * 1024 * 1024;
        for i in 0..count {
            check(cancel)?;
            let f = archive.by_index_raw(i).map_err(|_| Failure::Invalid)?;
            let name = std::str::from_utf8(f.name_raw()).map_err(|_| Failure::Invalid)?;
            path(name)?;
            if f.encrypted() {
                return Err(Failure::Encrypted);
            }
            require(
                !f.is_symlink()
                    && matches!(
                        f.compression(),
                        CompressionMethod::Stored | CompressionMethod::Deflated
                    ),
            )?;
            if name == "mimetype" {
                require(
                    f.header_start() == 0
                        && f.compression() == CompressionMethod::Stored
                        && f.size() == MIME.len() as u64,
                )?;
            }
            let folded = name.trim_end_matches('/').to_lowercase();
            if folded.starts_with("basic/")
                || folded.starts_with("scripts/")
                || std::path::Path::new(&folded)
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("bin"))
            {
                return Err(Failure::Blocked);
            }
            require(names.insert(folded))?;
            entries.insert(name.to_owned(), i);
            expanded = expanded.checked_add(f.size()).ok_or(Failure::Limit)?;
            compressed = compressed
                .checked_add(f.compressed_size())
                .ok_or(Failure::Limit)?;
            limit(expanded <= cap && compressed <= bytes.len() as u64)?;
        }
        limit(expanded <= 100 * compressed)?;
        let mut pkg = Self {
            archive,
            entries,
            cancel,
            remaining: cap,
            pictures: BTreeSet::new(),
        };
        require(pkg.read("mimetype", MIME.len())? == MIME.as_bytes())?;
        Ok(pkg)
    }
    pub(super) fn len(&self) -> usize {
        self.entries.len()
    }
    pub(super) fn picture(&self, name: &str) -> bool {
        self.pictures.contains(name)
    }
    pub(super) fn contains(&self, name: &str) -> bool {
        self.entries.contains_key(name)
    }
    pub(super) fn read(&mut self, name: &str, max: usize) -> Result<Vec<u8>> {
        let i = *self.entries.get(name).ok_or(Failure::Invalid)?;
        let mut file = self.archive.by_index(i).map_err(|_| Failure::Invalid)?;
        let expected = usize::try_from(file.size()).map_err(|_| Failure::Limit)?;
        limit(expected <= max && file.size() <= self.remaining)?;
        let mut bytes = Vec::with_capacity(expected);
        let mut buf = [0u8; 8192];
        loop {
            check(self.cancel)?;
            let n = file.read(&mut buf).map_err(|_| Failure::Invalid)?;
            if n == 0 {
                break;
            }
            limit(bytes.len() + n <= expected)?;
            bytes.extend_from_slice(&buf[..n]);
        }
        require(bytes.len() == expected)?;
        self.remaining -= file.size();
        Ok(bytes)
    }
    pub(super) fn xml(
        &mut self,
        name: &str,
        root: &str,
        budget: &mut usize,
        report: &mut Report,
    ) -> Result<Node> {
        let bytes = self.read(name, 12 * MIB)?;
        let doc = xml::parse(
            std::str::from_utf8(&bytes).map_err(|_| Failure::Invalid)?,
            budget,
            self.cancel,
            report,
        )?;
        require(doc.tag == root)?;
        Ok(doc)
    }
    pub(super) fn validate(&mut self, manifest: &Node, report: &mut Report) -> Result<()> {
        let mut declared = BTreeSet::new();
        for n in &manifest.children {
            if n.tag.is_empty() {
                continue;
            }
            require(n.tag == "mf:file-entry")?;
            let name = n.attr("mf:full-path").ok_or(Failure::Invalid)?;
            let mime = n.attr("mf:media-type").ok_or(Failure::Invalid)?;
            require(declared.insert(name))?;
            if name == "/" {
                require(mime == MIME)?;
                continue;
            }
            path(name)?;
            require(name != "mimetype" && !name.starts_with("META-INF/"))?;
            if name.ends_with('/') {
                continue;
            }
            require(self.contains(name))?;
            match name {
                "content.xml" | "meta.xml" | "styles.xml" | "settings.xml" => {
                    require(mime == "text/xml")?;
                }
                _ if mime.starts_with("image/") => {
                    report.media += 1;
                    if name.starts_with("Pictures/") {
                        self.pictures.insert(name.to_owned());
                    }
                }
                _ => report.omit("Additional package part"),
            }
        }
        require(declared.contains("/") && declared.contains("content.xml"))?;
        for name in self.entries.keys() {
            require(
                name.ends_with('/')
                    || name == "mimetype"
                    || name.starts_with("META-INF/")
                    || declared.contains(name.as_str()),
            )?;
        }
        Ok(())
    }
}
