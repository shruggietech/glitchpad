import { invoke } from '@tauri-apps/api/core';
import type { ShellSession } from './contracts';
import type { OfficeDocument } from './docx-conversion';
import {
  OfficeError,
  requireOffice,
  OFFICE_LIMITS,
  omit,
} from './docx-contract';
import { officeSanitizer } from './office-sanitize';
import { createRequestId } from './request-id';
import { classifyMarkdownTarget } from './markdown-url';
import type { Root, Element } from 'hast';

type NativeDocument = Omit<OfficeDocument, 'media'> & { media: string[] };

function checkLinks(parent: Root | Element, report: OfficeDocument['report']) {
  for (const node of parent.children) {
    if (node.type !== 'element') continue;
    if (node.tagName === 'a' && node.properties.dataMarkdownTarget) {
      const link = classifyMarkdownTarget(
        String(node.properties.dataMarkdownTarget),
      );
      if (
        ['fragment', 'email', 'external'].includes(link.kind) &&
        link.normalized_target
      ) {
        node.properties.dataMarkdownTarget = link.normalized_target;
      } else {
        delete node.properties.dataMarkdownTarget;
        omit(report, 'Blocked link');
      }
    }
    checkLinks(node, report);
  }
}

export async function acquireOdt(
  session: ShellSession,
  signal: AbortSignal,
): Promise<OfficeDocument> {
  const requestId = createRequestId();
  const sourceId = session.source_id;
  const cancel = () => {
    void invoke('cancel_image_render', { sourceId, requestId }).catch(
      () => undefined,
    );
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const result = await invoke<NativeDocument>('parse_odt_source', {
      sourceId,
      requestId,
      expectedRevision: session.external_revision,
    });
    requireOffice(!signal.aborted, 'unavailable');
    const { report } = result;
    const tree = officeSanitizer.runSync(result.tree);
    checkLinks(tree, report);
    requireOffice(result.media.length <= 128, 'limit');
    let total = 0;
    const media = result.media.map((s) => {
      requireOffice(
        s.length <= Math.ceil(OFFICE_LIMITS.image / 3) * 4,
        'limit',
      );
      const raw = atob(s);
      total += raw.length;
      requireOffice(
        raw.length <= OFFICE_LIMITS.image && total <= OFFICE_LIMITS.media,
        'limit',
      );
      return Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer;
    });
    return { tree, report, media };
  } catch (reason) {
    if (reason instanceof OfficeError || reason instanceof RangeError)
      throw reason;
    switch (reason) {
      case 'invalid':
      case 'blocked':
      case 'encrypted':
      case 'limit':
      case 'changed':
        throw new OfficeError(reason);
      default:
        throw new OfficeError('unavailable');
    }
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
