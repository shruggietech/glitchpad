import type { ShellSession } from './contracts';
import type { MetadataContribution, MetadataObservation } from './metadata';
import type { OfficeReport } from './docx-contract';

export function officeMetadata(
  session: ShellSession,
  report: OfficeReport,
): MetadataContribution {
  const facts: MetadataObservation[] = [];
  const text = (key: string, value: string) =>
    facts.push({
      key: 'docx.' + key,
      availability: 'available',
      value: {
        kind: 'text',
        value: value
          .replace(/[\u202a-\u202e\u2066-\u2069]/gu, '')
          .slice(0, 1024),
      },
    });
  text('format', report.version);
  text('parser', 'Mammoth 1.13.1 · Office contract 1');
  for (const key of [
    'parts',
    'relationships',
    'media',
    'headings',
    'tables',
    'notes',
    'omitted',
  ] as const)
    facts.push({
      key: 'docx.' + key,
      availability: 'available',
      value: { kind: 'integer', value: String(report[key]) },
    });
  for (const key of ['comments', 'changes'] as const)
    facts.push({
      key: 'docx.' + key,
      availability: 'available',
      value: { kind: 'boolean', value: report[key] },
    });
  report.properties.forEach(({ source, name, type, value }, i) =>
    text('property_' + i, source + ' · ' + name + ' (' + type + ') – ' + value),
  );
  report.omissions.forEach(({ category, part, count }, i) =>
    text('omission_' + i, category + ' × ' + count + ' · ' + part),
  );
  return {
    session_id: session.id,
    expected_session_revision: session.revision,
    expected_external_revision: session.external_revision,
    producer: 'renderer',
    facts,
  };
}
