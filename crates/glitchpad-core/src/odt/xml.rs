use super::{Failure, Report, Result, check, limit, require};
use quick_xml::{NsReader, events::Event, name::ResolveResult};
use std::{collections::BTreeMap, sync::atomic::AtomicBool};

#[derive(Default)]
pub(super) struct Node {
    pub tag: String,
    pub attrs: BTreeMap<String, String>,
    pub children: Vec<Self>,
    pub value: String,
}
impl Node {
    pub fn attr(&self, key: &str) -> Option<&str> {
        self.attrs.get(key).map(String::as_str)
    }
    pub fn child(&self, key: &str) -> Option<&Self> {
        self.children.iter().find(|c| c.tag == key)
    }
    pub fn text(&self) -> String {
        let mut s = String::new();
        self.append(&mut s);
        s
    }
    fn append(&self, s: &mut String) {
        if s.len() >= 4096 {
            return;
        }
        s.extend(self.value.chars().take(4096));
        for c in &self.children {
            c.append(s);
        }
    }
}

fn name(ns: &ResolveResult<'_>, key: &str) -> Result<String> {
    let uri = match ns {
        ResolveResult::Bound(n) => n.as_ref(),
        ResolveResult::Unbound => "",
        ResolveResult::Unknown(_) => return Err(Failure::Invalid),
    };
    let prefix = match uri
        .strip_prefix("urn:oasis:names:tc:opendocument:xmlns:")
        .unwrap_or("")
    {
        "office:1.0" => "o",
        "text:1.0" => "t",
        "table:1.0" => "table",
        "style:1.0" => "st",
        "meta:1.0" => "m",
        "manifest:1.0" => "mf",
        "drawing:1.0" => "d",
        "svg-compatible:1.0" => "svg",
        "xsl-fo-compatible:1.0" => "fo",
        "config:1.0" => "cfg",
        "script:1.0" => return Err(Failure::Blocked),
        _ => match uri {
            "http://www.w3.org/1999/xlink" => "x",
            "http://purl.org/dc/elements/1.1/" => "dc",
            _ => "unknown",
        },
    };
    limit(key.len() <= 256)?;
    Ok(format!("{prefix}:{key}"))
}
fn guard(n: &Node, report: &mut Report) -> Result<()> {
    match n.tag.as_str() {
        "mf:encryption-data" | "mf:encrypted-key" => return Err(Failure::Encrypted),
        "o:script" | "t:script" | "o:event-listeners" | "d:object-ole" | "d:plugin"
        | "d:applet" | "d:floating-frame" => return Err(Failure::Blocked),
        "o:scripts"
            if n.children
                .iter()
                .any(|c| !c.tag.is_empty() || !c.value.trim().is_empty()) =>
        {
            return Err(Failure::Blocked);
        }
        _ => {}
    }
    if let Some(href) = n.attr("x:href") {
        report.relationships += 1;
        match n.tag.as_str() {
            "t:a" => {}
            "d:image" => super::package::path(href.strip_prefix("./").unwrap_or(href))?,
            _ if !href.starts_with('#') => return Err(Failure::Blocked),
            _ => {}
        }
    }
    if n.attrs.keys().any(|k| k.ends_with(":formula")) {
        report.omit("Formula ignored");
    }
    Ok(())
}
fn push_text(stack: &mut [Node], text: &str, events: &mut usize) -> Result<()> {
    let Some(parent) = stack.last_mut() else {
        return require(text.trim().is_empty());
    };
    if let Some(last) = parent.children.last_mut().filter(|n| n.tag.is_empty()) {
        last.value.push_str(text);
    } else {
        *events = events.checked_sub(1).ok_or(Failure::Limit)?;
        parent.children.push(Node {
            value: text.to_owned(),
            ..Node::default()
        });
    }
    Ok(())
}
pub(super) fn parse(
    input: &str,
    budget: &mut usize,
    cancel: &AtomicBool,
    report: &mut Report,
) -> Result<Node> {
    let mut reader = NsReader::from_str(input.trim_start_matches('\u{feff}'));
    reader.resolver_mut().set_max_namespace_bindings(128);
    let mut stack = Vec::<Node>::new();
    let mut root = None;
    let mut events = 200_000;
    loop {
        check(cancel)?;
        let event = reader.read_event().map_err(|_| Failure::Invalid)?;
        match event {
            Event::Start(ref e) | Event::Empty(ref e) => {
                limit(stack.len() < 48 && e.name().as_ref().len() <= 512)?;
                *budget = budget.checked_sub(1).ok_or(Failure::Limit)?;
                let (ns, local) = reader.resolver().resolve_element(e.name());
                let mut node = Node {
                    tag: name(&ns, local.as_ref())?,
                    ..Node::default()
                };
                for (i, a) in e.attributes().enumerate() {
                    limit(i < 96)?;
                    let a = a.map_err(|_| Failure::Invalid)?;
                    if a.key.as_ref() == "xmlns" || a.key.as_ref().starts_with("xmlns:") {
                        continue;
                    }
                    let (ns, k) = reader.resolver().resolve_attribute(a.key);
                    let key = name(&ns, k.as_ref())?;
                    let v = a
                        .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                        .map_err(|_| Failure::Invalid)?;
                    limit(v.len() <= 8192)?;
                    require(node.attrs.insert(key, v.into_owned()).is_none())?;
                }
                stack.push(node);
                if matches!(event, Event::Start(_)) {
                    continue;
                }
            }
            Event::End(_) => {}
            Event::DocType(_) | Event::PI(_) => return Err(Failure::Blocked),
            Event::Text(t) => {
                push_text(&mut stack, &t.xml10_content(), &mut events)?;
                continue;
            }
            Event::CData(t) => {
                push_text(&mut stack, t.as_ref(), &mut events)?;
                continue;
            }
            Event::GeneralRef(r) => {
                let mut buf = [0; 4];
                let text = match r.as_ref() {
                    "amp" => "&",
                    "lt" => "<",
                    "gt" => ">",
                    "apos" => "'",
                    "quot" => "\"",
                    _ => r
                        .resolve_char_ref()
                        .map_err(|_| Failure::Invalid)?
                        .ok_or(Failure::Blocked)?
                        .encode_utf8(&mut buf),
                };
                push_text(&mut stack, text, &mut events)?;
                continue;
            }
            Event::Eof => break,
            _ => continue,
        }
        let node = stack.pop().ok_or(Failure::Invalid)?;
        guard(&node, report)?;
        if let Some(parent) = stack.last_mut() {
            parent.children.push(node);
        } else {
            require(root.replace(node).is_none())?;
        }
    }
    require(stack.is_empty())?;
    root.ok_or(Failure::Invalid)
}
