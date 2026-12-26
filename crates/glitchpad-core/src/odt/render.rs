use super::{Failure, MIB, Node, Report, Result, check, limit, package::Package};
use base64::{Engine, engine::general_purpose::STANDARD};
use percent_encoding::{NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::atomic::AtomicBool,
};

fn element(tag: &str, props: Value, children: Vec<Value>) -> Value {
    let mut node = json!({"type":"element","tagName":tag});
    node["properties"] = props;
    node["children"] = Value::Array(children);
    node
}
fn text(value: &str) -> Value {
    json!({"type":"text","value":value})
}
fn repeat(node: &Node, key: &str, max: usize) -> Result<usize> {
    let n = node
        .attr(key)
        .unwrap_or("1")
        .parse::<usize>()
        .map_err(|_| Failure::Invalid)?;
    limit(n > 0 && n <= max)?;
    Ok(n)
}
#[derive(Default, Clone, Copy)]
struct Format {
    bold: Option<bool>,
    italic: Option<bool>,
    underline: Option<bool>,
}
#[derive(Default)]
struct Styles<'a> {
    rules: BTreeMap<(&'a str, &'a str), &'a Node>,
    // Bit zero describes level one. The XML depth bound is below 64.
    lists: BTreeMap<&'a str, u64>,
}
impl<'a> Styles<'a> {
    fn collect(&mut self, root: &'a Node, report: &mut Report) {
        for group in &root.children {
            if !matches!(group.tag.as_str(), "o:automatic-styles" | "o:styles") {
                continue;
            }
            for n in &group.children {
                let Some(name) = n.attr("st:name") else {
                    continue;
                };
                if name.len() > 256 {
                    report.omit("Style name limit");
                    continue;
                }
                if n.tag == "st:style" {
                    if let Some(family) = n.attr("st:family")
                        && self.rules.insert((family, name), n).is_some()
                    {
                        report.omit("Duplicate style");
                    }
                } else if n.tag == "t:list-style" {
                    let mut mask = 0;
                    for level in &n.children {
                        if level.tag == "t:list-level-style-number"
                            && level.attr("st:num-format") != Some("")
                            && let Some(depth @ 1..=48) =
                                level.attr("t:level").and_then(|v| v.parse::<u8>().ok())
                        {
                            mask |= 1u64 << (depth - 1);
                        }
                    }
                    self.lists.insert(name, mask);
                }
            }
        }
        report.styles = self.rules.len() + self.lists.len();
    }
    fn resolve<'s>(&'s self, family: &str, mut name: &'s str, report: &mut Report) -> Format {
        let mut f = Format::default();
        for _ in 0..20 {
            let Some(n) = self.rules.get(&(family, name)) else {
                report.omit("Missing style");
                return f;
            };
            if let Some(p) = n.child("st:text-properties") {
                f.bold = f.bold.or_else(|| {
                    p.attr("fo:font-weight")
                        .map(|v| matches!(v, "bold" | "700" | "800" | "900"))
                });
                f.italic = f
                    .italic
                    .or_else(|| p.attr("fo:font-style").map(|v| v == "italic"));
                f.underline = f
                    .underline
                    .or_else(|| p.attr("st:text-underline-style").map(|v| v != "none"));
            }
            let Some(next) = n.attr("st:parent-style-name") else {
                return f;
            };
            name = next;
        }
        report.omit("Cyclic or deep style");
        f
    }
}

struct Reader<'a, 'b> {
    package: &'a mut Package<'b>,
    report: &'a mut Report,
    cancel: &'a AtomicBool,
    styles: Styles<'a>,
    media: Vec<Value>,
    slots: BTreeMap<String, usize>,
    bytes: usize,
    attempted: BTreeSet<String>,
    work: usize,
    chars: usize,
    cells: usize,
    notes: Vec<Value>,
}
pub(super) fn document(
    content: &Node,
    styles: Option<&Node>,
    body: &Node,
    package: &mut Package<'_>,
    report: &mut Report,
    cancel: &AtomicBool,
) -> Result<(Value, Vec<Value>)> {
    let mut rules = Styles::default();
    if let Some(root) = styles {
        rules.collect(root, report);
    }
    rules.collect(content, report);
    let mut reader = Reader {
        package,
        report,
        cancel,
        styles: rules,
        media: Vec::new(),
        slots: BTreeMap::new(),
        bytes: 0,
        attempted: BTreeSet::new(),
        work: 0,
        chars: 0,
        cells: 0,
        notes: Vec::new(),
    };
    let mut children = reader.children(body, Context::default())?;
    children.append(&mut reader.notes);
    let mut root = json!({"type":"root"});
    root["children"] = Value::Array(children);
    Ok((root, reader.media))
}
#[derive(Default, Clone, Copy)]
struct Context {
    format: Format,
    list_mask: u64,
    level: u8,
    header: bool,
    tables: u8,
    inline: bool,
    note: bool,
}
impl Format {
    fn over(self, base: Self) -> Self {
        Self {
            bold: self.bold.or(base.bold),
            italic: self.italic.or(base.italic),
            underline: self.underline.or(base.underline),
        }
    }
    fn run(self, value: &str) -> Value {
        let mut run = text(value);
        for (on, tag) in [
            (self.bold, "strong"),
            (self.italic, "em"),
            (self.underline, "u"),
        ] {
            if on == Some(true) {
                run = element(tag, json!({}), vec![run]);
            }
        }
        run
    }
}
fn bookmark(name: &str) -> String {
    format!("bookmark-{}", utf8_percent_encode(name, NON_ALPHANUMERIC))
}
impl Reader<'_, '_> {
    fn charge(&mut self, bytes: usize) -> Result<()> {
        check(self.cancel)?;
        self.work += 1;
        self.chars += bytes;
        limit(self.work <= 50_000 && self.chars <= 4 * MIB)
    }
    fn children(&mut self, n: &Node, ctx: Context) -> Result<Vec<Value>> {
        let mut out = Vec::new();
        for child in &n.children {
            let times = match child.tag.as_str() {
                "table:table-row" => repeat(child, "table:number-rows-repeated", 1024)?,
                "table:table-cell" | "table:covered-table-cell" => {
                    repeat(child, "table:number-columns-repeated", 128)?
                }
                _ => 1,
            };
            for _ in 0..times {
                self.charge(child.value.len())?;
                self.emit(child, ctx, &mut out)?;
            }
        }
        Ok(out)
    }
    fn picture(&mut self, n: &Node, alt: &str) -> Result<Value> {
        let Some(path) = n.attr("x:href") else {
            self.report.omit("Inline or missing image");
            return Ok(text(alt));
        };
        let path = path.strip_prefix("./").unwrap_or(path);
        let slot = if let Some(slot) = self.slots.get(path) {
            *slot
        } else {
            if self.attempted.len() >= 128
                || !self.package.picture(path)
                || !self.attempted.insert(path.to_owned())
            {
                self.report.omit("Unavailable picture");
                return Ok(text(alt));
            }
            let bytes = match self
                .package
                .read(path, (4 * MIB).min(24 * MIB - self.bytes))
            {
                Ok(data) => data,
                Err(Failure::Unavailable) => return Err(Failure::Unavailable),
                Err(_) => {
                    self.report.omit("Invalid or oversized picture");
                    return Ok(text(alt));
                }
            };
            self.bytes += bytes.len();
            let slot = self.media.len();
            self.slots.insert(path.to_owned(), slot);
            self.media.push(Value::String(STANDARD.encode(bytes)));
            slot
        };
        Ok(element(
            "img",
            json!({"alt":alt,"dataMarkdownTarget":format!("office-image-{slot}")}),
            vec![],
        ))
    }
    fn note(&mut self, n: &Node, ctx: Context) -> Result<Value> {
        if ctx.note {
            return Err(Failure::Limit);
        }
        self.report.notes += 1;
        let id = self.report.notes;
        let label = n
            .child("t:note-citation")
            .map_or_else(|| id.to_string(), Node::text);
        self.charge(label.len() * 2)?;
        let mut body = vec![element(
            "a",
            json!({"dataMarkdownTarget":format!("#ref-{id}")}),
            vec![text(&format!("Back to note {label}"))],
        )];
        if let Some(child) = n.child("t:note-body") {
            body.extend(self.children(
                child,
                Context {
                    note: true,
                    inline: false,
                    ..ctx
                },
            )?);
        } else {
            self.report.omit("Missing note body");
        }
        self.notes
            .push(element("section", json!({"id":format!("note-{id}")}), body));
        Ok(element(
            "sup",
            json!({}),
            vec![element(
                "a",
                json!({"id":format!("ref-{id}"),"dataMarkdownTarget":format!("#note-{id}")}),
                vec![text(&label)],
            )],
        ))
    }
    fn table(&mut self, n: &Node, ctx: Context) -> Result<Value> {
        limit(ctx.tables < 4)?;
        self.report.tables += 1;
        let mut rows = Vec::new();
        let mut groups = Vec::new();
        let inner = Context {
            tables: ctx.tables + 1,
            header: false,
            inline: false,
            ..ctx
        };
        if let Some(title) = n.child("table:title").or_else(|| n.child("svg:title")) {
            let caption = title.text();
            self.charge(caption.len())?;
            groups.push(element("caption", json!({}), vec![text(&caption)]));
        } else if let Some(name) = n.attr("table:name") {
            self.charge(name.len())?;
            groups.push(element("caption", json!({}), vec![text(name)]));
        }
        for child in &n.children {
            self.charge(0)?;
            match child.tag.as_str() {
                "table:table-header-rows" => groups.push(element(
                    "thead",
                    json!({}),
                    self.children(
                        child,
                        Context {
                            header: true,
                            ..inner
                        },
                    )?,
                )),
                "table:table-row" => {
                    for _ in 0..repeat(child, "table:number-rows-repeated", 1024)? {
                        self.charge(0)?;
                        rows.push(element("tr", json!({}), self.children(child, inner)?));
                    }
                }
                "table:table-rows" | "table:table-row-group" => {
                    rows.extend(self.children(child, inner)?);
                }
                "" | "table:table-column" | "table:table-columns" | "table:title" | "svg:title" => {
                }
                _ => self.report.omit("Unsupported table structure"),
            }
        }
        groups.push(element("tbody", json!({}), rows));
        Ok(element("table", json!({}), groups))
    }
    fn styled(&mut self, n: &Node, ctx: Context, out: &mut Vec<Value>) -> Result<()> {
        let span = n.tag == "t:span";
        let mut inner = Context {
            inline: true,
            ..ctx
        };
        if let Some(name) = n.attr("t:style-name") {
            inner.format = self
                .styles
                .resolve(if span { "text" } else { "paragraph" }, name, self.report)
                .over(ctx.format);
        }
        let body = self.children(n, inner)?;
        if span {
            out.extend(body);
        } else if n.tag == "t:h" {
            self.report.headings += 1;
            let level = n
                .attr("t:outline-level")
                .and_then(|v| v.parse::<u8>().ok())
                .unwrap_or(1)
                .clamp(1, 6);
            out.push(element(&format!("h{level}"), json!({}), body));
        } else {
            out.push(element("p", json!({}), body));
        }
        Ok(())
    }
    fn drawing(&mut self, n: &Node, out: &mut Vec<Value>) -> Result<()> {
        if n.tag == "d:image" {
            out.push(self.picture(n, "")?);
        } else if let Some(image) = n.child("d:image") {
            let alt = n
                .child("svg:title")
                .or_else(|| n.child("svg:desc"))
                .map(Node::text)
                .unwrap_or_default();
            self.charge(alt.len())?;
            out.push(self.picture(image, &alt)?);
        } else {
            self.report.omit("Drawing or embedded object");
        }
        Ok(())
    }
    fn link(&mut self, n: &Node) -> Result<Value> {
        let href = n.attr("x:href").unwrap_or("");
        if let Some(fragment) = href.strip_prefix('#') {
            if let Ok(name) = percent_decode_str(fragment).decode_utf8() {
                return self.bookmark_link(&name);
            }
            self.report.omit("Malformed bookmark link");
            Ok(json!({}))
        } else if let Some(name) = n.attr("t:ref-name") {
            self.bookmark_link(name)
        } else if href.starts_with("https://")
            || href.starts_with("http://")
            || href.starts_with("mailto:")
        {
            self.charge(href.len())?;
            Ok(json!({"dataMarkdownTarget":href}))
        } else {
            self.report.omit("Blocked link");
            Ok(json!({}))
        }
    }
    fn bookmark_link(&mut self, name: &str) -> Result<Value> {
        let target = bookmark(name);
        self.charge(target.len())?;
        Ok(json!({"dataMarkdownTarget":format!("#{target}")}))
    }
    fn emit(&mut self, n: &Node, mut ctx: Context, out: &mut Vec<Value>) -> Result<()> {
        let mut props = json!({});
        let tag = match n.tag.as_str() {
            "" => {
                if ctx.inline || !n.value.trim().is_empty() {
                    out.push(ctx.format.run(&n.value));
                }
                return Ok(());
            }
            "t:p" | "t:h" | "t:span" => return self.styled(n, ctx, out),
            "t:section" => "section",
            "t:list" => {
                if let Some(name) = n.attr("t:style-name") {
                    ctx.list_mask = self.styles.lists.get(name).copied().unwrap_or_else(|| {
                        self.report.omit("Missing list style");
                        0
                    });
                }
                let numbered = ctx.list_mask & (1u64 << ctx.level) != 0;
                ctx.level += 1;
                if numbered { "ol" } else { "ul" }
            }
            "t:list-item" | "t:list-header" => "li",
            "t:line-break" | "t:soft-page-break" => "br",
            "t:tab" => {
                out.push(ctx.format.run("\t"));
                return Ok(());
            }
            "t:s" => {
                let count = repeat(n, "t:c", 4096)?;
                self.charge(count * 2)?;
                out.push(ctx.format.run(&"\u{a0}".repeat(count)));
                return Ok(());
            }
            "t:bookmark" | "t:bookmark-start" | "t:reference-mark" | "t:reference-mark-start" => {
                let name = n.attr("t:name").unwrap_or("");
                let id = bookmark(name);
                self.charge(id.len())?;
                props["id"] = json!(id);
                "a"
            }
            "t:bookmark-end"
            | "t:reference-mark-end"
            | "t:sequence-decls"
            | "t:tracked-changes" => {
                if n.tag == "t:tracked-changes" {
                    self.report.changes = true;
                    self.report.omit("Tracked changes");
                }
                return Ok(());
            }
            "t:a" | "t:bookmark-ref" | "t:reference-ref" => {
                props = self.link(n)?;
                "a"
            }
            "t:note" => {
                out.push(self.note(n, ctx)?);
                return Ok(());
            }
            "table:table" => {
                out.push(self.table(n, ctx)?);
                return Ok(());
            }
            "table:table-row" => "tr",
            "table:table-cell" => {
                let cols = repeat(n, "table:number-columns-spanned", 128)?;
                let rows = repeat(n, "table:number-rows-spanned", 128)?;
                self.cells += cols * rows;
                limit(self.cells <= 20_000)?;
                props = json!({"colSpan":cols,"rowSpan":rows});
                if ctx.header { "th" } else { "td" }
            }
            "table:covered-table-cell" => return Ok(()),
            "d:frame" | "d:image" => return self.drawing(n, out),
            "o:annotation" => {
                self.report.comments = true;
                self.report.omit("Annotation");
                return Ok(());
            }
            "o:forms" | "d:object" => {
                self.report.omit("Form or embedded object");
                return Ok(());
            }
            _ => {
                self.report.omit(if n.tag.starts_with("t:") {
                    "Unsupported field"
                } else {
                    "Unsupported structure"
                });
                out.extend(self.children(n, ctx)?);
                return Ok(());
            }
        };
        out.push(element(tag, props, self.children(n, ctx)?));
        Ok(())
    }
}
