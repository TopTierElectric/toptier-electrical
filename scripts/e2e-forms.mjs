// Browser checks for the lead forms' page script (public/script.js).
//
// Serves the built site from dist/ with the real Content-Security-Policy
// from dist/_headers, and drives the four lead forms in Chromium with
// Cloudflare's api.js, /api/contact and /api/health replaced by local fakes.
// No form submission, email or request reaches the real site or any third
// party: every other outside request the pages make is aborted. (The
// browser may still try to open a connection for a page's preconnect hints;
// nothing is sent over one.)
//
// A build without a Turnstile site key has no widget on the forms, so the
// local server adds the mount point to the HTML it serves. If the build has
// the widget on some form pages but not all, that is a defect and the run
// stops. The script and stylesheet under test are the built ones.
//
// The fake widget does nothing on its own in "manual" mode: each check
// fires the token, error or challenge itself, so results do not depend on
// how fast the browser or this machine is. Long waits use a fake clock.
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

// Either every form page was built with the widget or none was.
const built = Object.keys(FORM_ACTIONS).filter((path) =>
  readFileSync(join(DIST, `${path.slice(1)}.html`), 'utf8').includes('data-turnstile-sitekey')
);
if (built.length !== 0 && built.length !== Object.keys(FORM_ACTIONS).length) {
  console.error(`The build has the Turnstile widget on ${built.join(', ')} but not on every form page.`);
  process.exit(1);
}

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
//   auto              a token 30 ms after each render or reset
//   manual            nothing happens until the check calls window.__ts.*
//   render-undefined  render() returns undefined
// Like the real widget it keeps a hidden cf-turnstile-response input in the
// slot, and leaves the old value there when a token expires.
const FAKE_TURNSTILE = `
window.turnstile = {
  widgets: [],
  render: function (el, opts) {
    if (window.__tsMode === 'render-undefined') return undefined;
    var w = { id: 'w' + this.widgets.length, el: el, opts: opts, resets: 0 };
    this.widgets.push(w);
    el.setAttribute('data-fake-size', opts.size);
    el.setAttribute('data-fake-theme', opts.theme);
    el.innerHTML = '<div style="height:' + (opts.size === 'compact' ? 140 : 65) + 'px;background:#eee">fake turnstile</div><input type="hidden" name="cf-turnstile-response">';
    this.issue(w);
    return w.id;
  },
  token: function (w) {
    var value = 'TOKEN_' + w.id + '_' + w.resets;
    w.el.querySelector('input').value = value;
    w.opts.callback(value);
  },
  issue: function (w) {
    var self = this;
    if ((window.__tsMode || 'auto') === 'auto') setTimeout(function () { self.token(w); }, 30);
  },
  reset: function (id) {
    var w = this.widgets.filter(function (x) { return x.id === id; })[0];
    w.resets++;
    this.issue(w);
  }
};
window.__ts = {
  w: function () { return window.turnstile.widgets[0]; },
  token: function () { window.turnstile.token(this.w()); },
  error: function (code) { return this.w().opts['error-callback'](code); },
  interactive: function () { this.w().opts['before-interactive-callback'](); },
  after: function () { this.w().opts['after-interactive-callback'](); },
  timeout: function () { this.w().opts['timeout-callback'](); },
  expire: function () { this.w().opts['expired-callback'](); },
  unsupported: function () { this.w().opts['unsupported-callback'](); }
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
// A server that enforces the check, like production once Turnstile is on.
const enforcing = (fields) => (fields['cf-turnstile-response'] ? ACCEPTED : VERIFICATION_MISSING);

// The two labels the page script keys its own advice on must be the ones
// the server really sends.
const serverSource = readFileSync(new URL('../functions/api/contact.ts', import.meta.url), 'utf8');
for (const code of ['verification-missing', 'verification-rejected']) {
  assert.ok(serverSource.includes(`'${code}'`), `functions/api/contact.ts no longer sends the code ${code}`);
}

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['ok', name]);
  } catch (error) {
    results.push(['FAIL', name, String(error.message || error).split('\n')[0]]);
  }
};

async function parsePost(request) {
  const form = await new Response(request.postDataBuffer(), {
    headers: { 'content-type': request.headers()['content-type'] },
  }).formData();
  return { fields: Object.fromEntries(form.entries()), tokens: form.getAll('cf-turnstile-response') };
}

// Opens a page with the fakes installed.
//   api(fields, n)  decides the /api/contact answer (default: accept)
//   health          what /api/health reports for formVerification; by
//                   default 'enforcing' when `api` is the enforcing server,
//                   else 'off'. 'unreachable' makes the request fail.
//   script          'ok' | 'block' | 'fail-first' | 'empty' for api.js
//   clock           install a fake clock (for checks that jump time)
async function open(
  browser,
  path,
  {
    viewport = { width: 1280, height: 900 },
    script = 'ok',
    tsMode = 'auto',
    api,
    apiDelay = 0,
    health,
    clock = false,
  } = {}
) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const state = { turnstileRequests: 0, healthRequests: 0, posts: [], consoleErrors: [], navigations: 0 };
  page.on('console', (msg) => {
    if (msg.type() === 'error') state.consoleErrors.push(msg.text());
  });
  page.on('framenavigated', () => state.navigations++);
  await page.addInitScript((mode) => {
    window.__tsMode = mode;
  }, tsMode);
  // Nothing but this server, and the three fakes below, is reachable.
  await page.route(
    (url) => url.origin !== BASE,
    (route) => route.abort()
  );
  await page.route('**/turnstile/v0/api.js*', async (route) => {
    state.turnstileRequests++;
    if (script === 'block') return route.abort('blockedbyclient');
    if (script === 'fail-first' && state.turnstileRequests === 1) return route.abort('internetdisconnected');
    if (script === 'empty') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_TURNSTILE });
  });
  await page.route('**/api/health', async (route) => {
    state.healthRequests++;
    const reported = health ?? (api === enforcing ? 'enforcing' : 'off');
    if (reported === 'unreachable') return route.abort('failed');
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, formVerification: reported }),
    });
  });
  await page.route('**/api/contact', async (route) => {
    const request = route.request();
    const post = await parsePost(request);
    state.posts.push({ ...post, accept: request.headers()['accept'] });
    const answer = api ? api(post.fields, state.posts.length) : ACCEPTED;
    if (apiDelay) await new Promise((resolve) => setTimeout(resolve, apiDelay));
    if (answer.html) return route.fulfill({ status: answer.status, contentType: 'text/html', body: answer.html });
    return route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.json) });
  });
  if (clock) await page.clock.install();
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
const statusState = (page) =>
  page.locator('form[data-enhanced-form] [data-form-status]').first().getAttribute('data-state');
const waitForState = (page, state, timeout = 8000) =>
  page.waitForFunction(
    (wanted) => document.querySelector('[data-form-status]').getAttribute('data-state') === wanted,
    state,
    { timeout }
  );
const waitForStatus = (page, pattern, timeout = 4000) =>
  page.waitForFunction(
    (source) => new RegExp(source).test(document.querySelector('[data-form-status]').textContent),
    pattern.source,
    { timeout }
  );
const widgetReady = (page, timeout = 6000) =>
  page.waitForFunction(() => window.turnstile && window.turnstile.widgets.length === 1, null, { timeout });
const buttonBack = (page) =>
  page.waitForFunction((selector) => document.querySelector(selector).disabled === false, SUBMIT);
const leads = (page) => page.evaluate(() => (window.dataLayer || []).filter((e) => e && e.event === 'generate_lead'));
const resets = (page) => page.evaluate(() => window.turnstile.widgets[0].resets);
// Fills the form and renders the (manual) widget, ready for a check to drive.
async function ready(browser, options) {
  const opened = await open(browser, '/contact', { tsMode: 'manual', api: enforcing, ...options });
  await fillContact(opened.page);
  await opened.page.focus('#name');
  await widgetReady(opened.page);
  return opened;
}

server.listen(PORT, async () => {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    // Keep the browser itself off the network too.
    args: ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run'],
  });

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

  await check('the Content-Security-Policy lets the widget script and its frame load', async () => {
    const directive = (name) => CSP.split(';').find((part) => part.trim().startsWith(`${name} `)) || '';
    assert.match(directive('script-src'), /https:\/\/challenges\.cloudflare\.com/);
    assert.match(directive('frame-src'), /https:\/\/challenges\.cloudflare\.com/);
  });

  await check('Turnstile script is not requested at load, only on interaction or after the delay', async () => {
    const { page, state, context } = await open(browser, '/contact');
    await page.waitForTimeout(600);
    assert.equal(state.turnstileRequests, 0, 'requested too early');
    assert.equal(state.healthRequests, 0, '/api/health is only asked when a submit has to wait');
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
      await page.waitForFunction(() => document.querySelector('[data-turnstile-sitekey] input').value !== '');
      await page.click(SUBMIT);
      await waitForState(page, 'success');
      assert.equal(state.posts.length, 1);
      const sent = state.posts[0];
      assert.deepEqual(sent.tokens, ['TOKEN_w0_0']);
      assert.match(sent.fields._elapsed, /^\d+$/);
      assert.ok(Number(sent.fields._elapsed) > 0);
      assert.equal(sent.fields.name, 'Jane Doe');
      assert.equal(sent.fields.form_name, 'Contact form');
      assert.equal(sent.fields._gotcha, '');
      assert.match(sent.accept, /application\/json/);
      assert.equal(await page.inputValue('#name'), '', 'form should reset');
      const lead = await leads(page);
      assert.equal(lead.length, 1);
      assert.equal(lead[0].formName, 'contact');
      assert.equal(await resets(page), 1, 'token must be refreshed after use');
      assert.equal(await page.isDisabled(SUBMIT), false);
      assert.equal(state.healthRequests, 0, 'a token was ready, so nothing had to be asked');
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
      await buttonBack(page);
    }
    assert.deepEqual(
      state.posts.map((post) => post.tokens),
      [['TOKEN_w0_0'], ['TOKEN_w0_1']]
    );
    await context.close();
  });

  await check(
    'server rejects the token: its message is shown, typed values kept, widget reset, no lead event',
    async () => {
      const { page, state, context } = await open(browser, '/contact', {
        health: 'enforcing',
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
      assert.equal(await resets(page), 1);
      assert.equal((await leads(page)).length, 0);
      assert.equal(state.posts.length, 1);
      await context.close();
    }
  );

  await check('submitting before the token exists waits for it, then sends with the token', async () => {
    const { page, state, context } = await ready(browser);
    await page.click(SUBMIT);
    await waitForStatus(page, /Running a quick spam check/);
    await page.waitForTimeout(400);
    assert.equal(state.posts.length, 0, 'must not send before the token arrives');
    assert.equal(await page.isDisabled(SUBMIT), true);
    await page.evaluate(() => window.__ts.token());
    await waitForState(page, 'success');
    assert.deepEqual(state.posts[0].tokens, ['TOKEN_w0_0']);
    assert.equal(state.healthRequests, 1);
    await context.close();
  });

  await check('three presses while waiting are one request and one lead', async () => {
    const { page, state, context } = await ready(browser);
    await page.focus('#city');
    await page.keyboard.press('Enter');
    await waitForStatus(page, /Running a quick spam check/);
    await page.keyboard.press('Enter');
    await page.evaluate(() => document.querySelector('form[data-enhanced-form]').requestSubmit());
    await page.evaluate(() => window.__ts.token());
    await waitForState(page, 'success');
    await page.waitForTimeout(200);
    assert.equal(state.posts.length, 1);
    assert.equal((await leads(page)).length, 1);
    await context.close();
  });

  await check(
    'an expired token is never sent: the submit waits for the fresh one and posts exactly one value',
    async () => {
      const { page, state, context } = await ready(browser);
      await page.evaluate(() => window.__ts.token());
      await page.evaluate(() => window.__ts.expire());
      // The widget's own hidden input still holds the expired value.
      assert.equal(await page.inputValue('[data-turnstile-sitekey] input'), 'TOKEN_w0_0');
      await page.click(SUBMIT);
      await waitForStatus(page, /Running a quick spam check/);
      await page.waitForTimeout(300);
      assert.equal(state.posts.length, 0, 'the expired token must not go out');
      await page.evaluate(() => {
        window.turnstile.widgets[0].resets = 7;
        window.__ts.token();
      });
      await waitForState(page, 'success');
      assert.deepEqual(state.posts[0].tokens, ['TOKEN_w0_7']);
      await context.close();
    }
  );

  await check('when no fresh token arrives the request goes out with none, not with the expired one', async () => {
    const { page, state, context } = await ready(browser, { clock: true });
    await page.evaluate(() => window.__ts.token());
    await page.evaluate(() => window.__ts.expire());
    await page.click(SUBMIT);
    await waitForStatus(page, /Running a quick spam check/);
    await page.clock.fastForward(10_500);
    await waitForState(page, 'error');
    assert.deepEqual(state.posts[0].tokens, [], "the stale value in the widget's own field must not be posted");
    await context.close();
  });

  await check('a page restored from the back/forward cache gets a fresh check', async () => {
    const { page, context } = await ready(browser);
    await page.evaluate(() => window.__ts.token());
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    assert.equal(await resets(page), 1);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })));
    assert.equal(await resets(page), 1);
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
    assert.deepEqual(state.posts[0].tokens, []);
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
    assert.deepEqual(state.posts[0].tokens, ['TOKEN_w0_0']);
    await context.close();
  });

  await check(
    'a widget error that cannot fix itself: every press is answered at once, with the right message',
    async () => {
      for (const code of ['110200', '400020', '200100']) {
        const { page, state, context } = await ready(browser);
        await page.evaluate((value) => window.__ts.error(value), code);
        for (let press = 1; press <= 2; press++) {
          const started = Date.now();
          await page.click(SUBMIT);
          await waitForState(page, 'error');
          assert.ok(Date.now() - started < 3000, `${code} press ${press} took ${Date.now() - started} ms`);
          assert.match(await statusText(page), /hit a problem on this device/, code);
          assert.doesNotMatch(await statusText(page), /ad blocker/, code);
          await buttonBack(page);
        }
        assert.equal(state.posts.length, 2);
        await context.close();
      }
    }
  );

  await check(
    'an unsupported browser and a render() that returns no widget are failed widgets, not silent waits',
    async () => {
      const unsupported = await ready(browser);
      await unsupported.page.evaluate(() => window.__ts.unsupported());
      let started = Date.now();
      await unsupported.page.click(SUBMIT);
      await waitForState(unsupported.page, 'error');
      assert.ok(Date.now() - started < 3000);
      assert.match(await statusText(unsupported.page), /hit a problem on this device/);
      await unsupported.context.close();

      const none = await open(browser, '/contact', { tsMode: 'render-undefined', api: enforcing });
      await fillContact(none.page);
      await none.page.waitForTimeout(300);
      started = Date.now();
      await none.page.click(SUBMIT);
      await waitForState(none.page, 'error');
      assert.ok(Date.now() - started < 3000);
      assert.match(await statusText(none.page), /hit a problem on this device/);
      assert.equal(none.state.posts.length, 1);
      await none.context.close();
    }
  );

  await check('a passing widget error is waited out: one request, with the token', async () => {
    const { page, state, context } = await ready(browser);
    await page.evaluate(() => window.__ts.error('300030'));
    await page.click(SUBMIT);
    await waitForStatus(page, /Running a quick spam check/);
    await page.waitForTimeout(500);
    assert.equal(state.posts.length, 0, 'must not send a token-less request while Turnstile is retrying');
    await page.evaluate(() => window.__ts.token());
    await waitForState(page, 'success');
    assert.equal(state.posts.length, 1);
    assert.deepEqual(state.posts[0].tokens, ['TOKEN_w0_0']);
    await context.close();
  });

  await check(
    'a widget error that never clears costs the wait once, not on every press, and recovers when a token comes',
    async () => {
      const { page, state, context } = await ready(browser, { clock: true });
      await page.evaluate(() => window.__ts.error('300030'));
      await page.click(SUBMIT);
      await waitForStatus(page, /Running a quick spam check/);
      assert.equal(state.posts.length, 0);
      await page.clock.fastForward(10_000);
      await waitForState(page, 'error');
      assert.match(await statusText(page), /hit a problem on this device/);
      await buttonBack(page);
      assert.equal(await resets(page), 1, 'the widget is given another try in the background');
      // The widget fails again after its reset.
      await page.evaluate(() => window.__ts.error('300030'));
      await page.click(SUBMIT);
      await waitForState(page, 'error');
      await buttonBack(page);
      assert.equal(state.posts.length, 2, 'the second press went out without another wait');
      // Then Turnstile recovers on its own.
      await page.evaluate(() => window.__ts.token());
      await page.click(SUBMIT);
      await waitForState(page, 'success');
      assert.equal(state.posts[2].tokens.length, 1);
      await context.close();
    }
  );

  await check(
    'an error without the verification code shows the server message, whatever the widget state',
    async () => {
      const { page, context } = await ready(browser, {
        api: () => ({ status: 403, json: { ok: false, error: 'This form can only be sent from our own website.' } }),
        health: 'enforcing',
      });
      await page.evaluate(() => window.__ts.error('110200'));
      await page.click(SUBMIT);
      await waitForState(page, 'error');
      assert.equal(await statusText(page), 'This form can only be sent from our own website.');
      await context.close();
    }
  );

  await check(
    'a check slower than the wait: clear advice, nothing typed is lost, and the late token is kept for the next press',
    async () => {
      const { page, state, context } = await ready(browser, { clock: true });
      await page.click(SUBMIT);
      await waitForStatus(page, /Running a quick spam check/);
      await page.clock.fastForward(9_000);
      assert.equal(state.posts.length, 0, 'still inside the wait');
      await page.clock.fastForward(1_500);
      await waitForState(page, 'error');
      assert.match(await statusText(page), /didn't finish in time/);
      assert.match(await statusText(page), /press the button again/);
      assert.doesNotMatch(await statusText(page), /refresh/i);
      assert.deepEqual(state.posts[0].tokens, []);
      assert.equal(await page.inputValue('#message'), 'Breaker keeps tripping.');
      await buttonBack(page);
      assert.equal(await resets(page), 0, 'no token went out, so the check in progress is left alone');
      await page.evaluate(() => window.__ts.token());
      await page.click(SUBMIT);
      await waitForState(page, 'success');
      assert.deepEqual(state.posts[1].tokens, ['TOKEN_w0_0'], 'the token that arrived late is used, not thrown away');
      await context.close();
    }
  );

  await check(
    'interactive challenge: the visitor is told to tick the box, the submit waits, and ticking it sends',
    async () => {
      const { page, state, context } = await ready(browser, { clock: true });
      await page.evaluate(() => window.__ts.interactive());
      await page.click(SUBMIT);
      await waitForStatus(page, /tick the "Verify you are human" box/);
      await page.clock.fastForward(60_000);
      assert.equal(state.posts.length, 0, 'must keep waiting past the ordinary 10 s while the box is showing');
      await page.evaluate(() => window.__ts.after());
      await waitForStatus(page, /Running a quick spam check/);
      await page.evaluate(() => window.__ts.token());
      await waitForState(page, 'success');
      assert.deepEqual(state.posts[0].tokens, ['TOKEN_w0_0']);
      await context.close();
    }
  );

  await check('interactive challenge: the two-minute limit is one limit, however often the box reappears', async () => {
    const { page, state, context } = await ready(browser, { clock: true });
    await page.click(SUBMIT);
    await waitForStatus(page, /Running a quick spam check/);
    await page.evaluate(() => window.__ts.interactive());
    await waitForStatus(page, /tick the "Verify you are human" box/);
    await page.clock.fastForward(100_000);
    assert.equal(state.posts.length, 0);
    await page.evaluate(() => window.__ts.interactive());
    await page.clock.fastForward(25_000);
    await waitForState(page, 'error');
    assert.equal(state.posts.length, 1, 'the wait ended 120 s after the box first appeared');
    assert.match(await statusText(page), /tick it, then press the button again/);
    await context.close();
  });

  await check('interactive challenge that times out unticked hands the button back at once, with advice', async () => {
    const { page, state, context } = await ready(browser, { clock: true });
    await page.evaluate(() => window.__ts.interactive());
    await page.click(SUBMIT);
    await waitForStatus(page, /tick the "Verify you are human" box/);
    await page.evaluate(() => window.__ts.timeout());
    await waitForState(page, 'error');
    assert.match(await statusText(page), /tick it, then press the button again/);
    await buttonBack(page);
    assert.equal(state.posts.length, 1);
    await context.close();
  });

  await check('widget on the page but the server is not asking for a token: nothing is held up', async () => {
    // What the page looks like when the secret is missing or was removed to
    // switch the check off: the box may be showing, or the widget erroring.
    for (const prepare of ['interactive', 'error', 'nothing']) {
      const { page, state, context } = await ready(browser, { api: undefined, health: 'secret-key-missing' });
      if (prepare === 'interactive') await page.evaluate(() => window.__ts.interactive());
      if (prepare === 'error') await page.evaluate(() => window.__ts.error('300030'));
      const started = Date.now();
      await page.click(SUBMIT);
      await waitForState(page, 'success');
      assert.ok(Date.now() - started < 3000, `${prepare}: held for ${Date.now() - started} ms`);
      assert.equal(state.posts.length, 1, prepare);
      await context.close();
    }
  });

  await check('if /api/health cannot be reached the page assumes a token is needed and waits for it', async () => {
    const { page, state, context } = await ready(browser, { health: 'unreachable' });
    await page.click(SUBMIT);
    await waitForStatus(page, /Running a quick spam check/);
    await page.waitForTimeout(700);
    assert.equal(state.posts.length, 0);
    await page.evaluate(() => window.__ts.token());
    await waitForState(page, 'success');
    assert.deepEqual(state.posts[0].tokens, ['TOKEN_w0_0']);
    await context.close();
  });

  await check(
    'a submit in the first moments after the script has run is handled by it, not a native POST',
    async () => {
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
    }
  );

  await check('a 200 that is not our JSON is never shown as success', async () => {
    const { page, context } = await open(browser, '/contact', {
      api: () => ({ status: 200, html: '<html><body>Checking your browser…</body></html>' }),
    });
    await fillContact(page);
    await page.click(SUBMIT);
    await waitForState(page, 'error');
    assert.equal(await page.inputValue('#name'), 'Jane Doe');
    assert.equal((await leads(page)).length, 0);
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
    'a second Enter that lands after a fast success does not replace the thank-you with an error',
    async () => {
      const { page, state, context } = await open(browser, '/contact', { api: enforcing });
      await fillContact(page);
      await widgetReady(page);
      await page.waitForFunction(() => document.querySelector('[data-turnstile-sitekey] input').value !== '');
      await page.focus('#city');
      await page.keyboard.press('Enter');
      await waitForState(page, 'success');
      await page.keyboard.press('Enter');
      await page.evaluate(() => document.querySelector('form[data-enhanced-form]').requestSubmit());
      await page.waitForTimeout(200);
      assert.equal(await statusState(page), 'success');
      assert.match(await statusText(page), /Thanks/);
      assert.equal(state.posts.length, 1);
      // Typing again re-arms the form.
      await page.fill('#name', 'Sam');
      await page.click(SUBMIT);
      await waitForState(page, 'error');
      assert.match(await statusText(page), /required fields/);
      await context.close();
    }
  );

  await check('keyboard focus returns to the button after an error, unless the visitor has moved on', async () => {
    const answer = () => ({ status: 422, json: { ok: false, error: 'Please enter a valid email address.' } });
    const back = await open(browser, '/contact', { api: answer });
    await fillContact(back.page);
    await back.page.focus(SUBMIT);
    await back.page.keyboard.press('Enter');
    await waitForState(back.page, 'error');
    await buttonBack(back.page);
    assert.equal(
      await back.page.evaluate((selector) => document.activeElement === document.querySelector(selector), SUBMIT),
      true
    );
    await back.context.close();

    const moved = await open(browser, '/contact', { api: answer, apiDelay: 500 });
    await fillContact(moved.page);
    await moved.page.focus(SUBMIT);
    await moved.page.keyboard.press('Enter');
    await moved.page.focus('#email');
    await waitForState(moved.page, 'error');
    await buttonBack(moved.page);
    assert.equal(
      await moved.page.evaluate(() => document.activeElement.id),
      'email',
      'focus must not be taken from a field'
    );
    await moved.context.close();
  });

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
