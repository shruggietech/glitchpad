//! Read-only `OpenDocument` Text subset. No file, URI, network or shell authority.
mod package;
mod render;
mod xml;
use serde::Serialize;
use serde_json::{Value, json};
use std::sync::atomic::{AtomicBool, Ordering};
use xml::Node;

const MIB: usize = 1 << 20;
const MIME: &str = "application/vnd.oasis.opendocument.text";
#[derive(Debug, PartialEq, Eq, Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Failure {
    Invalid,
    Encrypted,
    Limit,
    Blocked,
    Unavailable,
    Changed,
}
type Result<T> = std::result::Result<T, Failure>;
fn check(cancel: &AtomicBool) -> Result<()> {
    if cancel.load(Ordering::Acquire) {
        Err(Failure::Unavailable)
    } else {
        Ok(())
    }
}
fn require(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(Failure::Invalid) }
}
fn limit(ok: bool) -> Result<()> {
    if ok { Ok(()) } else { Err(Failure::Limit) }
}
#[derive(Default, Serialize)]
struct Report {
    version: String,
    parts: usize,
    relationships: usize,
    media: usize,
    headings: usize,
    tables: usize,
    notes: usize,
    styles: usize,
    comments: bool,
    changes: bool,
    properties: Vec<Value>,
    omissions: Vec<Omission>,
    omitted: usize,
}
#[derive(Serialize)]
struct Omission {
    category: &'static str,
    part: &'static str,
    count: usize,
}
impl Report {
    fn omit(&mut self, category: &'static str) {
        self.omitted += 1;
        if let Some(o) = self.omissions.iter_mut().find(|o| o.category == category) {
            o.count += 1;
        } else if self.omissions.len() < 32 {
            self.omissions.push(Omission {
                category,
                part: "ODT",
                count: 1,
            });
        }
    }
    fn property(&mut self, name: &str, value: &str, source: &str) {
        if self.properties.len() >= 64 {
            self.omit("Property limit");
            return;
        }
        if value.chars().count() > 768 || name.chars().count() > 96 {
            self.omit("Truncated property");
        }
        self.properties.push(json!({"name":name.chars().take(96).collect::<String>(),"value":value.chars().take(768).collect::<String>(),"source":source,"type":"text"}));
    }
    // Treat application preferences as inert, bounded metadata only.
    fn settings(&mut self, node: &Node) {
        if node.tag == "cfg:config-item" {
            match node.attr("cfg:name") {
                Some(
                    name @ ("ZoomFactor" | "ViewAreaWidth" | "ViewAreaHeight" | "ShowGrid"
                    | "ShowTables"),
                ) => {
                    self.property(name, &node.text(), "settings.xml");
                }
                _ => self.omit("Application setting ignored"),
            }
        } else {
            for child in &node.children {
                self.settings(child);
            }
        }
    }
    fn properties(&mut self, root: &Node) {
        if let Some(meta) = root.child("o:meta") {
            for n in &meta.children {
                if n.tag == "m:document-statistic" {
                    for (k, v) in &n.attrs {
                        self.property(k, v, "meta.xml");
                    }
                } else if n.tag.starts_with("m:") || n.tag.starts_with("dc:") {
                    let name = n.attr("m:name").unwrap_or(&n.tag);
                    self.property(name, &n.text(), "meta.xml");
                } else if !n.tag.is_empty() {
                    self.omit("Unsupported metadata");
                }
            }
        }
    }
}

/// Parse an immutable, revision-bound snapshot into an inert office tree.
///
/// # Errors
/// Returns a bounded reason for unsupported input, invalid packages or cancellation.
pub fn parse(bytes: &[u8], android: bool, cancel: &AtomicBool) -> Result<Value> {
    check(cancel)?;
    let mut pkg = package::Package::open(bytes, android, cancel)?;
    let mut report = Report {
        parts: pkg.len(),
        ..Report::default()
    };
    let mut budget = 100_000usize;
    let manifest = pkg.xml(
        "META-INF/manifest.xml",
        "mf:manifest",
        &mut budget,
        &mut report,
    )?;
    pkg.validate(&manifest, &mut report)?;
    let content = pkg.xml(
        "content.xml",
        "o:document-content",
        &mut budget,
        &mut report,
    )?;
    let version = content.attr("o:version").ok_or(Failure::Invalid)?;
    require(matches!(version, "1.0" | "1.1" | "1.2" | "1.3" | "1.4"))?;
    report.version = format!("OpenDocument Text {version}");
    report.property("mimetype", MIME, "mimetype");
    let mut styles = None;
    for (part, root) in [
        ("styles.xml", "o:document-styles"),
        ("meta.xml", "o:document-meta"),
        ("settings.xml", "o:document-settings"),
    ] {
        if pkg.contains(part) {
            let doc = pkg.xml(part, root, &mut budget, &mut report)?;
            match part {
                "meta.xml" => report.properties(&doc),
                "styles.xml" => styles = Some(doc),
                _ => {
                    if let Some(node) = doc.child("o:settings") {
                        report.settings(node);
                    }
                }
            }
        }
    }
    require(
        content
            .children
            .iter()
            .filter(|n| n.tag == "o:body")
            .count()
            == 1,
    )?;
    let body = content
        .child("o:body")
        .filter(|b| b.children.iter().filter(|n| !n.tag.is_empty()).count() == 1)
        .and_then(|b| b.child("o:text"))
        .ok_or(Failure::Invalid)?;
    let (tree, media) = render::document(
        &content,
        styles.as_ref(),
        body,
        &mut pkg,
        &mut report,
        cancel,
    )?;
    check(cancel)?;
    let mut result = json!({"report":report});
    result["tree"] = tree;
    result["media"] = Value::Array(media);
    Ok(result)
}
