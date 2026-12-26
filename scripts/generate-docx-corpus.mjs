// Original Apache-2.0 fixtures. Fixed ZIP timestamps keep regeneration reproducible.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import {
  officeParts,
  pack,
  paragraph,
  wordNamespace,
  relation,
} from '../apps/glitchpad/src/test/docx-fixture.ts';
const root = new URL('../fixtures/docx/', import.meta.url);
const generate = process.argv.includes('--write');
if (generate) await mkdir(new URL('native/', root), { recursive: true });
async function verify(name, bytes) {
  const path = new URL(name, root);
  if (generate) await writeFile(path, bytes);
  else if (!(await readFile(path)).equals(Buffer.from(bytes)))
    throw Error('DOCX corpus drift: ' + name);
}
const files = [];
for (const [mode, year] of [
  [12, 2007],
  [14, 2010],
  [15, 2013],
]) {
  const parts = officeParts();
  parts['word/settings.xml'] =
    '<w:settings xmlns:w="' +
    wordNamespace +
    '"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="' +
    mode +
    '"/></w:compat></w:settings>';
  parts['word/_rels/document.xml.rels'] = parts[
    'word/_rels/document.xml.rels'
  ].replace(
    '</Relationships>',
    relation('settings', 'settings', 'settings.xml') + '</Relationships>',
  );
  parts['[Content_Types].xml'] = parts['[Content_Types].xml'].replace(
    '</Types>',
    '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/></Types>',
  );
  let extra = '';
  if (mode === 14)
    extra =
      '<w:p><w:ins w:id="8" w:author="Fixture"><w:r><w:t>Inserted</w:t></w:r></w:ins><w:del w:id="9" w:author="Fixture"><w:r><w:delText>Deleted</w:delText></w:r></w:del></w:p>' +
      paragraph('עברית 文本');
  if (mode === 15)
    extra =
      '<w:p><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>1+1</m:t></m:r></m:oMath></w:p>' +
      paragraph('After equation');
  parts['word/document.xml'] = parts['word/document.xml'].replace(
    '</w:body>',
    extra + '</w:body>',
  );
  const bytes = pack(parts, mode === 12 ? 0 : 6);
  const name = (mode === 15 ? 'native/' : '') + 'word-' + year + '.docx';
  files.push({
    name,
    mode,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  await verify(name, bytes);
}
await verify(
  'manifest.json',
  JSON.stringify(
    {
      license: 'Apache-2.0',
      origin: 'Original synthetic compatibility profiles, not Office exports',
      files,
    },
    null,
    2,
  ) + '\n',
);
console.log(files);
