import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDesktopDeliveryGateway } from './desktop-delivery-gateway';
import { materializeAndroidSource } from './android-restoration-gateway';
import { noSourceCapabilities, type SourceDescriptor } from './contracts';
import {
  convertInWorker,
  createOfficeSession,
  officeFailureReason,
  openOffice,
} from './docx-source';
import { PdfFailure } from './pdf-contract';
import { createDocumentSourceLease } from './pdf-source-gateway';
import {
  bulkCopyText,
  mergeMetadataContribution,
  projectSessionMetadata,
} from './metadata';
import { officeMetadata } from './docx-metadata';
import { createTabState, tabReducer } from './tabs';
import { reportFor, omit } from './docx-contract';
import { findOfficeText } from '../components/DocxArticle';

const descriptor: SourceDescriptor = {
  identity: {
    authority: 'filesystem',
    scope: 'test',
    token: 'word',
    strength: 'strong',
  },
  kind: 'file',
  display_name: 'chapter.DOCX',
  claimed_media_type: null,
  byte_length: 1024,
  modified_unix_ms: null,
  capabilities: {
    ...noSourceCapabilities(),
    read: true,
    seek: true,
    metadata: true,
    revalidate: true,
  },
};
const revision = {
  identity: descriptor.identity,
  byte_length: 1024,
  modified_unix_nanos: null,
  change_token: 'one',
};
const source = { descriptor, source_id: 'word', external_revision: revision };
const session = createOfficeSession(descriptor, 'word', revision, 'desktop');
afterEach(() => vi.unstubAllGlobals());

describe('Word document delivery and resource ownership', () => {
  it('routes desktop picks and provider grants to the same read-only viewer before text decoding', async () => {
    const call = vi.fn((command: string) => {
      if (command === 'identify_image_source') return Promise.resolve(null);
      if (command === 'identify_pdf_source') return Promise.resolve(false);
      throw new Error(command);
    });
    const desktop = await createDesktopDeliveryGateway(call).materialize({
      kind: 'dialog',
      sequence: 1,
      status: 'opened',
      source,
      error: null,
    });
    const android = await materializeAndroidSource(
      call,
      {
        ...source,
        descriptor: {
          ...descriptor,
          kind: 'document_uri',
          display_name: 'opaque',
          claimed_media_type:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        },
        delivery_kind: 'open_result',
        grant: {
          read: true,
          write: false,
          persisted_read: true,
          persisted_write: false,
          restorable: true,
        },
      },
      'source',
      'android',
    );
    for (const result of [android, desktop])
      expect(result).toMatchObject({
        renderer: {
          id: 'docx',
          capabilities: { view: true, edit: false, save: false, search: true },
        },
        text_document: null,
      });
  });
  it('classifies snapshot allocation failure as a resource limit', async () => {
    const Original = Uint8Array;
    vi.stubGlobal(
      'Uint8Array',
      new Proxy(Original, {
        construct(target, args) {
          if (args[0] === session.source.byte_length)
            throw new RangeError('allocation failed');
          return Reflect.construct(target, args) as Uint8Array;
        },
      }),
    );
    try {
      const failure = await openOffice(
        session,
        new AbortController().signal,
      ).catch(officeFailureReason);
      expect(failure).toBe('limit');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('refuses excessive source size before reading', async () => {
    await expect(
      openOffice(
        { ...session, source: { ...descriptor, byte_length: 134217729 } },
        new AbortController().signal,
      ),
    ).rejects.toThrow('limit');
  });
  it('terminates a cancelled conversion before it can publish', async () => {
    const terminate = vi.fn();
    const sent = vi.fn();
    vi.stubGlobal(
      'Worker',
      class {
        terminate = terminate;
        postMessage = sent;
      },
    );
    const owner = new AbortController();
    const pending = convertInWorker(new Uint8Array(4), 'desktop', owner.signal);
    expect(sent).toHaveBeenCalledOnce();
    owner.abort();
    await expect(pending).rejects.toThrow('unavailable');
    expect(terminate).toHaveBeenCalledOnce();
    await expect(
      convertInWorker(new Uint8Array(4), 'desktop', owner.signal),
    ).rejects.toThrow('unavailable');
    expect(sent).toHaveBeenCalledOnce();
  });
  it('distinguishes revoked or changed sources from malformed packages', () => {
    expect(officeFailureReason(new PdfFailure('permission_revoked'))).toBe(
      'unavailable',
    );
    expect(officeFailureReason(new PdfFailure('source_changed'))).toBe(
      'changed',
    );
    expect(officeFailureReason(new PdfFailure('malformed'))).toBe('invalid');
  });
  it('does not read stale or cancelled bytes', async () => {
    const read = vi.fn();
    const lease = await createDocumentSourceLease(
      session,
      () =>
        Promise.resolve({ source_id: 'word', status: 'permission_revoked' }),
      { read },
    );
    const signal = new AbortController();
    await expect(lease.read(0, 10, signal.signal)).rejects.toThrow();
    signal.abort();
    await expect(lease.read(0, 10, signal.signal)).rejects.toThrow();
    await lease.close();
    await expect(
      lease.read(0, 10, new AbortController().signal),
    ).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  });
  it('releases a non-seekable Android cache on a limit refusal', async () => {
    const calls: string[] = [];
    const call = vi.fn((command: string, args?: Record<string, unknown>) => {
      calls.push(command);
      return Promise.resolve({
        request_id: args?.requestId,
        source_id: 'word',
        state: 'spooling',
        processed_bytes: 134217729,
        sha256: null,
      });
    });
    await expect(
      createDocumentSourceLease(
        {
          ...session,
          source: { ...descriptor, byte_length: null, kind: 'document_uri' },
        },
        call,
        undefined,
        {
          onProgress: (n) => {
            if (n > 134217728) throw Error('limit');
          },
        },
      ),
    ).rejects.toThrow('limit');
    expect(calls).toEqual(['begin_pdf_cache', 'cancel_pdf_cache']);
  });
  it('scopes facts to a revision and excludes custom properties and part names from bulk copy', () => {
    const report = reportFor(10000);
    report.properties.push({
      source: 'custom',
      name: 'Private',
      type: 'lpwstr',
      value: '<private>',
    });
    omit(report, 'Unsupported part', 'private.xml');
    const contribution = officeMetadata(session, report);
    const metadata = mergeMetadataContribution(
      session,
      projectSessionMetadata(session),
      contribution,
    )!;
    expect(bulkCopyText(metadata)).not.toMatch(/private/iu);
    expect(
      metadata.facts.find((f) => f.key === 'docx.property_0')?.value,
    ).toHaveProperty('value', expect.stringContaining('<private>'));
    const state = tabReducer(createTabState([{ ...session, metadata }]), {
      type: 'refresh_metadata',
      id: session.id,
      expectedRevision: 1,
      expectedExternalRevision: revision,
      source: {
        source_id: 'word',
        external_revision: { ...revision, change_token: 'two' },
        display_name: 'chapter.DOCX',
        source_kind: 'file',
        byte_length: 1024,
        modified_unix_nanos: null,
        created_unix_nanos: null,
        accessed_unix_nanos: null,
        write_state: 'read_only',
        identity_confidence: 'strong',
      },
    });
    const changed = state.sessions[0];
    expect(changed.revision).toBe(2);
    expect(JSON.stringify(changed.metadata)).not.toContain('<private>');
    expect(
      mergeMetadataContribution(
        changed,
        projectSessionMetadata(changed),
        contribution,
      ),
    ).toBeNull();
  });
  it('matches inline runs and repeated occurrences without crossing paragraphs', () => {
    const article = document.createElement('article');
    article.innerHTML = '<p>Da<strong>ta</strong> Data</p><p>base</p>';
    expect(findOfficeText(article, 'data').map(String)).toEqual([
      'Data',
      'Data',
    ]);
    expect(findOfficeText(article, 'database')).toHaveLength(0);
    expect(findOfficeText(article, '[a]')).toHaveLength(0);
  });
});
