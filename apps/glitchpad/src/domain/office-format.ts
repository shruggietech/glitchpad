import type { SourceDescriptor } from './contracts';

export const isOfficeRenderer = (id?: string) => id === 'docx' || id === 'odt';

export function officeFormat(source: SourceDescriptor) {
  const name = source.display_name.toLowerCase();
  if (name.endsWith('.odt')) return 'odt';
  if (name.endsWith('.docx')) return 'docx';
  switch (source.claimed_media_type) {
    case 'application/vnd.oasis.opendocument.text':
      return 'odt';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return 'docx';
    default:
      return undefined;
  }
}
