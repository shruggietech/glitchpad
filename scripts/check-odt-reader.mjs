import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { installNativeSeams } from './check-android-authoring-layout.mjs';
import { installDocx } from './check-docx-reader.mjs';

// The Rust test emits this exact package and parse result. Substitute only
// host IPC, including PNG delivery, in the production WebView bundle.
export async function checkOdtReader(browser, origin, axePath, dir) {
  const bytes = Array.from(await readFile(join(dir, 'reader.odt')));
  const documentData = JSON.parse(
    await readFile(join(dir, 'reader.json'), 'utf8'),
  );
  const cases = [];
  for (const touch of [false, true]) {
    const page = await browser.newPage();
    const outside = [];
    page.on('request', (request) => {
      if (
        /^https?:/u.test(request.url()) &&
        !request.url().startsWith(origin + '/')
      )
        outside.push(request.url());
    });
    try {
      await page.setViewport({
        width: touch ? 360 : 1024,
        height: 720,
        hasTouch: touch,
      });
      await page.evaluateOnNewDocument(
        installNativeSeams,
        touch ? 'dark' : 'light',
      );
      await page.evaluateOnNewDocument(
        installDocx,
        bytes,
        touch,
        false,
        documentData,
      );
      await page.goto(origin, { waitUntil: 'load' });
      const activate = async (selector) => {
        await page.waitForSelector(selector, { visible: true });
        if (touch) await page.tap(selector);
        else await page.click(selector);
      };
      await activate('.empty-state button');
      await page.waitForSelector('.docx-page h2');
      await page.addScriptTag({ path: axePath });
      const proof = await page.evaluate(async () => {
        const article = document.querySelector('.docx-page');
        const reader = document.querySelector('.docx-reader');
        const { violations } = await window.axe.run(reader);
        return {
          heading: article.querySelector('h2').textContent,
          strong: article.querySelector('strong').textContent,
          mixed: Boolean(article.querySelector('ul > li > ol > li > ul')),
          reset: Array.from(article.querySelectorAll('p')).some(
            (p) =>
              p.childNodes[1]?.nodeType === Node.TEXT_NODE &&
              p.childNodes[1]?.textContent === 'Plain' &&
              p.querySelectorAll('u em strong').length === 2,
          ),
          header: article.querySelector('th').colSpan,
          caption: article.querySelector('caption').textContent,
          note: article.textContent.includes('Note body'),
          image: article.querySelector('img')?.naturalWidth ?? 0,
          omitted: article.textContent.includes('Image omitted: Pixel'),
          fits: reader.scrollWidth <= reader.clientWidth + 1,
          violations: violations.map((v) => v.id),
        };
      });
      assert.deepEqual(proof, {
        heading: 'Chapter',
        strong: 'this',
        mixed: true,
        reset: true,
        header: 2,
        caption: 'Figures',
        note: true,
        image: touch ? 0 : 1,
        omitted: touch,
        fits: true,
        violations: [],
      });
      const client = await page.createCDPSession();
      const { nodes } = await client.send('Accessibility.getFullAXTree');
      for (const [role, name] of [
        ['heading', 'Chapter'],
        ['table', 'Figures'],
      ])
        assert.ok(
          nodes.some((n) => n.role?.value === role && n.name?.value === name),
          name,
        );
      for (const [selector, id] of [
        ['a[role=link]', 'odt-bookmark-Caf%C3%A9%20start'],
        ['sup a', 'odt-note-1'],
        ['section a', 'odt-ref-1'],
      ]) {
        await page.focus('.docx-page ' + selector);
        await page.keyboard.press('Enter');
        await page.waitForFunction(
          (target) => document.activeElement?.id === target,
          {},
          id,
        );
      }
      await activate('.docx-bar button:nth-child(2)');
      await page.waitForSelector('.docx-task select');
      await page.select('.docx-task select', '0');
      await page.waitForFunction(
        () => document.activeElement?.tagName === 'H2',
      );
      await activate('.docx-bar button:first-child');
      await page.waitForSelector('.docx-task input');
      await page.type('.docx-task input', 'Find');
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
          .find((a) => a.textContent === 'link')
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
          el.textContent.includes('OpenDocument subset 1'),
        ),
      );
      assert.deepEqual(outside, []);
      cases.push({ touch, ...proof });
    } finally {
      await page.close();
    }
  }
  return cases;
}
