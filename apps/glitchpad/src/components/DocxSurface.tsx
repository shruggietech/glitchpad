import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Button, Select, TextInput } from '../../../../brand/web/react/server';
import type { TextEditorHandle } from './TextEditorSurface';
import type { ShellSession } from '../domain/contracts';
import type { MetadataContribution } from '../domain/metadata';
import type { MarkdownExternalLinkGateway } from '../domain/markdown-gateway';
import { writeClipboardText } from '../domain/clipboard-gateway';
import { classifyMarkdownTarget } from '../domain/markdown-url';
import type { OfficeFailure } from '../domain/docx-contract';
import {
  officeFailureReason,
  openOffice,
  type OpenOfficeDocument,
} from '../domain/docx-source';
import { useDocumentVisibility } from '../domain/use-document-visibility';
import { officeMetadata } from '../domain/docx-metadata';
import { DocxArticle, findOfficeText, jump } from './DocxArticle';
import './DocxSurface.css';

const failures: Record<Exclude<OfficeFailure, 'invalid'>, string> = {
  blocked: 'The package contains a blocked resource or relationship.',
  encrypted: 'Encrypted documents are unsupported.',
  limit: 'The document exceeds a reading limit.',
  changed:
    'The document changed while opening. Reopen it to read the current version.',
  unavailable: 'Document access is unavailable. Reopen the file to try again.',
};

interface Props {
  session: ShellSession;
  externalLinkGateway?: MarkdownExternalLinkGateway;
  onMetadataContribution?: (contribution: MetadataContribution) => void;
  onOpenMetadata?: (opener: HTMLElement) => void;
}

export const DocxSurface = forwardRef<TextEditorHandle, Props>(
  function DocxSurface(props, ref) {
    const { session } = props;
    const label = session.renderer.label;
    const prefix = session.renderer.id === 'odt' ? 'odt-' : 'word-';
    const latest = useRef(props);
    latest.current = props;
    const root = useRef<HTMLElement>(null);
    const article = useRef<HTMLElement>(null);
    const [doc, setDoc] = useState<OpenOfficeDocument | null>(null);
    const [error, setError] = useState<OfficeFailure | null>(null);
    const [headings, setHeadings] = useState<string[]>([]);
    const [panel, setPanel] = useState<'search' | 'outline' | 'link' | null>(
      null,
    );
    const [link, setLink] = useState('');
    const [message, setMessage] = useState('');
    const [query, setQuery] = useState('');
    const [status, setStatus] = useState('');
    const matches = useRef<Range[]>([]);
    const cursor = useRef(-1);
    const opener = useRef<HTMLElement | null>(null);
    const [attempt, retry] = useState(0);
    const visible = useDocumentVisibility();
    const available = (session.source_state ?? 'available') === 'available';
    useEffect(() => {
      const controller = new AbortController();
      const current = latest.current.session;
      let owned: OpenOfficeDocument | undefined;
      setDoc(null);
      setError(null);
      setPanel(null);
      setMessage('');
      setHeadings([]);
      cursor.current = -1;
      setStatus('');
      opener.current = null;
      if (!visible) return;
      if (!available) {
        setError('unavailable');
        return;
      }
      void openOffice(current, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) {
            result.dispose();
            return;
          }
          owned = result;
          latest.current.onMetadataContribution?.(
            officeMetadata(current, result.report),
          );
          setDoc(result);
        })
        .catch((e: unknown) => {
          if (!controller.signal.aborted) setError(officeFailureReason(e));
        });
      return () => {
        controller.abort();
        owned?.dispose();
        matches.current = [];
      };
    }, [session.id, session.revision, attempt, available, visible]);
    useEffect(() => {
      if (doc && article.current)
        setHeadings(
          Array.from(
            article.current.querySelectorAll('h1,h2,h3,h4,h5,h6'),
            (h) => (h.textContent ?? '').slice(0, 180),
          ),
        );
    }, [doc]);
    useEffect(() => {
      if (panel)
        root.current
          ?.querySelector<HTMLElement>(
            '.docx-task input,.docx-task select,.docx-task button',
          )
          ?.focus();
    }, [panel]);
    function close() {
      setPanel(null);
      setMessage('');
      if (opener.current?.isConnected) opener.current.focus();
      else article.current?.focus();
    }
    const show = useCallback(
      (task: 'search' | 'outline' | 'link', target?: HTMLElement) => {
        opener.current =
          target ??
          (document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null);
        setPanel(task);
        setMessage('');
      },
      [],
    );
    function find(direction: number) {
      if (!article.current || !query.trim()) {
        show('search');
        return;
      }
      if (!matches.current.length)
        matches.current = findOfficeText(article.current, query);
      const count = matches.current.length;
      if (!count) {
        setStatus('No matches');
        return;
      }
      cursor.current =
        cursor.current < 0
          ? direction === 1
            ? 0
            : count - 1
          : (cursor.current + direction + count) % count;
      const range = matches.current[cursor.current];
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      const view = article.current;
      view.scrollTop +=
        range.getBoundingClientRect().top -
        view.getBoundingClientRect().top -
        view.clientHeight / 2;
      setStatus(
        cursor.current +
          1 +
          ' of ' +
          count +
          (count === 500 ? ' (first 500)' : ''),
      );
    }
    useImperativeHandle(ref, () => ({
      invoke(command, target) {
        if (command === 'close_search') {
          if (panel) close();
          return true;
        }
        if (!doc) return false;
        if (command === 'search' || command === 'outline') {
          show(command, target);
          return true;
        }
        if (command === 'find_next' || command === 'find_previous') {
          find(command === 'find_next' ? 1 : -1);
          return true;
        }
        if (command === 'copy') {
          const selection = window.getSelection();
          if (
            !selection?.anchorNode ||
            !article.current?.contains(selection.anchorNode) ||
            selection.isCollapsed
          )
            return false;
          return writeClipboardText(selection.toString()).then(
            () => true,
            () => false,
          );
        }
        return false;
      },
      selectRange: () => false,
      dismissModal() {
        if (!panel) return false;
        close();
        return true;
      },
    }));
    const navigate = useCallback(
      (target: string) => {
        const candidate = classifyMarkdownTarget(target);
        if (candidate.kind === 'fragment') {
          const dest = document.getElementById(prefix + target.slice(1));
          if (dest && article.current?.contains(dest)) {
            setPanel(null);
            jump(dest);
          } else setMessage('Bookmark unavailable.');
        } else if (
          (candidate.kind === 'external' || candidate.kind === 'email') &&
          candidate.normalized_target
        ) {
          setLink(candidate.normalized_target);
          show('link');
        }
      },
      [show, prefix],
    );
    if (!visible) return null;
    if (error)
      return (
        <div className="document-render-failure">
          <div role="alert">
            <h2>{label} unavailable</h2>
            <p>
              {error === 'invalid'
                ? 'Unable to read this file as ' + label + '.'
                : failures[error]}
            </p>
          </div>
          {available && (
            <Button onClick={() => retry(attempt + 1)}>Try again</Button>
          )}
        </div>
      );
    if (!doc) return <p role="status">Opening {label}…</p>;
    return (
      <section
        ref={root}
        className="docx-reader"
        aria-label={
          session.renderer.id === 'odt'
            ? 'OpenDocument Text reader'
            : 'Word reader'
        }
      >
        <div className="docx-bar">
          <Button
            variant="secondary"
            onClick={(e) => show('search', e.currentTarget)}
          >
            Find
          </Button>
          <Button
            variant="secondary"
            onClick={(e) => show('outline', e.currentTarget)}
          >
            Headings
          </Button>
          {doc.report.omitted > 0 && (
            <Button
              variant="secondary"
              onClick={(e) => props.onOpenMetadata?.(e.currentTarget)}
            >
              Report ({doc.report.omitted})
            </Button>
          )}
        </div>
        {panel && (
          <div
            className="docx-task"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
            }}
          >
            {panel === 'search' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  find(1);
                }}
              >
                <TextInput
                  aria-label="Find text"
                  type="search"
                  maxLength={256}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    matches.current = [];
                    cursor.current = -1;
                    setStatus('');
                  }}
                />
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => find(-1)}
                >
                  Previous
                </Button>
                <Button type="submit">Next</Button>
                <span role="status">{status}</span>
              </form>
            )}
            {panel === 'outline' &&
              (headings.length ? (
                <Select
                  aria-label="Go to heading"
                  defaultValue=""
                  onChange={(e) => {
                    const h =
                      article.current?.querySelectorAll<HTMLElement>(
                        'h1,h2,h3,h4,h5,h6',
                      )[Number(e.target.value)];
                    setPanel(null);
                    jump(h);
                  }}
                >
                  <option value="" disabled>
                    Go to heading
                  </option>
                  {headings.map((label, i) => (
                    <option value={i} key={i}>
                      {label || 'Heading ' + (i + 1)}
                    </option>
                  ))}
                </Select>
              ) : (
                <span role="status">No headings</span>
              ))}
            {panel === 'link' && (
              <>
                <span>Open outside Glitchpad? {link}</span>
                <Button
                  onClick={() => {
                    if (!props.externalLinkGateway) {
                      setMessage('External navigation unavailable.');
                      return;
                    }
                    void props.externalLinkGateway
                      .open(link)
                      .then(close, () =>
                        setMessage('The link could not be opened.'),
                      );
                  }}
                >
                  Open link
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={close}>
              Close
            </Button>
          </div>
        )}
        {message && <span role="status">{message}</span>}
        <article
          ref={article}
          tabIndex={0}
          className="docx-page"
          aria-label={session.source.display_name}
        >
          <DocxArticle prefix={prefix} doc={doc} navigate={navigate} />
        </article>
      </section>
    );
  },
);
