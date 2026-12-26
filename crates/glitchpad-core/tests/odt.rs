//! Original Apache-2.0 `OpenDocument` 1.4 subset fixtures and reduced malformed cases.
use base64::{Engine, engine::general_purpose::STANDARD};
use glitchpad_core::odt::{Failure, parse};
use std::{
    io::{Cursor, Write},
    sync::atomic::AtomicBool,
};
use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

const MIME: &str = "application/vnd.oasis.opendocument.text";
const MARKUP: &str = r##"<t:h t:outline-level="2">Chapter</t:h><t:p><t:bookmark t:name="Café start"/>Find <t:span t:style-name="Bold">this</t:span> &amp; that</t:p><t:list t:style-name="Mixed"><t:list-item><t:p>Find <t:a x:href="#Caf%C3%A9%20start">back</t:a><t:a x:href="https://example.org/">link</t:a></t:p><t:list><t:list-item><t:p>Level two</t:p><t:list t:style-name="Mixed"><t:list-item><t:p>Level three</t:p></t:list-item></t:list></t:list-item></t:list></t:list-item></t:list>
<t:p t:style-name="Emphasis">Outer<t:span t:style-name="Reset">Plain</t:span>Again</t:p>
<table:table><table:title>Figures</table:title><table:table-header-rows><table:table-row><table:table-cell table:number-columns-spanned="2"><t:p>Header</t:p></table:table-cell></table:table-row></table:table-header-rows><table:table-row><table:table-cell table:number-columns-repeated="2" table:formula="of:=1+1"><t:p>2</t:p></table:table-cell></table:table-row></table:table>
<t:p><d:frame><d:image x:href="Pictures/image.png"/><svg:title>Pixel</svg:title></d:frame><t:note t:id="n1" t:note-class="footnote"><t:note-citation>1</t:note-citation><t:note-body><t:p>Note body</t:p></t:note-body></t:note></t:p>"##;
fn fixture(body: &str, extra: &str, manifest: &str) -> Vec<u8> {
    let mut z = ZipWriter::new(Cursor::new(Vec::new()));
    let mut add = |path: &str, data: &[u8]| {
        z.start_file(
            path,
            SimpleFileOptions::default().compression_method(if path == "mimetype" {
                CompressionMethod::Stored
            } else {
                CompressionMethod::Deflated
            }),
        )
        .unwrap();
        z.write_all(data).unwrap();
    };
    add("mimetype", MIME.as_bytes());
    let ns = r#"xmlns:o="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:t="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:d="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:x="http://www.w3.org/1999/xlink" xmlns:st="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:f="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:m="urn:oasis:names:tc:opendocument:xmlns:meta:1.0""#;
    add("META-INF/manifest.xml",format!(r#"<m:manifest xmlns:m="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" m:version="1.4"><m:file-entry m:full-path="/" m:media-type="{MIME}"/><m:file-entry m:full-path="content.xml" m:media-type="text/xml"/><m:file-entry m:full-path="styles.xml" m:media-type="text/xml"/><m:file-entry m:full-path="settings.xml" m:media-type="text/xml"/><m:file-entry m:full-path="meta.xml" m:media-type="text/xml"/><m:file-entry m:full-path="Pictures/image.png" m:media-type="image/png"/>{manifest}</m:manifest>"#).as_bytes());
    add("content.xml",format!(r#"<o:document-content {ns} o:version="1.4"><o:automatic-styles><st:style st:name="Bold" st:family="text" st:parent-style-name="Base"><st:text-properties f:font-weight="bold"/></st:style></o:automatic-styles><o:body><o:text>{body}</o:text></o:body></o:document-content>"#).as_bytes());
    add("styles.xml",format!(r#"<o:document-styles {ns}><o:styles><st:style st:name="Base" st:family="text"><st:text-properties f:font-style="italic"/></st:style><st:style st:name="Emphasis" st:family="paragraph"><st:text-properties f:font-weight="bold" f:font-style="italic" st:text-underline-style="solid"/></st:style><st:style st:name="Reset" st:family="text"><st:text-properties f:font-weight="normal" f:font-style="normal" st:text-underline-style="none"/></st:style>
<t:list-style st:name="Mixed"><t:list-level-style-bullet t:level="1" t:bullet-char="•"/><t:list-level-style-number t:level="2" st:num-format="1"/><t:list-level-style-bullet t:level="3" t:bullet-char="•"/></t:list-style></o:styles></o:document-styles>"#).as_bytes());
    add("settings.xml",format!(r#"<o:document-settings {ns} xmlns:c="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><o:settings><c:config-item-set c:name="ooo:view-settings"><c:config-item c:name="ZoomFactor" c:type="short">120</c:config-item></c:config-item-set></o:settings></o:document-settings>"#).as_bytes());
    add("meta.xml",format!(r#"<o:document-meta {ns}><o:meta><m:generator>Example &lt;test&gt;</m:generator><m:document-statistic m:word-count="7"/></o:meta></o:document-meta>"#).as_bytes());
    add("Pictures/image.png", &STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=").unwrap());
    if !extra.is_empty() {
        add(extra, b"extra");
    }
    z.finish().unwrap().into_inner()
}
#[test]
fn odt_semantics() {
    let input = fixture(MARKUP, "", "");
    let doc = parse(&input, false, &AtomicBool::new(false)).unwrap();
    let tree = doc["tree"].to_string();
    for token in [
        "h2",
        "Chapter",
        "strong",
        "em",
        "ul",
        "#bookmark-Caf%C3%A9%20start",
        "caption",
        "th",
        "colSpan",
        "Note body",
        "office-image-0",
        "Pixel",
    ] {
        assert!(tree.contains(token), "{token}");
    }
    assert!(tree.contains(r#""id":"bookmark-Caf%C3%A9%20start""#));
    assert_eq!(doc["report"]["notes"], 1);
    assert_eq!(doc["report"]["styles"], 5);
    assert!(
        doc["report"]["properties"]
            .to_string()
            .contains("Example <test>")
    );
    assert!(
        doc["report"]["properties"]
            .to_string()
            .contains("ZoomFactor")
    );
    assert!(doc["report"]["omissions"].to_string().contains("Formula"));
    assert_eq!(parse(&input, true, &AtomicBool::new(false)).unwrap(), doc);
    if let Ok(dir) = std::env::var("ODT_FIXTURE_OUT") {
        std::fs::write(format!("{dir}/reader.odt"), input).unwrap();
        std::fs::write(format!("{dir}/reader.json"), doc.to_string()).unwrap();
    }
}
#[test]
fn odt_rejections() {
    let cancel = AtomicBool::new(false);
    for body in [
        "<t:p>&unbound;</t:p>",
        r#"<d:image x:href="https://example.org/f"/>"#,
        "<o:script/>",
        "<t:p>",
        "<bad:macro/>",
        r#"<t:p><t:s t:c="999999999"/></t:p>"#,
        r#"<table:table><table:table-row table:number-rows-repeated="999999999"/></table:table>"#,
    ] {
        assert!(
            parse(&fixture(body, "", ""), false, &cancel).is_err(),
            "{body}"
        );
    }
    for path in ["../escape", "undeclared", "Basic/script.xml"] {
        assert!(parse(&fixture("", path, ""), false, &cancel).is_err());
    }
    assert!(
        parse(
            &fixture(
                "",
                "",
                r#"<m:file-entry m:full-path="missing" m:media-type="text/xml"/>"#
            ),
            false,
            &cancel
        )
        .is_err()
    );
    let mut bytes = fixture(MARKUP, "", "");
    assert_eq!(
        parse(&bytes, false, &AtomicBool::new(true)),
        Err(Failure::Unavailable)
    );
    bytes[38] = 0;
    assert!(parse(&bytes, false, &cancel).is_err());
}

#[test]
fn odt_limits_and_disclosures() {
    let cancel = AtomicBool::new(false);
    let data = fixture(
        r#"<t:section><t:p t:style-name="missing">Before<t:span xmlns:q="urn:unrecognized"><q:field>kept</q:field></t:span><t:line-break/><t:a x:href="file:///local">no link</t:a></t:p><t:p><d:image x:href="Pictures/missing.png"/>After</t:p></t:section>"#,
        "",
        "",
    );
    let doc = parse(&data, false, &cancel).unwrap();
    let tree = doc["tree"].to_string();
    for value in ["Before", "kept", "After", "no link"] {
        assert!(tree.contains(value));
    }
    assert!(!tree.contains("file:"));
    assert!(doc["report"]["omitted"].as_u64().unwrap() >= 4);
    let encrypted = fixture(
        "",
        "",
        r#"<m:file-entry m:full-path="private" m:media-type=""><m:encryption-data/></m:file-entry>"#,
    );
    assert_eq!(parse(&encrypted, false, &cancel), Err(Failure::Encrypted));
    let repeated = fixture(
        r#"<table:table><table:table-row table:number-rows-repeated="200"><table:table-cell table:number-columns-repeated="128"/></table:table-row></table:table>"#,
        "",
        "",
    );
    assert_eq!(parse(&repeated, true, &cancel), Err(Failure::Limit));
    let deep = format!("{}{}", "<t:section>".repeat(50), "</t:section>".repeat(50));
    assert_eq!(
        parse(&fixture(&deep, "", ""), false, &cancel),
        Err(Failure::Limit)
    );
    let large = fixture(&"a".repeat(1024 * 1024), "", "");
    assert_eq!(parse(&large, false, &cancel), Err(Failure::Limit));
}

#[test]
fn odt_inherited_lists_explicit_resets_and_literal_references() {
    let doc = parse(&fixture(MARKUP, "", ""), false, &AtomicBool::new(false)).unwrap();
    let rows = doc["tree"]["children"].as_array().unwrap();
    let list = rows.iter().find(|v| v["tagName"] == "ul").unwrap();
    let nested = &list["children"][0]["children"][1];
    assert_eq!(nested["tagName"], "ol");
    assert_eq!(nested["children"][0]["children"][1]["tagName"], "ul");
    let runs = &rows
        .iter()
        .find(|v| v.to_string().contains("Plain"))
        .unwrap()["children"];
    assert_eq!(runs[1], serde_json::json!({"type":"text","value":"Plain"}));
    for i in [0, 2] {
        assert_eq!(runs[i]["tagName"], "u");
        assert_eq!(runs[i]["children"][0]["tagName"], "em");
        assert_eq!(runs[i]["children"][0]["children"][0]["tagName"], "strong");
    }
    let body = r##"<t:p><t:bookmark t:name="A%20B"/><t:bookmark-ref t:ref-name="A%20B">literal</t:bookmark-ref><t:a x:href="#A%2520B">encoded</t:a><t:a x:href="#%FF">bad</t:a></t:p>"##;
    let doc = parse(&fixture(body, "", ""), false, &AtomicBool::new(false)).unwrap();
    let nodes = &doc["tree"]["children"][0]["children"];
    assert_eq!(nodes[0]["properties"]["id"], "bookmark-A%2520B");
    for i in [1, 2] {
        assert_eq!(
            nodes[i]["properties"]["dataMarkdownTarget"],
            "#bookmark-A%2520B"
        );
    }
    assert!(nodes[3]["properties"]["dataMarkdownTarget"].is_null());
}
