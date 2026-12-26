// Original S053 WordprocessingML examples. Apache-2.0, no third-party document data.
import { strToU8, zipSync } from 'fflate';

export const relationBase =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
export const wordNamespace =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const relationships = (body: string) =>
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  body +
  '</Relationships>';
export const relation = (id: string, type: string, target: string, mode = '') =>
  '<Relationship Id="' +
  id +
  '" Type="' +
  relationBase +
  type +
  '" Target="' +
  target +
  '" ' +
  mode +
  '/>';
export const paragraph = (value: string) =>
  '<w:p><w:r><w:t>' + value + '</w:t></w:r></w:p>';
const sample =
  '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:bookmarkStart w:id="1" w:name="chapter"/><w:r><w:t>Field notes Ω</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p>' +
  '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Birch</w:t><w:br/><w:t xml:space="preserve">Alder </w:t></w:r><w:hyperlink w:anchor="chapter"><w:r><w:t>Return to chapter</w:t></w:r></w:hyperlink></w:p>' +
  '<w:p><w:hyperlink r:id="web"><w:r><w:t>Visit reference</w:t></w:r></w:hyperlink><w:r><w:footnoteReference w:id="1"/><w:endnoteReference w:id="2"/></w:r></w:p>' +
  '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Leaf</w:t></w:r></w:p>' +
  '<w:tbl><w:tblPr><w:tblCaption w:val="Trees"/></w:tblPr><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc>' +
  paragraph('Tree') +
  '</w:tc></w:tr><w:tr><w:tc>' +
  paragraph('Birch') +
  '</w:tc></w:tr></w:tbl>' +
  '<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="Blue" descr="Sample pixel"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="pixel"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>' +
  '<w:p><w:r><w:instrText>INERT</w:instrText></w:r></w:p>' +
  paragraph('After field');

export function officeParts(
  body = sample,
): Record<string, string | Uint8Array> {
  const open =
    '<w:document xmlns:w="' +
    wordNamespace +
    '" xmlns:r="' +
    relationBase.slice(0, -1) +
    '" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">';
  const wordType =
    'application/vnd.openxmlformats-officedocument.wordprocessingml.';
  return {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
      ['document', 'footnotes', 'endnotes', 'styles', 'numbering']
        .map(
          (n) =>
            '<Override PartName="/word/' +
            n +
            '.xml" ContentType="' +
            wordType +
            (n === 'document' ? 'document.main' : n) +
            '+xml"/>',
        )
        .join('') +
      '</Types>',
    '_rels/.rels': relationships(
      relation('main', 'officeDocument', 'word/document.xml'),
    ),
    'word/document.xml': open + '<w:body>' + body + '</w:body></w:document>',
    'word/_rels/document.xml.rels': relationships(
      relation(
        'web',
        'hyperlink',
        'https://example.invalid/',
        'TargetMode="External"',
      ) +
        relation('end', 'endnotes', 'endnotes.xml') +
        relation('note', 'footnotes', 'footnotes.xml') +
        relation('style', 'styles', 'styles.xml') +
        relation('number', 'numbering', 'numbering.xml') +
        relation('pixel', 'image', 'media/pixel.png'),
    ),
    'word/media/pixel.png': Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      ),
      (c) => c.charCodeAt(0),
    ),
    'word/styles.xml':
      '<w:styles xmlns:w="' +
      wordNamespace +
      '"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>',
    'word/numbering.xml':
      '<w:numbering xmlns:w="' +
      wordNamespace +
      '"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>',
    'word/endnotes.xml':
      '<w:endnotes xmlns:w="' +
      wordNamespace +
      '"><w:endnote w:id="2">' +
      paragraph('Final note') +
      '</w:endnote></w:endnotes>',
    'word/footnotes.xml':
      '<w:footnotes xmlns:w="' +
      wordNamespace +
      '"><w:footnote w:id="1">' +
      paragraph('Field source') +
      '</w:footnote></w:footnotes>',
    'docProps/core.xml':
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Woodland</dc:title></cp:coreProperties>',
    'docProps/custom.xml':
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property name="Owner"><vt:lpwstr>&lt;b&gt;Local&lt;/b&gt;</vt:lpwstr></property></Properties>',
  };
}
export function pack(parts = officeParts(), level: 0 | 6 = 6) {
  return zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, body]) => [
        name,
        typeof body === 'string' ? strToU8(body) : body,
      ]),
    ),
    { level, mtime: new Date(2020, 0, 1) },
  );
}
