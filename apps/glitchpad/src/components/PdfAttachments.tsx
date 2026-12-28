import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../../brand/web/react/server';
import {
  suggestedPdfAttachmentName,
  type PdfAttachment,
} from '../domain/pdf-attachments';
import { exportPdfAttachment } from '../domain/pdf-export';
import type { ShellSession } from '../domain/contracts';
import type { PdfController } from '../domain/pdf-controller';

export function PdfAttachments({
  session,
  controller,
}: {
  session: ShellSession;
  controller: PdfController;
}) {
  const [files, setFiles] = useState<PdfAttachment[]>([]);
  const [status, setStatus] = useState('Checking attachments…');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    const token = ++generation.current;
    setFiles([]);
    setBusy(false);
    setStatus('Checking attachments…');
    void controller
      .listAttachments()
      .then((items) => {
        if (generation.current !== token) return;
        setFiles(items);
        setStatus(
          items.length
            ? 'Names, types and sizes come from this PDF. Save only files you trust.'
            : 'No embedded attachments listed.',
        );
      })
      .catch(() => {
        if (generation.current === token)
          setStatus(
            'The attachment list is invalid or exceeds the inspection limit.',
          );
      });
    return () => {
      ++generation.current;
    };
  }, [controller]);
  const save = async (item: PdfAttachment) => {
    if (busy) return;
    const token = generation.current;
    setBusy(true);
    setStatus('Preparing attachment…');
    try {
      const bytes = await controller.readAttachment(item.id);
      if (generation.current !== token) return;
      const result = await exportPdfAttachment(
        session,
        suggestedPdfAttachmentName(item, files),
        bytes,
      );
      if (generation.current === token)
        setStatus(result === 'saved' ? 'Attachment saved.' : 'Save cancelled.');
    } catch (error) {
      if (generation.current !== token) return;
      const reason = error instanceof Error ? error.message : '';
      setStatus(
        reason === 'permission_revoked'
          ? 'Access expired. Choose a new destination.'
          : reason === 'destination_conflict'
            ? 'Choose a new, unused file name.'
            : reason === 'source_changed'
              ? 'Reopen the PDF to refresh access.'
              : 'Could not confirm export. Check the file, the 16 MiB limit and destination access.',
      );
    } finally {
      if (generation.current === token) setBusy(false);
    }
  };
  return (
    <section aria-label="Attachments" className="pdf-attachments">
      <h3>Attachments</h3>
      <p role="status">{status}</p>
      <ol className="pdf-task-list">
        {files.map((item) => (
          <li key={item.id}>
            <strong>
              <bdi>{item.name}</bdi>
            </strong>{' '}
            · <bdi>{item.type || 'Unknown type'}</bdi> ·{' '}
            {item.size === null
              ? 'Size unavailable'
              : String(item.size) + ' bytes'}
            {item.description && (
              <p>
                <bdi>{item.description}</bdi>
              </p>
            )}
            {item.status === 'available' ? (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void save(item)}
              >
                Save as {suggestedPdfAttachmentName(item, files)}
              </Button>
            ) : (
              <p>Export unavailable ({item.status}).</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
