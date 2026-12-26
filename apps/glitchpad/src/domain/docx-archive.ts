import { Inflate } from 'fflate';

import { OFFICE_LIMITS, OfficeError, requireOffice } from './docx-contract';
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i;
  for (let j = 0; j < 8; j++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(data: Uint8Array) {
  let crc = -1;
  for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

interface Entry {
  name: string;
  start: number;
  end: number;
  method: number;
  size: number;
  crc: number;
}
export function packagePath(name: string) {
  const path = name.normalize('NFC');
  requireOffice(
    ![...path].some((c) => c.charCodeAt(0) < 32) &&
      path.length > 0 &&
      path.length <= 1024 &&
      !/[\\:%?#]/u.test(path) &&
      path
        .split('/')
        .every(
          (x) =>
            x &&
            x !== '.' &&
            x !== '..' &&
            !/[. ]$/u.test(x) &&
            !['__proto__', 'constructor', 'prototype'].includes(x),
        ),
    'blocked',
  );
  return path;
}

// Only single-disk, non-ZIP64 packages fit the Office contract. Never allocate
// an output buffer using an unchecked local header or trust a filename suffix.
export function directory(
  data: Uint8Array,
  platform: 'desktop' | 'android',
): Entry[] {
  requireOffice(data.length <= OFFICE_LIMITS.input, 'limit');
  requireOffice(data.length >= 22);
  if (data[0] === 0xd0 && data[1] === 0xcf) throw new OfficeError('encrypted');
  const v = new DataView(data.buffer, data.byteOffset, data.length);
  const u16 = (p: number) => v.getUint16(p, true),
    u32 = (p: number) => v.getUint32(p, true);
  let end = data.length - 22;
  const min = Math.max(0, end - 65535);
  while (
    end >= min &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== data.length)
  )
    end--;
  requireOffice(end >= min && !u32(end + 4) && u16(end + 8) === u16(end + 10));
  const count = u16(end + 10),
    start = u32(end + 16);
  requireOffice(count <= OFFICE_LIMITS.entries, 'limit');
  requireOffice(count > 0 && start + u32(end + 12) === end);
  let pos = start,
    expanded = 0,
    compressed = 0;
  const names = new Set<string>(),
    rows: Entry[] = [];
  const spans: { start: number; end: number }[] = [];
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  for (let i = 0; i < count; i++) {
    requireOffice(pos + 46 <= end && u32(pos) === 0x02014b50);
    const flags = u16(pos + 8),
      method = u16(pos + 10),
      crc = u32(pos + 16),
      packed = u32(pos + 20),
      size = u32(pos + 24);
    const n = u16(pos + 28),
      local = u32(pos + 42);
    const next = pos + 46 + n + u16(pos + 30) + u16(pos + 32);
    requireOffice(!(flags & 0x41), 'encrypted');
    requireOffice(
      !(flags & ~0x80e) &&
        (method === 0 || method === 8) &&
        (method !== 0 || packed === size),
    );
    requireOffice(
      next <= end &&
        n > 0 &&
        n <= 1024 &&
        !u16(pos + 34) &&
        (u16(pos + 40) & 0xf000) !== 0xa000,
    );
    const raw = utf8.decode(data.subarray(pos + 46, pos + 46 + n));
    const folder = raw.endsWith('/');
    const name = packagePath(folder ? raw.slice(0, -1) : raw);
    requireOffice(!names.has(name.toLowerCase()));
    names.add(name.toLowerCase());
    requireOffice(
      local + 30 <= start &&
        u32(local) === 0x04034b50 &&
        u16(local + 6) === flags &&
        u16(local + 8) === method &&
        u16(local + 26) === n,
    );
    const from = local + 30 + n + u16(local + 28),
      to = from + packed;
    requireOffice(
      to <= start &&
        utf8.decode(data.subarray(local + 30, local + 30 + n)) === raw,
    );
    let after = to;
    if (flags & 8) {
      if (to + 4 <= start && u32(to) === 0x08074b50) after += 4;
      requireOffice(
        after + 12 <= start &&
          u32(after) === crc &&
          u32(after + 4) === packed &&
          u32(after + 8) === size,
      );
      after += 12;
    } else
      requireOffice(
        u32(local + 14) === crc &&
          u32(local + 18) === packed &&
          u32(local + 22) === size,
      );
    spans.push({ start: local, end: after });
    expanded += size;
    compressed += packed;
    requireOffice(expanded <= OFFICE_LIMITS[platform], 'limit');
    if (folder) requireOffice(size === 0);
    else rows.push({ name, start: from, end: to, method, size, crc });
    pos = next;
  }
  requireOffice(
    pos === end && expanded <= compressed * OFFICE_LIMITS.ratio,
    'limit',
  );
  spans.sort((a, b) => a.start - b.start);
  for (let i = 0; i < spans.length; i++)
    requireOffice(spans[i].start === (i ? spans[i - 1].end : 0));
  requireOffice(spans.at(-1)?.end === start);
  return rows;
}

export function expand(
  data: Uint8Array,
  row: Entry,
  limit: number,
): Uint8Array {
  requireOffice(row.size <= limit, 'limit');
  const input = data.subarray(row.start, row.end);
  let result = input;
  if (row.method === 8) {
    result = new Uint8Array(row.size);
    let at = 0;
    // Bound each inflater callback even when the declared output size is false.
    const stream = new Inflate((chunk) => {
      requireOffice(at + chunk.length <= row.size, 'limit');
      result.set(chunk, at);
      at += chunk.length;
    });
    for (let i = 0; i < input.length; i += 4096)
      stream.push(input.subarray(i, i + 4096), i + 4096 >= input.length);
    requireOffice(at === row.size);
  }
  requireOffice(crc32(result) === row.crc);
  return result;
}
