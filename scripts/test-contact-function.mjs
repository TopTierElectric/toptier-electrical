// Tests for functions/api/contact.ts (and /api/health's verification flag).
//
// Runs the real Pages Function in Node with `fetch` mocked, so every
// decision the lead pipeline makes — verify, reject, flag, deliver, alert —
// is exercised without touching Resend, Twilio, or Cloudflare.
//
//   npm run test:contact-function
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { onRequestPost, screenSubmission } from '../functions/api/contact.ts';
import { onRequestGet as healthGet } from '../functions/api/health.ts';

const BASE_ENV = {
  RESEND_API_KEY: 're_test',
  TWILIO_ACCOUNT_SID: 'AC_test',
  TWILIO_AUTH_TOKEN: 'tok',
  TWILIO_FROM_NUMBER: '+15550000000',
  OWNER_PHONE: '+15551111111',
};
const TURNSTILE_ENV = { ...BASE_ENV, TURNSTILE_SECRET_KEY: 'secret', PUBLIC_TURNSTILE_SITE_KEY: 'sitekey' };
const CLEAN = {
  form_name: 'Contact form',
  name: 'Jane Doe',
  email: 'jane@example.com',
  phone: '616-555-0100',
  message: 'My breaker keeps tripping when the dryer runs. Can you take a look this week?',
  _elapsed: '9000',
};

const realFetch = globalThis.fetch;
const realError = console.error;
const realLog = console.log;

// Runs one submission through the function. `siteverify` is a list of
// responses (objects, or Error instances to simulate a network failure)
// consumed one per call.
async function submit(fields, { env = BASE_ENV, accept = 'application/json', origin, siteverify = [], raw } = {}) {
  const calls = { resend: [], twilio: [], siteverify: [] };
  const logs = [];
  const queue = [...siteverify];
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.resend.com/')) {
      calls.resend.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: 'email_1' }), { status: 200 });
    }
    if (target.startsWith('https://api.twilio.com/')) {
      calls.twilio.push(Object.fromEntries(new URLSearchParams(init.body)));
      return new Response('{}', { status: 201 });
    }
    if (target === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
      calls.siteverify.push(Object.fromEntries(new URLSearchParams(init.body)));
      const next = queue.shift() ?? { success: true };
      if (next instanceof Error) throw next;
      return new Response(JSON.stringify(next), { status: 200 });
    }
    throw new Error(`unexpected fetch: ${target}`);
  };
  console.error = (...args) => logs.push(args.join(' '));
  console.log = (...args) => logs.push(args.join(' '));

  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  const headers = new Headers();
  if (accept) headers.set('Accept', accept);
  if (origin) headers.set('Origin', origin);
  headers.set('CF-Connecting-IP', '203.0.113.9');
  const request = new Request('https://www.toptier-electrical.com/api/contact', {
    method: 'POST',
    headers,
    body: raw ?? form,
  });
  const pending = [];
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

// ---------- baseline ----------
test('clean submission is delivered with a text alert', async () => {
  const r = await submit(CLEAN);
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.calls.resend.length, 1);
  assert.equal(delivered(r).subject, 'Contact form from Jane Doe');
  assert.equal(delivered(r).reply_to, 'jane@example.com');
  assert.match(delivered(r).text, /Human verification: not configured/);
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

test('honeypot submission is silently dropped', async () => {
  const r = await submit({ ...CLEAN, _gotcha: 'http://spam.example' });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.calls.resend.length, 0);
  assert.equal(r.calls.twilio.length, 0);
  assert.ok(r.logs.some((line) => line.includes('honeypot')));
});

test('disallowed origin is rejected', async () => {
  const r = await submit(CLEAN, { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.equal(r.calls.resend.length, 0);
});

test('preview and production origins are accepted', async () => {
  for (const origin of ['https://www.toptier-electrical.com', 'https://abc123.toptier-electrical.pages.dev']) {
    const r = await submit(CLEAN, { origin });
    assert.equal(r.status, 200, origin);
  }
});

// ---------- required-field validation ----------
test('missing or invalid required fields return 422 and send nothing', async () => {
  const cases = [
    { ...CLEAN, name: '' },
    { ...CLEAN, email: '', phone: '' },
    { ...CLEAN, email: 'not-an-email' },
    { form_name: 'Contact form', name: 'Jane', email: 'jane@example.com' },
  ];
  for (const fields of cases) {
    const r = await submit(fields);
    assert.equal(r.status, 422, JSON.stringify(fields));
    assert.equal(r.json.ok, false);
    assert.equal(r.calls.resend.length, 0);
  }
});

// ---------- shape validation (visible, correctable errors) ----------
test('malformed fields are rejected with a visible error', async () => {
  const cases = [
    ['URL in name', { ...CLEAN, name: 'Visit https://spam.example now' }],
    ['www in phone', { ...CLEAN, phone: 'www.spam.example' }],
    ['URL in city', { ...CLEAN, city: 'http://spam.example' }],
    ['name too long', { ...CLEAN, name: 'x'.repeat(81) }],
    ['line break in phone', { ...CLEAN, phone: '616-555-0100\nBcc: victim@example.com' }],
    ['line break in name', { ...CLEAN, name: 'Jane\r\nSubject: hi' }],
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

test('angle brackets that are not markup are allowed', async () => {
  const r = await submit({
    ...CLEAN,
    message: 'Breaker labelled <20A> trips; wire is <3 years old and reads 118V > spec.',
  });
  assert.equal(r.status, 200);
  assert.equal(r.calls.resend.length, 1);
});

test('unknown form_name falls back so it cannot shape the subject or SMS', async () => {
  const r = await submit({ ...CLEAN, form_name: 'URGENT wire $5000 to' });
  assert.equal(delivered(r).subject, 'Contact form from Jane Doe');
  assert.match(r.calls.twilio[0].Body, /^New contact form: Jane Doe/);
});

test("every form's hidden form_name is on the accepted list", async () => {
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
  const r = await submit({ ...CLEAN, 'cf-turnstile-response': 'tok_abc' }, { env: TURNSTILE_ENV });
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
  for (const code of ['timeout-or-duplicate', 'invalid-input-response', 'missing-input-response']) {
    const r = await submit(
      { ...CLEAN, 'cf-turnstile-response': 'tok' },
      { env: TURNSTILE_ENV, siteverify: [{ success: false, 'error-codes': [code] }] }
    );
    assert.equal(r.status, 403, code);
    assert.match(r.json.error, /try again/i, code);
    assert.equal(r.calls.resend.length, 0, code);
    assert.equal(r.calls.siteverify.length, 1, `${code} must not be retried`);
  }
});

test('Turnstile: bad-request is a rejection, never a bypass', async () => {
  const r = await submit(
    { ...CLEAN, 'cf-turnstile-response': 'weird-token' },
    { env: TURNSTILE_ENV, siteverify: [{ success: false, 'error-codes': ['bad-request'] }] }
  );
  assert.equal(r.status, 403);
  assert.equal(r.calls.resend.length, 0);
});

test('Turnstile: a wrong secret must not cost the lead (delivered, flagged unverified)', async () => {
  const r = await submit(
    { ...CLEAN, 'cf-turnstile-response': 'tok' },
    { env: TURNSTILE_ENV, siteverify: [{ success: false, 'error-codes': ['invalid-input-secret'] }] }
  );
  assert.equal(r.status, 200);
  assert.equal(delivered(r).subject, '[Unverified] Contact form from Jane Doe');
  assert.match(delivered(r).text, /could not be checked/);
  assert.ok(r.logs.some((line) => line.includes('TURNSTILE_SECRET_KEY')));
});

test('Turnstile: an unreachable siteverify is retried once, then delivered unverified', async () => {
  const r = await submit(
    { ...CLEAN, 'cf-turnstile-response': 'tok' },
    { env: TURNSTILE_ENV, siteverify: [new Error('network down'), new Error('network down')] }
  );
  assert.equal(r.status, 200);
  assert.equal(r.calls.siteverify.length, 2);
  assert.equal(r.calls.siteverify[0].idempotency_key, r.calls.siteverify[1].idempotency_key);
  assert.equal(delivered(r).subject, '[Unverified] Contact form from Jane Doe');
});

test('Turnstile: internal-error is retried and can then pass', async () => {
  const r = await submit(
    { ...CLEAN, 'cf-turnstile-response': 'tok' },
    { env: TURNSTILE_ENV, siteverify: [{ success: false, 'error-codes': ['internal-error'] }, { success: true }] }
  );
  assert.equal(r.status, 200);
  assert.equal(r.calls.siteverify.length, 2);
  assert.equal(delivered(r).subject, 'Contact form from Jane Doe');
});

test('Turnstile: a secret without a site key does not enforce (and says so in the log)', async () => {
  const r = await submit(CLEAN, { env: { ...BASE_ENV, TURNSTILE_SECRET_KEY: 'secret' } });
  assert.equal(r.status, 200);
  assert.equal(r.calls.siteverify.length, 0);
  assert.equal(r.calls.resend.length, 1);
  assert.ok(r.logs.some((line) => line.includes('verification is OFF')));
});

test('Turnstile: validation errors do not spend the token', async () => {
  const r = await submit({ ...CLEAN, name: '', 'cf-turnstile-response': 'tok' }, { env: TURNSTILE_ENV });
  assert.equal(r.status, 422);
  assert.equal(r.calls.siteverify.length, 0);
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
    ['scheduling link', 'Grab a time on my calendar: https://calendly.com/someone/15min'],
    ['three links', 'See https://a.example https://b.example and https://c.example'],
    ['casino spam', 'Best online casino with free spins and a casino bonus for new players.'],
    ['three generic outreach phrases', 'I came across your website. We specialize in growth with a team of experts.'],
  ];
  for (const [label, message] of pitches) assertQuarantined(await flagged(message), label);
});

test('threat templates are flagged with a do-not-click caution', async () => {
  const r = await flagged('Your site uses copyrighted images. This is a DMCA notice, see the evidence here.');
  assertQuarantined(r, 'dmca');
  assert.match(delivered(r).text, /do not open links/);
});

test('degenerate and non-Latin content is flagged', async () => {
  assertQuarantined(await flagged('Jane Doe'), 'message equals name');
  assertQuarantined(await flagged('aGk3bXl4cWp3ZXJ0eXVpb3BsbQ'), 'unbroken token');
  assertQuarantined(
    await flagged('Здравствуйте, предлагаем продвижение вашего сайта в поисковых системах'),
    'cyrillic'
  );
  assertQuarantined(await flagged('Grеat оffer fоr yоur businеss tоday'), 'mixed-script words');
});

test('timing signal: under two seconds is flagged, slower is not', async () => {
  assertQuarantined(await submit({ ...CLEAN, _elapsed: '400' }), 'instant submit');
  assertClean(await submit({ ...CLEAN, _elapsed: '2500' }), 'human-speed submit');
  const noSignal = { ...CLEAN };
  delete noSignal._elapsed;
  assertClean(await submit(noSignal), 'missing timing alone is not enough to flag');
});

test('a flagged submission never triggers the customer auto-reply', async () => {
  const env = { ...BASE_ENV, SEND_CUSTOMER_CONFIRMATION: '1' };
  const spam = await submit({ ...CLEAN, message: 'SEO services to boost your Google rankings.' }, { env });
  assert.equal(spam.calls.resend.length, 1);
  const clean = await submit(CLEAN, { env });
  assert.equal(clean.calls.resend.length, 2);
  assert.deepEqual(clean.calls.resend[1].to, ['jane@example.com']);
});

test('a verified token does not exempt a sales pitch from flagging', async () => {
  const r = await submit(
    { ...CLEAN, message: 'We offer SEO services and link building for contractors.', 'cf-turnstile-response': 'tok' },
    { env: TURNSTILE_ENV }
  );
  assertQuarantined(r, 'verified human pitch');
  assert.match(delivered(r).text, /Human verification: passed/);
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
    'call me',
  ];
  for (const message of genuine) assertClean(await flagged(message), message);
});

test('phrase matching survives zero-width characters and earlier partial matches', () => {
  const zeroWidth = screenSubmission({
    name: 'A',
    message: 'We offer s\u200beo services and link\u00ad building today.',
    elapsedMs: 9000,
    expectTimingSignal: true,
  });
  assert.equal(zeroWidth.quarantined, true);
  const laterMatch = screenSubmission({
    name: 'A',
    message: 'xseo services first, then real seo services and link building.',
    elapsedMs: 9000,
    expectTimingSignal: true,
  });
  assert.equal(laterMatch.quarantined, true);
});

test('screenSubmission reports why it flagged', () => {
  const result = screenSubmission({
    name: 'Alex',
    message: 'We offer SEO services and link building. https://bit.ly/x',
    elapsedMs: 9000,
    expectTimingSignal: true,
  });
  assert.equal(result.quarantined, true);
  assert.ok(result.reasons.some((reason) => reason.includes('seo services')));
  assert.ok(result.reasons.some((reason) => reason.includes('bit.ly')));
});

test('a pitch typed into the name field of a message-less landing form is flagged', async () => {
  const r = await submit({
    form_name: 'Fast Estimate Request',
    name: 'SEO services and link building for you',
    phone: '6165550199',
    zip: '49010',
    service: 'Fast Estimate — Other / Not Sure',
    _elapsed: '9000',
  });
  assertQuarantined(r, 'pitch in name field');
});

test('"Seo" as a surname is not treated as a pitch', async () => {
  assertClean(await submit({ ...CLEAN, name: 'Min-jun Seo', message: 'Need two ceiling fans installed.' }), 'surname');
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

// ---------- /api/health ----------
test('health endpoint reports verification state without exposing keys', async () => {
  const state = async (env) => {
    const response = await healthGet({ request: new Request('https://www.toptier-electrical.com/api/health'), env });
    const text = await response.text();
    assert.doesNotMatch(text, /secret-value|site-value/);
    return JSON.parse(text).formVerification;
  };
  assert.equal(await state({}), 'off');
  assert.equal(await state({ TURNSTILE_SECRET_KEY: 'secret-value' }), 'site-key-missing');
  assert.equal(await state({ PUBLIC_TURNSTILE_SITE_KEY: 'site-value' }), 'secret-key-missing');
  assert.equal(
    await state({ TURNSTILE_SECRET_KEY: 'secret-value', PUBLIC_TURNSTILE_SITE_KEY: 'site-value' }),
    'enforcing'
  );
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
