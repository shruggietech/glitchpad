import { officeFormat } from './office-format';
import { createOfficeSession } from './docx-source';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

import {
  externalRevisionMatches,
  noRendererCapabilities,
  type DesktopSourceSummary,
  type SaveReceipt,
  type ShellSession,
  type TextEncoding,
} from './contracts';
import { detectLanguage } from './language';
import { identifyImageSource } from './image-gateway';
import { createImageSession } from './image-contract';
import { identifyPdfSource, createPdfSession } from './pdf-source-gateway';
import { markdownEligibility } from './markdown-contract';
import { initialMermaidViewport } from './mermaid-contract';
import {
  createTextDocument,
  EDITABLE_TEXT_MAX_BYTES,
  LARGE_TEXT_MAX_BYTES,
  serializeTextDocument,
} from './text-document';

const SOURCE_CHUNK_BYTES = 1024 * 1024;

interface RangeReadResult {
  source_id: string;
  offset: number;
  bytes: number[];
  end_of_source: boolean;
}

export interface DesktopDeliveryResult {
  sequence: number;
  kind: 'dialog' | 'drop' | 'command_line' | 'association';
  status: 'opened' | 'duplicate' | 'rejected';
  source: DesktopSourceSummary | null;
  error: { summary: string; retryable: boolean } | null;
}

type NativeInvoke = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>;

export interface DesktopDeliveryGateway {
  choose(): Promise<DesktopDeliveryResult[]>;
  drain(): Promise<DesktopDeliveryResult[]>;
  close(sourceId: string): Promise<void>;
  save(session: ShellSession): Promise<SaveReceipt>;
  materialize(result: DesktopDeliveryResult): Promise<ShellSession | null>;
  saveAs(session: ShellSession): Promise<boolean>;
  subscribe(handler: () => void): Promise<UnlistenFn>;
}

export const nativeDesktopDeliveryAvailable = (): boolean => {
  if (typeof window === 'undefined' || /android/iu.test(navigator.userAgent))
    return false;
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: unknown; transformCallback?: unknown };
    }
  ).__TAURI_INTERNALS__;
  return (
    typeof internals?.invoke === 'function' &&
    typeof internals.transformCallback === 'function'
  );
};

export const reportDesktopLifecycleProbe = async (
  event: 'shell-ready' | 'delivery-ready',
  sequence?: number,
  call: NativeInvoke = invoke,
): Promise<boolean> => {
  if (!nativeDesktopDeliveryAvailable()) return false;
  return call('record_desktop_lifecycle_probe', {
    event,
    sequence: sequence ?? null,
  }) as Promise<boolean>;
};

export const reportDesktopDeviceScaleProbe = async (
  deviceScale: number,
  call: NativeInvoke = invoke,
): Promise<boolean> => {
  if (!nativeDesktopDeliveryAvailable()) return false;
  return call('record_desktop_device_scale_probe', {
    deviceScale,
  }) as Promise<boolean>;
};

export const consumeDesktopMarkdownFailureProbe = async (
  call: NativeInvoke = invoke,
): Promise<boolean> => {
  if (!nativeDesktopDeliveryAvailable()) return false;
  return call('consume_desktop_markdown_failure_probe') as Promise<boolean>;
};

const decode = (
  bytes: Uint8Array,
): { text: string; encoding: TextEncoding } => {
  const encoding = detectEncoding(bytes);
  const decoder =
    encoding === 'utf16_le_bom'
      ? new TextDecoder('utf-16le', { fatal: true })
      : encoding === 'utf16_be_bom'
        ? new TextDecoder('utf-16be', { fatal: true })
        : new TextDecoder('utf-8', { fatal: true });
  return { text: decoder.decode(bytes), encoding };
};

const detectEncoding = (bytes: Uint8Array): TextEncoding =>
  bytes[0] === 0xff && bytes[1] === 0xfe
    ? 'utf16_le_bom'
    : bytes[0] === 0xfe && bytes[1] === 0xff
      ? 'utf16_be_bom'
      : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
        ? 'utf8_bom'
        : 'utf8';

const readSource = async (
  call: NativeInvoke,
  source: DesktopSourceSummary,
): Promise<{ text: string; sourceBytes: number; encoding: TextEncoding }> => {
  const declared = source.descriptor.byte_length;
  if (declared === null || !Number.isSafeInteger(declared) || declared < 0)
    throw new RangeError('Desktop source length is unavailable or invalid');
  if (declared > LARGE_TEXT_MAX_BYTES)
    throw new RangeError('Desktop source exceeds the supported viewing limit');
  if (declared > EDITABLE_TEXT_MAX_BYTES) {
    const prefix = (await call('read_source_range', {
      sourceId: source.source_id,
      offset: 0,
      length: Math.min(3, declared),
      operationBudget: Math.min(3, declared),
    })) as RangeReadResult;
    if (
      prefix.source_id !== source.source_id ||
      prefix.offset !== 0 ||
      prefix.bytes.length > 3
    )
      throw new Error('Desktop delivery returned an invalid encoding prefix');
    return {
      text: '',
      sourceBytes: declared,
      encoding: detectEncoding(Uint8Array.from(prefix.bytes)),
    };
  }
  const bytes = new Uint8Array(declared);
  let offset = 0;
  while (offset < declared) {
    const length = Math.min(SOURCE_CHUNK_BYTES, declared - offset);
    const result = (await call('read_source_range', {
      sourceId: source.source_id,
      offset,
      length,
      operationBudget: length,
    })) as RangeReadResult;
    if (
      result.source_id !== source.source_id ||
      result.offset !== offset ||
      result.bytes.length > length
    )
      throw new Error('Desktop delivery returned an invalid bounded range');
    if (result.bytes.length === 0 && !result.end_of_source)
      throw new Error('Desktop delivery read made no progress');
    bytes.set(result.bytes, offset);
    offset += result.bytes.length;
    if (result.end_of_source && offset !== declared)
      throw new Error('Desktop source changed while it was opening');
  }
  const decoded = decode(bytes);
  return { ...decoded, sourceBytes: declared };
};

const rendererFor = (
  displayName: string,
): 'markdown' | 'mermaid' | 'text' | 'source' => {
  const extension = displayName.toLowerCase().split('.').at(-1);
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  if (extension === 'mmd' || extension === 'mermaid') return 'mermaid';
  if (extension === 'txt') return 'text';
  return 'source';
};

export const createDesktopSaveOperationId = (): string => {
  const words = crypto.getRandomValues(new Uint32Array(2));
  return ((BigInt(words[0]) << 32n) | BigInt(words[1])).toString();
};

export const createDesktopDeliveryGateway = (
  call: NativeInvoke = invoke,
  subscribeEvent: (handler: () => void) => Promise<UnlistenFn> = (handler) =>
    listen('desktop-deliveries-ready', handler),
): DesktopDeliveryGateway => ({
  choose: () =>
    call('choose_desktop_sources') as Promise<DesktopDeliveryResult[]>,
  async drain() {
    const results: DesktopDeliveryResult[] = [];
    for (;;) {
      const batch = (await call('drain_desktop_deliveries', {
        maximum: 64,
      })) as DesktopDeliveryResult[];
      results.push(...batch);
      if (batch.length < 64) return results;
    }
  },
  async close(sourceId) {
    await call('close_desktop_source', { sourceId });
  },
  async save(session) {
    if (
      !session.source_id ||
      !session.external_revision ||
      !session.text_document
    )
      throw new Error('Desktop Save requires an open writable source');
    const serialized = serializeTextDocument(
      session.text_document,
      session.revision,
      session.revision,
    );
    if (!serialized.ok)
      throw new Error(
        `Desktop Save serialization failed: ${serialized.reason}`,
      );
    await call('note_source_session_revision', {
      sourceId: session.source_id,
      revision: session.revision,
    });
    const operationId =
      session.destination_save_operation_id ?? createDesktopSaveOperationId();
    const receipt = (await call('save_source', {
      request: {
        operation_id: operationId,
        source_id: session.source_id,
        expected_external_revision: session.external_revision,
        expected_session_revision: session.revision,
        bytes: [...serialized.payload.bytes],
        durability_acknowledgement: null,
        overwrite_authorization: null,
      },
    })) as SaveReceipt;
    if (
      receipt.operation_id !== operationId ||
      receipt.source_id !== session.source_id ||
      receipt.accepted_session_revision !== session.revision ||
      receipt.byte_count !== serialized.payload.bytes.length ||
      !externalRevisionMatches(
        receipt.previous_external_revision,
        session.external_revision,
      )
    )
      throw new Error('invalid_receipt');
    return receipt;
  },
  subscribe: subscribeEvent,
  async saveAs(session) {
    if (!session.text_document)
      throw new Error('Desktop Save As requires a text document');
    const serialized = serializeTextDocument(
      session.text_document,
      session.revision,
      session.revision,
    );
    if (!serialized.ok)
      throw new Error(
        `Desktop Save As serialization failed: ${serialized.reason}`,
      );
    return call('save_desktop_source_as', {
      suggestedName: session.source.display_name,
      bytes: [...serialized.payload.bytes],
      originalSourceId: session.copy_source?.source_id ?? null,
      expectedOriginalRevision: session.copy_source?.external_revision ?? null,
    }) as Promise<boolean>;
  },
  async materialize(result) {
    if (result.status !== 'opened' || !result.source) return null;
    const source = result.source;
    const imageCodec = await identifyImageSource(
      call,
      source.source_id,
      source.external_revision,
    );
    if (imageCodec)
      return createImageSession(
        source.descriptor,
        source.source_id,
        source.external_revision,
        imageCodec,
        'desktop',
      );
    if (
      await identifyPdfSource(call, source.source_id, source.external_revision)
    )
      return createPdfSession(
        source.descriptor,
        source.source_id,
        source.external_revision,
        'desktop',
      );
    if (officeFormat(source.descriptor))
      return createOfficeSession(
        source.descriptor,
        source.source_id,
        source.external_revision,
        'desktop',
      );
    const { text, sourceBytes, encoding } = await readSource(call, source);
    const renderer = rendererFor(source.descriptor.display_name);
    const textDocument = createTextDocument({
      rawText: text,
      sourceBytes,
      displayName: source.descriptor.display_name,
      encoding,
      language: detectLanguage(source.descriptor.display_name, text),
    });
    const markdown = markdownEligibility(sourceBytes);
    const editable =
      textDocument.mode === 'editable' && source.descriptor.capabilities.write;
    return {
      id: `desktop-${source.source_id}`,
      source: source.descriptor,
      renderer: {
        id: renderer,
        label:
          renderer === 'markdown'
            ? 'Markdown'
            : renderer === 'mermaid'
              ? 'Mermaid'
              : renderer === 'source'
                ? 'Source'
                : 'Text',
        capabilities: {
          ...noRendererCapabilities(),
          view: true,
          search: true,
          copy: true,
          edit: editable,
          save: editable,
          inspect_metadata: true,
          zoom: renderer === 'mermaid',
        },
      },
      lifecycle: 'background',
      source_state: 'available',
      external_revision: source.external_revision,
      saved_revision: 1,
      dirty: false,
      revision: 1,
      content: text,
      source_id: source.source_id,
      text_document: textDocument,
      markdown_document:
        renderer === 'markdown'
          ? {
              mode: markdown === 'full' ? 'rendered' : 'source',
              eligibility: markdown,
              render_revision: null,
              render_status: markdown === 'full' ? 'idle' : 'limited',
              printable: false,
              outline_count: 0,
              source_selection: null,
            }
          : null,
      mermaid_document:
        renderer === 'mermaid'
          ? {
              mode: text.trim() ? 'rendered' : 'source',
              render_revision: null,
              render_status: 'idle',
              preview_stale: false,
              viewport: initialMermaidViewport(),
            }
          : null,
    };
  },
});

export const nativeDesktopDeliveryGateway = createDesktopDeliveryGateway();
