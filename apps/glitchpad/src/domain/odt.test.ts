import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDesktopDeliveryGateway } from './desktop-delivery-gateway';
import { materializeAndroidSource } from './android-restoration-gateway';
import { noSourceCapabilities, type SourceDescriptor } from './contracts';
import { createOfficeSession, openOffice } from './docx-source';
import {
  bulkCopyText,
  mergeMetadataContribution,
  projectSessionMetadata,
} from './metadata';
import { officeMetadata } from './docx-metadata';
import { createTabState, tabReducer } from './tabs';
import { reportFor, omit } from './docx-contract';
import { invoke } from '@tauri-apps/api/core';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const descriptor: SourceDescriptor = {
  identity: {
    authority: 'filesystem',
    scope: 'test',
    token: 'word',
    strength: 'strong',
  },
  kind: 'file',
  display_name: 'chapter.ODT',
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
afterEach(() => {
  vi.mocked(invoke).mockReset();
  vi.unstubAllGlobals();
});

describe('ODT document delivery and resource ownership', () => {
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
          claimed_media_type: 'application/vnd.oasis.opendocument.text',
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
          id: 'odt',
          capabilities: { view: true, edit: false, save: false, search: true },
        },
        text_document: null,
      });
  });
  it('scopes facts to a revision and excludes custom properties and part names from bulk copy', () => {
    const report = {
      ...reportFor(10000),
      version: 'OpenDocument Text 1.4',
      styles: 3,
    };
    report.properties.push({
      source: 'meta.xml',
      name: 'Private',
      type: 'text',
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
      metadata.facts.find((f) => f.key === 'odt.property_0')?.value,
    ).toHaveProperty('value', expect.stringContaining('<private>'));
    const state = tabReducer(createTabState([{ ...session, metadata }]), {
      type: 'refresh_metadata',
      id: session.id,
      expectedRevision: 1,
      expectedExternalRevision: revision,
      source: {
        source_id: 'word',
        external_revision: { ...revision, change_token: 'two' },
        display_name: 'chapter.ODT',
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
});

it('aborts the revision-bound parser and refuses late publication', async () => {
  const controller = new AbortController();
  const call = vi.mocked(invoke);
  call.mockImplementation((command) => {
    if (command === 'parse_odt_source') {
      controller.abort();
      return Promise.resolve({
        tree: { type: 'root', children: [] },
        report: reportFor(3),
        media: [],
      });
    }
    return Promise.resolve(null);
  });
  await expect(openOffice(session, controller.signal)).rejects.toThrow(
    'unavailable',
  );
  expect(call).toHaveBeenCalledWith(
    'cancel_image_render',
    expect.objectContaining({ sourceId: 'word' }),
  );
  expect(call).not.toHaveBeenCalledWith('revalidate_source', expect.anything());
});
it('refuses a mismatched source before publishing a tree', async () => {
  vi.mocked(invoke)
    .mockResolvedValueOnce({
      tree: { type: 'root', children: [] },
      report: reportFor(3),
      media: [],
    })
    .mockResolvedValueOnce({
      status: 'match',
      current: revision,
      source_id: 'other',
    });
  await expect(
    openOffice(session, new AbortController().signal),
  ).rejects.toThrow('changed');
});

it('keeps an Android grant opaque and revalidates it before delivery', async () => {
  const grant = {
    ...session,
    source: { ...descriptor, kind: 'document_uri' as const },
  };
  const call = vi.mocked(invoke);
  call
    .mockResolvedValueOnce({
      tree: {
        type: 'root',
        children: [
          {
            type: 'element',
            tagName: 'a',
            properties: { dataMarkdownTarget: 'javascript:alert(1)' },
            children: [{ type: 'text', value: 'label' }],
          },
        ],
      },
      report: { ...reportFor(3), version: 'OpenDocument Text 1.4' },
      media: [],
    })
    .mockResolvedValueOnce({
      status: 'match',
      current: revision,
      source_id: grant.source_id,
    });
  const result = await openOffice(grant, new AbortController().signal);
  const [command, args] = call.mock.calls[0];
  expect(command).toBe('parse_odt_source');
  expect(Object.keys(args ?? {}).sort()).toEqual([
    'expectedRevision',
    'requestId',
    'sourceId',
  ]);
  expect(args).toHaveProperty('sourceId', grant.source_id);
  expect(args).toHaveProperty('expectedRevision', revision);
  expect(args).toHaveProperty(
    'requestId',
    expect.stringMatching(/^[a-f0-9-]{36}$/u),
  );
  expect(call).toHaveBeenNthCalledWith(2, 'revalidate_android_source', {
    sourceId: grant.source_id,
    expected: revision,
  });
  expect(JSON.stringify(result.tree)).not.toContain('javascript:');
  expect(JSON.stringify(result.tree)).toContain('label');
  result.dispose();
});
it('keeps sensitive properties bounded on a maximum entry count report', () => {
  const report = {
    ...reportFor(10000),
    version: 'OpenDocument Text 1.4',
    styles: 4,
  };
  for (let i = 0; i < 64; i++)
    report.properties.push({
      name: 'author',
      type: 'text',
      source: 'meta.xml',
      value: 'sensitive-' + i,
    });
  for (let i = 0; i < 100; i++) omit(report, 'Issue ' + i);
  const merged = mergeMetadataContribution(
    session,
    projectSessionMetadata(session),
    officeMetadata(session, report),
  )!;
  expect(
    merged.facts.filter((f) => f.key.startsWith('odt.property_')),
  ).toHaveLength(64);
  expect(
    merged.facts.filter((f) => f.key.startsWith('odt.omission_')),
  ).toHaveLength(32);
  expect(merged.facts.some((f) => f.key.startsWith('docx.'))).toBe(false);
  expect(bulkCopyText(merged)).not.toContain('sensitive-');
});

it('retains link labels while stripping active attributes and rejected targets', async () => {
  const targets = [
    'file:///tmp/example',
    'data:text/plain,hidden',
    'javascript:alert(1)',
    '//example.org/path',
    'https://example.org/%00',
    'https://example.org/%ff',
    'https://example.org/' + 'a'.repeat(2048),
    '../untrusted',
  ];
  const children = targets.map((dataMarkdownTarget, index) => ({
    type: 'element',
    tagName: 'a',
    properties: {
      dataMarkdownTarget,
      href: 'https://example.org/automatic',
      onClick: 'alert(1)',
      style: 'display:none',
    },
    children: [{ type: 'text', value: 'field-' + index }],
  }));
  vi.mocked(invoke)
    .mockResolvedValueOnce({
      tree: { type: 'root', children },
      report: reportFor(3),
      media: [],
    })
    .mockResolvedValueOnce({
      status: 'match',
      current: revision,
      source_id: session.source_id,
    });
  const result = await openOffice(session, new AbortController().signal);
  try {
    expect(result.tree.children).toEqual(
      targets.map((_, index) => ({
        type: 'element',
        tagName: 'a',
        properties: {},
        children: [{ type: 'text', value: 'field-' + index }],
      })),
    );
    expect(result.report.omissions).toContainEqual({
      category: 'Blocked link',
      part: 'document',
      count: targets.length,
    });
    expect(invoke).toHaveBeenCalledTimes(2);
  } finally {
    result.dispose();
  }
});

it('honors the Android image budget and disposes provisional media on grant loss', async () => {
  const grant = {
    ...session,
    source: { ...descriptor, kind: 'document_uri' as const },
  };
  const createObjectURL = vi.fn(() => 'blob:provisional');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
  // Native replies carry PNG dimensions. Spend the entire 32 MiB Android
  // allowance on the first surface without allocating a real device surface.
  const header = new DataView(new ArrayBuffer(24));
  header.setUint32(0, 0x89504e47);
  header.setUint32(16, 4096);
  header.setUint32(20, 2048);
  const call = vi.mocked(invoke);
  const report = reportFor(3);
  call
    .mockResolvedValueOnce({
      tree: { type: 'root', children: [] },
      report,
      media: ['AQ==', 'Ag=='],
    })
    .mockResolvedValueOnce(header.buffer)
    .mockResolvedValueOnce({
      source_id: session.source_id,
      status: 'permission_revoked',
    });
  await expect(openOffice(grant, new AbortController().signal)).rejects.toThrow(
    'changed',
  );
  expect(call.mock.calls.map(([command]) => command)).toEqual([
    'parse_odt_source',
    'render_office_image',
    'revalidate_android_source',
  ]);
  expect(report.omissions).toContainEqual({
    category: 'Image unavailable or over budget',
    part: 'document',
    count: 1,
  });
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:provisional');
});
