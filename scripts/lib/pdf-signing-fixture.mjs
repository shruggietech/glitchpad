import { serializePdfObjects } from '../generate-pdf-fixtures.mjs';
export function signable(flags = 0) {
  const stream = (data, keys) =>
    '<< ' +
    keys +
    ' /Length ' +
    data.length +
    ' >>\nstream\n' +
    data +
    '\nendstream';
  const button = '/AP << /N << /Off 10 0 R /Yes 11 0 R >> >> /AS /Off';
  const widget = '/Type /Annot /Subtype /Widget /P 3 0 R /Rect';
  const ap = '/Type /XObject /Subtype /Form /BBox [0 0 10 10] /Resources << >>';
  return new Uint8Array(
    serializePdfObjects(
      [
        '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R 6 0 R 9 0 R] /DA (/Helv 10 Tf 0 g) /DR << /Font << /Helv 12 0 R >> >> >> >>',
        '<< /Type /Pages /Kids [3 0 R 14 0 R] /Count 2 >>',
        '<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 300 400] /Annots [4 0 R 5 0 R 7 0 R 8 0 R 9 0 R] >>',
        '<< ' +
          widget +
          ' [20 320 160 340] /T (Name) /FT /Tx /MaxLen 10 /Ff ' +
          flags +
          ' /V (Old) >>',
        '<< ' +
          widget +
          ' [20 300 30 310] /T (Check) /FT /Btn ' +
          button +
          ' >>',
        '<< /FT /Btn /Ff 32768 /T (Group) /Kids [7 0 R 8 0 R] >>',
        '<< ' + widget + ' [20 280 30 290] /Parent 6 0 R ' + button + ' >>',
        '<< ' +
          widget +
          ' [20 260 30 270] /Parent 6 0 R ' +
          button.replace('/Yes', '/Other') +
          ' >>',
        '<< ' +
          widget +
          ' [20 200 160 220] /T (Choose) /FT /Ch /Ff 131072 /V (A) /I [0] /Opt [(A) [(B) (Beta)]] >>',
        stream('q Q', ap),
        stream('0 0 10 10 re f', ap),
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Title (Fillable) >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Rotate 90 /Resources << >> >>',
      ],
      1,
      13,
    ),
  );
}
