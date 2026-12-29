import { helpers, raster } from './pdf-marks.mjs';

// The graph has already passed the writer's page, widget and parent checks.
// Keep parser objects here. Only revision-local IDs and bounded labels leave the worker.
function requireForm(ok) {
  if (!ok) throw new Error('Unsupported form');
}
function groups(doc, pdf) {
  const result = [];
  let remaining = 1000000;
  let choicesLeft = 16384;
  const decode = (raw) => {
    if (raw == null) return '';
    requireForm(
      typeof raw === 'string' &&
        raw.length <= 32770 &&
        (remaining -= raw.length) >= 0,
    );
    return pdf.stringToPDFString(raw);
  };
  function visit(ref, path, inherited) {
    pdf.budget.visit();
    const field = doc.xref.fetch(ref),
      kids = field.get('Kids') ?? [];
    const props = { ...inherited };
    for (const key of ['FT', 'Ff', 'MaxLen', 'V', 'Opt'])
      if (field.has(key)) props[key] = field.get(key);
    const title = decode(field.get('T'));
    const full = path && title ? path + '.' + title : title || path;
    requireForm(
      full.length <= 16384 &&
        kids.length <= 10000 &&
        (remaining -= full.length) >= 0,
    );
    if (field.has('A')) props.action = true;
    const children = kids.map((k) => doc.xref.fetch(k));
    if (
      children.length &&
      children.some((k) => k.has('T') || k.get('Subtype')?.name !== 'Widget')
    ) {
      for (const child of kids) visit(child, full, props);
      return;
    }
    const widgets = children.length ? children : [field];
    const first = widgets[0],
      rect = first.getArray('Rect') ?? [];
    const width = Math.abs(rect[2] - rect[0]),
      height = Math.abs(rect[3] - rect[1]);
    const flags = props.Ff ?? 0,
      ft = props.FT?.name;
    const maxLength = Math.min(props.MaxLen ?? 16384, 16384);
    let kind = 'unsupported',
      value = '',
      options = [],
      states = [];
    const readable =
      Number.isInteger(flags) &&
      flags >= 0 &&
      flags <= 0x7fffffff &&
      !props.action &&
      width > 0 &&
      height > 0 &&
      Number.isFinite(width + height) &&
      widgets.every(
        (w) =>
          w.get('Subtype')?.name === 'Widget' &&
          !w.has('A') &&
          !w.has('AA') &&
          !w.get('MK')?.get('R') &&
          !(w.get('F') & (1 | 2 | 32 | 64 | 128 | 512)) &&
          (w === field || (!w.has('V') && !w.has('Ff') && !w.has('FT'))),
      );
    if (
      ft === 'Tx' &&
      !(flags & (8192 | 1048576 | 16777216 | 33554432)) &&
      Number.isInteger(maxLength) &&
      maxLength > 0 &&
      typeof (props.V ?? '') === 'string'
    ) {
      kind = 'text';
      value = decode(props.V);
    } else if (ft === 'Btn' && !(flags & 65536)) {
      kind = flags & 32768 ? 'radio' : 'check';
      value = props.V?.name ?? 'Off';
      requireForm(value.length <= 16384 && (remaining -= value.length) >= 0);
      states = widgets.map((w) => {
        const normal = w.get('AP')?.get('N');
        const names =
          normal instanceof pdf.Dict
            ? [...normal.getKeys()].filter((n) => n !== 'Off')
            : [];
        if (
          names.length !== 1 ||
          !names[0] ||
          !normal.has('Off') ||
          !(normal.get(names[0]) instanceof pdf.BaseStream) ||
          !(normal.get('Off') instanceof pdf.BaseStream)
        )
          kind = 'unsupported';
        if (names[0])
          requireForm(
            names[0].length <= 16384 && (remaining -= names[0].length) >= 0,
          );
        return names[0];
      });
      const unique = new Set(states);
      if (
        (kind === 'radio'
          ? unique.size !== states.length
          : unique.size !== 1) ||
        (value !== 'Off' && !unique.has(value))
      )
        kind = 'unsupported';
      if (kind !== 'unsupported') {
        options = [...unique].map((name, i) => ({
          value: name,
          label:
            decode(widgets[i].get('TU')) ||
            decode(props.Opt?.[i]) ||
            decode(name),
        }));
        if (kind === 'check' || !(flags & 16384))
          options.unshift({ value: 'Off', label: 'Off' });
      }
    } else if (
      ft === 'Ch' &&
      !(flags & (2097152 | 262144)) &&
      Array.isArray(props.Opt) &&
      props.Opt.length <= 4096
    ) {
      kind = 'choice';
      requireForm((choicesLeft -= props.Opt.length) >= 0);
      options = props.Opt.map((raw) => {
        const pair = doc.xref.fetchIfRef(raw);
        const [exported, display] = Array.isArray(pair) ? pair : [pair, pair];
        return { value: decode(exported), label: decode(display) };
      });
      const values = Array.isArray(props.V) ? props.V : [props.V];
      value = decode(values[0]);
      if (
        values.length > 1 ||
        !options.length ||
        new Set(options.map((o) => o.value)).size !== options.length
      )
        kind = 'unsupported';
    }
    if (kind === 'unsupported') options = [];
    if (!readable) kind = 'unsupported';
    // Repeated widgets may have different aspect ratios. Deduplicate only
    // equivalent raster sizes and retain the per-widget mapping in the worker.
    const sizes = [],
      slots = [],
      bySize = new Map();
    if (kind === 'text' || kind === 'choice') {
      for (const w of widgets) {
        const [x, y, r, t] = w.getArray('Rect');
        const dx = Math.abs(r - x),
          dy = Math.abs(t - y);
        if (![dx, dy].every((n) => n >= 0.1 && n <= 1e6)) {
          kind = 'unsupported';
          break;
        }
        const scale = Math.min(3, 2048 / dx, 1024 / dy);
        const size = [Math.ceil(dx * scale), Math.ceil(dy * scale)];
        const key = size.join('x');
        if (!bySize.has(key)) {
          bySize.set(key, sizes.length);
          sizes.push(size);
        }
        slots.push(bySize.get(key));
      }
    }
    const info = {
      id: ref.toString(),
      label: decode(field.get('TU')) || full || 'Field ' + (result.length + 1),
      value,
      kind,
      options,
      maxLength,
      multiline: Boolean(flags & 4096),
      readOnly: !!(flags & 1) || kind === 'unsupported',
      sizes,
    };
    result.push({ info, field, widgets, states, slots });
  }
  for (const ref of doc.catalog.acroForm?.get('Fields') ?? [])
    visit(ref, '', {});
  return result;
}

export function inspectFields(doc, pdf) {
  return groups(doc, pdf).map((g) => g.info);
}

export function editField(doc, { id, value, appearances }, pdf, limit) {
  const group = groups(doc, pdf).find((g) => g.info.id === id);
  requireForm(
    group &&
      !group.info.readOnly &&
      typeof value === 'string' &&
      value.length <= 16384 &&
      !value.includes('\0'),
  );
  const { field, widgets, states, info } = group;
  const { name, dict, stream } = helpers(doc, pdf);
  if (info.kind === 'check' || info.kind === 'radio') {
    requireForm(info.options.some((o) => o.value === value));
    field.set('V', name(value));
    for (const [i, w] of widgets.entries())
      w.set('AS', name(states[i] === value ? value : 'Off'));
    return;
  }
  if (info.kind === 'choice') {
    const index = info.options.findIndex((o) => o.value === value);
    requireForm(index >= 0);
    field.set('I', [index]);
    if (field.has('TI')) field.set('TI', index);
  } else
    requireForm(
      info.kind === 'text' &&
        value.length <= info.maxLength &&
        (info.multiline || !/[\r\n]/.test(value)),
    );
  field.set('V', pdf.stringToAsciiOrUTF16BE(value));
  requireForm(
    Array.isArray(appearances) &&
      appearances.length === info.sizes.length &&
      appearances.reduce((n, p) => n + p.rgba.length, 0) <= limit,
  );
  const bitmaps = info.sizes.map(([width, height], i) => {
    const p = appearances[i];
    requireForm(p.width === width && p.height === height);
    return raster(p, helpers(doc, pdf), limit);
  });
  for (const [i, w] of widgets.entries()) {
    const bitmap = bitmaps[group.slots[i]];
    const [x, y, r, t] = w.getArray('Rect');
    const width = Math.abs(r - x),
      height = Math.abs(t - y);
    requireForm([width, height].every((n) => n >= 0.1 && n <= 1e6));
    const ops = new TextEncoder().encode(
      'q ' +
        width.toFixed(3) +
        ' 0 0 ' +
        height.toFixed(3) +
        ' 0 0 cm /Im Do Q',
    );
    const normal = stream(ops, {
      Type: name('XObject'),
      Subtype: name('Form'),
      BBox: [0, 0, width, height],
      Resources: dict({ XObject: dict({ Im: bitmap }) }),
    });
    w.set('AP', dict({ N: normal }));
  }
}
