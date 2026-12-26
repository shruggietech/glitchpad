import mammoth from 'mammoth/mammoth.browser.js';
import { DOMParser, type Node as XmlNode } from '@xmldom/xmldom';
import type { Element, Root, Text } from 'hast';
import rehypeSanitize from 'rehype-sanitize';
import { unified } from 'unified';
import { sanitationSchema } from './semantic-schema';
import { classifyMarkdownTarget } from './markdown-url';
import {
  omit,
  type OfficeReport,
  MiB,
  OFFICE_LIMITS as limits,
  requireOffice,
} from './docx-contract';
import { preparePackage } from './docx-package';

export interface OfficeDocument {
  tree: Root;
  report: OfficeReport;
  media: ArrayBuffer[];
}

const sanitizer = unified().use(rehypeSanitize, {
  ...sanitationSchema,
  tagNames: [...sanitationSchema.tagNames, 'sub', 's', 'caption', 'tfoot'],
  attributes: {
    ...sanitationSchema.attributes,
    td: ['colSpan', 'rowSpan'],
    th: ['colSpan', 'rowSpan'],
  },
});

// Parse the converter output as detached data. Neither the browser's HTML
// loader nor a native command ever receives a URL or markup from this tree.
export function toSemantic(
  html: string,
  report: OfficeReport,
  captions: string[],
): Root {
  requireOffice(html.length <= 8 * MiB, 'limit');
  const document = new DOMParser().parseFromString(
    '<article>' + html + '</article>',
    'text/html',
  );
  // Apply captions only when the body tables survived conversion one for one.
  const tables = document.getElementsByTagName('table');
  if (tables.length === captions.length) {
    captions.forEach((text, index) => {
      if (!text) return;
      const table = tables.item(index)!;
      const caption = document.createElement('caption');
      caption.appendChild(document.createTextNode(text));
      table.insertBefore(caption, table.firstChild);
    });
  } else if (captions.some(Boolean)) omit(report, 'Unmatched table captions');
  let nodes = 0;
  function children(parent: XmlNode, depth: number): (Text | Element)[] {
    const result: (Text | Element)[] = [];
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      nodes++;
      requireOffice(depth <= 64 && nodes <= limits.nodes, 'limit');
      if (node.nodeType === 3) {
        result.push({ type: 'text', value: node.nodeValue ?? '' });
        continue;
      }
      if (node.nodeType !== 1 || !('getAttribute' in node)) continue;
      const element = node as import('@xmldom/xmldom').Element;
      const name = element.tagName.toLowerCase();
      const props: Element['properties'] = {};
      const id = element.getAttribute('id');
      if (id && id.length <= 512) props.id = id;
      if (/^h[1-6]$/u.test(name)) report.headings++;
      if (name === 'a') {
        const href = element.getAttribute('href');
        if (href) {
          const link = classifyMarkdownTarget(href);
          if (
            ['fragment', 'external', 'email'].includes(link.kind) &&
            link.normalized_target
          )
            props.dataMarkdownTarget = link.normalized_target;
          else omit(report, 'Blocked link');
        }
      }
      if (name === 'img') {
        props.alt = (element.getAttribute('alt') ?? '').slice(0, 512);
        const ref = element.getAttribute('src') ?? '';
        if (/^office-image-\d+$/u.test(ref)) props.dataMarkdownTarget = ref;
      }
      if (name === 'td' || name === 'th') {
        for (const key of ['colSpan', 'rowSpan']) {
          const span = Number(element.getAttribute(key.toLowerCase()));
          if (Number.isInteger(span) && span > 1 && span <= 128)
            props[key] = span;
          else if (span > 128) omit(report, 'Table span limit');
        }
      }
      result.push({
        type: 'element',
        tagName: name,
        properties: props,
        children: children(node, depth + 1),
      });
    }
    return result;
  }
  requireOffice(document.documentElement);
  const root: Root = {
    type: 'root',
    children: children(document.documentElement, 0),
  };
  return sanitizer.runSync(root);
}

export async function convertDocx(
  bytes: Uint8Array,
  platform: 'desktop' | 'android',
): Promise<OfficeDocument> {
  const { archive, report, captions } = preparePackage(bytes, platform);
  const media: ArrayBuffer[] = [];
  let total = 0;
  const result = await mammoth.convertToHtml(
    { arrayBuffer: archive.buffer },
    {
      includeEmbeddedStyleMap: false,
      externalFileAccess: false,
      idPrefix: 'office-',
      styleMap: [
        "r[style-name='Code'] => code",
        "p[style-name='Code'] => pre:fresh",
        "p[style-name='Caption'] => p.caption:fresh",
      ],
      convertImage: mammoth.images.imgElement(async (image) => {
        if (media.length >= 128 || total >= limits.media) {
          omit(report, 'Image count or byte limit');
          return { src: 'omitted' };
        }
        let data: ArrayBuffer;
        try {
          // The browser bundle can return a Buffer view despite the declared return type.
          data = new Uint8Array(await image.readAsArrayBuffer()).buffer;
        } catch {
          // The package gate may omit a part while retaining its drawing.
          // Let imgElement emit the original alternative text on a placeholder.
          omit(report, 'Image data unavailable');
          return { src: 'omitted' };
        }
        if (
          data.byteLength > limits.image ||
          data.byteLength + total > limits.media
        ) {
          omit(report, 'Image byte limit');
          return { src: 'omitted' };
        }
        total += data.byteLength;
        const index = media.push(data) - 1;
        return { src: 'office-image-' + index };
      }),
    },
  );
  for (const message of result.messages)
    omit(
      report,
      message.type === 'error' ? 'Conversion error' : 'Unsupported formatting',
    );
  const tree = toSemantic(result.value, report, captions);
  return { tree, report, media };
}
