import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Recompute both fixture identities independently of the installed runtime.
// ODT process samples bracket the delivered document and all interactions.
// They are named-process measurements, never a renderer heap estimate.
export function validateOfficeEvidence(journey, delivery) {
  for (const [format, fixture] of [
    ['docx', 'docx/native/word-2013.docx'],
    ['odt', 'odt/native/reader.odt'],
  ]) {
    const proof = journey?.[format];
    const fixtureSha = createHash('sha256')
      .update(
        readFileSync(new URL('../../fixtures/' + fixture, import.meta.url)),
      )
      .digest('hex');
    if (
      proof?.semantic !== true ||
      proof.image !== true ||
      proof.heading_focus !== true ||
      proof.search_matches !== 2 ||
      !Number.isFinite(proof.heading_height) ||
      proof.heading_height <= 0 ||
      !Number.isFinite(proof.viewport_width) ||
      proof.viewport_width <= 0 ||
      proof.source_unchanged !== true ||
      proof.fixture_sha256 !== fixtureSha
    )
      throw new Error(
        format.toUpperCase() + ' package or reading proof missing',
      );
  }
  const { odt } = journey;
  if (
    odt.delivery !== delivery ||
    odt.metadata !== true ||
    odt.note_return !== true ||
    !Number.isSafeInteger(odt.visible_ms) ||
    odt.visible_ms < 0 ||
    !Number.isSafeInteger(odt.journey_ms) ||
    odt.journey_ms <= 0 ||
    !Array.isArray(odt.process_bytes) ||
    odt.process_bytes.length !== 2 ||
    !odt.process_bytes.every(
      (value) => Number.isSafeInteger(value) && value > 0,
    )
  )
    throw new Error(
      'ODT navigation, delivery or resource observations missing',
    );
}
