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
    transform_fixture(body, extra, manifest, |_, xml| xml.to_owned())
}

// Edit decoded XML before writing so each mutated part has a valid ZIP checksum.
fn transform_fixture(
    body: &str,
    extra: &str,
    manifest: &str,
    transform: impl Fn(&str, &str) -> String,
) -> Vec<u8> {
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
        if std::path::Path::new(path)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("xml"))
        {
            let text = transform(path, std::str::from_utf8(data).unwrap());
            z.write_all(text.as_bytes()).unwrap();
        } else {
            z.write_all(data).unwrap();
        }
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

#[test]
fn native_package_and_version_matrix() {
    use sha2::{Digest, Sha256};
    let native = include_bytes!("../../../fixtures/odt/native/reader.odt");
    assert_eq!(
        hex::encode(Sha256::digest(native)),
        "c9ddb6eea3f0660bbbf82e8b95b61fdd5b1f9d4e42e0bfe452b92521dfea9bd3"
    );
    let cancel = AtomicBool::new(false);
    let mut expected = parse(native, false, &cancel).unwrap();
    assert_eq!(
        expected,
        parse(&fixture(MARKUP, "", ""), false, &cancel).unwrap()
    );
    assert_eq!(expected["report"]["tables"], 1);
    assert_eq!(expected["report"]["headings"], 1);
    assert_eq!(expected["report"]["media"], 1);
    assert_eq!(expected["report"]["omitted"], 1);
    for version in ["1.0", "1.1", "1.2", "1.3", "1.4", "1.5"] {
        let bytes = transform_fixture(MARKUP, "", "", |_, xml| {
            xml.replace("version=\"1.4\"", &format!("version=\"{version}\""))
                .replace("xmlns:t=", "xmlns:bodytext=")
                .replace("<t:", "<bodytext:")
                .replace("</t:", "</bodytext:")
                .replace(" t:", " bodytext:")
        });
        expected["report"]["version"] = format!("OpenDocument Text {version}").into();
        for android in [false, true] {
            let result = parse(&bytes, android, &cancel);
            if version == "1.5" {
                assert_eq!(result, Err(Failure::Invalid));
            } else {
                assert_eq!(result.as_ref().unwrap(), &expected, "{version}/{android}");
            }
        }
    }
}

#[test]
fn cyclic_style_and_inert_fields_preserve_neighbors() {
    let body = r#"<t:p>Before<t:span t:style-name="Bold">Style</t:span><t:date>2026-12-26</t:date><o:annotation><t:p>Private</t:p></o:annotation>After</t:p>"#;
    let bytes = transform_fixture(body, "", "", |name, xml| match name {
        "styles.xml" => xml.replace(
            r#"st:name="Base""#,
            r#"st:name="Base" st:parent-style-name="Bold""#,
        ),
        "meta.xml" => xml.replace(
            "</o:meta>",
            &format!(
                "{}</o:meta>",
                r#"<m:user-defined m:name="Flag">true</m:user-defined>"#.repeat(70)
            ),
        ),
        _ => xml.to_owned(),
    });
    let doc = parse(&bytes, false, &AtomicBool::new(false)).unwrap();
    let report = &doc["report"];
    assert_eq!(report["comments"], true);
    assert_eq!(report["properties"].as_array().unwrap().len(), 64);
    for reason in [
        "Cyclic or deep style",
        "Unsupported field",
        "Annotation",
        "Property limit",
    ] {
        assert!(
            report["omissions"]
                .as_array()
                .unwrap()
                .iter()
                .any(|item| item["category"] == reason),
            "{reason}"
        );
    }
    let parts = &doc["tree"]["children"][0]["children"];
    assert_eq!(parts[0]["value"], "Before");
    assert_eq!(parts[1]["children"][0]["children"][0]["value"], "Style");
    assert_eq!(parts[2]["value"], "2026-12-26");
    assert_eq!(parts[3]["value"], "After");
    assert!(!doc.to_string().contains("Private"));
}

#[test]
fn refuse_hostile_parts_before_presentation() {
    let cancel = AtomicBool::new(false);
    for (part, before, after, expected) in [
        (
            "META-INF/manifest.xml",
            "content.xml",
            "../content.xml",
            Failure::Blocked,
        ),
        (
            "META-INF/manifest.xml",
            MIME,
            "application/vnd.oasis.opendocument.spreadsheet",
            Failure::Invalid,
        ),
        (
            "content.xml",
            "<o:document-content",
            "<!DOCTYPE x [<!ENTITY value 'example'>]><o:document-content",
            Failure::Blocked,
        ),
        (
            "content.xml",
            "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
            "urn:example:invalid",
            Failure::Invalid,
        ),
        (
            "styles.xml",
            "<o:styles>",
            "<o:styles><o:script/>",
            Failure::Blocked,
        ),
        (
            "meta.xml",
            "<o:meta>",
            r#"<o:meta><m:template x:href="file:///tmp/document"/>"#,
            Failure::Blocked,
        ),
        ("settings.xml", "120", "&undeclared;", Failure::Blocked),
    ] {
        let input = transform_fixture(MARKUP, "", "", |name, xml| {
            if part == name {
                assert!(xml.contains(before));
                xml.replace(before, after)
            } else {
                xml.to_owned()
            }
        });
        for android in [false, true] {
            assert_eq!(
                parse(&input, android, &cancel),
                Err(expected),
                "{part}: {before}"
            );
        }
    }
}

#[test]
fn small_package_cannot_expand_into_unbounded_output() {
    let bytes = fixture(
        r#"<table:table><table:table-row table:number-rows-repeated="513"><table:table-cell><t:p><t:s t:c="4096"/></t:p></table:table-cell></table:table-row></table:table>"#,
        "",
        "",
    );
    assert!(bytes.len() < 4096);
    for android in [false, true] {
        assert_eq!(
            parse(&bytes, android, &AtomicBool::new(false)),
            Err(Failure::Limit)
        );
    }
}
