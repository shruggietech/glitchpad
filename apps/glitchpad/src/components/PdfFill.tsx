import { useState } from 'react';
import {
  Button,
  Field,
  Select,
  TextInput,
  Textarea,
} from '../../../../brand/web/react/server';
import { fitFieldLines } from '../domain/pdf-field-lines';
import type { PdfField, FieldEdit, Pixels } from '../domain/pdf-markup';

function fieldAppearance(
  field: PdfField,
  value: string,
  [width, height]: [number, number],
): Pixels {
  const label =
    field.kind === 'choice'
      ? field.options.find((o) => o.value === value)?.label
      : value;
  if (label === undefined) throw Error();
  if (width < 4 || height < 4) throw Error();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error();
  const { size, lines } = fitFieldLines(
    label,
    width - 4,
    height - 2,
    42,
    field.multiline,
    (text, n) => {
      ctx.font = n + 'px sans-serif';
      return ctx.measureText(text).width;
    },
  );
  ctx.font = size + 'px sans-serif';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    ctx.direction = /^[^A-Za-z]*[\u0590-\u08ff]/.test(line) ? 'rtl' : 'ltr';
    ctx.fillText(
      line,
      ctx.direction === 'rtl' ? width - 2 : 2,
      height / 2 + (i - (lines.length - 1) / 2) * size * 1.3,
      width - 4,
    );
  });
  return {
    width,
    height,
    rgba: new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer),
  };
}

export function PdfFill({
  fields,
  apply,
  limit,
  locked,
}: {
  fields: PdfField[];
  limit: number;
  apply: (edit: FieldEdit) => void;
  locked: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState(false);
  const field = fields[index];
  const value = draft ?? field.value;
  const oversized =
    field.sizes.reduce((sum, [w, h]) => sum + w * h * 4, 0) > limit;
  const props = {
    value,
    disabled: field.readOnly || oversized,
    maxLength: field.maxLength,
    onChange: (e: { target: { value: string } }) => {
      setDraft(e.target.value);
      setError(false);
    },
  };
  function submit() {
    if (oversized) return;
    try {
      const appearances = field.sizes.map((size) =>
        fieldAppearance(field, value, size),
      );
      apply({ op: 'field', id: field.id, value, appearances });
    } catch {
      setError(true);
    }
  }
  return (
    <fieldset disabled={locked}>
      <legend>Fill form</legend>
      <Field
        id="pdf-field"
        label="Form field"
        control={
          <Select
            value={index}
            onChange={(e) => {
              setIndex(Number(e.target.value));
              setDraft(undefined);
              setError(false);
            }}
          >
            {fields.map((f, i) => (
              <option key={f.id} value={i}>
                {i + 1}. {f.label}
              </option>
            ))}
          </Select>
        }
      />
      {field.kind === 'unsupported' ? (
        <p>
          This field type or its appearance is unsupported. Its value is
          preserved.
        </p>
      ) : (
        <>
          <Field
            id="pdf-field-value"
            label={field.label}
            control={
              field.kind === 'text' ? (
                field.multiline ? (
                  <Textarea rows={3} dir="auto" {...props} />
                ) : (
                  <TextInput dir="auto" {...props} />
                )
              ) : (
                <Select
                  value={value}
                  disabled={field.readOnly || oversized}
                  onChange={props.onChange}
                >
                  {!field.options.some((o) => o.value === value) && (
                    <option disabled value={value}>
                      Choose an option
                    </option>
                  )}
                  {field.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {field.kind === 'check'
                        ? o.value === 'Off'
                          ? 'Unchecked'
                          : 'Checked'
                        : o.label}
                    </option>
                  ))}
                </Select>
              )
            }
          />
          {field.readOnly ? (
            <p>This field is read-only.</p>
          ) : oversized ? (
            <p>
              This field needs more image memory than is available for a form
              edit.
            </p>
          ) : (
            <Button disabled={value === field.value} onClick={submit}>
              Apply field
            </Button>
          )}
          {error && (
            <p role="alert">The value does not fit. Use a shorter value.</p>
          )}
        </>
      )}
    </fieldset>
  );
}
