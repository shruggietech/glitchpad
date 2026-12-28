import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Inspect each page's actual contents in page-tree order with the independent CI reader.
export async function readPageOrder(bytes) {
  const dir = await mkdtemp(join(tmpdir(), 'pdf-order-'));
  const path = join(dir, 'output.pdf');
  try {
    await writeFile(path, bytes);
    const qpdf = (...args) =>
      execFileSync('qpdf', [...args, path], {
        encoding: 'latin1',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    qpdf('--check');
    const { pages } = JSON.parse(qpdf('--json', '--json-key=pages'));
    return pages.map((page) => {
      const content = page.contents
        .map((ref) =>
          qpdf('--show-object=' + ref.split(' ')[0], '--filtered-stream-data'),
        )
        .join('');
      return Number(/compatibility page (\d+)/u.exec(content)?.[1]);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
