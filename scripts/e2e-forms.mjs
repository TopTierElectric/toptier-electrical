// Browser checks for the lead forms' page script (public/script.js).
//
// Serves the built site from dist/ with the real Content-Security-Policy
// from dist/_headers, and drives the four lead forms in Chromium with
// Cloudflare's api.js and /api/contact replaced by local fakes. Nothing
// leaves the machine and no real form submission is made.
//
// A build without PUBLIC_TURNSTILE_SITE_KEY has no widget on the forms, so
// the local server adds the mount point to the HTML it serves when it is
// missing; the script and stylesheet under test are the built ones.
//
// NOT part of CI: it needs a browser. Run it by hand after changing
// public/script.js, TurnstileWidget.astro, or the widget CSS:
//
//   npm run build
//   npm i --no-save playwright && npx playwright install chromium   # once
//   node scripts/e2e-forms.mjs            # optional: path to dist
//
// Set CHROMIUM_PATH to use an existing Chromium binary.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  try {
    ({ chromium } = require('playwright-core'));
  } catch {
    console.error('This check needs Playwright: npm i --no-save playwright && npx playwright install chromium');
    process.exit(2);
  }
}

const DIST = process.argv[2] || 'dist';
const PORT = 4391;
const BASE = `http://localhost:${PORT}`;
const SITE_KEY = '1x00000000000000000000AA';
const FORM_ACTIONS = {
  '/contact': 'contact',
  '/booking': 'booking',
  '/fast-estimate': 'fast-estimate',
  '/panel-upgrade-quote': 'panel-quote',
};
const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

if (!existsSync(join(DIST, '_headers'))) {
  console.error(`${DIST}/_headers not found. Run the build first.`);
  process.exit(2);
}

// The global CSP line from dist/_headers, exactly as Cloudflare would send it.
const CSP = readFileSync(join(DIST, '_headers'), 'utf8')
  .split('\n')
  .find((line) => line.trim().startsWith('Content-Security-Policy:'))
  .trim()
  .slice('Content-Security-Policy:'.length)
  .trim();
let cspOverride = null;

// Adds the widget mount to a form page built without a site key, where
// TurnstileWidget.astro would have put it: just before the submit button.
function withWidget(html, path) {
  if (!(path in FORM_ACTIONS) || html.includes('data-turnstile-sitekey')) return html;
  const formAt = html.indexOf('data-enhanced-form');
  const buttonAt = html.slice(formAt).search(/<button\b[^>]*type="?submit/);
  assert.ok(formAt !== -1 && buttonAt !== -1, `no enhanced form with a submit button in ${path}`);
  const at = formAt + buttonAt;
  const mount = `<div class="tte-turnstile-wrap"><div class="tte-turnstile" data-turnstile-sitekey="${SITE_KEY}" data-turnstile-action="${FORM_ACTIONS[path]}"></div></div>`;
  return html.slice(0, at) + mount + html.slice(at);
}

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, BASE).pathname);
  let file = path === '/' ? join(DIST, 'index.html') : join(DIST, path);
  if (!extname(path) && existsSync(join(DIST, `${path}.html`))) file = join(DIST, `${path}.html`);
  if (!existsSync(file)) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  const headers = { 'content-type': MIME[extname(file)] || 'application/octet-stream' };
  if (!file.endsWith('.html')) {
    res.writeHead(200, headers);
    res.end(readFileSync(file));
    return;
  }
  // upgrade-insecure-requests would rewrite our http://localhost fetches.
  headers['content-security-policy'] = (cspOverride ?? CSP).replace('; upgrade-insecure-requests', '');
  res.writeHead(200, headers);
  res.end(withWidget(readFileSync(file, 'utf8'), path));
});

// Stand-in for Cloudflare's api.js. window.__tsMode picks the behaviour:
//   auto              token after window.__tsDelay ms
//   never             no callback at all
//   config-error      error-callback('110200') (hostname not allowed)
//   transient-error   error-callback('300030'), then a token 1.5 s later
//   interactive       before-interactive-callback; token only on __solve()
//   render-undefined  render() returns undefined
const FAKE_TURNSTILE = `
window.turnstile = {
  widgets: [],
  render: function (el, opts) {
    if (window.__tsMode === 'render-undefined') return undefined;
    var w = { id: 'w' + this.widgets.length, el: el, opts: opts, resets: 0 };
    this.widgets.push(w);
    el.setAttribute('data-fake-size', opts.size);
    el.setAttribute('data-fake-theme', opts.theme);
    el.innerHTML = '<div style="height:' + (opts.size === 'compact' ? 140 : 65) + 'px;background:#eee">fake turnstile</div>';
    this.issue(w);
    return w.id;
  },
  token: function (w) { w.opts.callback('TOKEN_' + w.id + '_' + w.resets); },
  issue: function (w) {
    var self = this;
    var mode = window.__tsMode || 'auto';
    if (mode === 'never') return;
    if (mode === 'config-error') { setTimeout(function () { w.opts['error-callback']('110200'); }, 20); return; }
    if (mode === 'transient-error' && !w.recovered) {
      w.recovered = true;
      setTimeout(function () { w.opts['error-callback']('300030'); }, 20);
      setTimeout(function () { self.token(w); }, 1500);
      return;
    }
    if (mode === 'interactive' && !w.solved) {
      setTimeout(function () { w.opts['before-interactive-callback'](); }, 20);
      return;
    }
    setTimeout(function () { self.token(w); }, window.__tsDelay || 30);
  },
  reset: function (id) {
    var w = this.widgets.filter(function (x) { return x.id === id; })[0];
    w.resets++;
    this.issue(w);
  }
};
window.__solve = function () {
  var w = window.turnstile.widgets[0];
  w.solved = true;
  w.opts['after-interactive-callback']();
  window.turnstile.token(w);
};`;

const VERIFICATION_MISSING = {
  status: 403,
  json: {
    ok: false,
    error: "We couldn't verify your submission. Please refresh the page and try again, or call or text (616) 334-7159.",
    code: 'verification-missing',
  },
};
const ACCEPTED = { status: 200, json: { ok: true, message: 'Thanks — test.' } };
// A server that enforces the check, like production with both keys set.
const enforcing = (fields) => (fields['cf-turnstile-response'] ? ACCEPTED : VERIFICATION_MISSING);

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (error) {
    results.push(['FAIL', name, String(error.message || error).split('\n')[0]]);
  }
};

async function fieldsOf(request) {
  const form = await new Response(request.postDataBuffer(), {
    headers: { 'content-type': request.headers()['content-type'] },
  }).formData();
  return Object.fromEntries(form.entries());
}

// Opens a page with the fakes installed.
//   api(fields, n)   decides the /api/contact answer (default: accept)
//   script           'ok' | 'block' | 'fail-first' | 'empty' for api.js
async function open(
  browser,
  path,
  { viewport = { width: 1280, height: 900 }, script = 'ok', tsMode = 'auto', tsDelay = 30, api } = {}
) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const state = { turnstileRequests: 0, posts: [], consoleErrors: [], navigations: 0 };
  page.on('console', (msg) => {
    if (msg.type() === 'error') state.consoleErrors.push(msg.text());
  });
  page.on('framenavigated', () => state.navigations++);
  await page.addInitScript(
    ({ mode, delay }) => {
      window.__tsMode = mode;
      window.__tsDelay = delay;
    },
    { mode: tsMode, delay: tsDelay }
  );
  await page.route('**/turnstile/v0/api.js*', async (route) => {
    state.turnstileRequests++;
    if (script === 'block') return route.abort('blockedbyclient');
    if (script === 'fail-first' && state.turnstileRequests === 1) return route.abort('internetdisconnected');
    if (script === 'empty') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_TURNSTILE });
  });
  await page.route('**/api/contact', async (route) => {
    const request = route.request();
    const fields = await fieldsOf(request);
    state.posts.push({ fields, accept: request.headers()['accept'] });
    const answer = api ? api(fields, state.posts.length) : ACCEPTED;
    if (answer.html) return route.fulfill({ status: answer.status, contentType: 'text/html', body: answer.html });
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.json) });
  });
  // Third-party analytics is irrelevant here; keep the run hermetic.
  await page.route(/googletagmanager|google-analytics|cloudflareinsights/, (route) => route.abort());
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  return { page, state, context };
}

async function fillContact(page) {
  await page.fill('#name', 'Jane Doe');
  await page.fill('#email', 'jane@example.com');
  await page.fill('#phone', '616-555-0100');
  await page.selectOption('#service-type', { index: 1 });
  await page.fill('#city', 'Allegan');
  await page.fill('#message', 'Breaker keeps tripping.');
  await page.check('#contact-permission');
}
const SUBMIT = 'form[data-enhanced-form] button[type="submit"]';
const statusText = (page) => page.locator('form[data-enhanced-form] [data-form-status]').first().textContent();
const waitForState = (page, state, timeout = 8000) =>
  page.waitForFunction(
    (wanted) => document.querySelector('[data-form-status]').getAttribute('data-state') === wanted,
    state,
    {
      timeout,
    }
  );
const widgetReady = (page, timeout = 6000) =>
  page.waitForFunction(() => window.turnstile && window.turnstile.widgets.length === 1, null, { timeout });
const tokenOf = (post) => post.fields['cf-turnstile-response'];

server.listen(PORT, async () => {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : undefined
  );

  await check('all four forms carry one widget slot, with a distinct action, before the submit button', async () => {
    for (const [path, action] of Object.entries(FORM_ACTIONS)) {
      const { page, context } = await open(browser, path);
      const slot = page.locator('form[data-enhanced-form] [data-turnstile-sitekey]');
      assert.equal(await slot.count(), 1, path);
      assert.equal(await slot.getAttribute('data-turnstile-action'), action, path);
      const before = await page.evaluate(() => {
        const form = document.querySelector('form[data-enhanced-form]');
        const slotEl = form.querySelector('[data-turnstile-sitekey]');
        const button = form.querySelector('button[type="submit"]');
        return Boolean(slotEl.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      assert.ok(before, `${path}: slot should precede the submit button`);
      await context.close();
    }
  });

  await check('Turnstile script is not requested at load, only on interaction or after the delay', async () => {
    const { page, state, context } = await open(browser, '/contact');
    await page.waitForTimeout(600);
    assert.equal(state.turnstileRequests, 0, 'requested too early');
    await page.focus('#name');
    await widgetReady(page);
    assert.equal(state.turnstileRequests, 1);
    const slot = page.locator('[data-turnstile-sitekey]');
    assert.equal(await slot.getAttribute('data-fake-theme'), 'light');
    assert.equal(await slot.getAttribute('data-fake-size'), 'flexible');
    await context.close();
  });

  await check('Turnstile script loads on its own after the idle delay', async () => {
    const { page, state, context } = await open(browser, '/fast-estimate');
    await widgetReady(page);
    assert.equal(state.turnstileRequests, 1);
    await context.close();
  });

  await check(
    'successful submit: token + timing sent, success shown, form reset, lead event fired, widget reset',
    async () => {
      const { page, state, context } = await open(browser, '/contact', { api: enforcing });
      await fillContact(page);
      await widgetReady(page);
      await page.click(SUBMIT);
      await waitForState(page, 'success');
      assert.equal(state.posts.length, 1);
      const sent = state.posts[0];
      assert.equal(tokenOf(sent), 'TOKEN_w0_0');
      assert.match(sent.fields._elapsed, /^\d+$/);
      assert.ok(Number(sent.fields._elapsed) > 0);
      assert.equal(sent.fields.name, 'Jane Doe');
      assert.equal(sent.fields.form_name, 'Contact form');
      assert.equal(sent.fields._gotcha, '');
      assert.match(sent.accept, /application\/json/);
      assert.equal(await page.inputValue('#name'), '', 'form should reset');
      const lead = await page.evaluate(() => (window.dataLayer || []).filter((e) => e && e.event === 'generate_lead'));
      assert.equal(lead.length, 1);
      assert.equal(lead[0].formName, 'contact');
      assert.equal(
        await page.evaluate(() => window.turnstile.widgets[0].resets),
        1,
        'token must be refreshed after use'
      );
      assert.equal(await page.isDisabled(SUBMIT), false);
      await context.close();
    }
  );

  await check('a second submit uses a fresh token, never the spent one', async () => {
    const { page, state, context } = await open(browser, '/contact', { api: enforcing });
    for (let i = 0; i < 2; i++) {
      await fillContact(page);
      await page.click(SUBMIT);
      const deadline = Date.now() + 8000;
      while (state.posts.length < i + 1 && Date.now() < deadline) await page.waitForTimeout(50);
      await page.waitForFunction((selector) => document.querySelector(selector).disabled === false, SUBMIT);
    }
    assert.equal(state.posts.length, 2);
    assert.equal(tokenOf(state.posts[0]), 'TOKEN_w0_0');
    assert.equal(tokenOf(state.posts[1]), 'TOKEN_w0_1');
    await context.close();
  });

  await check(
    'server rejects the token: its message is shown, typed values kept, widget reset, no lead event',
    async () => {
      const { page, state, context } = await open(browser, '/contact', {
        api: () => ({
          status: 403,
          json: {
            ok: false,
            error: "The spam check expired or didn't complete. Please try again, or call or text (616) 334-7159.",
            code: 'verification-rejected',
          },
        }),
      });
      await fillContact(page);
      await page.click(SUBMIT);
      await waitForState(page, 'error');
      assert.match(await statusText(page), /spam check expired/);
      assert.equal(await page.inputValue('#name'), 'Jane Doe', 'values must survive an error');
      assert.equal(await page.evaluate(() => window.turnstile.widgets[0].resets), 1);
      const lead = await page.evaluate(() => (window.dataLayer || []).filter((e) => e && e.event === 'generate_lead'));
      assert.equal(lead.length, 0);
      assert.equal(state.posts.length, 1);
      await context.close();
    }
  );

  await check('submitting before the token exists waits for it, then sends with the token', async () => {
    const { page, state, context } = await open(browser, '/contact', { tsDelay: 1500, api: enforcing });
    await fillContact(page);
    await page.click(SUBMIT);
    await page.waitForFunction(
      () => /spam check/.test(document.querySelector('[data-form-status]').textContent),
      null,
      {
        timeout: 3000,
      }
    );
    assert.equal(state.posts.length, 0, 'must not send before the token arrives');
    await waitForState(page, 'success');
    assert.equal(tokenOf(state.posts[0]), 'TOKEN_w0_0');
    await context.close();
  });

  await check('blocked Turnstile script: still submits (server decides) and explains the blocker', async () => {
    const { page, state, context } = await open(browser, '/contact', { script: 'block', api: enforcing });
    await fillContact(page);
    const started = Date.now();
    await page.click(SUBMIT);
    await waitForState(page, 'error');
    assert.ok(Date.now() - started < 3000, 'a blocked script must not cost the visitor the token wait');
    assert.equal(state.posts.length, 1);
    assert.equal('cf-turnstile-response' in state.posts[0].fields, false);
    assert.match(await statusText(page), /ad blocker or privacy filter/);
    assert.match(await statusText(page), /616\) 334-7159/);
    assert.equal(await page.inputValue('#message'), 'Breaker keeps tripping.');
    await context.close();
  });

  await check('blocked Turnstile script while the server is not enforcing: the lead still goes through', async () => {
    const { page, state, context } = await open(browser, '/contact', { script: 'block' });
    await fillContact(page);
    await page.click(SUBMIT);
    await waitForState(page, 'success');
    assert.equal(state.posts.length, 1);
    await context.close();
  });

  await check('a filter that answers api.js with an empty script is treated as a blocked script, at once', async () => {
    const { page, state, context } = await open(browser, '/contact', { script: 'empty', api: enforcing });
    await fillContact(page);
    await page.waitForTimeout(300);
    const started = Date.now();
    await page.click(SUBMIT);
    await waitForState(page, 'error');
    assert.ok(Date.now() - started < 3000, `waited ${Date.now() - started} ms on a script that can never work`);
    assert.match(await statusText(page), /ad blocker or privacy filter/);
    assert.equal(state.posts.length, 1);
    await context.close();
  });

  await check('one dropped request for the script does not disable the form: the next submit retries it', async () => {
    const { page, state, context } = await open(browser, '/contact', { script: 'fail-first', api: enforcing });
    await fillContact(page);
    await page.waitForFunction(() => document.querySelectorAll('script[src*="turnstile"]').length === 0);
    assert.equal(state.turnstileRequests, 1);
    await page.click(SUBMIT);
    await waitForState(page, 'success');
    assert.equal(state.turnstileRequests, 2);
    assert.equal(state.posts.length, 1, 'no token-less attempt first');
    assert.equal(tokenOf(state.posts[0]), 'TOKEN_w0_0');
    await context.close();
  });

  await check('widget setup error (hostname not allowed): submits without waiting, server decides', async () => {
    const { page, state, context } = await open(browser, '/contact', { tsMode: 'config-error' });
    await fillContact(page);
    await page.waitForTimeout(200);
    const started = Date.now();
    await page.click(SUBMIT);
    await waitForState(page, 'success');
    assert.ok(Date.now() - started < 3000, 'should not sit out the token wait after a setup error');
    assert.equal('cf-turnstile-response' in state.posts[0].fields, false);
    await context.close();
  });

  await check('widget setup error on an enforcing server: says the check hit a problem, not "ad blocker"', async () => {
    const { page, context } = await open(browser, '/contact', { tsMode: 'config-error', api: enforcing });
    await fillContact(page);
    await page.waitForTimeout(200);
    await page.click(SUBMIT);
    await waitForState(page, 'error');
    assert.match(await statusText(page), /hit a problem on this device/);
    assert.doesNotMatch(await statusText(page), /ad blocker/);
    await context.close();
  });

  await check('render() returning no widget is a failed widget, not a silent 10-second wait', async () => {
    const { page, state, context } = await open(browser, '/contact', { tsMode: 'render-undefined', api: enforcing });
    await fillContact(page);
    await page.waitForTimeout(300);
    const started = Date.now();
    await page.click(SUBMIT);
    await waitForState(page, 'error');
    assert.ok(Date.now() - started < 3000);
    assert.match(await statusText(page), /hit a problem on this device/);
    assert.equal(state.posts.length, 1);
    await context.close();
  });

  await check('a passing widget error is waited out: one request, with the token', async () => {
    const { page, state, context } = await open(browser, '/contact', { tsMode: 'transient-error', api: enforcing });
    await fillContact(page);
    await page.waitForTimeout(300);
    await page.click(SUBMIT);
    await waitForState(page, 'success');
    assert.equal(state.posts.length, 1, 'must not send a token-less request while Turnstile is retrying');
    assert.equal(tokenOf(state.posts[0]), 'TOKEN_w0_0');
    await context.close();
  });

  await check(
    'an error without the verification code shows the server message, whatever the widget state',
    async () => {
      const { page, context } = await open(browser, '/contact', {
        tsMode: 'config-error',
        api: () => ({ status: 403, json: { ok: false, error: 'Submission origin not allowed' } }),
      });
      await fillContact(page);
      await page.waitForTimeout(200);
      await page.click(SUBMIT);
      await waitForState(page, 'error');
      assert.equal(await statusText(page), 'Submission origin not allowed');
      await context.close();
    }
  );

  await check(
    'a check slower than the wait: clear advice, nothing typed is lost, and the late token is kept for the next press',
    async () => {
      const { page, state, context } = await open(browser, '/contact', { tsDelay: 11500, api: enforcing });
      await fillContact(page);
      await page.focus('#name');
      await widgetReady(page);
      await page.click(SUBMIT);
      await waitForState(page, 'error', 14000);
      assert.match(await statusText(page), /didn't finish in time/);
      assert.match(await statusText(page), /press the button again/);
      assert.doesNotMatch(await statusText(page), /refresh/i);
      assert.equal('cf-turnstile-response' in state.posts[0].fields, false);
      assert.equal(await page.inputValue('#message'), 'Breaker keeps tripping.');
      assert.equal(
        await page.evaluate(() => window.turnstile.widgets[0].resets),
        0,
        'no token went out, so the check in progress is left alone'
      );
      await page.waitForTimeout(2200);
      await page.click(SUBMIT);
      await waitForState(page, 'success');
      assert.equal(tokenOf(state.posts[1]), 'TOKEN_w0_0', 'the token that arrived late is used, not thrown away');
      await context.close();
    }
  );

  await check('interactive challenge: the visitor is told to tick the box and the submit waits for them', async () => {
    const { page, state, context } = await open(browser, '/contact', { tsMode: 'interactive', api: enforcing });
    await fillContact(page);
    await page.focus('#name');
    await widgetReady(page);
    await page.click(SUBMIT);
    await page.waitForFunction(
      () => /tick the "Verify you are human" box/.test(document.querySelector('[data-form-status]').textContent),
      null,
      {
        timeout: 3000,
      }
    );
    await page.waitForTimeout(10500);
    assert.equal(state.posts.length, 0, 'must keep waiting past the ordinary 10 s while the box is showing');
    await page.evaluate(() => window.__solve());
    await waitForState(page, 'success');
    assert.equal(state.posts.length, 1);
    assert.equal(tokenOf(state.posts[0]), 'TOKEN_w0_0');
    await context.close();
  });

  await check('a submit in the first moments after load is handled by the script, not a native POST', async () => {
    const { page, state, context } = await open(browser, '/fast-estimate');
    // No waiting: fill and press Enter immediately after DOMContentLoaded.
    await page.fill('#fe-name', 'Sam');
    await page.fill('#fe-phone', '6165550199');
    await page.fill('#fe-zip', '49010');
    const before = state.navigations;
    await page.press('#fe-zip', 'Enter');
    await waitForState(page, 'success', 15000);
    assert.equal(state.navigations, before, 'page must not navigate');
    assert.match(state.posts[0].accept, /application\/json/);
    assert.equal(state.posts[0].fields.form_name, 'Fast Estimate Request');
    await context.close();
  });

  await check('a 200 that is not our JSON is never shown as success', async () => {
    const { page, context } = await open(browser, '/contact', {
      api: () => ({ status: 200, html: '<html><body>Checking your browser…</body></html>' }),
    });
    await fillContact(page);
    await page.click(SUBMIT);
    await waitForState(page, 'error');
    assert.equal(await page.inputValue('#name'), 'Jane Doe');
    await context.close();
  });

  await check('required-field validation still blocks before anything is sent', async () => {
    const { page, state, context } = await open(browser, '/contact');
    await page.fill('#name', 'Jane');
    await page.click(SUBMIT);
    await waitForState(page, 'error');
    assert.equal(state.posts.length, 0);
    await context.close();
  });

  await check(
    'keyboard focus returns to the button after an error instead of dropping to the top of the page',
    async () => {
      const { page, context } = await open(browser, '/contact', {
        api: () => ({ status: 422, json: { ok: false, error: 'Please enter a valid email address.' } }),
      });
      await fillContact(page);
      await page.focus(SUBMIT);
      await page.keyboard.press('Enter');
      await waitForState(page, 'error');
      await page.waitForFunction((selector) => document.querySelector(selector).disabled === false, SUBMIT);
      assert.equal(
        await page.evaluate((selector) => document.activeElement === document.querySelector(selector), SUBMIT),
        true
      );
      await context.close();
    }
  );

  await check('reserved height matches the widget size at every width (no gap, no jump, no overflow)', async () => {
    for (const path of Object.keys(FORM_ACTIONS)) {
      for (const width of [320, 360, 390, 414, 700, 768, 950, 1024, 1280]) {
        const { page, context } = await open(browser, path, { viewport: { width, height: 900 } });
        const reserved = await page.evaluate(() => {
          const slot = document.querySelector('[data-turnstile-sitekey]');
          return { height: slot.getBoundingClientRect().height, slotWidth: slot.clientWidth };
        });
        await widgetReady(page);
        const rendered = await page.evaluate(() => {
          const slot = document.querySelector('[data-turnstile-sitekey]');
          return {
            size: slot.getAttribute('data-fake-size'),
            height: slot.getBoundingClientRect().height,
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        const label = `${path} at ${width}px (slot ${reserved.slotWidth}px)`;
        assert.equal(rendered.size, reserved.slotWidth < 300 ? 'compact' : 'flexible', label);
        assert.equal(reserved.height, rendered.size === 'compact' ? 140 : 65, `${label}: reserved height`);
        assert.equal(rendered.height, reserved.height, `${label}: the button must not move when the widget renders`);
        assert.ok(rendered.overflow <= 0, `${label}: overflows by ${rendered.overflow}px`);
        await context.close();
      }
    }
  });

  await check('the shipped CSP allows the Turnstile script (no CSP console errors)', async () => {
    const { page, state, context } = await open(browser, '/contact');
    await page.focus('#name');
    await widgetReady(page);
    const cspErrors = state.consoleErrors.filter((text) => /Content Security Policy/i.test(text));
    assert.deepEqual(cspErrors, []);
    await context.close();
  });

  await check('negative control: without the CSP entry the script is blocked', async () => {
    cspOverride = CSP.replaceAll(' https://challenges.cloudflare.com', '');
    try {
      const { page, state, context } = await open(browser, '/contact');
      await page.focus('#name');
      await page.waitForTimeout(800);
      const loaded = await page.evaluate(() => Boolean(window.turnstile));
      assert.equal(loaded, false, 'script should have been blocked by CSP');
      assert.ok(
        state.consoleErrors.some((text) => /Content Security Policy/i.test(text)),
        'expected a CSP violation'
      );
      await context.close();
    } finally {
      cspOverride = null;
    }
  });

  await browser.close();
  server.close();
  let failed = 0;
  for (const [status, name, detail] of results) {
    if (status === 'FAIL') failed++;
    console.log(`${status.padEnd(4)} ${name}${detail ? `\n       ${detail}` : ''}`);
  }
  console.log(
    failed ? `\n${failed} of ${results.length} browser checks FAILED` : `\nAll ${results.length} browser checks passed.`
  );
  process.exit(failed ? 1 : 0);
});
