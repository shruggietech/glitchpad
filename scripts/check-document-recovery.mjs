import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installNativeSeams } from './check-android-authoring-layout.mjs';

// Only the storage, file and one-shot fault requests are synthetic. The
// production app owns the boundary, editor, worker and retry in this check.
function installDesktopFixture() {
  const host = window.__TAURI_INTERNALS__;
  const invoke = host.invoke.bind(host);
  const bytes = [
    ...new TextEncoder().encode('# Recovered heading\n\n---\n\nA  \nB'),
  ];
  const identity = {
    authority: 'filesystem',
    scope: 'volume',
    token: 'fixture',
    strength: 'strong',
  };
  let pending = true;
  host.invoke = async (command, args) => {
    switch (command) {
      case 'consume_desktop_markdown_failure_probe':
        if (!pending) return false;
        pending = false;
        return true;
      case 'plugin:event|listen':
        return 1;
      case 'drain_desktop_deliveries':
        return [];
      case 'choose_desktop_sources':
        return [
          {
            sequence: 1,
            status: 'opened',
            kind: 'dialog',
            error: null,
            source: {
              source_id: 'fixture',
              descriptor: {
                identity,
                display_name: 'sample.md',
                kind: 'file',
                byte_length: bytes.length,
                capabilities: { read: true },
              },
              external_revision: { identity, byte_length: bytes.length },
            },
          },
        ];
      case 'identify_image_source':
        return null;
      case 'identify_pdf_source':
        return false;
      case 'read_source_range':
        return { source_id: 'fixture', bytes, offset: 0, end_of_source: true };
      default:
        return invoke(command, args);
    }
  };
}

export async function checkDocumentRecovery(browser, origin, axePath, output) {
  if (output) await mkdir(output, { recursive: true });
  const results = [];
  for (const [theme, width, height, scale, forced] of [
    ['light', 1024, 720, 1, false],
    ['dark', 1024, 720, 1, false],
    ['light', 320, 640, 2, false],
    ['dark', 480, 320, 1, true],
  ]) {
    const page = await browser.newPage();
    try {
      await page.setViewport({ width, height });
      if (forced) {
        const client = await page.createCDPSession();
        await client.send('Emulation.setEmulatedMedia', {
          features: [{ name: 'forced-colors', value: 'active' }],
        });
      }
      await page.evaluateOnNewDocument(installNativeSeams, theme);
      await page.evaluateOnNewDocument(installDesktopFixture);
      await page.goto(origin, { waitUntil: 'load' });
      await page.waitForSelector('.empty-state button');
      await page.evaluate((scale) => {
        document.documentElement.style.fontSize = scale * 100 + '%';
      }, scale);
      await page.click('.empty-state button');
      await page.waitForSelector('.document-render-failure [role="alert"]', {
        visible: true,
      });
      await page.addScriptTag({ path: axePath });
      const audit = await page.evaluate(async () => {
        await document.fonts.ready;
        const failure = document.querySelector('.document-render-failure');
        const message = failure.querySelector('[role=alert]');
        const bounds = failure.getBoundingClientRect();
        const chrome = document
          .querySelector('.shell-chrome')
          .getBoundingClientRect();
        const { violations } = await window.axe.run(failure);
        return {
          theme: document.documentElement.dataset.theme,
          forced: matchMedia('(forced-colors: active)').matches,
          cue: message.querySelector('svg').getBoundingClientRect().width,
          text: message.textContent,
          fits:
            bounds.top >= chrome.bottom &&
            bounds.left >= 0 &&
            bounds.right <= innerWidth &&
            failure.scrollWidth <= failure.clientWidth,
          violations: violations.map((v) => v.id),
        };
      });
      assert.equal(audit.theme, theme);
      assert.equal(audit.forced, forced);
      assert.match(audit.text, /Markdown preview failed/);
      assert.ok(audit.cue > 0 && audit.fits, JSON.stringify(audit));
      assert.deepEqual(audit.violations, []);
      await page.focus('.document-surface');
      for (const label of ['View source', 'Retry preview']) {
        await page.keyboard.press('Tab');
        const focused = await page.evaluate(() => {
          const el = document.activeElement;
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            label: el.textContent,
            visible:
              rect.height >= 44 &&
              rect.height <= 44 * (parseFloat(getComputedStyle(document.documentElement).fontSize) / 16) + 1 &&
              style.outlineStyle !== 'none' &&
              parseFloat(style.outlineWidth) >= 2 &&
              el.contains(
                document.elementFromPoint(
                  rect.x + rect.width / 2,
                  rect.y + rect.height / 2,
                ),
              ),
          };
        });
        assert.deepEqual(focused, { label, visible: true });
      }
      if (output)
        await page.screenshot({
          path: join(output, theme + '-' + width + '.png'),
        });
      await page.keyboard.down('Shift');
      await page.keyboard.press('Tab');
      await page.keyboard.up('Shift');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.markdown-source-mode .cm-content', {
        visible: true,
      });
      await page.focus('.markdown-recovery-banner button');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.markdown-document hr', { visible: true });
      assert.equal(
        await page.$eval('.markdown-document h1', (node) => node.textContent),
        'Recovered heading',
      );
      results.push({ theme, width, height, scale, forced, ...audit });
    } finally {
      await page.close();
    }
  }
  return results;
}
