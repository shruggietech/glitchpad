/* Original Glitchpad candidate journey. Runs inside the real composed WebView. */
window.runGlitchpadPdfReadingJourney = async function () {
  var wait = async function (predicate, label) {
    var deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      var result = predicate();
      if (result) return result;
      await new Promise(function (resolve) {
        setTimeout(resolve, 25);
      });
    }
    throw new Error('PDF journey timeout: ' + label);
  };
  var text = function (node) {
    return (node.textContent || '').trim();
  };
  var button = function (label) {
    return Array.from(document.querySelectorAll('button'))
      .reverse()
      .find(function (node) {
        return (
          !node.disabled &&
          text(node) === label &&
          node.getBoundingClientRect().height > 0
        );
      });
  };
  var click = async function (label) {
    var target = await wait(function () {
      return button(label);
    }, label);
    target.click();
    await new Promise(function (resolve) {
      requestAnimationFrame(function () {
        requestAnimationFrame(resolve);
      });
    });
  };
  var close = async function (title) {
    var target = await wait(function () {
      return document.querySelector('button[aria-label="Close ' + title + '"]');
    }, 'close ' + title);
    target.click();
    await wait(function () {
      return !document.querySelector(
        'button[aria-label="Close ' + title + '"]',
      );
    }, 'closed ' + title);
  };
  var input = function (id, value) {
    var target = document.getElementById(id);
    if (!target) throw new Error('Input missing ' + id);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    ).set.call(target, value);
    target.dispatchEvent(new Event('input', { bubbles: true }));
  };
  var rendered = function (number) {
    var page = document.querySelector('.pdf-page[data-current=true]');
    return (
      page &&
      Number(page.getAttribute('data-pdf-page')) === number &&
      page
        .querySelector('.pdf-text-layer')
        .textContent.indexOf('page ' + String(number + 1)) >= 0 &&
      page.querySelector('canvas').width > 0
    );
  };
  var checks = {};
  var samples = [];
  var timingStart = performance.now();
  var longTasks = [];
  var longTaskObserver = null;
  try {
    longTaskObserver = new PerformanceObserver(function (list) {
      list.getEntries().forEach(function (entry) {
        longTasks.push(entry.duration);
      });
    });
    longTaskObserver.observe({ entryTypes: ['longtask'] });
    if (
      PerformanceObserver.supportedEntryTypes &&
      PerformanceObserver.supportedEntryTypes.indexOf('longtask') < 0
    ) {
      longTaskObserver.disconnect();
      longTaskObserver = null;
    }
  } catch (_) {
    longTaskObserver = null;
  }
  var eventStarts = new WeakMap();
  var handlerSamples = [];
  var startEvent = function (event) {
    eventStarts.set(event, performance.now());
  };
  var endEvent = function (event) {
    if (eventStarts.has(event))
      handlerSamples.push(performance.now() - eventStarts.get(event));
  };
  ['click', 'keydown', 'input'].forEach(function (type) {
    document.addEventListener(type, startEvent, true);
    window.addEventListener(type, endEvent);
  });
  var sample = function (metric, scope) {
    samples.push({
      metric: metric,
      scope: scope,
      milliseconds: performance.now() - timingStart,
    });
  };
  try {
    await wait(function () {
      return rendered(0);
    }, 'first page');
    if (
      document
        .querySelector('.pdf-page[data-current=true] .pdf-text-layer')
        .textContent.indexOf('Embedded Courier Prime text.') < 0
    )
      throw new Error('Embedded font text missing');
    checks.embedded_font_text = true;
    var initial = document.querySelector('.pdf-page[data-current=true] canvas');
    var pixels = initial
      .getContext('2d')
      .getImageData(0, 0, initial.width, initial.height).data;
    var ink = 0;
    for (var pixel = 0; pixel < pixels.length; pixel += 4)
      if (
        pixels[pixel] < 200 &&
        pixels[pixel + 1] < 200 &&
        pixels[pixel + 2] < 200
      )
        ink++;
    if (ink < 500) throw new Error('No representative PDF ink');
    checks.canvas_ink = ink;
    document.querySelector('button[aria-label="More PDF tools"]').click();
    await click('Document details');
    await wait(function () {
      return (
        button('Document properties') &&
        document.querySelector('.pdf-attachments')
      );
    }, 'combined PDF details');
    timingStart = performance.now();
    await click('Second chapter');
    await wait(function () {
      return rendered(1);
    }, 'outline destination');
    sample('navigation', 'previously_unmeasured_page_2_via_outline');
    checks.outline_named_destination = true;
    await click('Search');
    input('pdf-search', 'cats');
    timingStart = performance.now();
    await click('Search PDF');
    await wait(function () {
      var dialogs = Array.from(document.querySelectorAll('.task-surface'));
      return dialogs.some(function (node) {
        return node.innerText.indexOf('4 matches') >= 0;
      });
    }, 'ordered search');
    sample('search_complete', 'complete_four_page_query_cats');
    timingStart = performance.now();
    await click('Next match');
    await close('Search PDF');
    await wait(function () {
      return rendered(0);
    }, 'search destination');
    sample('navigation', 'warm_page_1_via_search');
    checks.search = true;
    timingStart = performance.now();
    await click('Thumbnails');
    await wait(function () {
      return Array.from(
        document.querySelectorAll('.pdf-thumbnail canvas'),
      ).some(function (node) {
        return node.width > 0 && node.height > 0;
      });
    }, 'thumbnail');
    sample('first_thumbnail', 'first_nonzero_decoded_thumbnail_canvas');
    await close('PDF thumbnails');
    checks.thumbnail = true;
    await click('Page links');
    await click('Link 1');
    await wait(function () {
      return rendered(1);
    }, 'internal page link');
    checks.internal_link = true;
    await click('Page links');
    await click('Link 2: https://example.invalid/s049');
    await wait(function () {
      return document.querySelector(
        'button[aria-label="Close Open external link"]',
      );
    }, 'external disclosure');
    await click('Cancel');
    await close('Page links');
    checks.external_link_disclosure = true;
    await click('Rotate');
    await close('PDF tools');
    await wait(function () {
      var canvas = document.querySelector(
        '.pdf-page[data-current=true] canvas',
      );
      return (
        canvas &&
        canvas.width > canvas.height &&
        document.querySelector('[data-pdf-ready=true]')
      );
    }, 'rotation');
    checks.rotation = true;
    document.querySelector('button[aria-label="Go to page"]').click();
    await wait(function () {
      return document.getElementById('pdf-page-number');
    }, 'page number field');
    input('pdf-page-number', '4');
    await click('Go to page');
    await wait(function () {
      return rendered(3);
    }, 'last page');
    checks.go_to_page = true;
    var pane = document.querySelector('.pdf-pane');
    pane.focus();
    pane.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    await wait(function () {
      return rendered(0);
    }, 'keyboard Home');
    checks.keyboard = true;
    var more = document.querySelector('button[aria-label="More PDF tools"]');
    more.click();
    var selectMode = async function (id, value) {
      var select = await wait(function () {
        return document.getElementById(id);
      }, id);
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(function () {
        return select.value === value;
      }, value);
    };
    await selectMode('pdf-layout', 'cover');
    await selectMode('pdf-axis', 'horizontal');
    await wait(function () {
      return (
        document.querySelector(
          '[data-pdf-axis="horizontal"][data-pdf-layout="cover"]',
        ) && rendered(0)
      );
    }, 'horizontal cover');
    await click('Present fullscreen');
    await wait(function () {
      return document.querySelector(
        '.pdf-presentation [data-pdf-page="0"] canvas',
      );
    }, 'presentation');
    await click('Next');
    await wait(function () {
      return document.querySelector(
        '.pdf-presentation [data-pdf-page="1"] canvas',
      );
    }, 'present next');
    await click('Exit');
    await wait(function () {
      return !document.querySelector('.pdf-presentation') && rendered(0);
    }, 'restored reading page');
    more.click();
    await selectMode('pdf-axis', 'vertical');
    await selectMode('pdf-layout', 'continuous');
    await close('PDF tools');

    document.querySelector('button[aria-label="More PDF tools"]').click();
    await click('File information');
    await wait(function () {
      return (
        document.body.innerText.indexOf('S049 local PDF') >= 0 &&
        document.body.innerText.indexOf('Glitchpad fixtures') >= 0
      );
    }, 'PDF metadata');
    checks.metadata = true;
    var metadataClose = Array.from(
      document.querySelectorAll('button[aria-label^="Close "]'),
    )
      .reverse()
      .find(function (node) {
        return !/PDF tools/.test(node.getAttribute('aria-label'));
      });
    if (metadataClose) metadataClose.click();
    await close('PDF tools');
    await new Promise(function (resolve) {
      setTimeout(resolve, 75);
    });
    return {
      measurements: {
        samples: samples,
        clock: 'performance.now',
        poll_interval_ms: 25,
        interaction: {
          method: 'capture_to_window_bubble_synchronous_event_interval',
          scope: 'click_keydown_input_handlers; deferred callbacks excluded',
          samples_ms: handlerSamples,
        },
        long_tasks: {
          method: 'PerformanceObserver_longtask',
          supported: longTaskObserver !== null,
          scope:
            'main_realm_reading_journey_only; worker_heap_and_native_dialogs_excluded',
          samples_ms: longTaskObserver ? longTasks : null,
        },
      },
      engine: document
        .querySelector('.pdf-layout')
        .getAttribute('data-pdf-engine'),
      schema_version: 1,
      runtime: navigator.userAgent,
      source_identity: {
        native: document
          .querySelector('.app-shell')
          .getAttribute('data-native-source-commit'),
        frontend: document
          .querySelector('.app-shell')
          .getAttribute('data-frontend-source-commit'),
      },
      resources: JSON.parse(
        document
          .querySelector('.pdf-layout')
          .getAttribute('data-pdf-observations') || 'null',
      ),
      checks: checks,
      worker: document
        .querySelector('.pdf-layout')
        .getAttribute('data-pdf-worker'),
      surfaces: Number(
        document.querySelector('.pdf-layout').getAttribute('data-pdf-surfaces'),
      ),
    };
  } finally {
    if (longTaskObserver) longTaskObserver.disconnect();
    ['click', 'keydown', 'input'].forEach(function (type) {
      document.removeEventListener(type, startEvent, true);
      window.removeEventListener(type, endEvent);
    });
  }
};

// Same semantic checks in WebView2, WKWebView, WebKitGTK and Android WebView.
// Both readers share the document surface. Match the active format before
// inspecting the article so a previous tab cannot satisfy the next delivery.
window.runGlitchpadOfficeReadingJourney = async function (format) {
  var odt = format === 'odt';
  var readerLabel = odt ? 'OpenDocument Text reader' : 'Word reader';
  var start = performance.now();
  async function until(test, label) {
    while (performance.now() - start < 45000) {
      var value = test();
      if (value) return value;
      await new Promise(function (done) {
        setTimeout(done, 50);
      });
    }
    throw Error(
      format +
        ' ' +
        label +
        ' timed out: ' +
        document.body.innerText.slice(0, 350),
    );
  }
  function get(selector) {
    return document.querySelector(selector);
  }
  var reader = await until(function () {
    var root = get('.docx-reader[aria-label="' + readerLabel + '"]');
    var image = root && root.querySelector('.docx-page img');
    return image && image.naturalWidth === 1 && root;
  }, 'image and article');
  var page = reader.querySelector('.docx-page');
  var heading = page.querySelector(odt ? 'h2' : 'h1');
  var box = heading.getBoundingClientRect();
  if (
    heading.textContent !== (odt ? 'Chapter' : 'Field notes Ω') ||
    box.width <= 0 ||
    box.height <= 0 ||
    box.right <= 0 ||
    box.left >= innerWidth ||
    box.top >= innerHeight ||
    box.bottom <= 0 ||
    reader.scrollWidth > reader.clientWidth + 1 ||
    page.querySelector('script,iframe,object,embed,form')
  )
    throw Error(format + ' layout or semantic content mismatch');
  if (odt) {
    if (
      page.querySelector('strong').textContent !== 'this' ||
      !page.querySelector('ul > li > ol > li > ul') ||
      page.querySelector('caption').textContent !== 'Figures' ||
      page.querySelector('th').colSpan !== 2 ||
      !page.textContent.includes('Note body') ||
      page.textContent.includes('of:=1+1')
    )
      throw Error('ODT style, structure or formula mismatch');
  } else if (
    page.querySelector('th').textContent !== 'Tree' ||
    !page.textContent.includes('Field source') ||
    !page.textContent.includes('Final note') ||
    !page.textContent.includes('After equation') ||
    page.textContent.includes('INERT')
  )
    throw Error('DOCX semantic content mismatch');
  var visible = Math.ceil(performance.now() - start);
  if (odt) {
    page.querySelector('sup a').click();
    await until(function () {
      return document.activeElement.id === 'odt-note-1';
    }, 'follow note');
    page.querySelector(':scope section a').click();
    await until(function () {
      return document.activeElement.id === 'odt-ref-1';
    }, 'return to note reference');
  }
  reader.querySelector('.docx-bar button:nth-child(2)').click();
  var select = await until(function () {
    return get('.docx-task select');
  }, 'outline');
  select.value = '0';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await until(function () {
    return document.activeElement === heading;
  }, 'heading focus');
  reader.querySelector('.docx-bar button:first-child').click();
  var field = await until(function () {
    return get('.docx-task input');
  }, 'find');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(
    field,
    odt ? 'Find' : 'Birch',
  );
  field.dispatchEvent(new Event('input', { bubbles: true }));
  for (var i = 1; i <= 2; i++) {
    get('.docx-task button[type=submit]').click();
    await until(function () {
      var status = get('.docx-task [role=status]');
      return status && status.textContent === i + ' of 2';
    }, 'find result ' + i);
  }
  var proof = {
    semantic: true,
    image: true,
    heading_focus: true,
    search_matches: 2,
    viewport_width: innerWidth,
    heading_height: box.height,
    visible_ms: visible,
  };
  if (odt) {
    proof.note_return = true;
    reader.querySelector('.docx-task > button:last-child').click();
    await until(function () {
      return !reader.querySelector('.docx-task');
    }, 'close search');
    reader.querySelector('.docx-bar button:last-child').click();
    await until(function () {
      var facts = Array.from(document.querySelectorAll('.metadata-value')).map(
        function (item) {
          return item.textContent;
        },
      );
      return ['OpenDocument subset 1', 'Example <test>', 'Formula'].every(
        function (value) {
          return facts.some(function (fact) {
            return fact.includes(value);
          });
        },
      );
    }, 'properties and omission report');
    proof.metadata = true;
    get('button[aria-label="Close File information"]').click();
    await until(function () {
      return !get('.file-info-task');
    }, 'close file information');
  }
  return proof;
};

// The installed probe opens a fresh, generated form before calling this function.
// Native callers own destination choice and verify committed bytes separately.
window.runGlitchpadPdfEditingJourney = async function () {
  var find = function (sel) {
    return document.querySelector(sel);
  };
  var wait = async function (test, label) {
    var end = Date.now() + 15000;
    while (Date.now() < end) {
      var value = test();
      if (value) return value;
      await new Promise(function (resolve) {
        setTimeout(resolve, 30);
      });
    }
    throw Error('PDF editing timeout: ' + label);
  };
  var click = async function (label) {
    var node = await wait(function () {
      return Array.from(
        document.querySelectorAll('.pdf-tools button,.pdf-markup button'),
      ).find(function (b) {
        return !b.matches(':disabled') && b.textContent.trim() === label;
      });
    }, label);
    node.click();
  };
  var field = async function (sel, value) {
    var node = await wait(function () {
      return find(sel);
    }, sel);
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(node),
      'value',
    ).set.call(node, value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  };
  var marks = async function (n) {
    await wait(function () {
      return (
        find('[data-pdf-ready=true]') &&
        find('.pdf-mark-list') &&
        document.querySelectorAll('.pdf-mark-list button').length === n
      );
    }, 'marks ' + n);
  };
  (
    await wait(function () {
      return find('button[aria-label="More PDF tools"]');
    }, 'tools')
  ).click();
  await click('Fill, sign and mark up');
  await marks(0);
  await click('Fill form');
  await wait(function () {
    return (
      find('#pdf-field-value') &&
      find('#pdf-field-value').value === 'Old' &&
      find('#pdf-field').options.length === 4
    );
  }, 'generated form');
  await field('#pdf-field-value', 'Ada');
  await click('Apply field');
  await marks(0);
  await click('Note');
  await field('#mark-text', 'Reviewed');
  await click('Apply');
  await marks(1);
  await click('Undo');
  await marks(0);
  await click('Redo');
  await marks(1);
  await click('Signature');
  await field('#signature-name', 'Signed');
  await field('#signature-typed', 'Ada');
  await click('Place signature');
  await field('#mark-coord-1', '68');
  await click('Apply');
  await marks(2);
  await click('Fill form');
  var value = await wait(function () {
    return find('#pdf-field-value') && find('#pdf-field-value').value;
  }, 'field after history');
  if (value !== 'Ada') throw Error('PDF field value lost');
  await click('Back to markup');
  await marks(2);
  return { field: value, undo_redo: true };
};
