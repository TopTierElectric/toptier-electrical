// Tests for functions/_middleware.ts (canonical-host enforcement).
//
// Runs the real middleware in Node with a stand-in for the static-asset
// server. The path rules themselves are checked against the built site by
// scripts/check-redirect-resolution.mjs; this covers the host hop, and that
// the two combine into a single redirect.
//
//   npm run test:middleware
import assert from 'node:assert/strict';

import { onRequest } from '../functions/_middleware.ts';

const WWW = 'https://www.toptier-electrical.com';

// A tiny asset server: path redirects as [status, location], everything
// else is a page. Records what it was asked.
function assets(rules = {}) {
  const probes = [];
  return {
    probes,
    fetch: async (request) => {
      const url = new URL(request.url);
      probes.push({ url: request.url, method: request.method, redirect: request.redirect });
      const rule = rules[url.pathname];
      if (typeof rule === 'function') return rule(url);
      if (rule) {
        // Like Cloudflare: a rule without its own query keeps the request's.
        const target = new URL(rule[1], url);
        const location =
          target.origin === url.origin ? target.pathname + (target.search || url.search) + target.hash : target.href;
        return new Response(null, { status: rule[0], headers: { location } });
      }
      return new Response('page', { status: 200 });
    },
  };
}

const LEGACY = {
  '/electrician-ada': [301, '/electrician-ada-mi'],
  '/electrician-ada/': [301, '/electrician-ada-mi'],
  '/commercial/': [308, '/commercial'],
  '/google-reviews': [302, 'https://g.page/r/example/review'],
  '/a': [301, '/b'],
  '/b': [301, '/a'],
  '/h1': [301, '/h2'],
  '/h2': [301, '/h3'],
  '/h3': [301, '/h4'],
  '/h4': [301, '/h5'],
  '/spring-sale': [302, '/services'],
  '/parked': [307, '/contact'],
  '/rates': [301, '/services#pricing'],
  '/odd': () => new Response('page', { status: 200, headers: { location: '/elsewhere' } }),
};

async function run(url, { method = 'GET', headers = {}, env = { ASSETS: assets(LEGACY) } } = {}) {
  let passedThrough = false;
  const response = await onRequest({
    request: new Request(url, { method, headers }),
    env,
    next: async () => {
      passedThrough = true;
      return new Response('served', { status: 200, headers: { 'content-type': 'text/html' } });
    },
  });
  return { response, passedThrough, status: response.status, location: response.headers.get('location'), env };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('canonical host over https is served untouched', async () => {
  const r = await run(`${WWW}/services`);
  assert.equal(r.passedThrough, true);
  assert.equal(r.status, 200);
  assert.equal(r.env.ASSETS.probes.length, 0, 'no extra lookups on the canonical host');
});

test('apex: an ordinary page is one 308 to the same path on www, with HSTS', async () => {
  const r = await run('https://toptier-electrical.com/services?utm_source=gbp');
  assert.equal(r.status, 308);
  assert.equal(r.location, `${WWW}/services?utm_source=gbp`);
  assert.equal(r.response.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.equal(r.passedThrough, false);
});

test('apex: a legacy slug or trailing-slash URL goes straight to its final URL in one hop', async () => {
  const cases = [
    ['/electrician-ada', '/electrician-ada-mi'],
    ['/electrician-ada/', '/electrician-ada-mi'],
    ['/commercial/', '/commercial'],
    ['/electrician-ada?utm_source=citation', '/electrician-ada-mi?utm_source=citation'],
    ['/', '/'],
  ];
  for (const [from, to] of cases) {
    for (const origin of [
      'https://toptier-electrical.com',
      'http://toptier-electrical.com',
      'http://www.toptier-electrical.com',
    ]) {
      const r = await run(origin + from);
      assert.equal(r.status, 308, origin + from);
      assert.equal(r.location, WWW + to, origin + from);
    }
  }
});

test('the lookup is a HEAD that does not follow redirects, against the canonical origin', async () => {
  const r = await run('https://toptier-electrical.com/electrician-ada/');
  assert.deepEqual(r.env.ASSETS.probes[0], { url: `${WWW}/electrician-ada/`, method: 'HEAD', redirect: 'manual' });
});

test('plain http never gets HSTS (browsers ignore it there)', async () => {
  for (const url of ['http://toptier-electrical.com/x', 'http://www.toptier-electrical.com/x']) {
    const r = await run(url);
    assert.equal(r.status, 308, url);
    assert.equal(r.response.headers.get('strict-transport-security'), null, url);
  }
  const proxied = await run(`${WWW}/x`, { headers: { 'x-forwarded-proto': 'http' } });
  assert.equal(proxied.status, 308);
  assert.equal(proxied.location, `${WWW}/x`);
  assert.equal(proxied.response.headers.get('strict-transport-security'), null);
});

test('a POST, and anything under /api/, keeps its exact path', async () => {
  const post = await run('https://toptier-electrical.com/electrician-ada', { method: 'POST' });
  assert.equal(post.status, 308);
  assert.equal(post.location, `${WWW}/electrician-ada`);
  assert.equal(post.env.ASSETS.probes.length, 0);
  const api = await run('https://toptier-electrical.com/api/health');
  assert.equal(api.location, `${WWW}/api/health`);
  assert.equal(api.env.ASSETS.probes.length, 0);
});

test('off-site targets, loops and long chains fall back safely', async () => {
  const external = await run('https://toptier-electrical.com/google-reviews');
  assert.equal(external.location, `${WWW}/google-reviews`, 'an off-site rule is left to the canonical host');
  const loop = await run('https://toptier-electrical.com/a');
  assert.equal(loop.status, 308);
  assert.equal(loop.location, `${WWW}/b`);
  assert.equal(loop.env.ASSETS.probes.length, 2, 'a loop is noticed, not followed to the ceiling');
  const chain = await run('https://toptier-electrical.com/h1');
  assert.equal(chain.env.ASSETS.probes.length, 3, 'never more than three lookups');
  assert.equal(chain.location, `${WWW}/h4`);
});

test('a temporary path rule is not turned into a permanent redirect', async () => {
  for (const path of ['/spring-sale', '/parked']) {
    const r = await run(`https://toptier-electrical.com${path}`);
    assert.equal(r.status, 308);
    assert.equal(r.location, `${WWW}${path}`, 'the canonical host answers the temporary rule itself');
  }
});

test('HEAD requests are resolved like GETs, fragments survive, and only real redirects are followed', async () => {
  const head = await run('https://toptier-electrical.com/electrician-ada/', { method: 'HEAD' });
  assert.equal(head.location, `${WWW}/electrician-ada-mi`);
  const fragment = await run('https://toptier-electrical.com/rates');
  assert.equal(fragment.location, `${WWW}/services#pricing`);
  const notRedirect = await run('https://toptier-electrical.com/odd');
  assert.equal(notRedirect.location, `${WWW}/odd`, 'a 200 that happens to carry a Location header is a page');
});

test('the host redirect is cacheable for an hour on both branches', async () => {
  for (const url of ['https://toptier-electrical.com/services', 'https://toptier-electrical.pages.dev/services']) {
    const r = await run(url);
    assert.equal(r.response.headers.get('cache-control'), 'public, max-age=3600', url);
  }
});

test('a missing or failing asset server falls back to the plain host swap', async () => {
  const broken = { ASSETS: { fetch: async () => Promise.reject(new Error('boom')) } };
  for (const env of [null, {}, broken]) {
    const r = await run('https://toptier-electrical.com/electrician-ada/', { env });
    assert.equal(r.status, 308);
    assert.equal(r.location, `${WWW}/electrician-ada/`);
  }
});

test('production pages.dev alias: one 308 to the final URL, never indexed', async () => {
  const r = await run('https://toptier-electrical.pages.dev/electrician-ada/?x=1');
  assert.equal(r.status, 308);
  assert.equal(r.location, `${WWW}/electrician-ada-mi?x=1`);
  assert.match(r.response.headers.get('x-robots-tag'), /noindex/);
});

test('pages.dev robots.txt is Disallow-all on the alias and on previews', async () => {
  for (const host of ['toptier-electrical.pages.dev', 'abc123.toptier-electrical.pages.dev']) {
    const r = await run(`https://${host}/robots.txt`);
    assert.equal(r.status, 200, host);
    assert.equal(await r.response.text(), 'User-agent: *\nDisallow: /\n', host);
  }
});

test('preview deployments are served, tagged noindex', async () => {
  const r = await run('https://abc123.toptier-electrical.pages.dev/services');
  assert.equal(r.passedThrough, true);
  assert.equal(r.status, 200);
  assert.match(r.response.headers.get('x-robots-tag'), /noindex, nofollow/);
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
  console.error(`\n${failed} of ${tests.length} middleware tests failed.`);
  process.exit(1);
}
console.log(`\nMiddleware tests passed (${tests.length}).`);
