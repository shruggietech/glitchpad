import { useEffect, useId, useRef, useState } from 'react';

import type { RenderedSearchMatch } from '../domain/markdown-contract';
import { MermaidRendererClient } from '../domain/mermaid-adapter';
import type {
  EmbeddedMermaidBlock,
  MermaidRenderResult,
} from '../domain/mermaid-contract';
import { rendererResourceLedger } from '../domain/resource-ledger';
import { DiagramViewport } from './DiagramViewport';
import { useMermaidTheme } from './useMermaidTheme';
import './EmbeddedMermaidSurface.css';

// The Markdown index folds runs of whitespace into a single space. Translate
// its active range without normalizing or duplicating the selectable source.
function diagramSource(source: string, match: RenderedSearchMatch | null) {
  if (!match) return source;
  let offset = 0;
  let from: number | undefined;
  const words = /\S+/gu;
  let token: RegExpExecArray | null;
  while ((token = words.exec(source)) !== null) {
    const end = offset + token[0].length;
    if (from === undefined && match.start < end) {
      from = token.index + match.start - offset;
    }
    if (from !== undefined && match.end <= end) {
      const to = token.index + match.end - offset;
      return (
        <>
          {source.slice(0, from)}
          <mark>{source.slice(from, to)}</mark>
          {source.slice(to)}
        </>
      );
    }
    offset = end + 1;
  }
  return source;
}

interface EmbeddedMermaidSurfaceProps {
  block: EmbeddedMermaidBlock;
  documentName: string;
  nodeId: string;
  match: RenderedSearchMatch | null;
  rendererClient?: MermaidRendererClient;
}

export function EmbeddedMermaidSurface({
  block,
  documentName,
  nodeId,
  match,
  rendererClient,
}: EmbeddedMermaidSurfaceProps) {
  const performanceInstanceId = useId();
  const ownedClient = useRef<MermaidRendererClient | null>(null);
  const ownsClient = useRef(rendererClient === undefined);
  const lifecycleGeneration = useRef(0);
  if (!ownedClient.current)
    ownedClient.current =
      rendererClient ??
      new MermaidRendererClient(
        undefined,
        undefined,
        undefined,
        undefined,
        rendererResourceLedger.register(
          `embedded-mermaid:${block.owner_id}:${performanceInstanceId}`,
          new TextEncoder().encode(block.source).byteLength,
        ),
      );
  const client = ownedClient.current;
  const [result, setResult] = useState<MermaidRenderResult | null>(null);
  const theme = useMermaidTheme();
  const [inspecting, setInspecting] = useState(false);
  const sourceRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const source = sourceRef.current;
    const mark = source?.querySelector('mark');
    if (!source || !mark) return;
    source.scrollTop = mark.offsetTop - source.clientHeight / 2;
    source.scrollLeft = mark.offsetLeft - source.clientWidth / 2;
  }, [match, inspecting]);

  useEffect(() => {
    if (block.limit) {
      client.cancel();
      setResult(null);
      return;
    }
    void client
      .render({
        owner_id: block.owner_id,
        source_revision: block.parent_revision,
        source_text: block.source,
        fallback_label: `${documentName} diagram ${block.ordinal}`,
        theme,
      })
      .then(setResult);
    return () => client.cancel();
  }, [block, client, documentName, theme]);

  useEffect(() => {
    const generation = ++lifecycleGeneration.current;
    return () =>
      queueMicrotask(() => {
        if (ownsClient.current && lifecycleGeneration.current === generation) {
          ownedClient.current?.dispose();
          ownedClient.current = null;
        }
      });
  }, []);

  const failure = block.limit
    ? `Diagram ${block.ordinal} exceeds the ${block.limit.replaceAll('_', ' ')} limit.`
    : result?.diagnostic?.message;
  return (
    <figure
      className={
        match ? 'embedded-mermaid markdown-search-match' : 'embedded-mermaid'
      }
      data-mermaid-block={block.ordinal}
      data-markdown-node={nodeId}
    >
      <div className="embedded-mermaid-content">
        {!block.limit && result?.status === 'ready' && result.svg ? (
          <div className="embedded-mermaid-preview" inert={inspecting}>
            <DiagramViewport
              svg={result.svg}
              label={result.accessibility.label}
              description={result.accessibility.description}
            />
          </div>
        ) : (
          <div
            className="embedded-mermaid-fallback"
            role={failure ? 'alert' : 'status'}
          >
            {failure ?? `Rendering diagram ${block.ordinal}`}
          </div>
        )}
        {inspecting && (
          <pre
            className="embedded-mermaid-source"
            aria-label={`Source for diagram ${block.ordinal}`}
            ref={sourceRef}
            tabIndex={0}
          >
            {diagramSource(block.source, match)}
          </pre>
        )}
      </div>
      <figcaption>
        <span>Diagram {block.ordinal}</span>
        <button
          type="button"
          aria-label={
            inspecting
              ? `Return to diagram ${block.ordinal}`
              : `View source for diagram ${block.ordinal}`
          }
          onClick={() => setInspecting(!inspecting)}
        >
          {inspecting ? 'Return to diagram' : 'View source'}
        </button>
      </figcaption>
    </figure>
  );
}
