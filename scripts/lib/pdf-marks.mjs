// This module runs only in the isolated writer. Do not expose parser objects to the UI.
const types = {
  text: 'FreeText',
  ink: 'Ink',
  marker: 'Ink',
  highlight: 'Highlight',
  note: 'Text',
  image: 'Stamp',
  signature: 'Stamp',
};
const round = (n) => Math.round(n * 100) / 100;
function check(ok) {
  if (!ok) throw new Error('Invalid PDF markup');
}
const finite = (n) => Number.isFinite(n) && Math.abs(n) <= 1e6;
function validate(m, box) {
  const { id, kind, rect, points, text, color, size, opacity, alt } = m;
  check(
    typeof id === 'string' &&
      /^gp-[A-Za-z0-9-]{1,64}$/.test(id) &&
      Object.hasOwn(types, kind),
  );
  check(Array.isArray(rect) && rect.length === 4 && rect.every(finite));
  const [x, y, r, t] = rect;
  check(
    x < r &&
      y < t &&
      x >= box[0] - 0.01 &&
      y >= box[1] - 0.01 &&
      r <= box[2] + 0.01 &&
      t <= box[3] + 0.01,
  );
  check(
    Array.isArray(points) &&
      points.length <= 200000 &&
      points.length % 2 === 0 &&
      points.every(
        (n, i) =>
          finite(n) && n >= rect[i % 2] - 0.01 && n <= rect[(i % 2) + 2] + 0.01,
      ),
  );
  if (kind === 'highlight')
    check(points.length >= 8 && points.length % 8 === 0);
  else if (types[kind] === 'Ink') check(points.length >= 4);
  else check(!points.length);
  check(
    typeof text === 'string' && text.length <= 16384 && !text.includes('\0'),
  );
  check(
    typeof color === 'string' &&
      /^#[0-9a-f]{6}$/i.test(color) &&
      finite(size) &&
      size >= 1 &&
      size <= 144 &&
      finite(opacity) &&
      opacity >= 0.01 &&
      opacity <= 1,
  );
  check(
    ['unset', 'decorative', 'described'].includes(alt) &&
      (kind === 'signature'
        ? alt === 'described'
        : kind === 'image' || alt === 'unset'),
  );
  if (kind === 'image' && alt !== 'described') check(!text);
  if (kind === 'note' || kind === 'text' || alt === 'described')
    check(text.trim());
}
function readMark(doc, page, ref, pdf) {
  const a = doc.xref.fetchIfRef(ref);
  if (!a.has('GPKind')) return null;
  check(
    typeof a.get('Contents') === 'string' && a.get('Contents').length <= 32770,
  );
  const kind = a.get('GPKind');
  check(a.get('Subtype')?.name === types[kind] && ref instanceof pdf.Ref);
  const m = {
    page: page.pageIndex,
    id: a.get('NM'),
    kind,
    rect: a.getArray('Rect'),
    text: pdf.stringToPDFString(a.get('Contents') ?? ''),
    color: a.get('GPColor'),
    size: a.get('GPSize'),
    opacity: a.get('CA'),
    alt: a.get('GPAlt'),
    points:
      kind === 'highlight'
        ? a.getArray('QuadPoints')
        : (a.get('InkList')?.[0] ?? []),
  };
  validate(m, page.view);
  if (kind === 'image' || kind === 'signature') {
    const key = a.get('StructParent');
    if (m.alt === 'described') {
      check(Number.isSafeInteger(key));
      const elem = doc.catalog.structTreeRoot?.parentTree.get(key);
      const kids = elem?.get('K');
      const obj = Array.isArray(kids) ? doc.xref.fetchIfRef(kids[0]) : kids;
      check(
        elem?.get('S')?.name === 'Figure' &&
          pdf.stringToPDFString(elem.get('Alt')) === m.text &&
          obj?.get('Type')?.name === 'OBJR' &&
          obj.getRaw('Obj') === ref &&
          obj.getRaw('Pg') === page.ref,
      );
    } else check(key === undefined);
  }
  return m;
}
export async function inspectMarks(doc, pdf) {
  const marks = [],
    pages = [];
  let weight = 0,
    foreign = 0;
  for (let i = 0; i < doc.numPages; i++) {
    const page = await doc.getPage(i);
    const ids = new Set();
    pages.push({ box: page.view, rotation: page.rotate });
    check(page.annotations.length <= 10000 - marks.length - foreign);
    for (const ref of page.annotations) {
      pdf.budget.visit();
      const mark = readMark(doc, page, ref, pdf);
      if (!mark) {
        foreign++;
        continue;
      }
      check(!ids.has(mark.id));
      ids.add(mark.id);
      weight += mark.text.length + mark.points.length;
      check(weight <= 1000000 && marks.length < 10000);
      marks.push(mark);
    }
  }
  return { marks, pages, foreign };
}
export function helpers(doc, pdf) {
  const dict = (values) => {
    const d = new pdf.Dict(doc.xref);
    for (const [k, v] of Object.entries(values)) d.set(k, v);
    return d;
  };
  const add = (obj) => doc.xref.getNewPersistentRef(obj);
  const stream = (bytes, values) =>
    add(
      new pdf.Stream(
        bytes,
        0,
        bytes.length,
        dict({ ...values, Length: bytes.length }),
      ),
    );
  return { dict, add, stream, name: pdf.Name.get };
}
export function raster(pixels, { name, stream }, limit) {
  const { width, height, rgba } = pixels;
  check(
    [width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 16384) &&
      width * height <= 16000000 &&
      rgba instanceof Uint8Array &&
      rgba.length === width * height * 4 &&
      rgba.length <= limit,
  );
  const rgb = new Uint8Array(width * height * 3),
    alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) {
    rgb[i * 3] = rgba[i * 4];
    rgb[i * 3 + 1] = rgba[i * 4 + 1];
    rgb[i * 3 + 2] = rgba[i * 4 + 2];
    alpha[i] = rgba[i * 4 + 3];
  }
  const spec = {
    Type: name('XObject'),
    Subtype: name('Image'),
    Width: width,
    Height: height,
    BitsPerComponent: 8,
  };
  if (alpha.some((v) => v !== 255))
    spec.SMask = stream(alpha, { ...spec, ColorSpace: name('DeviceGray') });
  return stream(rgb, { ...spec, ColorSpace: name('DeviceRGB') });
}
function appearance(m, annot, tools, bitmap) {
  const { dict, name, stream } = tools;
  const [x, y, r, t] = m.rect,
    w = round(r - x),
    h = round(t - y);
  const rgb = m.color
    .slice(1)
    .match(/../g)
    .map((hex) => round(parseInt(hex, 16) / 255));
  const multiply = m.kind === 'marker' || m.kind === 'highlight';
  const resources = dict({
    ExtGState: dict({
      GS: dict({
        ca: m.opacity,
        CA: m.opacity,
        BM: name(multiply ? 'Multiply' : 'Normal'),
      }),
    }),
  });
  const ops = ['q /GS gs', rgb.join(' ') + ' rg', rgb.join(' ') + ' RG'];
  const point = (i) =>
    round(m.points[i] - x) + ' ' + round(m.points[i + 1] - y);
  annot.set('C', rgb);
  if (bitmap) {
    resources.set('XObject', dict({ Im: bitmap }));
    if (m.alt === 'decorative') ops.push('/Artifact BMC');
    ops.push(w + ' 0 0 ' + h + ' 0 0 cm /Im Do');
    if (m.alt === 'decorative') ops.push('EMC');
    if (m.kind === 'text')
      annot.set('DA', '/Helv ' + m.size + ' Tf ' + rgb.join(' ') + ' rg');
  } else if (m.kind === 'note') {
    annot.set('Name', name('Comment'));
    ops.push(
      '0 0 ' + w + ' ' + h + ' re f',
      '1 g',
      [w * 0.2, h * 0.55, w * 0.6, h * 0.09].map(round).join(' ') + ' re f',
      [w * 0.2, h * 0.32, w * 0.42, h * 0.09].map(round).join(' ') + ' re f',
    );
  } else if (m.kind === 'highlight') {
    annot.set('QuadPoints', m.points);
    for (let i = 0; i < m.points.length; i += 8)
      ops.push(
        point(i) +
          ' m ' +
          point(i + 2) +
          ' l ' +
          point(i + 6) +
          ' l ' +
          point(i + 4) +
          ' l h f',
      );
  } else {
    annot.set('InkList', [m.points]);
    annot.set('BS', dict({ W: m.size, S: name('S') }));
    ops.push(m.size + ' w 1 J 1 j', point(0) + ' m');
    for (let i = 2; i < m.points.length; i += 2) ops.push(point(i) + ' l');
    ops.push('S');
  }
  ops.push('Q');
  const form = stream(new TextEncoder().encode(ops.join('\n')), {
    Type: name('XObject'),
    Subtype: name('Form'),
    BBox: [0, 0, w, h],
    Resources: resources,
  });
  annot.set('AP', dict({ N: form }));
}
// Mutate only the disposable input graph. The subsequent extraction copies
// reachable objects and leaves deleted note text and pixels out of the file.
export async function editMark(doc, command, pdf, limit) {
  const { page: index, value: m, target, pixels } = command;
  check(Number.isInteger(index) && index >= 0 && index < doc.numPages);
  const page = await doc.getPage(index);
  const refs = page.annotations.slice();
  let slot = refs.length,
    old;
  if (target) {
    slot = refs.findIndex(
      (ref) => doc.xref.fetchIfRef(ref).get('NM') === target,
    );
    check(slot >= 0);
    const current = readMark(doc, page, refs[slot], pdf);
    check(current && (!m || (current.id === m.id && current.kind === m.kind)));
    old = doc.xref.fetch(refs[slot]);
    check(
      !old.has('Popup') &&
        !old.has('IRT') &&
        !old.has('A') &&
        !((old.get('F') ?? 0) & (64 | 128 | 512)),
    );
    check(
      !refs.some(
        (ref) => doc.xref.fetchIfRef(ref).getRaw('IRT') === refs[slot],
      ),
    );
  } else
    check(
      m && !refs.some((ref) => doc.xref.fetchIfRef(ref).get('NM') === m.id),
    );
  Object.defineProperty(page, 'annotations', {
    value: refs,
    configurable: true,
  });
  if (!m) {
    refs.splice(slot, 1);
    return;
  }
  validate(m, page.view);
  const tools = helpers(doc, pdf);
  const { dict, name, add } = tools;
  const a = dict({
    Type: name('Annot'),
    Subtype: name(types[m.kind]),
    NM: m.id,
    P: page.ref,
    Rect: m.rect.map(round),
    F: 4,
    Contents: pdf.stringToAsciiOrUTF16BE(m.text),
    GPKind: m.kind,
    GPColor: m.color,
    GPSize: round(m.size),
    CA: round(m.opacity),
    GPAlt: m.alt,
  });
  for (const key of ['T', 'CreationDate', 'Subj'])
    if (old?.has(key)) a.set(key, old.getRaw(key));
  let bitmap;
  if (m.kind === 'image' || m.kind === 'signature' || m.kind === 'text') {
    bitmap = pixels
      ? raster(pixels, tools, limit)
      : old
          ?.get('AP')
          ?.get('N')
          ?.dict.get('Resources')
          ?.get('XObject')
          ?.getRaw('Im');
    check(
      bitmap instanceof pdf.Ref &&
        doc.xref.fetch(bitmap)?.dict?.get('Subtype')?.name === 'Image',
    );
  }
  appearance(
    { ...m, rect: m.rect.map(round), points: m.points.map(round) },
    a,
    tools,
    bitmap,
  );
  const ref = (refs[slot] = add(a));
  if (m.alt !== 'described') return;
  return (editor) => {
    const pageRef = editor.newPages[index],
      stamp = editor.oldPages[index].documentData.oldRefMapping.get(ref);
    const [figureRef, figure] = editor.newDict,
      [objRef, obj] = editor.newDict;
    obj.set('Type', name('OBJR'));
    obj.set('Pg', pageRef);
    obj.set('Obj', stamp);
    figure.set('Type', name('StructElem'));
    figure.set('S', name('Figure'));
    figure.set('Pg', pageRef);
    figure.set('K', [objRef]);
    figure.set('Alt', pdf.stringToAsciiOrUTF16BE(m.text));
    let key = 0;
    for (const n of editor.parentTree.keys()) key = Math.max(key, n + 1);
    editor.parentTree.set(key, figureRef);
    // An untagged PDF needs a document-level container, even for one figure.
    // Keep existing top-level structures and append to a sole Document.
    if (!editor.structTreeKids.length) {
      const [rootRef, root] = editor.newDict;
      root.set('Type', name('StructElem'));
      root.set('S', name('Document'));
      editor.structTreeKids.push(rootRef);
    }
    const container = editor.structTreeKids[0];
    const parent = editor.xref[container.num];
    if (
      editor.structTreeKids.length === 1 &&
      parent.get('S')?.name === 'Document'
    ) {
      const kids = parent.getRaw('K');
      parent.set('K', [
        ...(Array.isArray(kids) ? kids : kids === undefined ? [] : [kids]),
        figureRef,
      ]);
      figure.set('P', container);
    } else editor.structTreeKids.push(figureRef);
    editor.xref[stamp.num].set('StructParent', key);
  };
}
