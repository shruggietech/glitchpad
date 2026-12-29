import { useState } from 'react';
import {
  Button,
  Field,
  Select,
  TextInput,
  Textarea,
} from '../../../../brand/web/react/server';
import type { PdfField, FieldEdit, Pixels } from '../domain/pdf-markup';

function fieldAppearance(field: PdfField, value: string): Pixels {
  const label =
    field.kind === 'choice'
      ? field.options.find((o) => o.value === value)?.label
      : value;
  if (label === undefined) throw Error();
  const lines = label.split(/\r\n?|\n/);
  const scale = Math.min(3, 2048 / field.width, 1024 / field.height);
  const width = Math.ceil(field.width * scale),
    height = Math.ceil(field.height * scale);
  if (width < 4 || height < 4) throw Error();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error();
  ctx.font = '100px sans-serif';
  const longest = lines.reduce(
    (n, l) => Math.max(n, ctx.measureText(l).width),
    1,
  );
  const size = Math.min(
    14 * scale,
    (height - 2) / (lines.length * 1.3),
    (100 * (width - 4)) / longest,
  );
  if (size < 2) throw Error();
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
  locked,
}: {
  fields: PdfField[];
  apply: (edit: FieldEdit) => void;
  locked: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState(false);
  const field = fields[index];
  const value = draft ?? field.value;
  const props = {
    value,
    disabled: field.readOnly,
    maxLength: field.maxLength,
    onChange: (e: { target: { value: string } }) => {
      setDraft(e.target.value);
      setError(false);
    },
  };
  function submit() {
    try {
      const pixels =
        field.kind === 'text' || field.kind === 'choice'
          ? fieldAppearance(field, value)
          : undefined;
      apply({ op: 'field', id: field.id, value, pixels });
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
                  disabled={field.readOnly}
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
