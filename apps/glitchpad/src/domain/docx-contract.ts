export const MiB = 1024 * 1024;
export const OFFICE_LIMITS = {
  version: 1,
  input: 128 * MiB,
  entries: 10_000,
  ratio: 100,
  hops: 20,
  desktop: 512 * MiB,
  android: 256 * MiB,
  xmlPart: 12 * MiB,
  convertedInput: 48 * MiB,
  nodes: 100_000,
  media: 24 * MiB,
  image: 4 * MiB,
} as const;
export type OfficeFailure =
  'invalid' | 'limit' | 'encrypted' | 'blocked' | 'changed' | 'unavailable';
export class OfficeError extends Error {
  constructor(public readonly reason: OfficeFailure) {
    super(reason);
  }
}
export function requireOffice(
  value: unknown,
  reason: OfficeFailure = 'invalid',
): asserts value {
  if (!value) throw new OfficeError(reason);
}

export function reportFor(parts: number) {
  return {
    version: 'OOXML Transitional',
    styles: 0,
    parts,
    relationships: 0,
    media: 0,
    headings: 0,
    tables: 0,
    notes: 0,
    comments: false,
    changes: false,
    properties: [] as {
      name: string;
      type: string;
      value: string;
      source: string;
    }[],
    omissions: [] as { category: string; part: string; count: number }[],
    omitted: 0,
  };
}
export type OfficeReport = ReturnType<typeof reportFor>;
export function omit(
  report: OfficeReport,
  category: string,
  part = 'document',
) {
  report.omitted++;
  const item = report.omissions.find(
    (x) => x.category === category && x.part === part,
  );
  if (item) item.count++;
  else if (report.omissions.length < 32)
    report.omissions.push({ category, part: part.slice(0, 96), count: 1 });
}
