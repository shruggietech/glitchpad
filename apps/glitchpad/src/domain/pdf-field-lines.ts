// Try actual font metrics at each candidate size. Break on whitespace
// when possible and split long words only at Unicode code point boundaries.
export function fitFieldLines(
  value: string,
  width: number,
  height: number,
  maximum: number,
  multiline: boolean,
  measure: (text: string, size: number) => number,
) {
  const paragraphs = value.split(/\r\n?|\n/);
  function layout(size: number) {
    const lines: string[] = [];
    const capacity = Math.floor(height / (size * 1.3));
    if (capacity < paragraphs.length) return;
    for (const paragraph of paragraphs) {
      if (!multiline || measure(paragraph, size) <= width) {
        if (!multiline && measure(paragraph, size) > width) return;
        lines.push(paragraph);
      } else {
        const chars = Array.from(paragraph);
        let start = 0;
        while (start < chars.length) {
          if (lines.length >= capacity) return;
          // Exponential search avoids measuring the entire remaining paragraph for every line.
          let low = start,
            high = start + 1;
          const fits = (end: number) =>
            measure(chars.slice(start, end).join(''), size) <= width;
          while (high < chars.length && fits(high)) {
            low = high;
            high = start + 2 * (high - start);
          }
          high = Math.min(high, chars.length);
          while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (fits(mid)) low = mid;
            else high = mid - 1;
          }
          if (low === start) return;
          let end = low;
          if (low < chars.length) {
            while (end > start && !/\s/u.test(chars[end])) end--;
            if (end === start) end = low;
          }
          lines.push(chars.slice(start, end).join(''));
          start = end;
          if (chars[start] === ' ') start++;
        }
      }
      if (lines.length > capacity) return;
    }
    return lines;
  }
  let best: { lines: string[]; size: number } | undefined;
  let min = 2,
    max = Math.floor(maximum);
  while (min <= max) {
    const size = Math.floor((min + max) / 2);
    const lines = layout(size);
    if (lines) {
      best = { lines, size };
      min = size + 1;
    } else max = size - 1;
  }
  if (!best) throw new Error('Field text does not fit.');
  return best;
}
