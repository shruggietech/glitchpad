import assert from 'node:assert/strict';
import {
  serializePdfObjects,
  createPdfFixture,
} from './generate-pdf-fixtures.mjs';
import { readPageOrder } from './lib/check-pdf-pages.mjs';
import { installDocx } from './check-docx-reader.mjs';
import { checkPdfConformanceCorpus } from './check-pdf-conformance-corpus.mjs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { installNativeSeams } from './check-android-authoring-layout.mjs';

import { signable } from './lib/pdf-signing-fixture.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(root, 'apps/glitchpad/dist');
const legacy = process.argv.includes('--legacy');
const output = resolve(
  root,
  'artifacts/pdf-runtime',
  legacy ? 'chrome69' : 'current',
);
await mkdir(output, { recursive: true });
const fixture = await readFile(
  resolve(root, 'fixtures/pdf/s049-compatibility.pdf'),
);
const errors = [];
const consoleMessages = [];
const requests = [];
const workerDenialRequests = [];
let page;
let version;
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname.includes('__pdf_denial_probe__'))
      workerDenialRequests.push(url.pathname);
    const path = resolve(
      dist,
      '.' +
        (url.pathname === '/'
          ? '/index.html'
          : decodeURIComponent(url.pathname)),
    );
    if (!path.startsWith(dist + sep)) {
      response.writeHead(403);
      response.end();
      return;
    }
    const headers = {
      'Content-Type':
        {
          '.html': 'text/html',
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
          '.woff2': 'font/woff2',
        }[extname(path)] || 'application/octet-stream',
    };
    if (/^\/assets\/pdf-worker-[A-Za-z0-9_-]+\.js$/.test(url.pathname))
      headers['Content-Security-Policy'] =
        "default-src 'none'; connect-src 'none'; script-src 'none'; worker-src 'none'; child-src 'none'; object-src 'none'; base-uri 'none'";
    const bytes = await readFile(path);
    response.writeHead(200, headers);
    response.end(bytes);
  } catch {
    if (!response.headersSent) response.writeHead(404);
    response.end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const implementation = legacy
  ? await import('/tmp/glitchpad-browser-compat/client/node_modules/puppeteer-core/index.js')
  : await import('puppeteer');
const browser = await implementation.default.launch({
  headless: legacy ? true : 'shell',
  ...(legacy
    ? {
        executablePath:
          '/tmp/glitchpad-browser-compat/chromium/linux-576753/chrome-linux/chrome',
      }
    : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  version = await browser.version();
  if (legacy) assert.match(version, /69\.0\.3497\.0/);
  page = await browser.newPage();
  await page.setViewport({ width: 480, height: 800, hasTouch: true });
  await page.setUserAgent(
    'Mozilla/5.0 (Linux; Android 7.0) AppleWebKit/537.36 Chrome/69.0.3497.0 Mobile Safari/537.36',
  );
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => consoleMessages.push(message.text()));
  page.on('request', (request) => requests.push(request.url()));
  const require = createRequire(
    new URL('../apps/glitchpad/package.json', import.meta.url),
  );
  const ts = require('typescript');
  const nativeSeam = ts.transpileModule(
    '(' + installNativeSeams.toString() + ')()',
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2018,
        module: ts.ModuleKind.ESNext,
      },
    },
  ).outputText;
  const officeFixtures = [['docx', 'word-2013.docx', null]];
  const odtIndex = process.argv.indexOf('--odt-fixtures');
  if (odtIndex !== -1) {
    const dir = process.argv[odtIndex + 1];
    assert.deepEqual(
      await readFile(resolve(dir, 'reader.odt')),
      await readFile(resolve(root, 'fixtures/odt/native/reader.odt')),
      'ODT parser output must come from the installed fixture',
    );
    officeFixtures.push([
      'odt',
      'reader.odt',
      JSON.parse(await readFile(resolve(dir, 'reader.json'), 'utf8')),
    ]);
  }
  for (const [format, name, parsed] of officeFixtures) {
    const office = await browser.newPage();
    try {
      await office.setViewport({ width: 360, height: 680, hasTouch: true });
      await office.evaluateOnNewDocument(nativeSeam);
      await office.evaluateOnNewDocument(
        installDocx,
        Array.from(
          await readFile(resolve(root, 'fixtures', format, 'native', name)),
        ),
        false,
        false,
        parsed,
      );
      await office.evaluateOnNewDocument(
        await readFile(resolve(root, 'scripts/pdf-reading-journey.js'), 'utf8'),
      );
      await office.goto('http://127.0.0.1:' + server.address().port, {
        waitUntil: 'load',
      });
      await office.waitForSelector('.empty-state button');
      await office.click('.empty-state button');
      const proof = await office.evaluate(function (kind) {
        return window.runGlitchpadOfficeReadingJourney(kind);
      }, format);
      assert.equal(proof.search_matches, 2);
      if (format === 'odt') {
        assert.equal(proof.note_return, true);
        assert.equal(proof.metadata, true);
      }
      await writeFile(
        resolve(output, format + '.json'),
        JSON.stringify({ version, proof }, null, 2) + '\n',
      );
      await office.screenshot({ path: resolve(output, format + '.png') });
    } finally {
      await office.close();
    }
  }
  await page.evaluateOnNewDocument(nativeSeam);
  await page.evaluateOnNewDocument(function (encoded) {
    var binary = atob(encoded),
      bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    var original = window.__TAURI_INTERNALS__.invoke;
    var identity = {
      authority: 'synthetic',
      scope: 's049-browser',
      token: 'pdf-fixture',
      strength: 'strong',
    };
    var revision = {
      identity: identity,
      byte_length: bytes.length,
      modified_unix_nanos: '1',
      change_token: null,
    };
    var summary = {
      source_id: 'pdf-fixture',
      descriptor: {
        identity: identity,
        restoration_reference: null,
        display_name: 's049-compatibility.pdf',
        claimed_media_type: 'application/pdf',
        byte_length: bytes.length,
        modified_unix_ms: 1,
        kind: 'document_uri',
        capabilities: {
          read: true,
          seek: true,
          stream: true,
          metadata: true,
          observe_revision: true,
          revalidate: true,
          watch: false,
          write: false,
          replace_atomically: false,
          persistent_permission: false,
          rename: false,
          observe_deletion: false,
          reopen: true,
          reveal_location: false,
        },
      },
      external_revision: revision,
      delivery_kind: 'open_result',
      grant: {
        read: true,
        write: false,
        persisted_read: false,
        persisted_write: false,
        restorable: false,
      },
    };
    var fixtureSequence = 0;
    window.__setPdfFixture = function (base64, name, declaredLength) {
      bytes = Uint8Array.from(atob(base64), function (character) {
        return character.charCodeAt(0);
      });
      fixtureSequence++;
      identity = {
        authority: 'synthetic',
        scope: 's049-browser',
        token: 'pdf-fixture-' + fixtureSequence,
        strength: 'strong',
      };
      revision = {
        identity: identity,
        byte_length:
          declaredLength === undefined ? bytes.length : declaredLength,
        modified_unix_nanos: '1',
        change_token: null,
      };
      summary = JSON.parse(JSON.stringify(summary));
      summary.source_id = identity.token;
      summary.descriptor.identity = identity;
      summary.descriptor.display_name = name;
      summary.descriptor.byte_length = revision.byte_length;
      summary.external_revision = revision;
    };
    window.__pdfReads = [];
    window.__pdfForbiddenCalls = [];
    window.__pdfWorkerEvents = [];
    var NativeWorker = window.Worker;
    function ObservedWorker(url, options) {
      var worker;
      try {
        worker = new NativeWorker(url, options);
      } catch (error) {
        window.__pdfWorkerEvents.push({
          stage: 'constructor',
          message: String(error),
        });
        throw error;
      }
      var nativePost = worker.postMessage;
      worker.postMessage = function (message, transfer) {
        try {
          return nativePost.apply(this, arguments);
        } catch (error) {
          window.__pdfWorkerEvents.push({
            stage: 'postMessage',
            action: message && message.action,
            message: String(error),
            transfer_kind: transfer === null ? 'null' : typeof transfer,
          });
          throw error;
        }
      };
      worker.addEventListener('error', function (event) {
        window.__pdfWorkerEvents.push({
          stage: 'error',
          message: event.message,
          filename: event.filename,
          line: event.lineno,
          column: event.colno,
        });
      });
      worker.addEventListener('messageerror', function () {
        window.__pdfWorkerEvents.push({ stage: 'messageerror' });
      });
      worker.addEventListener('message', function (event) {
        if (event.data && event.data.type === 'glitchpad-pdf-worker-ready')
          window.__pdfWorkerEvents.push({
            stage: 'ready',
            version: event.data.version,
            native_bridge: event.data.native_bridge,
            code_evaluation_allowed: event.data.code_evaluation_allowed,
          });
      });
      return worker;
    }
    ObservedWorker.prototype = NativeWorker.prototype;
    Object.setPrototypeOf(ObservedWorker, NativeWorker);
    window.Worker = ObservedWorker;
    window.__TAURI_INTERNALS__.invoke = async function (command, args) {
      args = args || {};
      if (command === 'pdf_signatures') {
        if (!window.__signatureLibrary)
          window.__signatureLibrary = { version: 1, revision: 0, entries: [] };
        if (args.update) {
          if (args.update.revision !== window.__signatureLibrary.revision)
            throw Error('stale');
          window.__signatureLibrary = {
            version: 1,
            revision: args.update.revision + 1,
            entries: args.update.entries,
          };
        }
        return window.__signatureLibrary;
      }
      if (command === 'choose_pdf_imports' && args.image) {
        var item = JSON.parse(JSON.stringify(summary));
        item.source_id = 'raster-import';
        return [item];
      }
      if (args.sourceId === 'raster-import') {
        if (command === 'identify_image_source') return 'png';
        if (command === 'close_android_source') return;
        if (command === 'render_image_source') {
          var tile = document.createElement('canvas');
          tile.width = 2;
          tile.height = 1;
          tile.getContext('2d').fillRect(0, 0, 1, 1);
          return {
            source_id: args.sourceId,
            request_id: args.requestId,
            external_revision: args.expectedRevision,
            metadata: {
              observations: [],
              statuses: [],
              unknown_fields: 0,
              profile_present: false,
            },
            failure: null,
            preview: {
              kind: 'full',
              png_bytes: Array.from(
                atob(tile.toDataURL().split(',')[1]),
                function (ch) {
                  return ch.charCodeAt(0);
                },
              ),
              descriptor: {
                contract_version: 1,
                family: 'raster',
                codec: 'png',
                width: 2,
                height: 1,
                display_width: 2,
                display_height: 1,
                pixels: 2,
                decoded_bytes: 8,
                orientation: 1,
                color_policy: 'srgb',
                profile_status: 'absent',
                alpha: true,
                bits_per_pixel: 32,
                limitations: [],
                capabilities: {
                  view: true,
                  inspect_metadata: true,
                  zoom: true,
                  edit: false,
                  save: false,
                  animate: false,
                  select_frame: false,
                  select_entry: false,
                  export_entry: false,
                },
              },
            },
          };
        }
      }
      if (command === 'choose_pdf_imports' && window.__pdfImports) {
        return Object.keys(window.__pdfImports).map(function (id) {
          var imported = JSON.parse(JSON.stringify(summary));
          imported.source_id = id;
          imported.descriptor.byte_length =
            imported.external_revision.byte_length =
              window.__pdfImports[id].length;
          return imported;
        });
      }
      var input = window.__pdfImports && window.__pdfImports[args.sourceId];
      if (input && command === 'revalidate_android_source')
        return {
          source_id: args.sourceId,
          status: 'match',
          current: Object.assign({}, revision, { byte_length: input.length }),
        };
      if (input && command === 'read_android_range')
        return [1].concat(
          Array.from(input.slice(args.offset, args.offset + args.length)),
        );
      if (command === 'save_pdf' && window.__pdfOutputs) {
        var request = args.request;
        var destination = JSON.parse(JSON.stringify(summary));
        var length = atob(request.bytes_base64).length;
        destination.source_id = 'result-' + window.__pdfOutputs.length;
        destination.descriptor.byte_length =
          destination.external_revision.byte_length = length;
        window.__pdfOutputs.push({
          export: request.export,
          encoded: request.bytes_base64,
        });
        return {
          request_id: request.request_id,
          session_revision: request.session_revision,
          byte_count: length,
          source: destination,
        };
      }
      if (command === 'open_android_document') return summary;
      if (command === 'identify_image_source') return null;
      if (command === 'identify_pdf_source') return true;
      if (command === 'revalidate_android_source')
        return {
          source_id: summary.source_id,
          expected: revision,
          current: revision,
          status: 'match',
        };
      if (command === 'read_android_range') {
        if (
          args.sourceId !== summary.source_id ||
          args.length > 262144 ||
          args.offset < 0 ||
          args.offset + args.length > bytes.length
        )
          throw new Error('Invalid bounded source read');
        window.__pdfReads.push({ offset: args.offset, length: args.length });
        var chunk = Array.from(
          bytes.slice(args.offset, args.offset + args.length),
        );
        return args.binary
          ? [args.offset + args.length >= bytes.length ? 1 : 0].concat(chunk)
          : {
              source_id: summary.source_id,
              offset: args.offset,
              bytes: chunk,
              end_of_source: args.offset + args.length >= bytes.length,
            };
      }
      if (command === 'save_android_source_as' && window.__expectAttachment) {
        window.__expectAttachment = false;
        window.__attachmentRequest = args.request;
        return {
          operation_id: args.request.operation_id,
          previous_source_id: summary.source_id,
          new_source: { source_id: 'fixture-export' },
          byte_count: args.request.bytes.length,
        };
      }
      if (
        command === 'close_android_source' &&
        args.sourceId === 'fixture-export'
      ) {
        window.__exportReleased = true;
        return;
      }
      if (/save|write|open_external/.test(command))
        window.__pdfForbiddenCalls.push(command);
      return original(command, args);
    };
  }, fixture.toString('base64'));
  await page.goto('http://127.0.0.1:' + server.address().port, {
    waitUntil: 'networkidle0',
  });
  const baselineFonts = await page.evaluate(function () {
    return Array.from(document.fonts).map(function (face) {
      return face.family;
    });
  });
  await page.waitForSelector('.add-document-trigger');
  await page.evaluate(function () {
    var trigger = document.querySelector('.add-document-trigger');
    if (!trigger || trigger.disabled)
      throw new Error('Add document action unavailable');
    trigger.click();
  });
  await page.evaluate(function () {
    var button = Array.from(
      document.querySelectorAll('.add-document-menu button'),
    ).find(function (node) {
      return /Open/.test(node.textContent);
    });
    if (!button) throw new Error('Open picker action missing');
    button.click();
  });
  try {
    await page.waitForFunction(
      "document.querySelector('[data-pdf-ready=true][data-pdf-worker=true]')",
      { timeout: 60000 },
    );
  } catch (error) {
    await writeFile(
      resolve(output, 'failure.json'),
      JSON.stringify(
        {
          version,
          errors,
          consoleMessages,
          body: await page.$eval('body', (node) => node.innerText),
        },
        null,
        2,
      ) + '\n',
    );
    await page.screenshot({ path: resolve(output, 'failure.png') });
    throw error;
  }
  await page.waitForFunction(
    "document.querySelector('.pdf-page[data-current=true] .pdf-text-layer') && document.querySelector('.pdf-page[data-current=true] .pdf-text-layer').textContent.includes('page 1')",
    { timeout: 30000 },
  );
  const facts = await page.evaluate(function () {
    var canvas = document.querySelector('.pdf-page[data-current=true] canvas');
    var pixels = canvas
      .getContext('2d')
      .getImageData(0, 0, canvas.width, canvas.height).data;
    var ink = 0;
    var colored = 0;
    for (var i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 200 && pixels[i + 1] < 200 && pixels[i + 2] < 200) ink++;
      if (
        Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) -
          Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >
        40
      )
        colored++;
    }
    var text = document.querySelector(
      '.pdf-page[data-current=true] .pdf-text-layer',
    );
    var content = text.textContent;
    var selection = window.getSelection();
    selection.selectAllChildren(text);
    var selected = selection.toString();
    selection.removeAllRanges();
    return {
      width: canvas.width,
      height: canvas.height,
      ink: ink,
      colored_pixels: colored,
      text: content,
      selected: selected,
      reads: window.__pdfReads,
      forbidden: window.__pdfForbiddenCalls,
      executed: window.__s049PdfExecuted === true,
      engine: document
        .querySelector('.pdf-layout')
        .getAttribute('data-pdf-engine'),
      frames: document.querySelectorAll('[data-bb-app-frame]').length,
    };
  });
  assert.ok(facts.ink > 500, 'Actual canvas needs representative text ink');
  assert.match(facts.text, /Glitchpad PDF compatibility page 1/);
  assert.match(facts.selected, /Glitchpad PDF compatibility/);
  assert.match(facts.text, /Embedded Courier Prime text/);
  assert.ok(
    facts.colored_pixels > 100,
    'Embedded JPEG must contribute actual colored pixels',
  );
  assert.equal(facts.engine, '6.5.438');
  assert.equal(facts.frames, 1);
  assert.equal(facts.executed, false);
  assert.deepEqual(facts.forbidden, []);
  assert.ok(
    facts.reads.reduce((sum, r) => sum + r.length, 0) < fixture.length,
    'First content must not require whole-source reads',
  );
  assert.ok(!requests.some((url) => url.includes('example.invalid')));
  await page.click('button[aria-label="Next page"]');
  await page.waitForFunction(
    "document.querySelector('[data-pdf-ready=true]') && document.querySelector('.pdf-page[data-current=true] .pdf-text-layer').textContent.includes('page 2')",
    { timeout: 30000 },
  );
  await page.click('button[aria-label="Previous page"]');
  await page.waitForFunction(
    "document.querySelector('.pdf-page[data-current=true] .pdf-text-layer').textContent.includes('page 1')",
    { timeout: 30000 },
  );
  await page.addScriptTag({
    content: await readFile(
      resolve(root, 'scripts/pdf-reading-journey.js'),
      'utf8',
    ),
  });
  const readingJourney = await page.evaluate(function () {
    return window.runGlitchpadPdfReadingJourney();
  });
  const inputFlows = [];
  if (!legacy)
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  for (const mode of ['keyboard', 'touch']) {
    const activate = async (name) => {
      await page.waitForFunction(
        function (label) {
          return Array.from(document.querySelectorAll('button')).some(
            function (node) {
              return (
                !node.disabled &&
                (node.getAttribute('aria-label') || node.textContent.trim()) ===
                  label &&
                node.getBoundingClientRect().height > 0 &&
                !node.closest('[aria-hidden=true],[inert]')
              );
            },
          );
        },
        { timeout: 30000 },
        name,
      );
      const box = await page.evaluate(function (label) {
        var node = Array.from(document.querySelectorAll('button'))
          .reverse()
          .find(function (item) {
            return (
              !item.disabled &&
              (item.getAttribute('aria-label') || item.textContent.trim()) ===
                label &&
              item.getBoundingClientRect().height > 0 &&
              !item.closest('[aria-hidden=true],[inert]')
            );
          });
        node.scrollIntoView({ block: 'nearest' });
        node.focus();
        var rect = node.getBoundingClientRect();
        return {
          x: (rect.left + rect.right) / 2,
          y: (rect.top + rect.bottom) / 2,
          width: rect.width,
          height: rect.height,
        };
      }, name);
      if (mode === 'keyboard') await page.keyboard.press('Enter');
      else {
        assert.ok(box.width >= 48 && box.height >= 48, name + ' touch target');
        await page.touchscreen.tap(box.x, box.y);
      }
    };
    const fill = async (selector, value) => {
      await page.waitForSelector(selector);
      await page.focus(selector);
      await page.keyboard.down('Control');
      await page.keyboard.press('A');
      await page.keyboard.up('Control');
      await page.type(selector, value);
    };
    const rendered = async (number) =>
      page.waitForFunction(
        function (target) {
          var node = document.querySelector('.pdf-page[data-current=true]');
          return (
            node &&
            Number(node.getAttribute('data-pdf-page')) === target &&
            node
              .querySelector('.pdf-text-layer')
              .textContent.includes('page ' + String(target + 1))
          );
        },
        { timeout: 30000 },
        number,
      );
    const semanticChecks = [];
    const semantics = async (task) => {
      if (legacy) return;
      const result = await page.evaluate(async function () {
        var result = await window.axe.run(
          { include: [['.pdf-layout'], ['.task-surface']] },
          {
            runOnly: {
              type: 'tag',
              values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
            },
          },
        );
        return result.violations.map(function (item) {
          return {
            id: item.id,
            nodes: item.nodes.map(function (node) {
              return node.target;
            }),
          };
        });
      });
      assert.deepEqual(result, [], task + ' accessibility');
      semanticChecks.push(task);
    };
    await activate('More PDF tools');
    await activate('Document details');
    await semantics('outline');
    await activate('Second chapter');
    await rendered(1);
    await activate('Search');
    await fill('#pdf-search', 'cats');
    await activate('Search PDF');
    await page.waitForFunction(
      "document.body.innerText.includes('4 matches')",
      { timeout: 30000 },
    );
    await semantics('search');
    await activate('Next match');
    await activate('Close Search PDF');
    await rendered(0);
    await activate('Thumbnails');
    await page.waitForFunction(
      "document.querySelector('.pdf-thumbnail canvas').width>0",
      { timeout: 30000 },
    );
    await semantics('thumbnails');
    await activate('Go to page 2');
    await rendered(1);
    await activate('Close PDF tools');
    await activate('Go to page');
    await fill('#pdf-page-number', '4');
    await semantics('go_to_page');
    await activate('Go to page');
    await rendered(3);
    await page.waitForFunction(
      "document.activeElement.getAttribute('aria-label') === 'Go to page'",
      { timeout: 5000 },
    );
    const focusRestored = await page.evaluate(function () {
      return document.activeElement.getAttribute('aria-label') === 'Go to page';
    });
    assert.ok(focusRestored, mode + ' page dialog restores focus');
    await activate('More PDF tools');
    await activate('Page links');
    await semantics('internal_link');
    await activate('Link 1');
    await rendered(1);
    await activate('Close PDF tools');
    await page.focus('.pdf-pane');
    await page.keyboard.press('Home');
    await rendered(0);
    await activate('More PDF tools');
    await activate('Present fullscreen');
    await page.waitForSelector('.pdf-presentation');
    await rendered(0);
    await semantics('presentation');
    await activate('Next');
    await rendered(1);
    await fill('.pdf-presentation input', '4');
    await activate('Go');
    await rendered(3);
    if (mode === 'keyboard') await page.keyboard.press('Escape');
    else await activate('Exit');
    await page.waitForFunction(
      "!document.querySelector('.pdf-presentation') && document.activeElement.getAttribute('aria-label')==='More PDF tools'",
      { timeout: 5000 },
    );
    await rendered(0);
    inputFlows.push({
      presentation: true,
      mode,
      search: true,
      outline: true,
      thumbnail: true,
      go_to_page: true,
      internal_link: true,
      focus_restored: focusRestored,
      semantic_checks: semanticChecks,
      manual_screen_reader: 'new_tools_unverified',
    });
  }
  const actualWorker = page
    .workers()
    .find((worker) => worker.url().includes('pdf-worker-'));
  assert.ok(actualWorker, 'Actual parser worker must be inspectable');
  const workerAuthority = await actualWorker.evaluate(async function () {
    var nativeBridge = '__TAURI_INTERNALS__' in self || '__TAURI__' in self;
    var scriptDenied = false;
    var evalDenied = false;
    var fetchDenied = false;
    var childDenied = false;
    try {
      importScripts(self.location.origin + '/__pdf_denial_probe__-script.js');
    } catch {
      scriptDenied = true;
    }
    try {
      await fetch(self.location.origin + '/__pdf_denial_probe__-fetch');
    } catch {
      fetchDenied = true;
    }
    try {
      var child = new Worker(
        self.location.origin + '/__pdf_denial_probe__-worker.js',
      );
      await new Promise(function (resolve) {
        child.onerror = function () {
          childDenied = true;
          resolve();
        };
        setTimeout(resolve, 1000);
      });
      child.terminate();
    } catch {
      childDenied = true;
    }
    return {
      nativeBridge: nativeBridge,
      scriptDenied: scriptDenied,
      evalDenied: evalDenied,
      fetchDenied: fetchDenied,
      childDenied: childDenied,
    };
  });
  const normalRealmReady = await page.evaluate(function () {
    return window.__pdfWorkerEvents.find(function (event) {
      return event.stage === 'ready';
    });
  });
  workerAuthority.evalDenied =
    normalRealmReady.code_evaluation_allowed === false;
  assert.deepEqual(workerAuthority, {
    nativeBridge: false,
    scriptDenied: true,
    evalDenied: true,
    fetchDenied: true,
    childDenied: true,
  });
  assert.deepEqual(workerDenialRequests, []);
  await page.screenshot({ path: resolve(output, 'page.png') });
  const pdfFonts = await page.evaluate(function () {
    return Array.from(document.fonts).map(function (face) {
      return face.family;
    });
  });
  const addedFonts = pdfFonts.filter(
    (family) => !baselineFonts.includes(family),
  );
  assert.ok(
    addedFonts.length > 0,
    'Representative font cleanup must exercise actual installed PDF font faces',
  );
  await page.evaluate(function () {
    var trigger = document.querySelector('.add-document-trigger');
    if (!trigger || trigger.disabled)
      throw new Error('Add document action unavailable');
    trigger.click();
  });
  await page.evaluate(function () {
    var button = Array.from(
      document.querySelectorAll('.add-document-menu button'),
    ).find(function (node) {
      return node.textContent.trim() === 'New text file';
    });
    if (!button) throw new Error('New text action missing');
    button.click();
  });
  await page.waitForFunction(
    "!document.querySelector('.pdf-layout')&&document.querySelector('.cm-editor')",
    { timeout: 30000 },
  );
  const remainingFonts = await page.evaluate(function () {
    return Array.from(document.fonts).map(function (face) {
      return face.family;
    });
  });
  assert.deepEqual(
    addedFonts.filter((family) => remainingFonts.includes(family)),
    [],
    'Closing PDF must remove only its actual registered font faces',
  );
  const corpus = [];
  const openCase = async (name, declaredLength, suppliedBytes) => {
    await page.evaluate(
      function (base64, name, length) {
        window.__setPdfFixture(base64, name, length);
      },
      (
        suppliedBytes ?? (await readFile(resolve(root, 'fixtures/pdf/' + name)))
      ).toString('base64'),
      name,
      declaredLength,
    );
    await page.evaluate(function () {
      var trigger = document.querySelector('.add-document-trigger');
      if (!trigger || trigger.disabled)
        throw new Error('Add document action unavailable');
      trigger.click();
    });
    await page.evaluate(function () {
      var open = Array.from(
        document.querySelectorAll('.add-document-menu button'),
      ).find(function (node) {
        return /Open/.test(node.textContent);
      });
      if (!open) throw new Error('Open action missing');
      open.click();
    });
  };
  const closeCase = async () => {
    await page.evaluate(function () {
      var trigger = document.querySelector('.add-document-trigger');
      if (!trigger || trigger.disabled)
        throw new Error('Add document action unavailable');
      trigger.click();
    });
    await page.evaluate(function () {
      Array.from(document.querySelectorAll('.add-document-menu button'))
        .find(function (node) {
          return node.textContent.trim() === 'New text file';
        })
        .click();
    });
    await page.waitForFunction("!document.querySelector('.pdf-layout')", {
      timeout: 30000,
    });
  };
  for (const [name, error] of [
    ['s049-malformed.pdf', 'malformed'],
    ['s049-page-limit.pdf', 'page_limit'],
    ['s049-unsupported-encryption.pdf', 'unsupported_encryption'],
  ]) {
    await openCase(name);
    await page.waitForFunction(
      function (code) {
        var root = document.querySelector('[data-pdf-state=failed]');
        return root && root.getAttribute('data-pdf-error') === code;
      },
      { timeout: 30000 },
      error,
    );
    corpus.push({ name: name, outcome: error });
    await closeCase();
  }
  await openCase('s049-small.pdf', 268435457);
  await page.waitForFunction(
    "document.querySelector('[data-pdf-state=failed]') && document.querySelector('[data-pdf-state=failed]').getAttribute('data-pdf-error')==='source_limit'",
    { timeout: 30000 },
  );
  corpus.push({ name: 'android_source_above_256MiB', outcome: 'source_limit' });
  await closeCase();
  await openCase('s049-encrypted.pdf');
  await page.waitForSelector('#pdf-password');
  await page.type('#pdf-password', 'wrong');
  await page.evaluate(function () {
    document.getElementById('pdf-password').form.requestSubmit
      ? document.getElementById('pdf-password').form.requestSubmit()
      : document
          .getElementById('pdf-password')
          .form.querySelector('button[type=submit]')
          .click();
  });
  await page.waitForFunction(
    "document.body.innerText.includes('The password was not accepted.')",
    { timeout: 30000 },
  );
  await page.evaluate(function () {
    document.getElementById('pdf-password').value = '';
  });
  await page.type('#pdf-password', 'fixture-open');
  await page.evaluate(function () {
    document
      .getElementById('pdf-password')
      .form.querySelector('button[type=submit]')
      .click();
  });
  await page.waitForSelector('[data-pdf-ready=true]');
  corpus.push({
    name: 's049-encrypted.pdf',
    outcome: 'wrong_password_then_decrypted',
  });
  await closeCase();
  await openCase('s049-security.pdf');
  await page.waitForSelector('[data-pdf-ready=true]');
  await page.setViewport({ width: 480, height: 400, hasTouch: true });
  await page.click('button[aria-label="More PDF tools"]');
  await page.evaluate(function () {
    var field = document.getElementById('pdf-zoom');
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    ).set.call(field, '400');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.form.querySelector('button[type=submit]').click();
  });
  await page.waitForSelector('[data-pdf-ready=true]');
  await page.waitForFunction(function () {
    return (
      document.querySelector('.pdf-page[data-current=true] canvas').width > 2000
    );
  });
  const occurrenceInitiallyHidden = await page.evaluate(function () {
    var text = Array.from(
      document.querySelectorAll(
        '.pdf-page[data-current=true] [data-pdf-text-offset]',
      ),
    ).find(function (node) {
      return node.textContent.includes('Search cats');
    });
    return (
      text.getBoundingClientRect().top >=
      document.querySelector('.pdf-pane').getBoundingClientRect().bottom
    );
  });
  assert.ok(
    occurrenceInitiallyHidden,
    'Counterexample must place the searched line below the actual PDF viewport',
  );
  const selectOccurrence = async (open) => {
    await page.evaluate(function () {
      Array.from(document.querySelectorAll('.pdf-tools button'))
        .find(function (node) {
          return node.textContent.trim() === 'Search';
        })
        .click();
    });
    if (open) {
      await page.type('#pdf-search', 'cats');
      await page.evaluate(function () {
        Array.from(document.querySelectorAll('.pdf-tools button'))
          .find(function (node) {
            return node.textContent.trim() === 'Search PDF';
          })
          .click();
      });
    }
    await page.waitForFunction(
      "document.body.innerText.includes('3 matches')",
      { timeout: 30000 },
    );
    await page.evaluate(function () {
      Array.from(document.querySelectorAll('.pdf-tools button'))
        .find(function (node) {
          return node.textContent.trim() === 'Next match';
        })
        .click();
    });
    await page.click('button[aria-label="Close Search PDF"]');
    await page.waitForFunction(
      "window.getSelection().toString().toLowerCase()==='cats'",
      { timeout: 30000 },
    );
    await page.waitForFunction(
      function () {
        var selection = window.getSelection();
        if (!selection.rangeCount) return false;
        var match = selection.getRangeAt(0).getBoundingClientRect(),
          pane = document.querySelector('.pdf-pane').getBoundingClientRect();
        return (
          match.width > 0 &&
          match.top >= pane.top &&
          match.bottom <= pane.bottom &&
          match.left >= pane.left &&
          match.right <= pane.right
        );
      },
      { timeout: 30000 },
    );
    return page.evaluate(function () {
      var selection = window.getSelection();
      return (
        Number(
          selection.anchorNode.parentElement.getAttribute(
            'data-pdf-text-offset',
          ),
        ) + selection.anchorOffset
      );
    });
  };
  const firstOccurrence = await selectOccurrence(true),
    secondOccurrence = await selectOccurrence(false);
  assert.ok(
    secondOccurrence > firstOccurrence,
    'Next match must move the actual DOM selection to the later occurrence',
  );
  await page.click('button[aria-label="Close PDF tools"]');
  await page.evaluate(function () {
    Array.from(document.querySelectorAll('.pdf-controls button'))
      .find(function (node) {
        return node.textContent.trim() === 'Fit';
      })
      .click();
  });
  await page.setViewport({ width: 480, height: 800, hasTouch: true });
  await page.waitForSelector('[data-pdf-ready=true]');
  assert.equal(
    await page.evaluate(function () {
      return document.querySelectorAll(
        '.pdf-page input,.pdf-page textarea,.pdf-page select,.pdf-page iframe,.pdf-page object',
      ).length;
    }),
    0,
  );
  await page.click('button[aria-label="More PDF tools"]');
  await page.evaluate(function () {
    Array.from(document.querySelectorAll('button'))
      .reverse()
      .find(function (node) {
        return node.textContent.trim() === 'Page links';
      })
      .click();
  });
  await page.waitForFunction(
    "Array.from(document.querySelectorAll('.pdf-tools button')).some(function(node){return node.textContent.includes('javascript:');})",
    { timeout: 30000 },
  );
  await page.evaluate(function () {
    Array.from(document.querySelectorAll('.pdf-tools button'))
      .find(function (node) {
        return node.textContent.includes('javascript:');
      })
      .click();
  });
  await page.waitForFunction(
    "document.body.innerText.includes('This link cannot be opened.')",
    { timeout: 30000 },
  );
  await page.evaluate(function () {
    Array.from(document.querySelectorAll('.pdf-tools button'))
      .find(function (node) {
        return node.textContent.trim() === 'Invalid destination';
      })
      .click();
  });
  await page.waitForFunction(
    "document.body.innerText.includes('This destination is unavailable in this document.')",
    { timeout: 30000 },
  );
  assert.equal(
    await page.evaluate(function () {
      return window.__s049PdfExecuted === true;
    }),
    false,
  );
  assert.deepEqual(
    await page.evaluate(function () {
      return window.__pdfForbiddenCalls;
    }),
    [],
  );
  assert.ok(
    !requests.some((url) => url.includes('example.invalid')),
    'Document links/actions/resources must never request the network automatically',
  );
  corpus.push({
    name: 's049-security.pdf',
    outcome: 'inert_actions_readonly_forms_attachments_and_invalid_destination',
    first_occurrence_offset: firstOccurrence,
    second_occurrence_offset: secondOccurrence,
  });
  await page.click('button[aria-label="Close Page links"]');
  await page.evaluate(function () {
    Array.from(document.querySelectorAll('.pdf-tools button'))
      .find(function (b) {
        return b.textContent.trim() === 'Document details';
      })
      .click();
  });
  await page.waitForSelector('.pdf-attachments button');
  await page.evaluate(function () {
    window.__expectAttachment = true;
  });
  await page.click('.pdf-attachments button');
  await page.waitForFunction(
    "window.__exportReleased && document.body.innerText.includes('Attachment saved.')",
    { timeout: 10000 },
  );
  const exported = await page.evaluate(function () {
    return window.__attachmentRequest;
  });
  assert.equal(exported.suggested_name, 's049-attachment.js');
  assert.equal(exported.media_type, 'application/octet-stream');
  assert.deepEqual(
    Buffer.from(exported.bytes),
    Buffer.from(
      'Synthetic inert attachment. globalThis.__s049PdfExecuted=true;',
    ),
  );
  assert.deepEqual(
    await page.evaluate(function () {
      return [window.__s049PdfExecuted === true, window.__pdfForbiddenCalls];
    }),
    [false, []],
  );
  await page.click('button[aria-label="Close Document details"]');
  await page.click('button[aria-label="Close PDF tools"]');
  await closeCase();
  const organize = async (label) => {
    const found = await page.evaluate(function (label) {
      var node = Array.from(
        document.querySelectorAll('.pdf-tools button,.pdf-organizer button'),
      ).find(function (button) {
        return button.textContent.trim() === label;
      });
      if (!node || node.disabled) return false;
      node.focus();
      return true;
    }, label);
    assert.ok(found, 'Unavailable PDF command ' + label);
    await page.keyboard.press('Enter');
  };
  const waitForEdit = async (expected) => {
    await page.waitForFunction(
      function (text) {
        var dialog = document.querySelector('.pdf-organizer');
        if (!dialog) return false;
        if (dialog.innerText.includes(text)) return true;
        var result = dialog.querySelector('[role=status]');
        if (
          result &&
          /could not|cannot|would break|exceeds|failed/i.test(result.innerText)
        )
          throw new Error(result.innerText);
        return false;
      },
      { timeout: 15000 },
      expected,
    );
  };
  const editingInput = createPdfFixture({ hostile: false, padding: 0 });
  await openCase('editing.pdf', editingInput.length, editingInput);
  await page.waitForSelector('[data-pdf-ready=true]');
  await page.click('button[aria-label="More PDF tools"]');
  await page.waitForSelector('.pdf-tools');
  await organize('Organize pages');
  await page.waitForSelector('#pdf-page-range');
  await page.type('#pdf-page-range', '1,3');
  await organize('Select pages');
  await waitForEdit('2 of 4 pages selected');
  await organize('Move pages');
  await waitForEdit('Pages updated.');
  await organize('Undo');
  await page.waitForFunction(
    "document.querySelector('.pdf-organizer') && Array.from(document.querySelectorAll('.pdf-organizer button')).some(function(b){return b.textContent==='Redo'&&!b.disabled;})",
  );
  await organize('Redo');
  await page.waitForFunction(
    'document.querySelector(\'[data-pdf-position="3"][aria-pressed=true]\')',
  );
  await organize('Remove pages');
  await waitForEdit('0 of 2 pages selected');
  await organize('Undo');
  await waitForEdit('2 of 4 pages selected');
  await page.evaluate(function () {
    window.__pdfOutputs = [];
  });
  await page.tap('[data-pdf-position="1"]');
  await waitForEdit('3 of 4 pages selected');
  await organize('Export pages');
  await waitForEdit('Selected pages exported.');
  const insert = [5, 6].map((index) => {
    const stream =
      'BT /F1 14 Tf 30 100 Td (compatibility page ' + index + ') Tj ET';
    return serializePdfObjects(
      [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 450 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        '<< /Length ' +
          stream.length +
          ' >>\nstream\n' +
          stream +
          '\nendstream',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
        '<< /Title (Inserted document) >>',
      ],
      1,
      6,
    ).toString('base64');
  });
  await page.evaluate(function (inputs) {
    window.__pdfImports = {};
    inputs.forEach(function (encoded, index) {
      window.__pdfImports['picked-' + index] = Uint8Array.from(
        atob(encoded),
        function (c) {
          return c.charCodeAt(0);
        },
      );
    });
  }, insert);
  await page.type('#pdf-insert-after', '1');
  await organize('Insert PDFs');
  await waitForEdit('3 of 6 pages selected');
  await organize('Save As');
  await waitForEdit('PDF saved and verified.');
  const outputs = await page.evaluate(function () {
    return window.__pdfOutputs;
  });
  assert.deepEqual(
    outputs.map((o) => o.export),
    [true, false],
  );
  const readback = [];
  for (const result of outputs)
    readback.push(await readPageOrder(Buffer.from(result.encoded, 'base64')));
  assert.deepEqual(readback, [
    [2, 1, 3],
    [2, 5, 6, 4, 1, 3],
  ]);
  corpus.push({ name: 'page_organization', outcome: 'verified', readback });
  await page.click('button[aria-label="Close Organize pages"]');
  await closeCase();
  // Reopen both byte streams as independent documents with fresh source IDs.
  for (const [index, result] of outputs.entries()) {
    const saved = Buffer.from(result.encoded, 'base64');
    await writeFile(
      resolve(output, index ? 'merged.pdf' : 'exported.pdf'),
      saved,
    );
    await openCase('reopened-' + index + '.pdf', saved.length, saved);
    await page.waitForFunction(
      function (count) {
        return (
          document.querySelector('[data-pdf-ready=true]') &&
          document.body.innerText.includes('1 / ' + count) &&
          document.body.innerText.includes('compatibility page 2')
        );
      },
      { timeout: 15000 },
      readback[index].length,
    );
    await closeCase();
  }
  const openMarkup = async (name, data) => {
    await openCase(name, data.length, data);
    await page.waitForSelector('[data-pdf-ready=true]');
    if (name === 'markup.pdf') {
      await page.evaluate(function () {
        var text = document.querySelector(
          '.pdf-page[data-current=true] [data-pdf-text-offset]',
        ).firstChild;
        var sel = window.getSelection(),
          range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, 5);
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
    }
    await page.click('button[aria-label="More PDF tools"]');
    await page.waitForSelector('.pdf-tools');
    await organize('Fill, sign and mark up');
    await page.waitForSelector('.pdf-mark-list');
  };
  const waitMarks = async (count) =>
    page.waitForFunction(
      function (n) {
        return (
          document.querySelector('[data-pdf-ready=true]') &&
          document.querySelector('.pdf-mark-list') &&
          document.querySelectorAll('.pdf-mark-list button').length === n
        );
      },
      { timeout: 15000 },
      count,
    );
  await openMarkup('markup.pdf', editingInput);
  await organize('Highlight selection');
  await page.waitForSelector('#mark-text');
  await page.type('#mark-text', 'Opening words');
  await organize('Apply');
  await waitMarks(1);
  await organize('Text');
  await page.waitForSelector('#mark-text');
  await page.type('#mark-text', 'Review copy');
  await page.evaluate(function () {
    var field = document.getElementById('mark-coord-1');
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    ).set.call(field, '125');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await organize('Apply');
  await waitMarks(2);
  await organize('Note');
  await page.waitForSelector('#mark-text');
  await organize('Apply');
  await page.waitForFunction(
    "document.querySelector('.pdf-markup [role=status]').textContent.includes('non-empty')",
  );
  await page.type('#mark-text', 'Review here');
  await organize('Apply');
  await waitMarks(3);
  await organize('Drawing');
  await page.waitForSelector('.pdf-mark-gesture');
  // Let the task surface close and the reader settle at its new height.
  await page.evaluate(function () {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () {
        requestAnimationFrame(resolve);
      });
    });
  });
  await page.waitForSelector('.pdf-mark-gesture');
  const area = await page.evaluate(function () {
    var b = document.querySelector('.pdf-mark-gesture').getBoundingClientRect();
    return [b.left + b.width / 3, b.top + b.height / 3];
  });
  await page.mouse.move(...area);
  await page.mouse.down();
  await page.mouse.move(area[0] + 28, area[1], { steps: 6 });
  await page.mouse.up();
  await page.waitForSelector('#mark-color');
  await page.evaluate(function () {
    var size = document.getElementById('mark-size');
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    ).set.call(size, '24');
    size.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(
    "document.getElementById('mark-coord-3').value==='24'",
  );
  await organize('Apply');
  await waitMarks(4);
  await organize('Image');
  await page.waitForSelector('#mark-alt');
  await page.select('#mark-alt', 'described');
  await page.type('#mark-text', 'Two pixels');
  await organize('Apply');
  await waitMarks(5);
  await organize('Undo');
  await waitMarks(4);
  await organize('Redo');
  await waitMarks(5);
  await organize('Save As');
  await page.waitForFunction('window.__pdfOutputs.length===3');
  await waitMarks(5);
  const authored = Buffer.from(
    await page.evaluate(function () {
      return window.__pdfOutputs[2].encoded;
    }),
    'base64',
  );
  await writeFile(resolve(output, 'authored.pdf'), authored);
  await page.click('button[aria-label="Close Fill, sign and mark up"]');
  await closeCase();
  await openMarkup('reopened-marks.pdf', authored);
  await waitMarks(5);
  await page.evaluate(function () {
    document.querySelector('.pdf-mark-list button:last-child').scrollIntoView();
  });
  await page.tap('.pdf-mark-list button:last-child');
  await page.waitForSelector('#mark-text');
  assert.equal(
    await page.evaluate(function () {
      return document.querySelector('#mark-text').value;
    }),
    'Two pixels',
  );
  await organize('Delete');
  await waitMarks(4);
  await organize('Undo');
  await waitMarks(5);
  await page.click('button[aria-label="Close Fill, sign and mark up"]');
  await closeCase();
  corpus.push({ name: 'markup_and_accessible_images', outcome: 'verified' });
  await openMarkup('form.pdf', Buffer.from(signable()));
  for (const [i, value] of ['Ada', 'Yes', 'Other', 'B'].entries()) {
    await organize('Fill form');
    await page.waitForSelector('#pdf-field');
    await page.select('#pdf-field', String(i));
    if (i === 0) {
      await page.focus('#pdf-field-value');
      await page.keyboard.press('End');
      for (let j = 0; j < 3; j++) await page.keyboard.press('Backspace');
      await page.type('#pdf-field-value', value);
    } else await page.select('#pdf-field-value', value);
    await organize('Apply field');
    await waitMarks(0);
  }
  for (const [i, title] of ['Typed', 'Drawn', 'Imported'].entries()) {
    await organize('Signature');
    await page.waitForSelector('#signature-library');
    await page.type('#signature-name', title);
    if (!i) await page.type('#signature-typed', 'Ada');
    else if (i === 1) {
      await organize('Draw signature');
      await page.waitForSelector('canvas[data-drawing=true]');
      const pos = await page.evaluate(function () {
        var canvas = document.querySelector('canvas.pdf-signature');
        canvas.scrollIntoView();
        var box = canvas.getBoundingClientRect();
        return [box.left + 25, box.top + 25];
      });
      await page.mouse.move(...pos);
      await page.mouse.down();
      await page.mouse.move(pos[0] + 40, pos[1] + 30);
      await page.mouse.move(pos[0] + 100, pos[1]);
      await page.mouse.up();
    } else {
      await organize('Import signature');
      await page.waitForFunction(
        "document.querySelector('.pdf-signature').width===2",
      );
    }
    if (i < 2) {
      await organize('Save to library');
      await page.waitForFunction(
        function (count) {
          return (
            document.querySelector('#signature-library').options.length ===
            count
          );
        },
        {},
        i + 2,
      );
    }
    await organize('Place signature');
    await page.waitForSelector('#mark-text');
    await page.evaluate(function (y) {
      var f = document.getElementById('mark-coord-1');
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      ).set.call(f, String(y));
      f.dispatchEvent(new Event('input', { bubbles: true }));
    }, [130, 68, 4][i]);
    await organize('Apply');
    await waitMarks(i + 1);
  }
  await organize('Signature');
  await page.waitForSelector('#signature-library');
  await page.select('#signature-library', '0');
  await page.type('#signature-name', ' revised');
  await organize('Update saved signature');
  await page.waitForFunction(
    "document.querySelector('#signature-library').options[1].textContent==='Typed revised'",
  );
  await organize('Back to markup');
  await organize('Signature');
  await page.waitForSelector('#signature-library');
  await page.select('#signature-library', '0');
  await organize('Place signature');
  await page.waitForSelector('#mark-text');
  await organize('Apply');
  await waitMarks(4);
  await organize('Undo');
  await waitMarks(3);
  await organize('Signature');
  await page.waitForSelector('#signature-library');
  await page.select('#signature-library', '0');
  await organize('Delete saved signature');
  await page.waitForFunction(
    "document.querySelector('#signature-library').options.length===2",
  );
  await organize('Back to markup');
  await organize('Save As');
  await page.waitForFunction('window.__pdfOutputs.length===4');
  await waitMarks(3);
  const signed = Buffer.from(
    await page.evaluate(function () {
      return window.__pdfOutputs[3].encoded;
    }),
    'base64',
  );
  await writeFile(resolve(output, 'signed.pdf'), signed);
  await page.click('button[aria-label="Close Fill, sign and mark up"]');
  await closeCase();
  await openMarkup('signed.pdf', signed);
  await waitMarks(3);
  await organize('Fill form');
  await page.waitForSelector('#pdf-field');
  for (const [i, value] of ['Ada', 'Yes', 'Other', 'B'].entries()) {
    await page.select('#pdf-field', String(i));
    assert.equal(
      await page.evaluate(function () {
        return document.querySelector('#pdf-field-value').value;
      }),
      value,
    );
  }
  await organize('Back to markup');
  await page.click('button[aria-label="Close Fill, sign and mark up"]');
  await closeCase();
  corpus.push({ name: 'fill_and_sign', outcome: 'verified' });
  const form = Buffer.from(signable());
  await openCase('s063-form.pdf', form.length, form);
  await page.waitForSelector('[data-pdf-ready=true]');
  const editing = await page.evaluate(function () {
    return window.runGlitchpadPdfEditingJourney();
  });
  assert.deepEqual(editing, { field: 'Ada', undo_redo: true });
  await organize('Save As');
  await page.waitForFunction('window.__pdfOutputs.length===5');
  const edited = Buffer.from(
    await page.evaluate(function () {
      return window.__pdfOutputs[4].encoded;
    }),
    'base64',
  );
  await writeFile(resolve(output, 'edited.pdf'), edited);
  await waitMarks(2);
  await page.click('button[aria-label="Close Fill, sign and mark up"]');
  await closeCase();
  await openMarkup('edited.pdf', edited);
  await waitMarks(2);
  await organize('Fill form');
  await page.waitForFunction(
    "document.querySelector('#pdf-field-value') && document.querySelector('#pdf-field-value').value==='Ada'",
  );
  await organize('Back to markup');
  await page.click('button[aria-label="Close Fill, sign and mark up"]');
  await closeCase();
  corpus.push({ name: 'native_editor_controls', outcome: 'verified' });
  await page.evaluate(function () {
    window.__pdfOutputs = null;
    window.__pdfImports = null;
  });
  await openCase('s049-large.pdf');
  await page.waitForSelector('[data-pdf-ready=true]');
  await page.click('button[aria-label="Go to page"]');
  await page.waitForSelector('#pdf-page-number');
  await page.evaluate(function () {
    var field = document.getElementById('pdf-page-number');
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    ).set.call(field, '500');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.evaluate(function () {
    document
      .getElementById('pdf-page-number')
      .form.querySelector('button[type=submit]')
      .click();
  });
  await page.waitForFunction(
    "document.querySelector('[data-pdf-ready=true]')&&document.querySelector('.pdf-page[data-current=true]').getAttribute('data-pdf-page')==='499'&&document.querySelector('.pdf-page[data-current=true] .pdf-text-layer').textContent.includes('page 500')",
    { timeout: 30000 },
  );
  await page.waitForFunction(
    function () {
      var page = document
          .querySelector('.pdf-page[data-current=true]')
          .getBoundingClientRect(),
        pane = document.querySelector('.pdf-pane').getBoundingClientRect();
      return page.top < pane.bottom && page.bottom > pane.top;
    },
    { timeout: 30000 },
  );
  await page.setViewport({ width: 3600, height: 1800, hasTouch: true });
  await page.waitForFunction(
    "document.querySelector('.pdf-layout').innerText.includes('Reduced cache; thumbnails paused.')",
    { timeout: 30000 },
  );
  const responsiveness = await page.evaluate(async function () {
    var samples = [];
    var prior = performance.now();
    for (var index = 0; index < 30; index++) {
      await new Promise(requestAnimationFrame);
      var now = performance.now();
      samples.push(now - prior);
      prior = now;
    }
    samples.sort(function (a, b) {
      return a - b;
    });
    return {
      raf_p95_ms: samples[Math.ceil(samples.length * 0.95) - 1],
      surfaces: Number(
        document.querySelector('.pdf-layout').getAttribute('data-pdf-surfaces'),
      ),
      reduced: document
        .querySelector('.pdf-layout')
        .innerText.includes('Reduced cache; thumbnails paused.'),
    };
  });
  assert.ok(responsiveness.reduced);
  assert.ok(responsiveness.surfaces <= 16);
  assert.ok(
    responsiveness.raf_p95_ms < 250,
    'Reduced-cache UI frame response must remain under 250ms',
  );
  corpus.push({
    name: 's049-large.pdf',
    outcome: 'reduced_cache',
    ...responsiveness,
  });
  await closeCase();
  await page.setViewport({ width: 480, height: 800, hasTouch: true });
  const extendedConformance = await checkPdfConformanceCorpus({
    page,
    openCase,
    closeCase,
    root,
    profile: legacy ? 'chrome69' : 'current',
  });
  assert.equal(
    requests.filter((url) => /\.wasm(?:$|[?#])/u.test(url)).length,
    0,
    'Static codec paths must not fetch Wasm',
  );
  await writeFile(
    resolve(output, 'result.json'),
    JSON.stringify(
      {
        schema_version: 1,
        diagnostic_only: true,
        candidate_qualified: false,
        evidence_class: 'production_browser_synthetic_native_boundary',
        source: process.env.SOURCE_REF || null,
        browser: version,
        fixture_sha256: createHash('sha256').update(fixture).digest('hex'),
        facts,
        errors,
        consoleMessages,
        requests,
        second_page: true,
        reading_journey: readingJourney,
        input_flows: inputFlows,
        state_limit_corpus: corpus,
        extended_conformance: extendedConformance,
        worker_authority: workerAuthority,
        display_resources: {
          baseline_fonts: baselineFonts,
          pdf_fonts: addedFonts,
          remaining_pdf_fonts: addedFonts.filter((family) =>
            remainingFonts.includes(family),
          ),
        },
      },
      null,
      2,
    ) + '\n',
  );
  assert.deepEqual(errors, []);
  console.log('PDF production browser read/navigation passed: ' + version);
} catch (error) {
  await writeFile(
    resolve(output, 'failure.json'),
    JSON.stringify(
      {
        version,
        error: String(error),
        errors,
        consoleMessages,
        requests,
        worker_events: page
          ? await page
              .evaluate(function () {
                return window.__pdfWorkerEvents || [];
              })
              .catch(() => [])
          : [],
        source_reads: page
          ? await page
              .evaluate(function () {
                return window.__pdfReads || [];
              })
              .catch(() => [])
          : [],
        focus: page
          ? await page
              .evaluate(function () {
                return document.activeElement.outerHTML.slice(0, 1024);
              })
              .catch(() => null)
          : null,
        body: page
          ? await page.$eval('body', (node) => node.innerText).catch(() => null)
          : null,
      },
      null,
      2,
    ) + '\n',
  );
  if (page)
    await page
      .screenshot({ path: resolve(output, 'failure.png') })
      .catch(() => undefined);
  throw error;
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
