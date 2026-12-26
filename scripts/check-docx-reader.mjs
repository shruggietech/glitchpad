import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { installNativeSeams } from './check-android-authoring-layout.mjs';

// Only source and image IPC are simulated. Exercise the shipped app, worker,
// sanitizer, focus handling, command bindings and inspector in a real WebView engine.
export function installDocx(bytes, omitImage, interrupt = true, odt = null) {
  const host = window.__TAURI_INTERNALS__;
  const invoke = host.invoke.bind(host);
  const identity = {
    authority: 'filesystem',
    scope: 'volume',
    token: 'docx',
    strength: 'strong',
  };
  const revision = {
    identity,
    byte_length: bytes.length,
    change_token: 'v1',
    modified_unix_nanos: null,
  };
  window.officeLinks = [];
  // Trigger the WebView visibility events deterministically, including a
  // suspension just after ownership of the source moves to the worker.
  window.setReaderVisibility = (value) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  window.readerTerminated = false;
  if (interrupt && !omitImage) {
    const NativeWorker = window.Worker;
    let first = true;
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        super(url, options);
        if (!first || !String(url).includes('docx-worker-')) return;
        first = false;
        const post = this.postMessage.bind(this);
        this.postMessage = (...args) => {
          post(...args);
          queueMicrotask(() => window.setReaderVisibility('hidden'));
        };
        this.terminate = () => {
          window.readerTerminated = true;
          super.terminate();
        };
      }
    };
  }
  host.invoke = async (command, args) => {
    switch (command) {
      case 'plugin:event|listen':
        return 1;
      case 'drain_desktop_deliveries':
        return [];
      case 'consume_desktop_markdown_failure_probe':
        return false;
      case 'choose_desktop_sources':
        return [
          {
            sequence: 1,
            status: 'opened',
            kind: 'dialog',
            error: null,
            source: {
              source_id: 'word',
              external_revision: revision,
              descriptor: {
                identity,
                display_name: odt ? 'Field notes.odt' : 'Field notes.docx',
                kind: 'file',
                byte_length: bytes.length,
                capabilities: {
                  read: true,
                  seek: true,
                  metadata: true,
                  revalidate: true,
                },
              },
            },
          },
        ];
      case 'identify_image_source':
        return null;
      case 'identify_pdf_source':
        return false;
      case 'revalidate_source':
        return { source_id: 'word', status: 'match', current: revision };
      case 'read_source_range':
        return {
          source_id: 'word',
          offset: args.offset,
          bytes: bytes.slice(args.offset, args.offset + args.length),
          end_of_source: args.offset + args.length >= bytes.length,
        };
      case 'parse_odt_source':
        if (
          !odt ||
          args.sourceId !== 'word' ||
          args.expectedRevision.change_token !== 'v1'
        )
          throw new Error('Invalid ODT request');
        return odt;
      case 'render_office_image':
        if (omitImage) throw new Error('Image limit');
        return Uint8Array.from(args.bytes).buffer;
      case 'open_external_link':
        window.officeLinks.push(args.target);
        return;
      case 'query_source_metadata':
        return {
          source_id: 'word',
          external_revision: revision,
          display_name: odt ? 'Field notes.odt' : 'Field notes.docx',
          source_kind: 'file',
          byte_length: bytes.length,
          modified_unix_nanos: null,
          created_unix_nanos: null,
          accessed_unix_nanos: null,
          write_state: 'read_only',
          identity_confidence: 'strong',
        };
      default:
        return invoke(command, args);
    }
  };
}

export async function checkDocxReader(browser, origin, axePath, output) {
  const { pack, officeParts } =
    await import('../apps/glitchpad/src/test/docx-fixture.ts');
  const boundary = officeParts();
  for (let i = Object.keys(boundary).length; i < 10000; i++) {
    boundary['extras/' + i + '.xml'] = '<extra/>';
  }
  if (output) await mkdir(output, { recursive: true });
  const results = [];
  for (const [width, height, theme, touch] of [
    [1024, 720, 'light', false],
    [360, 680, 'dark', true],
  ]) {
    const page = await browser.newPage();
    const outside = [];
    page.on('request', (request) => {
      if (
        /^https?:/u.test(request.url()) &&
        !request.url().startsWith(origin + '/')
      )
        outside.push('external');
    });
    page.on('pageerror', (error) =>
      console.error('Reader page error', error.message),
    );
    try {
      await page.setViewport({ width, height, hasTouch: touch });
      await page.evaluateOnNewDocument(installNativeSeams, theme);
      await page.evaluateOnNewDocument(
        installDocx,
        Array.from(pack(touch ? undefined : boundary)),
        touch,
      );
      await page.goto(origin, { waitUntil: 'load' });
      await page.waitForSelector('.empty-state button');
      const activate = (selector) =>
        touch ? page.tap(selector) : page.click(selector);
      await activate('.empty-state button');
      if (!touch) {
        await page.waitForFunction(() => window.readerTerminated);
        assert.equal(await page.$('.docx-page'), null);
        await page.evaluate(() => window.setReaderVisibility('visible'));
      }
      await page.waitForSelector('.docx-page h1,.document-render-failure');
      assert.equal(
        await page.evaluate(
          () => document.querySelector('.document-render-failure')?.textContent,
        ),
        undefined,
      );
      if (!touch) {
        const previous = await page.$eval('.docx-page img', (img) => img.src);
        await page.evaluate(() => window.setReaderVisibility('hidden'));
        await page.waitForSelector('.docx-page', { hidden: true });
        assert.equal(
          await page.evaluate(async (url) => {
            try {
              await fetch(url);
              return true;
            } catch {
              return false;
            }
          }, previous),
          false,
        );
        await page.evaluate(() => window.setReaderVisibility('visible'));
        await page.waitForFunction(
          (url) => {
            const img = document.querySelector('.docx-page img');
            return img?.naturalWidth && img.src !== url;
          },
          {},
          previous,
        );
      }
      await page.addScriptTag({ path: axePath });
      const proof = await page.evaluate(async () => {
        const article = document.querySelector('.docx-page');
        const reader = document.querySelector('.docx-reader');
        const { violations } = await window.axe.run(reader);
        return {
          heading: article.querySelector('h1').textContent,
          header: article.querySelector('th').textContent,
          notes: article.textContent.includes('Field source'),
          tail: article.textContent.includes('After field'),
          image: article.querySelector('img')?.naturalWidth ?? 0,
          omitted: article.textContent.includes('Image omitted'),
          fits: reader.scrollWidth <= reader.clientWidth + 1,
          violations: violations.map((v) => [
            v.id,
            v.nodes.map((n) => n.target),
          ]),
        };
      });
      assert.deepEqual(proof, {
        heading: 'Field notes Ω',
        header: 'Tree',
        notes: true,
        tail: true,
        image: touch ? 0 : 1,
        omitted: touch,
        fits: true,
        violations: [],
      });
      const client = await page.createCDPSession();
      async function accessible(role, name) {
        const { nodes } = await client.send('Accessibility.getFullAXTree');
        assert.ok(
          nodes.some((n) => n.role?.value === role && n.name?.value === name),
          role + ' ' + name,
        );
      }
      await accessible('heading', 'Field notes Ω');
      await accessible('table', 'Trees');
      await page.focus('.docx-table');
      await page.keyboard.press('ArrowRight');
      assert.deepEqual(
        await page.$eval('.docx-table', (element) => {
          const style = getComputedStyle(element);
          return [style.outlineWidth, style.outlineOffset];
        }),
        ['2px', '2px'],
      );
      for (const [selector, id] of [
        ['a[role=link]', 'chapter'],
        ['sup a', 'footnote-1'],
        ['sup:last-of-type a', 'endnote-2'],
      ]) {
        await page.focus('.docx-page ' + selector);
        await page.keyboard.press('Enter');
        assert.ok(
          (await page.evaluate(() => document.activeElement.id)).endsWith(id),
          id,
        );
      }
      await page.evaluate(() => {
        document.querySelector('.docx-page').scrollTop = 0;
      });
      if (output) await page.screenshot({ path: join(output, theme + '.png') });
      await activate('.docx-bar button:nth-child(2)');
      await page.waitForSelector('.docx-task select');
      await page.select('.docx-task select', '0');
      await page.waitForFunction(
        () => document.activeElement?.tagName === 'H1',
      );
      await activate('.docx-bar button:first-child');
      await page.waitForSelector('.docx-task input');
      await accessible('searchbox', 'Find text');
      await page.type('.docx-task input', 'Birch');
      await page.keyboard.press('Enter');
      await page.waitForFunction(
        () =>
          document.querySelector('.docx-task [role=status]')?.textContent ===
          '1 of 2',
      );
      await activate('.docx-task button[type=submit]');
      await page.waitForFunction(
        () =>
          document.querySelector('.docx-task [role=status]')?.textContent ===
          '2 of 2',
      );
      await page.keyboard.press('Escape');
      await page.waitForSelector('.docx-task', { hidden: true });
      await page.evaluate(() =>
        Array.from(document.querySelectorAll('.docx-page a'))
          .find((a) => a.textContent === 'Visit reference')
          .focus(),
      );
      await page.keyboard.press('Enter');
      await page.waitForSelector('.docx-task button');
      assert.deepEqual(await page.evaluate(() => window.officeLinks), []);
      await activate('.docx-task button');
      await page.waitForFunction(() => window.officeLinks.length === 1);
      await activate('.docx-bar button:last-child');
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll('.metadata-value')).some((el) =>
          el.textContent.includes('Mammoth'),
        ),
      );
      assert.ok(
        await page.evaluate(() =>
          Array.from(document.querySelectorAll('.metadata-fact')).some((el) =>
            el.textContent.includes('instrText'),
          ),
        ),
      );
      assert.deepEqual(outside, []);
      if (!touch) {
        const facts = await page.evaluate(() =>
          Array.from(document.querySelectorAll('.metadata-fact')).map(
            (el) => el.textContent,
          ),
        );
        assert.ok(facts.some((text) => /Package parts.*10,?000/u.test(text)));
        assert.ok(
          facts.filter((text) => text.includes('Report item')).length <= 32,
        );
      }
      results.push({ width, height, theme, touch, ...proof });
    } finally {
      await page.close();
    }
  }
  return results;
}
