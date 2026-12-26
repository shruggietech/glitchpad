import { SaxesParser, type SaxesTagNS } from 'saxes';
import { zipSync } from 'fflate';
import { directory, expand, packagePath } from './docx-archive';
import {
  OFFICE_LIMITS as limits,
  requireOffice,
  reportFor,
  omit,
} from './docx-contract';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rel = 'http://schemas.openxmlformats.org/package/2006/relationships';
const types = 'http://schemas.openxmlformats.org/package/2006/content-types';
const office =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const mainType =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const allowedParts =
  /^word\/(?:document|styles|numbering|footnotes|endnotes)\.xml$/u;
const active =
  /vbaProject|macroEnabled|activeX|oleObject|embeddings\/|externalLink|attachedTemplate|aFChunk/iu;

function attribute(tag: SaxesTagNS, key: string) {
  return tag.attributes[key]?.value ?? '';
}
function resolvePart(source: string, target: string) {
  requireOffice(
    target.length > 0 && target.length <= 1024 && !/[\\?#:]/u.test(target),
    'blocked',
  );
  const segments = target.startsWith('/') ? [] : source.split('/').slice(0, -1);
  for (const part of target.replace(/^\//u, '').split('/')) {
    if (part === '..') requireOffice(segments.pop(), 'blocked');
    else if (part !== '.')
      segments.push(decodeURIComponent(part.replace(/%2f/giu, '%252f')));
  }
  return packagePath(segments.join('/'));
}
function ownerOf(name: string) {
  if (name === '_rels/.rels') return '';
  requireOffice(/^(?:.*\/)?_rels\/[^/]+\.rels$/u.test(name));
  return name.replace(/(^|\/)_rels\//u, '$1').slice(0, -5);
}

function verifyGraph(edges: Map<string, string[]>) {
  const depths = new Map<string, number>(),
    activePath = new Set<string>();
  function depth(part: string, level: number): number {
    requireOffice(level <= limits.hops, 'limit');
    requireOffice(!activePath.has(part), 'blocked');
    const cached = depths.get(part);
    if (cached !== undefined) return cached;
    activePath.add(part);
    let longest = 0;
    for (const child of edges.get(part) ?? [])
      longest = Math.max(longest, 1 + depth(child, level + 1));
    activePath.delete(part);
    requireOffice(longest <= limits.hops, 'limit');
    depths.set(part, longest);
    return longest;
  }
  for (const part of edges.keys()) depth(part, 0);
}

export function preparePackage(
  data: Uint8Array,
  platform: 'desktop' | 'android',
) {
  const entries = directory(data, platform);
  const byName = new Map(entries.map((e) => [e.name, e]));
  const report = reportFor(entries.length);
  const parts: Record<string, Uint8Array> = {};
  const edges = new Map<string, string[]>(),
    defaults = new Map<string, string>(),
    overrides = new Map<string, string>();
  const images = new Set<string>();
  const documentParts = new Set<string>();
  const bindings = new Map<string, Map<string, string>>();
  const captions: string[] = [];
  let nodes = 0,
    bytes = 0,
    media = 0,
    main = 0;
  function include(name: string, body: Uint8Array) {
    bytes += body.length;
    requireOffice(bytes <= limits.convertedInput, 'limit');
    parts[name] = body;
  }
  function xml(
    name: string,
    onOpen: (t: SaxesTagNS, depth: number) => void,
    onText?: (text: string) => void,
    onClose?: (t: SaxesTagNS, depth: number) => void,
  ) {
    const entry = byName.get(name);
    requireOffice(entry);
    const body = expand(data, entry, limits.xmlPart);
    const parser = new SaxesParser({ xmlns: true });
    let depth = 0;
    parser.on('doctype', () => requireOffice(false, 'blocked'));
    parser.on('opentag', (tag) => {
      depth++;
      nodes++;
      requireOffice(
        depth <= 64 &&
          nodes <= limits.nodes &&
          Object.keys(tag.attributes).length <= 128,
        'limit',
      );
      onOpen(tag, depth);
    });
    parser.on('closetag', (tag) => {
      onClose?.(tag, depth);
      depth--;
    });
    if (onText) {
      parser.on('text', onText);
      parser.on('cdata', onText);
    }
    parser
      .write(new TextDecoder('utf-8', { fatal: true }).decode(body))
      .close();
    return body;
  }
  const typeFile = '[Content_Types].xml';
  include(
    typeFile,
    xml(typeFile, (tag, d) => {
      requireOffice(tag.uri === types);
      if (d === 1) {
        requireOffice(tag.local === 'Types');
        return;
      }
      const isDefault = tag.local === 'Default';
      requireOffice(d === 2 && (isDefault || tag.local === 'Override'));
      const key = isDefault
        ? attribute(tag, 'Extension').toLowerCase()
        : packagePath(attribute(tag, 'PartName').replace(/^\//u, ''));
      const type = attribute(tag, 'ContentType'),
        map = isDefault ? defaults : overrides;
      requireOffice(key && type && !map.has(key));
      requireOffice(!active.test(type), 'blocked');
      map.set(key, type);
    }),
  );
  const typeOf = (name: string) =>
    overrides.get(name) ?? defaults.get(name.split('.').at(-1)!.toLowerCase());
  requireOffice(typeOf('word/document.xml') === mainType);
  for (const { name } of entries) {
    if (name === typeFile) continue;
    requireOffice(!active.test(name), 'blocked');
    requireOffice(typeOf(name));
    if (name.startsWith('word/media/')) report.media++;
    if (name === 'word/comments.xml') report.comments = true;
    if (!name.endsWith('.rels')) continue;
    const owner = ownerOf(name);
    requireOffice(!owner || byName.has(owner));
    requireOffice(
      typeOf(name) ===
        'application/vnd.openxmlformats-package.relationships+xml',
    );
    const ids = new Map<string, string>(),
      targets: string[] = [];
    bindings.set(owner, ids);
    edges.set(owner, targets);
    const body = xml(name, (tag, d) => {
      requireOffice(tag.uri === rel);
      if (d === 1) {
        requireOffice(tag.local === 'Relationships');
        return;
      }
      requireOffice(d === 2 && tag.local === 'Relationship');
      const id = attribute(tag, 'Id'),
        type = attribute(tag, 'Type'),
        target = attribute(tag, 'Target'),
        mode = attribute(tag, 'TargetMode');
      requireOffice(
        id &&
          !ids.has(id) &&
          !['__proto__', 'constructor', 'prototype'].includes(id) &&
          type &&
          target,
      );
      ids.set(id, type);
      report.relationships++;
      requireOffice(!active.test(type), 'blocked');
      if (mode === 'External') {
        requireOffice(type === office + 'hyperlink', 'blocked');
        // Never fetch a link. The semantic projection classifies it before display.
        return;
      }
      requireOffice(!mode || mode === 'Internal', 'blocked');
      const path = resolvePart(owner, target);
      requireOffice(byName.has(path));
      if (type === office + 'officeDocument') {
        requireOffice(!owner && path === 'word/document.xml');
        main++;
      }
      for (const role of ['styles', 'numbering', 'footnotes', 'endnotes']) {
        if (type === office + role) {
          requireOffice(
            owner === 'word/document.xml' && path === 'word/' + role + '.xml',
          );
          documentParts.add(path);
        }
      }
      if (type === office + 'image') {
        requireOffice(
          path.startsWith('word/media/') && typeOf(path)?.startsWith('image/'),
        );
        images.add(path);
      }
      targets.push(path);
    });
    if (!owner || allowedParts.test(owner)) include(name, body);
  }
  requireOffice(main === 1);
  verifyGraph(edges);
  for (const { name, size } of entries) {
    if (images.has(name)) {
      if (
        size > limits.image ||
        media + size > limits.media ||
        bytes + size > limits.convertedInput
      ) {
        omit(report, 'Image byte limit', name);
        continue;
      }
      media += size;
      include(name, expand(data, byName.get(name)!, limits.image));
      continue;
    }
    if (!name.endsWith('.xml') || name === typeFile) continue;
    const properties = /^docProps\/(core|app|custom)\.xml$/u.exec(name)?.[1];
    let field = '',
      value = '',
      kind = '';
    const tableStack: number[] = [];
    const body = xml(
      name,
      (tag, d) => {
        if (properties && d === 2) {
          field = attribute(tag, 'name') || tag.local;
          value = '';
          kind = tag.local;
        }
        if (properties && d === 3) kind = tag.local;
        if (d === 1 && allowedParts.test(name)) {
          const role = name.slice(5, -4);
          requireOffice(tag.uri === word && tag.local === role);
          if (role !== 'document') {
            requireOffice(
              typeOf(name) ===
                'application/vnd.openxmlformats-officedocument.wordprocessingml.' +
                  role +
                  '+xml',
            );
            requireOffice(documentParts.has(name));
          }
        }
        if (allowedParts.test(name)) {
          for (const attr of Object.values(tag.attributes)) {
            if (attr.uri !== office.slice(0, -1)) continue;
            const role = bindings.get(name)?.get(attr.value);
            requireOffice(role);
            if (tag.local === 'hyperlink')
              requireOffice(role === office + 'hyperlink');
            if (['blip', 'imagedata'].includes(tag.local))
              requireOffice(role === office + 'image');
          }
        }
        if (tag.uri === word) {
          if (['ins', 'del', 'moveFrom', 'moveTo'].includes(tag.local))
            report.changes = true;
          if (
            [
              'fldSimple',
              'instrText',
              'object',
              'altChunk',
              'pict',
              'commentReference',
              'del',
              'ins',
              'sdt',
            ].includes(tag.local)
          )
            omit(report, tag.local, name);
          if (tag.local === 'tbl') {
            report.tables++;
            if (name === 'word/document.xml')
              tableStack.push(captions.push('') - 1);
          }
          if (tag.local === 'tblCaption' && tableStack.length) {
            const val = Object.values(tag.attributes).find(
              (a) => a.uri === word && a.local === 'val',
            );
            if (val)
              captions[tableStack[tableStack.length - 1]] = val.value.slice(
                0,
                512,
              );
          }
          if (
            (tag.local === 'footnote' || tag.local === 'endnote') &&
            !tag.attributes['w:type']
          )
            report.notes++;
        } else if (
          [
            'chart',
            'oMath',
            'oMathPara',
            'relIds',
            'shape',
            'AlternateContent',
          ].includes(tag.local)
        )
          omit(report, tag.local, name);
      },
      (text) => {
        if (field) value = (value + text).slice(0, 256);
      },
      (tag, d) => {
        if (tag.uri === word && tag.local === 'tbl') tableStack.pop();
        if (field && d === 2) {
          if (report.properties.length < 64)
            report.properties.push({
              source: properties!,
              name: field.slice(0, 80),
              type: kind.slice(0, 48),
              value,
            });
          else omit(report, 'Property limit', name);
          field = '';
        }
      },
    );
    if (allowedParts.test(name)) include(name, body);
    else if (
      !properties &&
      !/^word\/(?:theme\/|settings\.|fontTable\.|webSettings\.)/u.test(name)
    )
      omit(report, 'Unsupported part', name);
  }
  // No user-supplied ZIP headers, style maps or unrelated content reach Mammoth.
  return { archive: zipSync(parts, { level: 0 }), report, captions };
}
