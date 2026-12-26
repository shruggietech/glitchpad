import { createElement, memo, type ReactNode } from 'react';
import type { RootContent } from 'hast';
import type { OpenOfficeDocument } from '../domain/docx-source';

export function jump(element?: HTMLElement | null) {
  if (!element) return;
  element.tabIndex = -1;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: 'center' });
}

// Match across runs, without joining adjacent paragraphs or cells.
export function findOfficeText(article: HTMLElement, query: string) {
  const ranges: Range[] = [];
  if (!query) return ranges;
  const matcher = new RegExp(
    query.replace(/[.*+?^{}$()|[\]\\]/gu, '\\$&'),
    'giu',
  );
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
  let owner: Element | null = null;
  let text = '';
  let pieces: { node: Node; start: number }[] = [];
  function flush() {
    matcher.lastIndex = 0;
    let first = 0;
    for (
      let match = matcher.exec(text);
      match && ranges.length < 500;
      match = matcher.exec(text)
    ) {
      const end = match.index + match[0].length;
      while (pieces[first + 1]?.start <= match.index) first++;
      let last = first;
      while (pieces[last + 1]?.start < end) last++;
      const range = document.createRange();
      range.setStart(pieces[first].node, match.index - pieces[first].start);
      range.setEnd(pieces[last].node, end - pieces[last].start);
      ranges.push(range);
    }
    text = '';
    pieces = [];
  }
  for (
    let n = walker.nextNode();
    n && ranges.length < 500;
    n = walker.nextNode()
  ) {
    const block =
      n.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,li,pre,td,th,caption') ??
      null;
    if (block !== owner) {
      flush();
      owner = block;
    }
    pieces.push({ node: n, start: text.length });
    text += n.textContent ?? '';
  }
  flush();
  return ranges;
}

export const DocxArticle = memo(function DocxArticle({
  doc,
  prefix,
  navigate,
}: {
  doc: OpenOfficeDocument;
  prefix: string;
  navigate: (target: string) => void;
}) {
  function node(item: RootContent, key: number): ReactNode {
    if (item.type === 'text') return item.value;
    if (item.type !== 'element') return null;
    const props = item.properties;
    const id = typeof props.id === 'string' ? prefix + props.id : undefined;
    const children = item.children.map(node);
    const target = String(props.dataMarkdownTarget ?? '');
    switch (item.tagName) {
      case 'a':
        if (!target)
          return (
            <span key={key} id={id}>
              {children}
            </span>
          );
        return (
          <a
            key={key}
            id={id}
            role="link"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                navigate(target);
              }
            }}
            onClick={() => navigate(target)}
          >
            {children}
          </a>
        );
      case 'img': {
        const index = /^office-image-(\d+)$/u.exec(target);
        const url = index && doc.images[Number(index[1])];
        const alt = String(props.alt ?? '');
        return url ? (
          <img key={key} src={url} alt={alt} />
        ) : (
          <span key={key}>
            {alt ? '[Image omitted: ' + alt + ']' : '[Image omitted]'}
          </span>
        );
      }
      case 'table':
        return (
          <div
            key={key}
            role="region"
            aria-label="Document table"
            className="docx-table"
            tabIndex={0}
          >
            <table>{children}</table>
          </div>
        );
      case 'td':
      case 'th':
        return createElement(
          item.tagName,
          {
            key,
            id,
            colSpan: props.colSpan,
            rowSpan: props.rowSpan,
            scope: item.tagName === 'th' ? 'col' : undefined,
          },
          children,
        );
      case 'br':
      case 'hr':
        return createElement(item.tagName, { key });
      case 'input':
        return null;
      default:
        return createElement(item.tagName, { key, id }, children);
    }
  }
  return <>{doc.tree.children.map(node)}</>;
});
