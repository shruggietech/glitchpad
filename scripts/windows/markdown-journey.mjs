// Exercises only the installed binary, on a disposable GitHub-hosted Windows runner.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { arch, release, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { connect } from 'puppeteer';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const toggle = '[data-markdown-mode-toggle]:enabled';
const source = '.markdown-source-mode:not([hidden]) .cm-content';
const preview =
  '.markdown-rendered-mode:not([hidden]) article[data-performance-ready="true"]';
const dirty = '.active-document-identity [aria-label="Unsaved changes"]';
const tools = '.document-tools-menu button:enabled span';
const seed = '# Heading\n\nExample.';

export function pasteShape(width) {
  return ('A'.repeat(width - 1) + '\n').repeat(2 ** 21 / width);
}

export function verifyParagraph(actual, raw) {
  const sha256 = digest(actual);
  assert.equal(
    sha256,
    digest(raw.replace(/\n$/, '')),
    'Preview differs from pasted source',
  );
  return { characters: actual.length, sha256 };
}

// WebView2 may expose the protocol without publishing DevToolsActivePort
// under the requested profile. Use an OS-assigned loopback port per launch.
export async function loopbackPort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

export async function attach(port, child) {
  const base = 'http://127.0.0.1:' + port;
  const end = Date.now() + 20000;
  do {
    assert.equal(child.exitCode, null, 'Installed application exited early');
    const response = await fetch(base + '/json/version', {
      signal: AbortSignal.timeout(1000),
      redirect: 'error',
    }).catch(() => null);
    if (response?.ok) {
      const { webSocketDebuggerUrl } = await response.json();
      const endpoint = new URL(webSocketDebuggerUrl);
      assert.equal(endpoint.protocol, 'ws:');
      assert.equal(endpoint.port, String(port));
      assert.match(endpoint.pathname, /^\/devtools\/browser\/[\w-]+$/);
      return connect({
        browserWSEndpoint: 'ws://127.0.0.1:' + port + endpoint.pathname,
        defaultViewport: null,
        protocolTimeout: 30000,
      });
    }
    await delay(100);
  } while (Date.now() < end);
  throw Error('WebView2 did not expose its loopback browser endpoint');
}

async function ctrl(page, key) {
  await page.keyboard.down('Control');
  try {
    await page.keyboard.press(key);
  } finally {
    await page.keyboard.up('Control');
  }
}
async function choose(page, selector, text) {
  const label = await page.waitForFunction(
    (selector, text) =>
      Array.from(document.querySelectorAll(selector)).find(
        (el) => el.getClientRects().length && el.textContent.trim() === text,
      ),
    {},
    selector,
    text,
  );
  await label.asElement().click();
}
async function menu(page) {
  await page.click('.document-tools-trigger');
  await page.waitForSelector(tools, { visible: true });
}
async function find(page, term) {
  await menu(page);
  await choose(page, tools, 'Search');
  await page.waitForSelector('.markdown-search input:focus');
  await page.keyboard.type(term);
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="Rendered search results"]')
        ?.textContent === '1 of 1',
  );
  await choose(page, '.markdown-search button', 'Close search');
  await page.waitForSelector('.markdown-search', { hidden: true });
}
async function selection(page, from, to = from) {
  await page.waitForSelector(source + ':focus');
  await page.waitForSelector(
    `.cm-editor[data-editor-selection-from="${from}"][data-editor-selection-to="${to}"]`,
  );
}
async function save(page, path, expected) {
  await ctrl(page, 's');
  await page.waitForSelector(dirty, { hidden: true });
  assert.equal(
    digest(await readFile(path)),
    digest(expected),
    'Saved bytes differ from editor',
  );
}

async function paste(page, path, record, width) {
  record.step = 'pointer Edit, then Ctrl+End';
  await page.waitForSelector(preview);
  await page.click(toggle);
  await page.waitForSelector(source + ':focus');
  await ctrl(page, 'End');
  await selection(page, seed.length);
  const before = width === 64 ? seed + 'z' : seed;
  if (before !== seed) {
    await page.keyboard.type('z');
    await page.waitForSelector(dirty);
  }
  const payload = pasteShape(width);
  record.step = 'Windows clipboard and Ctrl+V';
  execFileSync(
    'pwsh.exe',
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-STA',
      '-Command',
      `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Windows.Forms
    $text = [Console]::In.ReadToEnd()
    [Windows.Forms.Clipboard]::SetText($text)
    if ([Windows.Forms.Clipboard]::GetText() -cne $text) { throw 'Clipboard readback failed' }
  `,
    ],
    { input: payload, windowsHide: true, timeout: 15000 },
  );
  await ctrl(page, 'v');
  const expected = before + payload;
  await selection(page, expected.length);
  await page.waitForSelector(dirty);
  record.paste = {
    bytes: payload.length,
    lineWidth: width,
    initiallyDirty: before !== seed,
  };
  record.step = 'Ctrl+E preview';
  await ctrl(page, 'e');
  await page.waitForSelector(preview + ':focus p');
  record.preview = verifyParagraph(
    await page.$eval(preview + ' p', (el) => el.textContent),
    expected.split('\n\n')[1],
  );
  record.step = 'Ctrl+E, cancel dirty close';
  await ctrl(page, 'e');
  await selection(page, expected.length);
  await ctrl(page, 'w');
  await choose(page, '.resolution-dialog button', 'Cancel');
  await page.waitForSelector('.resolution-dialog', { hidden: true });
  await page.waitForSelector(dirty);
  assert.equal(digest(await readFile(path)), digest(seed));
  record.close = 'prompt_cancelled_original_unchanged';
  record.step = 'save and read back';
  await save(page, path, expected);
  record.saved = digest(expected);
  record.step = 'clean close after save';
  await ctrl(page, 'w');
  await page.waitForSelector('.empty-surface');
  record.cleanClose = 'closed';
}
const prose = '# Heading\n\nFind the needle here.\n\nLast line';
async function caret(page, path, record) {
  record.step = 'Tools search, pointer Edit and initial match';
  await page.waitForSelector(preview);
  await find(page, 'needle');
  await page.click(toggle);
  await selection(page, prose.indexOf('Find'), prose.indexOf('here.') + 5);
  record.step = 'move caret, Read, Edit and type';
  await ctrl(page, 'End');
  await selection(page, prose.length);
  await ctrl(page, 'e');
  await page.waitForSelector(preview + ':focus');
  await ctrl(page, 'e');
  await selection(page, prose.length);
  await page.keyboard.type('z');
  await page.waitForSelector(dirty);
  const expected = prose + 'z';
  await save(page, path, expected);
  record.saved = digest(expected);
  await ctrl(page, 'e');
  await page.waitForSelector(preview + ':focus p:last-child');
  record.preview = verifyParagraph(
    await page.$eval(preview + ' p:last-child', (el) => el.textContent),
    expected.split('\n\n').at(-1),
  );
}

const graph = 'flowchart TB\n  A[UniqueLabel] --> B';
const diagrams =
  '# Heading\n\n' +
  'Before.\n\n'.repeat(80) +
  '~~~mermaid\n' +
  graph +
  '\n~~~\n\n~~~mermaid\nflowchart TB\n  C --> D\n~~~\n';
async function figures(page, path, record) {
  record.step = 'search offscreen figure';
  const first = preview + ' .embedded-mermaid[data-mermaid-block="1"]';
  const second = preview + ' .embedded-mermaid[data-mermaid-block="2"]';
  await page.waitForSelector(first + ' figcaption button');
  await find(page, 'UniqueLabel');
  await page.waitForSelector(first + '.markdown-search-match');
  await page.waitForFunction(
    (selector) => {
      const figure = document.querySelector(selector);
      const bounds = figure.getBoundingClientRect(),
        article = figure.closest('article').getBoundingClientRect();
      return bounds.top < article.bottom && bounds.bottom > article.top;
    },
    {},
    first,
  );
  record.step = 'local source and keyboard return';
  await page.click(first + ' figcaption button');
  const pre = first + ' pre.embedded-mermaid-source';
  await page.waitForSelector(pre + ' mark', { visible: true });
  assert.equal(await page.$eval(pre, (el) => el.textContent), graph);
  assert.equal(
    await page.$eval(pre + ' mark', (el) => el.textContent),
    'UniqueLabel',
  );
  await page.waitForSelector(
    second + ' figcaption [aria-label="View source for diagram 2"]',
  );
  await page.waitForSelector(first + ' figcaption button:focus');
  await page.keyboard.press('Enter');
  await page.waitForSelector(pre, { hidden: true });
  await page.waitForSelector(
    first +
      '.markdown-search-match figcaption [aria-label="View source for diagram 1"]',
  );
  await ctrl(page, 'e');
  await page.waitForSelector(source + ':focus');
  await ctrl(page, 'e');
  await page.waitForSelector(first + '.markdown-search-match');
  assert.equal(digest(await readFile(path)), digest(diagrams));
}

async function retry(page, path, record, transient) {
  record.step = 'failure to source, Tools Read';
  const failure = transient ? '.document-render-failure' : '.markdown-failure';
  await choose(page, failure + ' button', 'View source');
  await page.waitForSelector(source, { visible: true });
  await menu(page);
  await choose(page, tools, 'Read');
  if (transient) {
    await page.waitForSelector(preview + ' h1', { visible: true });
    assert.equal(
      await page.$eval(preview + ' h1', (el) => el.textContent),
      'Heading',
    );
    record.preview = 'recovered';
  } else {
    await page.waitForSelector(failure + ' [role=alert]', { visible: true });
    await page.waitForSelector('.markdown-rendered-mode article:focus');
    assert.ok(
      !(await page.evaluate(() =>
        document.body.innerText.includes('Completed Read.'),
      )),
    );
    record.preview = 'limit_reported';
  }
}

async function commands(page, path, record, mib) {
  record.step = 'availability in ' + mib + ' MiB document';
  await page.waitForSelector(
    mib === 33 ? '.large-text-content' : mib === 17 ? '.cm-content' : preview,
    { visible: true },
  );
  if (mib === 33)
    await page.waitForFunction(() =>
      document
        .querySelector('.large-text-content')
        ?.textContent.startsWith('A'.repeat(63) + '\n'),
    );
  if (mib > 16) assert.equal(await page.$(toggle), null);
  await menu(page);
  const labels = await page.$$eval(tools, (els) =>
    els.map((el) => el.textContent),
  );
  if (mib === 33) assert.ok(labels.includes('Large text tools'));
  const forbidden = ['Indent', 'Outdent'];
  if (mib !== 17) forbidden.push('Wrap lines', 'Unwrap lines', 'Toggle wrap');
  else assert.ok(labels.some((label) => /^(Unwrap|Wrap) lines$/.test(label)));
  if (mib > 16) forbidden.push('Read', 'Edit', 'View source');
  else assert.ok(labels.includes('Edit'));
  assert.deepEqual(
    labels.filter((item) => forbidden.includes(item)),
    [],
  );
  record.enabled = labels;
}
if (import.meta.main) {
  assert.equal(process.platform, 'win32');
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const [application, installer, manifest, output, os, webview2] =
    process.argv.slice(2);
  const build = JSON.parse(await readFile(manifest, 'utf8'));
  const receipt = {
    source_commit: build.source_commit,
    os,
    release: release(),
    architecture: arch(),
    webview2,
    executable_sha256: digest(await readFile(application)),
    installer_sha256: digest(await readFile(installer)),
    checks: [],
  };
  const flush = () =>
    writeFile(output, JSON.stringify(receipt, null, 2) + '\n');
  assert.equal(receipt.source_commit, process.env.GITHUB_SHA);
  assert.equal(
    receipt.installer_sha256,
    build.artifacts.find((entry) => entry.name === basename(installer)).sha256,
  );
  const run = async (
    name,
    content,
    action,
    { readOnly = false, probe = false, reopen = false } = {},
  ) => {
    const record = { name, step: 'launch', passed: false };
    receipt.checks.push(record);
    await flush();
    const root = await mkdtemp(join(tmpdir(), 'markdown-'));
    const path = join(root, 'fixture.md');
    await writeFile(path, content);
    if (readOnly) await chmod(path, 0o444);
    if (probe) {
      await writeFile(join(root, 'enabled.marker'), 'enabled\n');
      await writeFile(
        join(root, 'markdown-failure-request.marker'),
        'requested\n',
      );
    }
    async function launch(profile, check) {
      const port = await loopbackPort();
      record.step = 'start installed WebView2';
      const child = spawn(application, [path], {
        stdio: 'ignore',
        windowsHide: true,
        env: {
          ...process.env,
          LOCALAPPDATA: root,
          APPDATA: root,
          WEBVIEW2_USER_DATA_FOLDER: profile,
          WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
            '--remote-debugging-port=' +
            port +
            ' --remote-debugging-address=127.0.0.1',
          ...(probe ? { GLITCHPAD_LIFECYCLE_PROBE_DIR: root } : {}),
        },
      });
      await once(child, 'spawn');
      let browser;
      try {
        browser = await attach(port, child);
        record.step = 'find installed application target';
        const target = await browser.waitForTarget(
          (t) =>
            ['page', 'webview'].includes(t.type()) &&
            /^https?:\/\/tauri\.localhost\//.test(t.url()),
        );
        record.step = 'verify installed application identity';
        const page = await target.asPage();
        page.setDefaultTimeout(20000);
        receipt.browser = await browser.version();
        const commit = receipt.source_commit;
        await page.waitForSelector(
          `.app-shell[data-frontend-source-commit="${commit}"][data-native-source-commit="${commit}"]`,
        );
        await check(page, path, record);
      } finally {
        await browser?.disconnect();
        if (child.exitCode === null && child.signalCode === null) {
          const exit = once(child, 'exit');
          child.kill();
          await exit;
        }
      }
    }
    try {
      await launch(join(root, 'webview'), action);
      if (probe) await readFile(join(root, 'markdown-failure-consumed.marker'));
      if (reopen) {
        record.step = 'reopen saved file';
        await launch(join(root, 'reopen'), async (page) => {
          await page.waitForSelector(preview + ' p');
          const saved = await readFile(path, 'utf8');
          assert.equal(digest(saved), record.saved);
          record.reopened = verifyParagraph(
            await page.$eval(preview + ' p:last-child', (el) => el.textContent),
            saved.split('\n\n').at(-1),
          );
          assert.deepEqual(record.reopened, record.preview);
        });
      }
      record.passed = true;
    } catch (error) {
      record.error = error.message;
      console.error(name, record.step, error);
      process.exitCode = 1;
    } finally {
      await flush();
      if (readOnly) await chmod(path, 0o644);
      await rm(root, { recursive: true, force: true, maxRetries: 5 });
    }
  };
  for (const width of [8, 64]) {
    await run(
      '#325 #324 paste ' + width,
      seed,
      (...args) => paste(...args, width),
      { reopen: true },
    );
  }
  await run('#327 source selection', prose, caret, { reopen: true });
  await run('#323 #329 diagram search and source', diagrams, figures);
  await run('#326 transient failure', seed, (...args) => retry(...args, true), {
    probe: true,
  });
  await run('#326 persistent limit', '> '.repeat(300) + 'bounded', (...args) =>
    retry(...args, false),
  );
  for (const mib of [0, 17, 33]) {
    const lineBytes = mib === 33 ? 64 : 1024;
    const line = 'A'.repeat(lineBytes - 1) + '\n';
    await run(
      '#328 commands ' + mib,
      mib ? line.repeat((mib * 1024 * 1024) / lineBytes) : seed,
      (...args) => commands(...args, mib),
      { readOnly: mib > 0 },
    );
  }
}
