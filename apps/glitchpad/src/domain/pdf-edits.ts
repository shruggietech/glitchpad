import { assertPdfPages } from './pdf-contract';
import { createRequestId } from './request-id';

// Multiples of three avoid padding between base64 fragments.
export function encodePdfBytes(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 12288) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 12288))));
  }
  return parts.join('');
}

export type PdfOrganizerAction =
  | import('./pdf-markup').MarkEdit
  | import('./pdf-markup').FieldEdit
  | { op: 'arrange' | 'exportPages'; pages: string[] }
  | { op: 'insert'; before: string | null }
  | { op: 'undo' | 'redo' | 'save' | 'saveAs' | 'cancel' };

export interface PdfOrganizerBinding {
  pages: readonly string[];
  canUndo: boolean;
  canRedo: boolean;
  canSave: boolean;
  canSaveAs: boolean;
  busy: boolean;
  message?: string;
  invoke: (action: PdfOrganizerAction) => void;
}

interface PdfSnapshot {
  readonly id: string;
  readonly pages: readonly string[];
  readonly bytes: Uint8Array;
}

export interface PdfHistory {
  readonly version: 1;
  readonly nodes: readonly PdfSnapshot[];
  readonly cursor: number;
  readonly committed: string | null;
  readonly baseDigest: string;
  readonly evicted: boolean;
}

export function pageIds(namespace: string, count: number): string[] {
  assertPdfPages(count);
  return Array.from({ length: count }, (_, i) => namespace + '-' + i);
}

export function pdfIndexes(
  pages: readonly string[],
  ids: readonly string[],
): number[] {
  assertPdfPages(ids.length);
  const index = new Map(pages.map((id, i) => [id, i]));
  return ids.map((id) => {
    const offset = index.get(id);
    if (offset === undefined) throw new Error('invalid_page');
    index.delete(id);
    return offset;
  });
}

export const currentPdf = (history: PdfHistory) =>
  history.nodes[history.cursor];

export function initialHistory(
  bytes: Uint8Array,
  pages: readonly string[],
  baseDigest: string,
): PdfHistory {
  const id = createRequestId();
  return {
    version: 1,
    nodes: [{ id, bytes, pages }],
    cursor: 0,
    committed: id,
    baseDigest,
    evicted: false,
  };
}

export function appendSnapshot(
  history: PdfHistory,
  bytes: Uint8Array,
  pages: readonly string[],
  android: boolean,
): PdfHistory {
  assertPdfPages(pages.length);
  const nodes = history.nodes.slice(0, history.cursor + 1);
  nodes.push({ id: createRequestId(), bytes, pages });
  const limit = (android ? 32 : 64) * 1024 * 1024;
  // Include an allowance for the page map and node, even for highly compressed files.
  const cost = (node: PdfSnapshot) =>
    node.bytes.length + node.pages.length * 128 + 256;
  let retained = nodes.reduce((total, node) => total + cost(node), 0);
  let evicted = false;
  while (retained > limit || nodes.length > 257) {
    if (nodes.length <= 2) throw new Error('history_limit');
    retained -= cost(nodes.shift()!);
    evicted = true;
  }
  return { ...history, nodes, cursor: nodes.length - 1, evicted };
}

export function moveCursor(
  history: PdfHistory,
  direction: 'undo' | 'redo',
): PdfHistory {
  const cursor = history.cursor + (direction === 'undo' ? -1 : 1);
  if (!history.nodes[cursor]) throw new Error('no_history');
  return { ...history, cursor, evicted: false };
}

export function commitPdf(history: PdfHistory, baseDigest: string): PdfHistory {
  return {
    ...history,
    baseDigest,
    committed: currentPdf(history).id,
    evicted: false,
  };
}

export async function pdfDigest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice());
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
