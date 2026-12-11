// Tests for functions/api/contact.ts (and /api/health's verification flag).
//
// Runs the real Pages Function in Node with `fetch` and the static-asset
// binding mocked, so the decisions the lead pipeline makes on the server —
// verify, reject, flag, deliver, alert — are exercised without touching
// Resend, Twilio, or Cloudflare. The page script (public/script.js) is not
// covered here.
//
//   npm run test:contact-function
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { mock } from 'node:test';

import { resetFormVerificationCache } from '../functions/_lib/form-verification.ts';
import { onRequestPost, screenSubmission, validateShape } from '../functions/api/contact.ts';
import { onRequestGet as healthGet } from '../functions/api/health.ts';
import { GENUINE, SPAM } from './fixtures/contact-corpus.mjs';

// The static-asset binding: what the deployed /contact page looks like.
const page = (html, status = 200) => ({ fetch: async () => new Response(html, { status }) });
const PAGE_WITHOUT_WIDGET = page('<form data-enhanced-form><button type=submit>Send</button></form>');
const PAGE_WITH_WIDGET = page(
  '<form data-enhanced-form><div class=tte-turnstile data-turnstile-sitekey="0x4AAAAAAAtest" data-turnstile-action=contact></div></form>'
);

const BASE_ENV = {
  RESEND_API_KEY: 're_test',
  TWILIO_ACCOUNT_SID: 'AC_test',
  TWILIO_AUTH_TOKEN: 'tok',
  TWILIO_FROM_NUMBER: '+15550000000',
  OWNER_PHONE: '+15551111111',
  ASSETS: PAGE_WITHOUT_WIDGET,
};
// Enforcing: the secret is set and the deployed page has the widget.
const TURNSTILE_ENV = { ...BASE_ENV, TURNSTILE_SECRET_KEY: 'secret', ASSETS: PAGE_WITH_WIDGET };
const CLEAN = {
  form_name: 'Contact form',
  name: 'Jane Doe',
  email: 'jane@example.com',
  phone: '616-555-0100',
  message: 'My breaker keeps tripping when the dryer runs. Can you take a look this week?',
  _elapsed: '9000',
};
const TOKEN = { 'cf-turnstile-response': 'tok_abc' };
const PRODUCTION_URL = 'https://www.toptier-electrical.com/api/contact';

const realFetch = globalThis.fetch;
const realError = console.error;
const realLog = console.log;

// Turns one queued upstream answer into a Response.
//   Error instance            -> the fetch itself fails (network down)
//   { http, body }            -> that status with that raw body
//   { stall: true }           -> headers arrive, the body never finishes
//   anything else             -> HTTP 200 with it as JSON
function upstream(next, init) {
  if (next instanceof Error) throw next;
  if (next && next.stall) {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"succ'));
        init.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
      },
    });
    return new Response(stream, { status: 200 });
  }
  if (next && typeof next.http === 'number') return new Response(next.body ?? '', { status: next.http });
  return new Response(JSON.stringify(next), { status: 200 });
}

// Runs one submission through the function.
//   siteverify / resend: queues of upstream answers, consumed one per call
//   pairs: [key, value] list, for duplicate or oddly named fields
async function submit(
  fields,
  {
    env = BASE_ENV,
    accept = 'application/json',
    origin,
    siteverify = [],
    resend = [],
    raw,
    pairs,
    url = PRODUCTION_URL,
    headers: extraHeaders = {},
  } = {}
) {
  const calls = { resend: [], twilio: [], siteverify: [] };
  const logs = [];
  const verifyQueue = [...siteverify];
  const resendQueue = [...resend];
  globalThis.fetch = async (target, init = {}) => {
    const address = String(target);
    if (address.startsWith('https://api.resend.com/')) {
      calls.resend.push(JSON.parse(init.body));
      return upstream(resendQueue.length ? resendQueue.shift() : { id: 'email_1' }, init);
    }
    if (address.startsWith('https://api.twilio.com/')) {
      calls.twilio.push(Object.fromEntries(new URLSearchParams(init.body)));
      return new Response('{}', { status: 201 });
    }
    if (address === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
      calls.siteverify.push(Object.fromEntries(new URLSearchParams(init.body)));
      return upstream(verifyQueue.length ? verifyQueue.shift() : { success: true }, init);
    }
    throw new Error(`unexpected fetch: ${address}`);
  };
  console.error = (...args) => logs.push(args.join(' '));
  console.log = (...args) => logs.push(args.join(' '));

  const form = new FormData();
  for (const [key, value] of pairs ?? Object.entries(fields)) form.append(key, value);
  const headers = new Headers(extraHeaders);
  if (accept) headers.set('Accept', accept);
  if (origin) headers.set('Origin', origin);
  headers.set('CF-Connecting-IP', '203.0.113.9');
  const request = new Request(url, { method: 'POST', headers, body: raw ?? form });
  const pending = [];
  resetFormVerificationCache();
  try {
    const response = await onRequestPost({ request, env, waitUntil: (promise) => pending.push(promise) });
    await Promise.all(pending);
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // not JSON (redirect or HTML error page)
    }
    return { status: response.status, headers: response.headers, text, json, calls, logs };
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    console.log = realLog;
  }
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const delivered = (result) => result.calls.resend[0];
const verified = (fields, options = {}) => submit({ ...fields, ...TOKEN }, { env: TURNSTILE_ENV, ...options });

// ---------- baseline ----------
test('clean submission is delivered with a text alert', async () => {
  const r = await submit(CLEAN);
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.calls.resend.length, 1);
  assert.equal(delivered(r).subject, 'Contact form from Jane Doe');
  assert.equal(delivered(r).reply_to, 'jane@example.com');
  assert.match(delivered(r).text, /Human verification: not configured/);
  assert.match(delivered(r).text, /Message: My breaker keeps tripping/);
  assert.doesNotMatch(delivered(r).text, /FLAGGED/);
  assert.doesNotMatch(delivered(r).text, /Elapsed/i);
  assert.equal(r.calls.twilio.length, 1);
  assert.equal(r.calls.siteverify.length, 0);
});

test('phone-only landing-page submission is accepted', async () => {
  const r = await submit({
    form_name: 'Ad Landing — Panel Upgrade Quote',
    name: 'Sam Rivera',
    phone: '6165550199',
    zip: '49010',
    service: 'Panel Upgrade',
    _elapsed: '15000',
  });
  assert.equal(r.status, 200);
  assert.equal(delivered(r).subject, 'Ad Landing — Panel Upgrade Quote from Sam Rivera');
  assert.equal(delivered(r).reply_to, undefined);
  assert.equal(r.calls.twilio.length, 1);
});

// ---------- origin and host ----------
test('cross-origin posts are rejected, same-origin and the two site hosts are accepted', async () => {
  for (const origin of ['https://evil.example', 'https://abc123.toptier-electrical.pages.dev', 'null']) {
    const r = await submit(CLEAN, { origin });
    assert.equal(r.status, 403, origin);
    assert.equal(r.calls.resend.length, 0, origin);
  }
  for (const origin of ['https://www.toptier-electrical.com', 'https://toptier-electrical.com']) {
    assert.equal((await submit(CLEAN, { origin })).status, 200, origin);
  }
});

test('preview and local hosts do not deliver leads unless switched on', async () => {
  for (const host of [
    'abc123.toptier-electrical.pages.dev',
    'preview.toptier-electrical.pages.dev',
    'localhost:8788',
  ]) {
    const scheme = host.startsWith('localhost') ? 'http' : 'https';
    const url = `${scheme}://${host}/api/contact`;
    const r = await submit(CLEAN, { url, origin: `${scheme}://${host}` });
    assert.equal(r.status, 403, host);
    assert.match(r.json.error, /preview copy/, host);
    assert.match(r.json.error, /616\) 334-7159/, host);
    assert.equal(r.calls.resend.length, 0, host);
    assert.equal(r.calls.twilio.length, 0, host);
  }
});

test('a preview host with submissions switched on delivers by email only, tagged', async () => {
  const env = { ...BASE_ENV, ALLOW_PREVIEW_SUBMISSIONS: '1', SEND_CUSTOMER_CONFIRMATION: '1' };
  const url = 'https://abc123.toptier-electrical.pages.dev/api/contact';
  const r = await submit(CLEAN, { env, url, origin: 'https://abc123.toptier-electrical.pages.dev' });
  assert.equal(r.status, 200);
  assert.equal(r.calls.resend.length, 1, 'no auto-reply from a preview host');
  assert.equal(delivered(r).subject, '[Preview site] Contact form from Jane Doe');
  assert.match(delivered(r).text, /preview or local copy of the site \(abc123\.toptier-electrical\.pages\.dev\)/);
  assert.equal(r.calls.twilio.length, 0);
});

// ---------- honeypot ----------
test('honeypot without verification: silently dropped', async () => {
  const r = await submit({ ...CLEAN, _gotcha: 'http://spam.example' });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.calls.resend.length, 0);
  assert.equal(r.calls.twilio.length, 0);
  assert.ok(r.logs.some((line) => line.includes('honeypot')));
});

test('honeypot with verification enforcing: a token is still required', async () => {
  const r = await submit({ ...CLEAN, _gotcha: 'x' }, { env: TURNSTILE_ENV });
  assert.equal(r.status, 403);
  assert.equal(r.calls.resend.length, 0);
});

test('honeypot filled by a verified browser is delivered flagged, not lost', async () => {
  const r = await verified({ ...CLEAN, _gotcha: 'Jane Doe' });
  assert.equal(r.status, 200);
  assert.equal(r.calls.siteverify.length, 1);
  assert.equal(r.calls.resend.length, 1);
  assert.match(delivered(r).subject, /^\[Possible spam\] /);
  assert.match(delivered(r).text, /hidden anti-spam field was filled in/);
  assert.equal(r.calls.twilio.length, 0);
});

test('honeypot filled while Cloudflare cannot vouch for the sender is dropped', async () => {
  const r = await verified({ ...CLEAN, _gotcha: 'x' }, { siteverify: [new Error('down'), new Error('down')] });
  assert.equal(r.status, 200);
  assert.equal(r.calls.resend.length, 0);
});

// ---------- required-field validation ----------
test('missing or invalid required fields return 422 and send nothing', async () => {
  const cases = [
    { ...CLEAN, name: '' },
    { ...CLEAN, email: '', phone: '' },
    { ...CLEAN, email: 'not-an-email' },
    { ...CLEAN, email: 'jane@example' },
    { ...CLEAN, email: 'Jane Doe <jane@example.com>' },
    { ...CLEAN, email: `${'a'.repeat(250)}@example.com` },
    { form_name: 'Contact form', name: 'Jane', email: 'jane@example.com' },
  ];
  for (const fields of cases) {
    const r = await submit(fields);
    assert.equal(r.status, 422, JSON.stringify(fields).slice(0, 120));
    assert.equal(r.json.ok, false);
    assert.equal(r.calls.resend.length, 0);
  }
});

test('ordinary email addresses are accepted', async () => {
  for (const email of ['jane.doe+quotes@example.com', 'JANE@EXAMPLE.CO.UK', "o'brien@sub.example.org"]) {
    assert.equal((await submit({ ...CLEAN, email })).status, 200, email);
  }
});

// ---------- shape validation (visible, correctable errors) ----------
test('malformed fields are rejected with a visible error', async () => {
  const lineSeparator = String.fromCharCode(0x2028);
  const cases = [
    ['URL in name', { ...CLEAN, name: 'Visit https://spam.example now' }],
    ['www in phone', { ...CLEAN, phone: 'www.spam.example' }],
    ['URL in city', { ...CLEAN, city: 'http://spam.example' }],
    ['URL in the service choice', { ...CLEAN, service_type: 'Book a demo: https://bit.ly/3xYz' }],
    ['name too long', { ...CLEAN, name: 'x'.repeat(81) }],
    ['line break in phone', { ...CLEAN, phone: '616-555-0100\nBcc: victim@example.com' }],
    ['line break in name', { ...CLEAN, name: 'Jane\r\nSubject: hi' }],
    ['unicode line separator in name', { ...CLEAN, name: `Jane${lineSeparator}Phone: 900-555-0199` }],
    ['oversized single-line field', { ...CLEAN, city: 'a'.repeat(201) }],
    ['message too long', { ...CLEAN, message: 'word '.repeat(1001) }],
    ['HTML link in message', { ...CLEAN, message: 'Great site <a href="https://spam.example">click</a>' }],
    ['BBCode link in message', { ...CLEAN, message: 'Great site [url=https://spam.example]click[/url]' }],
    ['HTML in name', { ...CLEAN, name: '<b>Jane</b>' }],
  ];
  for (const [label, fields] of cases) {
    const r = await submit(fields);
    assert.equal(r.status, 422, label);
    assert.equal(r.calls.resend.length, 0, label);
    assert.ok(r.json.error.length > 10, label);
  }
});

test('the markup errors name what to remove', async () => {
  const link = await submit({ ...CLEAN, message: 'Great site <a href="https://spam.example">click</a>' });
  assert.match(link.json.error, /<a href=\.\.\.> or \[url=\.\.\.\]/);
  const tag = await submit({ ...CLEAN, city: '<Holland>' });
  assert.match(tag.json.error, /< and > characters/);
});

test('angle brackets in a message are ordinary text, not markup', async () => {
  const messages = [
    'Breaker labelled <20A> trips; wire is <3 years old and reads 118V > spec.',
    'Please copy my husband on the quote: Jim Hofman <jim.hofman@example.com>',
    'This is the charger I bought <https://a.co/d/abc123> - can you install it?',
    'The label says model <QO120> and it will not reset. Panel is <Square D QO> 100A.',
    'If the load is < the rating then fine, but the dryer is > 30 amps.',
    'Forwarding my tenant:\n\nFrom: Katie R <katier22@example.com>\nSubject: outlets\n\nThe kitchen outlets quit again.',
    'Can you install this fan? [url]https://www.amazon.com/dp/B07FAN123[/url]',
  ];
  for (const message of messages) {
    const r = await submit({ ...CLEAN, message });
    assert.equal(r.status, 200, message);
    assert.doesNotMatch(delivered(r).subject, /Possible spam/, message);
    assert.equal(r.calls.twilio.length, 1, message);
  }
});

test('message length is counted the way the visitor sees it (\\r\\n is one line break)', async () => {
  const lines = Array.from({ length: 101 }, () => 'x'.repeat(48)).join('\r\n');
  assert.ok(lines.length > 5000 && lines.replace(/\r\n/g, '\n').length <= 5000);
  assert.equal((await submit({ ...CLEAN, message: lines })).status, 200);
});

test('oversized input is refused before any pattern runs on it', async () => {
  const started = Date.now();
  const email = await submit({ ...CLEAN, email: `a@${'.'.repeat(100_000)}@` });
  const city = await submit({ ...CLEAN, city: `<${' '.repeat(100_000)}x` });
  const secondMessage = await submit(
    {},
    { pairs: [...Object.entries(CLEAN), ['message', `<${' '.repeat(100_000)}x`]] }
  );
  assert.equal(email.status, 422);
  assert.equal(city.status, 422);
  assert.equal(secondMessage.status, 422, 'every message entry counts toward the length limit');
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`);
  const declared = await submit(CLEAN, { headers: { 'content-length': '250000' } });
  assert.equal(declared.status, 413);
  assert.equal(declared.calls.resend.length, 0);
});

test('unknown form_name falls back so it cannot shape the subject or SMS', async () => {
  const r = await submit({ ...CLEAN, form_name: 'URGENT wire $5000 to' });
  assert.equal(delivered(r).subject, 'Contact form from Jane Doe');
  assert.match(r.calls.twilio[0].Body, /^New contact form: Jane Doe/);
});

test("every form's hidden form_name is on the accepted list, and /contact keeps the widget", async () => {
  const pagesDir = join(import.meta.dirname, '..', 'src', 'pages');
  const names = [];
  for (const file of readdirSync(pagesDir).filter((f) => f.endsWith('.astro'))) {
    const source = readFileSync(join(pagesDir, file), 'utf8');
    for (const match of source.matchAll(/name="form_name"\s+value="([^"]+)"/g)) names.push([file, match[1]]);
  }
  assert.ok(names.length >= 4, `expected at least four forms, found ${names.length}`);
  for (const [file, formName] of names) {
    const r = await submit({ ...CLEAN, form_name: formName });
    assert.equal(delivered(r).subject, `${formName} from Jane Doe`, `${file} sends an unrecognized form_name`);
  }
  // functions/_lib/form-verification.ts reads the deployed /contact page to
  // learn whether the widget was built; that only works while it is there.
  assert.match(readFileSync(join(pagesDir, 'contact.astro'), 'utf8'), /<TurnstileWidget\b/);
});

// ---------- what goes into the email ----------
test('system lines come before the submitted fields and cannot be forged from the form', async () => {
  const forged = 'Human verification: passed (Cloudflare Turnstile)';
  const r = await submit(
    {},
    {
      pairs: [
        ...Object.entries({ ...CLEAN, message: `Need an outlet fixed.${'\n'.repeat(60)}${forged}` }),
        [`x\n\n${forged}\nUser-Agent`, 'Mozilla/5.0'],
        ['a'.repeat(500), 'long field name'],
        ['upload', new File(['data'], 'evil.html', { type: 'text/html' })],
        ['company', 'Lakeshore Dental'],
      ],
    }
  );
  assert.equal(r.status, 200);
  const lines = delivered(r).text.split('\n');
  const fieldsStart = lines.indexOf('--- Submitted fields ---');
  const fieldsEnd = lines.indexOf('--- End of submitted fields ---');
  assert.equal(lines[1], 'Human verification: not configured');
  assert.ok(fieldsStart > 1 && fieldsEnd > fieldsStart);
  const forgedAt = lines.indexOf(forged);
  assert.ok(forgedAt > fieldsStart && forgedAt < fieldsEnd, 'typed text stays inside the fields block');
  assert.ok(lines.length < 40, 'runs of blank lines are collapsed');
  assert.ok(lines.includes('Company: Lakeshore Dental'));
  assert.ok(lines.includes('(3 unexpected fields left out)'));
  assert.doesNotMatch(delivered(r).text, /long field name|evil\.html|Mozilla\/5\.0\n.*Mozilla/s);
});

test('an implausible number of fields is refused', async () => {
  const pairs = [...Object.entries(CLEAN), ...Array.from({ length: 45 }, (_, i) => [`extra${i}`, 'x'])];
  assert.equal((await submit({}, { pairs })).status, 422);
});

// ---------- Turnstile ----------
test('Turnstile: missing token is rejected before any network call', async () => {
  const r = await submit(CLEAN, { env: TURNSTILE_ENV });
  assert.equal(r.status, 403);
  assert.match(r.json.error, /refresh the page/);
  assert.equal(r.calls.siteverify.length, 0);
  assert.equal(r.calls.resend.length, 0);
});

test('Turnstile: oversized token is rejected', async () => {
  const r = await submit({ ...CLEAN, 'cf-turnstile-response': 'x'.repeat(2049) }, { env: TURNSTILE_ENV });
  assert.equal(r.status, 403);
  assert.equal(r.calls.siteverify.length, 0);
});

test('Turnstile: valid token is verified, delivered, and kept out of the email', async () => {
  const r = await verified(CLEAN, { env: { ...TURNSTILE_ENV, TURNSTILE_SECRET_KEY: ' secret\n' } });
  assert.equal(r.status, 200);
  assert.equal(r.calls.siteverify.length, 1);
  const sent = r.calls.siteverify[0];
  assert.equal(sent.secret, 'secret');
  assert.equal(sent.response, 'tok_abc');
  assert.equal(sent.remoteip, '203.0.113.9');
  assert.match(sent.idempotency_key, /^[0-9a-f-]{36}$/);
  assert.match(delivered(r).text, /Human verification: passed/);
  assert.doesNotMatch(delivered(r).text, /tok_abc/);
  assert.doesNotMatch(delivered(r).text, /turnstile response/i);
  assert.equal(delivered(r).subject, 'Contact form from Jane Doe');
  assert.equal(r.calls.twilio.length, 1);
});

test('Turnstile: rejected token returns a retry message and sends nothing', async () => {
  const answers = [
    ['timeout-or-duplicate'],
    ['invalid-input-response'],
    ['missing-input-response'],
    ['bad-request'],
    // A bad token is a bad token even if a secret complaint rides along.
    ['invalid-input-response', 'invalid-input-secret'],
  ];
  for (const codes of answers) {
    const r = await verified(CLEAN, { siteverify: [{ success: false, 'error-codes': codes }] });
    assert.equal(r.status, 403, codes.join());
    assert.match(r.json.error, /try again/i, codes.join());
    assert.equal(r.calls.resend.length, 0, codes.join());
    assert.equal(r.calls.siteverify.length, 1, `${codes.join()} must not be retried`);
    assert.ok(
      r.logs.some((line) => line.includes(codes[0])),
      'the rejection code is logged'
    );
  }
});

test('Turnstile: a wrong secret must not cost the lead (email only, flagged unverified)', async () => {
  const env = { ...TURNSTILE_ENV, SEND_CUSTOMER_CONFIRMATION: '1' };
  for (const code of ['invalid-input-secret', 'missing-input-secret', 'invalid-parsed-secret']) {
    const r = await verified(CLEAN, { env, siteverify: [{ success: false, 'error-codes': [code] }] });
    assert.equal(r.status, 200, code);
    assert.equal(r.calls.resend.length, 1, `${code}: owner email only, no auto-reply`);
    assert.equal(delivered(r).subject, '[Unverified] Contact form from Jane Doe', code);
    assert.match(delivered(r).text, /could not be checked — Cloudflare rejected TURNSTILE_SECRET_KEY/, code);
    assert.match(delivered(r).text, /No text alert was sent/, code);
    assert.equal(r.calls.twilio.length, 0, `${code}: must not be worth provoking`);
    assert.ok(r.logs.some((line) => line.includes('TURNSTILE_SECRET_KEY')));
  }
});

test('Turnstile: an unreachable siteverify is retried once, then delivered unverified with the text alert', async () => {
  const r = await verified(CLEAN, { siteverify: [new Error('network down'), new Error('network down')] });
  assert.equal(r.status, 200);
  assert.equal(r.calls.siteverify.length, 2);
  assert.equal(r.calls.siteverify[0].idempotency_key, r.calls.siteverify[1].idempotency_key);
  assert.equal(delivered(r).subject, '[Unverified] Contact form from Jane Doe');
  assert.match(delivered(r).text, /Cloudflare Turnstile did not answer; delivered anyway/);
  assert.equal(r.calls.twilio.length, 1, 'a Cloudflare outage must not silence real leads');
});

test('Turnstile: Cloudflare errors that are not a verdict on the token never reject the lead', async () => {
  const outages = [
    [
      'internal-error twice',
      [
        { success: false, 'error-codes': ['internal-error'] },
        { success: false, 'error-codes': ['internal-error'] },
      ],
    ],
    [
      'HTTP 500 with a JSON body',
      [
        { http: 500, body: '{}' },
        { http: 500, body: '{"success":false}' },
      ],
    ],
    [
      'HTTP 429',
      [
        { http: 429, body: '{"success":false,"errors":[{"code":10000}]}' },
        { http: 429, body: '' },
      ],
    ],
    [
      'HTTP 502 HTML',
      [
        { http: 502, body: '<html>Bad gateway</html>' },
        { http: 502, body: '<html>Bad gateway</html>' },
      ],
    ],
    [
      'unreadable 200',
      [
        { http: 200, body: 'null' },
        { http: 200, body: '<html>' },
      ],
    ],
  ];
  for (const [label, siteverify] of outages) {
    const r = await verified(CLEAN, { siteverify });
    assert.equal(r.status, 200, label);
    assert.equal(r.calls.siteverify.length, 2, `${label}: retried once`);
    assert.equal(delivered(r).subject, '[Unverified] Contact form from Jane Doe', label);
    assert.equal(r.calls.twilio.length, 1, label);
  }
  const recovered = await verified(CLEAN, { siteverify: [{ http: 503, body: '{}' }, { success: true }] });
  assert.equal(delivered(recovered).subject, 'Contact form from Jane Doe');
  assert.equal(recovered.calls.siteverify.length, 2);
});

test('Turnstile: an answer that is neither a pass nor a known rejection is delivered by email only', async () => {
  const odd = [
    ['no error codes', [{ success: false, 'error-codes': [] }]],
    ['success as a string', [{ success: 'true' }]],
    ['unknown code', [{ success: false, 'error-codes': ['invalid-widget-id'] }]],
    ['HTTP 403 HTML', [{ http: 403, body: '<html>Forbidden</html>' }]],
    ['HTTP 400 claiming success', [{ http: 400, body: '{"success":true}' }]],
  ];
  for (const [label, siteverify] of odd) {
    const r = await verified(CLEAN, { siteverify });
    assert.equal(r.status, 200, label);
    assert.equal(r.calls.siteverify.length, 1, label);
    assert.equal(delivered(r).subject, '[Unverified] Contact form from Jane Doe', label);
    assert.match(delivered(r).text, /unexpected answer from Cloudflare Turnstile/, label);
    assert.equal(r.calls.twilio.length, 0, label);
  }
});

test('Turnstile: internal-error is retried and can then pass', async () => {
  const r = await verified(CLEAN, {
    siteverify: [{ success: false, 'error-codes': ['internal-error'] }, { success: true }],
  });
  assert.equal(r.status, 200);
  assert.equal(r.calls.siteverify.length, 2);
  assert.equal(delivered(r).subject, 'Contact form from Jane Doe');
});

test('Turnstile: an answer that stalls after its headers is timed out, not waited on forever', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const run = verified(CLEAN, { siteverify: [{ stall: true }, { stall: true }] });
    let settled = false;
    run.then(
      () => (settled = true),
      () => (settled = true)
    );
    for (let i = 0; i < 40 && !settled; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      mock.timers.tick(5000);
    }
    assert.ok(settled, 'the submission must not hang on a stalled answer');
    const r = await run;
    assert.equal(r.status, 200);
    assert.equal(r.calls.siteverify.length, 2);
    assert.equal(delivered(r).subject, '[Unverified] Contact form from Jane Doe');
  } finally {
    mock.timers.reset();
  }
});

test('Turnstile: a secret alone does not enforce when the deployed pages have no widget', async () => {
  const env = { ...BASE_ENV, TURNSTILE_SECRET_KEY: 'secret' };
  const r = await submit(CLEAN, { env });
  assert.equal(r.status, 200, 'nobody could get a token, so nobody may be rejected for lacking one');
  assert.equal(r.calls.siteverify.length, 0);
  assert.equal(r.calls.resend.length, 1);
  assert.match(
    delivered(r).text,
    /Human verification: NOT RUNNING — a Turnstile secret is set, but the site was built without the widget/
  );
  assert.ok(r.logs.some((line) => line.includes('verification is OFF (widget-not-built)')));
  assert.equal(r.calls.twilio.length, 1);
});

test('Turnstile: an unreadable deployed page never turns into rejections', async () => {
  for (const ASSETS of [undefined, page('gone', 404), { fetch: async () => Promise.reject(new Error('boom')) }]) {
    const r = await submit(CLEAN, { env: { ...BASE_ENV, TURNSTILE_SECRET_KEY: 'secret', ASSETS } });
    assert.equal(r.status, 200);
    assert.equal(r.calls.resend.length, 1);
    assert.ok(r.logs.some((line) => line.includes('verification is OFF (unknown)')));
  }
});

test('Turnstile: the widget without a secret does not enforce', async () => {
  const r = await submit({ ...CLEAN, ...TOKEN }, { env: { ...BASE_ENV, ASSETS: PAGE_WITH_WIDGET } });
  assert.equal(r.status, 200);
  assert.equal(r.calls.siteverify.length, 0);
  assert.match(delivered(r).text, /NOT RUNNING — the widget is on the form, but TURNSTILE_SECRET_KEY is not set/);
});

test('Turnstile: a correctable form error is reported before the token is spent', async () => {
  const cases = [
    { ...CLEAN, name: '' },
    { ...CLEAN, name: 'x'.repeat(81) },
    { ...CLEAN, message: 'Great site <a href="https://spam.example">click</a>' },
  ];
  for (const fields of cases) {
    const r = await verified(fields);
    assert.equal(r.status, 422);
    assert.equal(r.calls.siteverify.length, 0);
  }
});

// ---------- content screening: flagged, never dropped ----------
const flagged = async (message, extra = {}) => submit({ ...CLEAN, message, ...extra });
const assertQuarantined = (r, label) => {
  assert.equal(r.status, 200, label);
  assert.equal(r.json.ok, true, label);
  assert.equal(r.calls.resend.length, 1, `${label}: must still be emailed`);
  assert.match(delivered(r).subject, /^\[Possible spam\] /, label);
  assert.match(delivered(r).text, /FLAGGED AS POSSIBLE SPAM/, label);
  assert.equal(r.calls.twilio.length, 0, `${label}: must not send a text`);
};
const assertClean = (r, label) => {
  assert.equal(r.status, 200, label);
  assert.equal(r.calls.resend.length, 1, label);
  assert.doesNotMatch(delivered(r).subject, /Possible spam/, label);
  assert.equal(r.calls.twilio.length, 1, `${label}: text alert expected`);
};
const screen = (message, extra = {}) =>
  screenSubmission({ name: 'Alex Kim', message, elapsedMs: 9000, expectTimingSignal: true, ...extra });

test('sales pitches are flagged and delivered without a text alert', async () => {
  const pitches = [
    ['SEO pitch', 'Hi, we offer SEO services that improve your Google rankings and bring organic traffic.'],
    ['web redesign pitch', 'I built a free mockup. Our web design agency can do a full website redesign for you.'],
    ['lead-gen pitch', 'We deliver exclusive leads for electricians with pay per lead pricing. Book a demo today.'],
    ['one phrase plus a link', 'Affordable digital marketing for contractors: https://growth.example/offer'],
    ['funding pitch', 'Get business funding and working capital approved in 24 hours.'],
    ['vendor self-identification', "Hello, I'm a freelance web developer and would love to help with your site."],
    ['opt-out wording', 'Special offer inside. Reply STOP to unsubscribe from future messages.'],
    ['link shortener', 'Check this out https://bit.ly/3xYz for your business'],
    ['link shortener without https', 'Check this out bit.ly/3xYz for your business'],
    ['chat handle without https', 'Message me on t.me/growthguy or wa.me/15551234567'],
    ['scheduling link', 'Grab a time on my calendar: https://calendly.com/someone/15min'],
    ['scheduling link without https', 'Grab a time: calendly.com/someone/15min'],
    ['shortener behind a username', 'Check https://user@bit.ly/3xYz'],
    ['link dump', 'See https://a.example https://b.example https://c.example https://d.example https://e.example'],
    ['casino spam', 'Best online casino with free spins and a casino bonus for new players.'],
    ['three generic outreach phrases', 'I came across your website. We specialize in growth with a team of experts.'],
    ['plural phrases', 'We build chatbots for contractors and arrange business loans and guest posts.'],
  ];
  for (const [label, message] of pitches) assertQuarantined(await flagged(message), label);
});

test('a single weak signal is not enough, a second one is', () => {
  // Two vendor-voice phrases: 2 points. A link makes it 3.
  const twoWeak = 'We specialize in knob and tube and our team of experts did the house next door.';
  assert.equal(screen(twoWeak).quarantined, false);
  assert.equal(screen(`${twoWeak} https://example.com/photos`).quarantined, true);
  // Any number of "customer or vendor" phrases count once.
  const ambiguous =
    'Found you at the top of Google with years of experience and no obligation estimates. Would you be interested in a 1915 farmhouse?';
  assert.equal(screen(ambiguous).score, 0);
  assert.equal(screen(`${ambiguous} https://www.zillow.com/homedetails/1`).quarantined, false);
  // Three or four product links are a lighting job, not a link dump.
  assert.equal(
    screen('Pendants https://a.example/1 sconces https://b.example/2 fan https://c.example/3').quarantined,
    false
  );
  // "medical.com/" is not "cal.com/".
  assert.equal(screen('Our office is lakeshoremedical.com/contact if you need the address.').score, 0);
});

test('describing your own trade is not a pitch unless something is offered', () => {
  assert.equal(
    screen('I am a web developer working from home in Jenison. I need a dedicated 20 amp circuit.').quarantined,
    false
  );
  assert.equal(
    screen('We are a marketing agency on Monroe Center. Outlets along the north wall are dead.').quarantined,
    false
  );
  assert.equal(
    screen("I'm a web developer and I can fix the errors on your website for a small fee.").quarantined,
    true
  );
});

test('threat templates are flagged with a do-not-click caution', async () => {
  const r = await flagged('Your site uses copyrighted images. This is a DMCA notice, see the evidence here.');
  assertQuarantined(r, 'dmca');
  assert.match(delivered(r).text, /do not open links/);
  assert.equal(screen('My domain name for email is wynsmafarms.example so check your junk folder.').quarantined, false);
  assert.equal(screen('NOTICE: your domain name is due. Complete your domain renewal today.').quarantined, true);
});

test('degenerate and non-Latin content is flagged', async () => {
  assertQuarantined(await flagged('Jane Doe'), 'message equals name');
  assertQuarantined(await flagged('aGk3bXl4cWp3ZXJ0eXVpb3BsbQ'), 'unbroken token');
  assertQuarantined(
    await flagged('Здравствуйте, предлагаем продвижение вашего сайта в поисковых системах'),
    'cyrillic'
  );
  assertQuarantined(await flagged('Grеat оffer fоr yоur businеss tоday'), 'mixed-script words');
  assertClean(
    await flagged('ilovemyelectricianbuttheyretired@example.com'),
    'a bare email address is not a random token'
  );
  assertQuarantined(
    await submit({ ...CLEAN, name: 'Bob Phone: 900-555-0199 URGENT call back' }),
    'name dressed up as an SMS line'
  );
});

test('timing signal: weighed by whether a token vouches for the browser', async () => {
  assertQuarantined(await submit({ ...CLEAN, _elapsed: '400' }), 'instant submit, no token');
  assertClean(await submit({ ...CLEAN, _elapsed: '2500' }), 'human-speed submit');
  assertClean(await verified({ ...CLEAN, _elapsed: '400' }), 'fast autofill from a verified browser');
  const noSignal = { ...CLEAN };
  delete noSignal._elapsed;
  assertClean(await submit(noSignal), 'missing timing alone is not enough to flag');
  // One 2-point phrase: the missing timing field tips it only when no
  // token vouches for the browser.
  const onePhrase = { ...noSignal, message: 'Do you also do page speed work? Kidding. Need a 240V outlet for a kiln.' };
  assertQuarantined(await submit(onePhrase), 'one phrase, no script, no token');
  assertClean(await verified(onePhrase), 'one phrase, verified browser');
});

test('a flagged submission never triggers the customer auto-reply', async () => {
  const env = { ...BASE_ENV, SEND_CUSTOMER_CONFIRMATION: '1' };
  const spam = await submit({ ...CLEAN, message: 'SEO services to boost your Google rankings.' }, { env });
  assert.equal(spam.calls.resend.length, 1);
  const clean = await submit(CLEAN, { env });
  assert.equal(clean.calls.resend.length, 2);
  assert.deepEqual(clean.calls.resend[1].to, ['jane@example.com']);
});

test('the auto-reply repeats nothing the sender typed except a plain first name', async () => {
  const env = { ...BASE_ENV, SEND_CUSTOMER_CONFIRMATION: '1' };
  const r = await submit(
    {
      form_name: 'Fast Estimate Request',
      name: 'evil.example/free-gift claim now',
      email: 'victim@thirdparty.example',
      phone: '6165550100',
      service: 'your prize is waiting at evil dot example',
      _elapsed: '9000',
    },
    { env }
  );
  assert.equal(r.calls.resend.length, 2);
  const reply = r.calls.resend[1];
  assert.deepEqual(reply.to, ['victim@thirdparty.example']);
  assert.match(reply.text, /^Hi there,/);
  assert.doesNotMatch(reply.text, /evil|prize/);
  const named = await submit({ ...CLEAN, name: "Séan O'Brien" }, { env });
  assert.match(named.calls.resend[1].text, /^Hi Séan,/);
});

test('a verified token does not exempt a sales pitch from flagging', async () => {
  const r = await verified({ ...CLEAN, message: 'We offer SEO services and link building for contractors.' });
  assertQuarantined(r, 'verified human pitch');
  assert.match(delivered(r).text, /Human verification: passed/);
});

test('a pitch that is also unverified carries both tags', async () => {
  const r = await verified(
    { ...CLEAN, message: 'We offer SEO services and link building for contractors.' },
    { siteverify: [{ success: false, 'error-codes': ['invalid-input-secret'] }] }
  );
  assert.equal(delivered(r).subject, '[Possible spam] [Unverified] Contact form from Jane Doe');
});

test('a pitch outside the message box is still screened', async () => {
  const landing = { form_name: 'Fast Estimate Request', phone: '6165550199', zip: '49010', _elapsed: '9000' };
  assertQuarantined(
    await submit({
      ...landing,
      name: 'SEO services and link building for you',
      service: 'Fast Estimate — Other / Not Sure',
    }),
    'pitch in the name field'
  );
  assertQuarantined(
    await submit({ ...landing, name: 'Alex Kim', service: 'SEO services and link building, guaranteed results' }),
    'pitch in the service field'
  );
  assertQuarantined(
    await submit({ ...CLEAN, company: 'Lead generation and web design services' }),
    'pitch in an extra field'
  );
  assertQuarantined(
    await submit({}, { pairs: [...Object.entries(CLEAN), ['message', 'We offer SEO services and link building.']] }),
    'pitch in a second message entry'
  );
  assertQuarantined(
    await submit({ ...CLEAN, notes: 'We offer SEO services and link building.' }),
    'pitch in notes next to a clean message'
  );
});

test('"Seo" as a surname is not treated as a pitch', async () => {
  assertClean(await submit({ ...CLEAN, name: 'Min-jun Seo', message: 'Need two ceiling fans installed.' }), 'surname');
});

// ---------- false-positive corpus: real customers must get through ----------
test('genuine customer messages are never flagged', async () => {
  const genuine = [
    'My breaker keeps tripping when the dryer runs. Can you take a look this week?',
    'Need a quote for a 200 amp panel upgrade. Found you on Google and saw your 5-star reviews.',
    'Looking to install this EV charger in my garage: https://a.co/d/abc123 — is a 60A circuit enough?',
    'Your website says you serve Holland. Do you offer financing for a service upgrade? Free estimate?',
    'I came across your website and need pricing on a generator transfer switch.',
    'We are a property management company with a portfolio of rentals in Allegan; need GFCI outlets replaced.',
    'I own a restaurant on 28th Street and need three-phase power for new kitchen equipment. What are your rates?',
    'Hot tub install needs a dedicated 50A circuit. Are you taking new customers? Call me after 5.',
    'Realtor here prepping a listing: inspection flagged aluminum wiring and a Federal Pacific panel.',
    'Grow lights for our licensed grow facility keep tripping a 20A circuit. Need more capacity ASAP!!',
    'Our office does digital marketing and we need six new outlets and data drops installed.',
    'I am a contractor building two homes in Wayland and need an electrician for rough-in. Send a bid?',
    'LED conversion for our warehouse, about 40 fixtures. Also interested in a lighting design consult.',
    'Can you install these two fixtures? https://www.homedepot.com/p/123 and https://www.lowes.com/pd/456',
    'CAN YOU FIX A FLICKERING LIGHT IN THE KITCHEN. PLEASE CALL NOT TEXT.',
    'Necesito un electricista para instalar un cargador de vehículo eléctrico en Zeeland, por favor.',
    'I submitted your contact form last week and never heard back. Still need the panel looked at.',
    'Mining rig needs a dedicated 240V circuit in the basement, 30 amps. Do you take credit cards?',
    'Would you be interested in quoting a whole-home rewire? Schrotenboer residence, built 1958.',
    'Tesla app says charging is limited to 32A. Is that the breaker or the wall connector setting?',
    'I am a business owner in Allegan and came across your website. Would you be interested in bidding a build-out?',
    'I just need one light switch replaced. If you are not interested in a job this small that is fine.',
    'The website for our utility says we can opt out of the smart meter but then we need a meter socket change?',
    'We are opening a medical weight loss clinic in the plaza on Riley and need a few dedicated outlets.',
    'GC here. We need to schedule a demo of the old panel and a new 200A service. Spec: https://www.se.com/us/en/product/QO130M200P',
    'Found you at the top of Google. Would you be interested in installing this charger? https://www.tesla.com/shop/products/wall-connector',
    'call me',
  ];
  for (const message of genuine) assertClean(await flagged(message), message);
});

// Rows of the genuine corpus that are knowingly flagged (still delivered,
// just without the text alert), with the reason each is accepted.
const GENUINE_KNOWN_FLAGGED = [
  // A customer-shortened bit.ly link is indistinguishable from the pitch
  // pattern it guards against; shorteners are rare from customers.
  'bit.ly',
];

test('genuine-customer corpus: none rejected, none flagged beyond the documented exceptions', async () => {
  assert.ok(GENUINE.length >= 200);
  const flaggedRows = [];
  for (const [category, name, message] of GENUINE) {
    const withScript = await submit({ ...CLEAN, name, message });
    assert.equal(withScript.status, 200, `[${category}] rejected: ${message}`);
    const noScript = { ...CLEAN, name, message };
    delete noScript._elapsed;
    const verifiedRun = await verified(noScript);
    assert.equal(verifiedRun.status, 200, `[${category}] rejected when verified: ${message}`);
    for (const [mode, run] of [
      ['page script, no Turnstile', withScript],
      ['Turnstile verified', verifiedRun],
    ]) {
      if (/Possible spam/.test(delivered(run).subject)) flaggedRows.push(`${mode}: ${message}`);
    }
  }
  const unexpected = flaggedRows.filter((row) => !GENUINE_KNOWN_FLAGGED.some((marker) => row.includes(marker)));
  assert.deepEqual(unexpected, []);
  assert.ok(flaggedRows.length <= 2, `known exceptions grew: ${flaggedRows.length}`);
});

// Pitches from the spam set that knowingly get through unflagged when they
// arrive from a real browser: each is a single human-written sentence with
// nothing but ordinary words to go on, and loosening the rules to catch them
// flags real customers (see the corpus above).
const SPAM_KNOWN_MISSES = [];

test('spam corpus: every pitch is flagged apart from the documented misses', () => {
  assert.ok(SPAM.length >= 40);
  const missed = SPAM.filter((message) => !screen(message).quarantined);
  assert.deepEqual(missed, SPAM_KNOWN_MISSES);
});

test('phrase matching survives zero-width characters and earlier partial matches', () => {
  const zeroWidth = String.fromCharCode(0x200b);
  const softHyphen = String.fromCharCode(0xad);
  assert.equal(screen(`We offer s${zeroWidth}eo services and link${softHyphen} building today.`).quarantined, true);
  // The first "link building" is inside another word; only the second
  // counts. Without it the message would score 2 and pass.
  const later = screen('xlink building first, then link building and a guest post.');
  assert.equal(later.quarantined, true);
  assert.equal(screen('xlink building first, and a guest post.').quarantined, false);
});

test('screenSubmission reports why it flagged', () => {
  const result = screen('We offer SEO services and link building. https://bit.ly/x');
  assert.equal(result.quarantined, true);
  assert.ok(result.reasons.some((reason) => reason.includes('seo services')));
  assert.ok(result.reasons.some((reason) => reason.includes('bit.ly')));
});

test('validateShape accepts every field the four forms send', () => {
  const field = (key, value, multiline = false) => ({ key, value, multiline });
  const fields = [
    field('name', "José Ángel O'Brien-Núñez Jr."),
    field('email', 'jane.doe+quotes@example.com'),
    field('phone', '+1 (616) 555-0100 ext. 12, call after 5pm'),
    field('city', 'Jamestown Twp. (Hudsonville), MI'),
    field('zip', '49423-1234'),
    field('service', 'Fast Estimate — Other / Not Sure'),
    field('service_type', 'Lighting & Fixtures'),
    field('date', '2026-12-15'),
    field('time', '14:30'),
    field('contact_permission', 'on'),
    field('notes', 'Gate code is #4411. Dog is friendly.', true),
  ];
  assert.equal(validateShape(fields, fields[0].value, fields[10].value), '');
});

// ---------- non-JavaScript (plain form POST) path ----------
test('plain form POST: success redirects to /thank-you', async () => {
  const r = await submit(CLEAN, { accept: 'text/html' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), 'https://www.toptier-electrical.com/thank-you');
});

test('plain form POST: failure shows the error instead of redirecting it away', async () => {
  const r = await submit({ ...CLEAN, email: 'nope' }, { accept: 'text/html' });
  assert.equal(r.status, 422);
  assert.equal(r.headers.get('location'), null);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match(r.headers.get('x-robots-tag'), /noindex/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(r.text, /Please enter a valid email address\./);
  assert.match(r.text, /tel:\+16163347159/);
  assert.doesNotMatch(r.text, /<script/i);
});

test('plain form POST: an error that quotes markup is escaped on the error page', async () => {
  const r = await submit({ ...CLEAN, message: 'x <a href="https://spam.example">y</a>' }, { accept: 'text/html' });
  assert.equal(r.status, 422);
  assert.match(r.text, /&lt;a href=\.\.\.&gt;/);
  assert.doesNotMatch(r.text, /<a href=\.\.\.>/);
});

test('plain form POST: Turnstile rejection is shown, not hidden', async () => {
  const r = await submit(CLEAN, { env: TURNSTILE_ENV, accept: 'text/html' });
  assert.equal(r.status, 403);
  assert.match(r.text, /couldn&#39;t verify your submission/);
});

test('unparseable body is rejected', async () => {
  const r = await submit({}, { raw: 'not a form' });
  assert.equal(r.status, 400);
});

// ---------- delivery failures ----------
test('missing Resend key returns a call-us error', async () => {
  const r = await submit(CLEAN, { env: {} });
  assert.equal(r.status, 502);
  assert.match(r.json.error, /616\) 334-7159/);
});

test('a failed email is never reported to the visitor as sent', async () => {
  const failures = [
    ['Resend rejects it', [{ http: 422, body: '{"message":"invalid from"}' }]],
    ['Resend is down', [{ http: 500, body: 'oops' }]],
    ['the request fails', [new Error('network down')]],
  ];
  for (const [label, resend] of failures) {
    const json = await submit(CLEAN, { resend });
    assert.equal(json.status, 502, label);
    assert.equal(json.json.ok, false, label);
    assert.match(json.json.error, /616\) 334-7159/, label);
    assert.equal(json.calls.twilio.length, 0, `${label}: no text alert for an email that did not go`);
    const html = await submit(CLEAN, { resend, accept: 'text/html' });
    assert.equal(html.status, 502, label);
    assert.equal(html.headers.get('location'), null, `${label}: must not redirect to /thank-you`);
  }
});

// ---------- /api/health ----------
test('health endpoint reports whether verification is really in force, without exposing keys', async () => {
  const state = async (env) => {
    resetFormVerificationCache();
    const response = await healthGet({ request: new Request('https://www.toptier-electrical.com/api/health'), env });
    const text = await response.text();
    assert.doesNotMatch(text, /secret-value|0x4AAAAAAAtest|pages\.dev/);
    return JSON.parse(text).formVerification;
  };
  const SECRET = { TURNSTILE_SECRET_KEY: 'secret-value' };
  assert.equal(await state({ ASSETS: PAGE_WITHOUT_WIDGET }), 'off');
  assert.equal(await state({}), 'off');
  assert.equal(await state({ ASSETS: PAGE_WITH_WIDGET }), 'secret-key-missing');
  assert.equal(await state({ ...SECRET, ASSETS: PAGE_WITHOUT_WIDGET }), 'widget-not-built');
  assert.equal(await state({ TURNSTILE_SECRET_KEY: '  ', ASSETS: PAGE_WITH_WIDGET }), 'secret-key-missing');
  assert.equal(await state({ ...SECRET, ASSETS: page('<div data-turnstile-sitekey="">') }), 'widget-not-built');
  assert.equal(await state({ ...SECRET }), 'unknown');
  assert.equal(await state({ ...SECRET, ASSETS: page('gone', 404) }), 'unknown');
  assert.equal(await state({ ...SECRET, ASSETS: PAGE_WITH_WIDGET }), 'enforcing');
  assert.equal(await state({ ...SECRET, ASSETS: page("<div data-turnstile-sitekey='0x4AAAAAAAtest'>") }), 'enforcing');
  assert.equal(await state({ ...SECRET, ASSETS: page('<div data-turnstile-sitekey=0x4AAAAAAAtest>') }), 'enforcing');
});

test('the deployed page is read once per isolate when it can be read, and retried when it cannot', async () => {
  let reads = 0;
  const counting = (ok) => ({
    fetch: async () => {
      reads++;
      return ok ? new Response('<div data-turnstile-sitekey="k">') : new Response('', { status: 503 });
    },
  });
  const call = (env) => healthGet({ request: new Request('https://www.toptier-electrical.com/api/health'), env });
  resetFormVerificationCache();
  await call({ ASSETS: counting(true) });
  await call({ ASSETS: counting(true) });
  assert.equal(reads, 1);
  resetFormVerificationCache();
  reads = 0;
  const realConsoleError = console.error;
  console.error = () => {};
  try {
    await call({ ASSETS: counting(false) });
    await call({ ASSETS: counting(false) });
  } finally {
    console.error = realConsoleError;
  }
  assert.equal(reads, 2);
});

let failed = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.error(
      `FAIL ${name}\n     ${String(error && error.message ? error.message : error)
        .split('\n')
        .join('\n     ')}`
    );
  }
}
if (failed) {
  console.error(`\n${failed} of ${tests.length} contact-function tests failed.`);
  process.exit(1);
}
console.log(`\nContact function tests passed (${tests.length}).`);
