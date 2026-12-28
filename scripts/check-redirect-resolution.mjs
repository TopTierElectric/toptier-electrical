// Post-build redirect resolution gate.
//
// scripts/check-redirects-cloudflare.mjs validates the *syntax* of
// public/_redirects. This gate validates *behaviour* on the canonical host:
// it simulates how Cloudflare Pages resolves a request (the _redirects
// rules in order, first match wins, then Pages' automatic HTML handling)
// against the built site in dist/ and fails when
//   - a rule's source is a live page (the rule shadows it),
//   - a static rule is shadowed by an earlier rule and can never fire,
//   - a static rule, or a pattern rule with a fixed target, ends in a 404,
//     a loop, a multi-hop chain, or a non-canonical spelling of this site,
//   - a legacy source and its trailing-slash twin disagree on where they go,
//   - the trailing-slash form of a live page or of a legacy redirect
//     source does not reach its final URL in exactly one hop,
//   - an on-site URL in a link, form action, canonical or alternate link,
//     og:url, JSON-LD block, RSS feed or sitemap redirects, 404s, or is
//     written with a non-canonical host or scheme.
//
// Not covered: pattern rules whose target repeats a placeholder (such as
// /blog/:slug/ -> /blog/:slug) are only exercised through the real pages
// they match; sources that name a file (/sitemap.xml, /index.html, the
// legacy logo PNGs) have no trailing-slash twin; the host hop (apex, http,
// pages.dev to https://www) is functions/_middleware.ts, covered by
// scripts/test-middleware.mjs; Function routes are taken from functions/.
//
// Run after `npm run build`: node scripts/check-redirect-resolution.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const DIST = process.argv[2] || 'dist';
const FUNCTIONS = process.argv[3] || 'functions';
const ORIGIN = 'https://www.toptier-electrical.com';
// Every spelling of this site's own hosts. Only ORIGIN is canonical; the
// rest redirect, so they must not appear in links, canonicals or schema.
const OWN_HOST_RE = /^(?:https?:)?\/\/(?:www\.)?toptier-electrical\.(?:com|pages\.dev)(?::\d+)?(?=[/?#]|$)/i;
const MAX_HOPS = 10;

if (!existsSync(join(DIST, '_redirects'))) {
  console.error(`${DIST}/_redirects not found. Run the build first.`);
  process.exit(1);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(DIST);
const assetPaths = new Set(files.map((f) => '/' + relative(DIST, f).split('\\').join('/')));

// URL paths Cloudflare Pages serves with a 200:
//   /foo.html        -> served at /foo        (and /foo.html, /foo/ 308 to it)
//   /dir/index.html  -> served at /dir/       (and /dir 308s to /dir/)
//   /index.html      -> served at /
const filePages = new Set();
const dirIndexPages = new Set();
for (const asset of assetPaths) {
  if (!asset.endsWith('.html')) continue;
  if (asset === '/index.html') filePages.add('/');
  else if (asset.endsWith('/index.html')) dirIndexPages.add(asset.slice(0, -'index.html'.length));
  else filePages.add(asset.slice(0, -'.html'.length));
}

// Routes answered by Pages Functions (functions/api/health.ts -> /api/health).
// A file whose name starts with an underscore is middleware or a helper.
const functionRoutes = new Set();
if (existsSync(FUNCTIONS)) {
  for (const file of walk(FUNCTIONS)) {
    const route = '/' + relative(FUNCTIONS, file).split('\\').join('/');
    if (!/\.(?:ts|js|mjs|tsx|jsx)$/.test(route) || route.split('/').some((part) => part.startsWith('_'))) continue;
    functionRoutes.add(route.replace(/\.(?:ts|js|mjs|tsx|jsx)$/, '').replace(/\/index$/, '') || '/');
  }
}

// Compiles a _redirects source the way Cloudflare does: `*` matches
// anything (captured as :splat), `:name` matches one path segment.
function compileSource(from) {
  const names = [];
  const pattern = from
    .split(/(\*|:[A-Za-z]\w*)/)
    .map((part) => {
      if (part === '*') {
        names.push('splat');
        return '(.*)';
      }
      if (/^:[A-Za-z]\w*$/.test(part)) {
        names.push(part.slice(1));
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
  return { regex: new RegExp(`^${pattern}$`), names };
}

const rules = [];
readFileSync(join(DIST, '_redirects'), 'utf8')
  .split(/\r?\n/)
  .forEach((line, index) => {
    const text = line.trim();
    if (!text || text.startsWith('#')) return;
    const [from, to, status] = text.split(/\s+/);
    rules.push({ line: index + 1, from, to, status: Number(status || 302), ...compileSource(from) });
  });

function applyRule(rule, path) {
  const match = rule.regex.exec(path);
  if (!match) return null;
  const params = Object.fromEntries(rule.names.map((name, index) => [name, match[index + 1]]));
  return rule.to.replace(/:([A-Za-z]\w*)/g, (whole, key) => (key in params ? params[key] : whole));
}

const isExternal = (target) => /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//');
// A redirect target may carry a query or fragment; resolution continues
// from its path.
const pathOf = (target) => target.split('#')[0].split('?')[0] || '/';

function step(path) {
  for (const rule of rules) {
    const to = applyRule(rule, path);
    if (to === null) continue;
    // A 200 rule is a rewrite: the visitor is served content at this URL.
    if (rule.status === 200) return { type: '200' };
    return { type: 'redirect', to, status: rule.status, via: `_redirects:${rule.line}` };
  }
  if (path.endsWith('/index.html') && assetPaths.has(path)) {
    return { type: 'redirect', to: path.slice(0, -'index.html'.length), status: 308, via: 'pages-html-handling' };
  }
  if (path.endsWith('.html') && assetPaths.has(path)) {
    return { type: 'redirect', to: path.slice(0, -'.html'.length), status: 308, via: 'pages-html-handling' };
  }
  if (path !== '/' && path.endsWith('/') && !dirIndexPages.has(path) && filePages.has(path.slice(0, -1))) {
    return { type: 'redirect', to: path.slice(0, -1), status: 308, via: 'pages-html-handling' };
  }
  if (!path.endsWith('/') && !filePages.has(path) && dirIndexPages.has(`${path}/`)) {
    return { type: 'redirect', to: `${path}/`, status: 308, via: 'pages-html-handling' };
  }
  if (filePages.has(path) || dirIndexPages.has(path) || assetPaths.has(path) || functionRoutes.has(path)) {
    return { type: '200' };
  }
  return { type: '404' };
}

function resolve(path) {
  const hops = [];
  const seen = new Set([path]);
  let current = path;
  for (let i = 0; i < MAX_HOPS; i++) {
    const result = step(current);
    if (result.type !== 'redirect') return { final: current, result: result.type, hops };
    hops.push(`${current} -[${result.status} ${result.via}]-> ${result.to}`);
    // A target written as a full URL of this site is resolved like a path
    // when it is the canonical origin, and refused in any other spelling.
    let to = result.to;
    if (to === ORIGIN || to.startsWith(`${ORIGIN}/`)) to = to.slice(ORIGIN.length) || '/';
    else if (OWN_HOST_RE.test(to)) return { final: to, result: 'NON-CANONICAL-HOST', hops };
    if (isExternal(to)) return { final: to, result: 'external', hops };
    const next = pathOf(to);
    if (seen.has(next)) return { final: next, result: 'LOOP', hops };
    seen.add(next);
    current = next;
  }
  return { final: current, result: 'TOO-MANY-HOPS', hops };
}

const errors = [];
const fail = (message) => errors.push(message);
const describe = (r) => (r.hops.length ? ` [${r.hops.join(' ; ')}]` : '');
// A rule may end on a live URL of this site or leave the site entirely.
const endsWell = (resolved) => resolved.result === '200' || resolved.result === 'external';
// Where a redirect target written in a rule ends up.
function resolveTarget(to) {
  if (to === ORIGIN || to.startsWith(`${ORIGIN}/`)) return resolve(pathOf(to.slice(ORIGIN.length) || '/'));
  if (OWN_HOST_RE.test(to)) return { final: to, result: 'NON-CANONICAL-HOST', hops: [] };
  return resolve(pathOf(to));
}

// 1. Static rules: one hop to a live URL, not shadowing a page, not shadowed.
const staticRules = rules.filter((rule) => !rule.from.includes(':') && !rule.from.includes('*'));
const staticBySource = new Map(staticRules.map((rule) => [rule.from, rule]));
for (const rule of staticRules) {
  const label = `_redirects:${rule.line} (${rule.from} -> ${rule.to})`;
  if (filePages.has(rule.from) || dirIndexPages.has(rule.from)) fail(`${label}: source is a live page`);
  const first = step(rule.from);
  if (first.type === 'redirect' && first.via !== `_redirects:${rule.line}`) {
    fail(`${label}: never fires, ${first.via} matches first`);
    continue;
  }
  if (rule.status === 200) {
    // A rewrite: the content served here must itself be a plain 200.
    const served = resolve(pathOf(rule.to));
    if (served.result !== '200' || served.hops.length) {
      fail(`${label}: rewrite target is not a direct 200 (${served.result})${describe(served)}`);
    }
    continue;
  }
  const resolved = resolve(rule.from);
  if (!endsWell(resolved)) fail(`${label}: ends in ${resolved.result}${describe(resolved)}`);
  else if (resolved.hops.length !== 1) fail(`${label}: ${resolved.hops.length}-hop chain${describe(resolved)}`);
}

// 1b. Pattern rules with a fixed target: the target must be a live URL.
for (const rule of rules) {
  if (staticRules.includes(rule) || /:[A-Za-z]/.test(rule.to)) continue;
  const label = `_redirects:${rule.line} (${rule.from} -> ${rule.to})`;
  const offSite = isExternal(rule.to) && !OWN_HOST_RE.test(rule.to);
  const direct = offSite ? { result: 'external', hops: [] } : resolveTarget(rule.to);
  if (direct.result !== '200' && direct.result !== 'external') {
    fail(`${label}: target ends in ${direct.result}${describe(direct)}`);
  } else if (direct.hops.length) {
    fail(`${label}: target redirects again${describe(direct)}`);
  }
}

// 2. Trailing-slash form of every legacy redirect source: one hop, and to
//    the same place with the same status as the source without the slash.
for (const rule of staticRules) {
  if (rule.status === 200 || rule.from.endsWith('/') || /\.[a-z0-9]+$/i.test(rule.from)) continue;
  const resolved = resolve(`${rule.from}/`);
  if (!endsWell(resolved)) fail(`${rule.from}/: ends in ${resolved.result}${describe(resolved)}`);
  else if (resolved.hops.length !== 1) fail(`${rule.from}/: ${resolved.hops.length}-hop chain${describe(resolved)}`);
  const twin = staticBySource.get(`${rule.from}/`);
  if (twin && (twin.to !== rule.to || twin.status !== rule.status)) {
    fail(
      `_redirects:${twin.line}: ${twin.from} goes to ${twin.to} (${twin.status}) but ${rule.from} goes to ${rule.to} (${rule.status})`
    );
  }
}

// 3. Every live page: direct 200, and its slash/no-slash twin reaches it in one hop.
for (const page of filePages) {
  const direct = resolve(page);
  if (direct.result !== '200' || direct.hops.length)
    fail(`page ${page}: not a direct 200 (${direct.result})${describe(direct)}`);
  if (page === '/') continue;
  const twin = resolve(`${page}/`);
  if (twin.result !== '200' || twin.final !== page || twin.hops.length !== 1) {
    fail(`${page}/: expected one hop to ${page}, got ${twin.result} at ${twin.final}${describe(twin)}`);
  }
}
for (const page of dirIndexPages) {
  const direct = resolve(page);
  if (direct.result !== '200' || direct.hops.length) {
    fail(`directory index ${page}: not a direct 200 (${direct.result})${describe(direct)}`);
  }
}

// 4. On-site URLs referenced by the built pages, feeds and sitemaps.
//    Returns the site path for an on-site URL, null for anything else, and
//    reports own-domain URLs written with the wrong host or scheme.
const reported = new Set();
const counts = { link: 0, canonical: 0, 'social/alternate URL': 0, schema: 0, breadcrumb: 0, feed: 0, sitemap: 0 };
function checkUrl(rawUrl, source, kind) {
  const url = rawUrl.trim();
  let path;
  if (url.startsWith(`${ORIGIN}/`) || url === ORIGIN || /^https:\/\/www\.toptier-electrical\.com[?#]/.test(url)) {
    path = url.slice(ORIGIN.length) || '/';
  } else if (OWN_HOST_RE.test(url)) {
    counts[kind]++;
    const key = `${kind}:host:${url}`;
    if (!reported.has(key)) {
      reported.add(key);
      fail(`${kind} in ${source} -> ${url}: non-canonical host or scheme (redirects to ${ORIGIN})`);
    }
    return;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//') || !url.startsWith('/')) {
    return; // off-site, mailto:, tel:, a fragment, or a relative path
  } else {
    path = url;
  }
  counts[kind]++;
  const key = `${kind}:${path}`;
  if (reported.has(key)) return;
  let clean;
  try {
    clean = decodeURI(pathOf(path));
  } catch {
    reported.add(key);
    fail(`${kind} in ${source} -> ${path}: malformed URL (bad percent-encoding)`);
    return;
  }
  const resolved = resolve(clean);
  if (resolved.result !== '200' || resolved.hops.length) {
    reported.add(key);
    fail(`${kind} in ${source} -> ${clean}: ${resolved.result}${describe(resolved)}`);
  }
}

// Attribute value in any quoting style.
const attr = (tag, name) => {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3]).replace(/&amp;/g, '&') : null;
};

// Every string in a JSON-LD document that could be an on-site URL.
function walkJsonLd(node, visit, key = '', inBreadcrumb = false) {
  if (typeof node === 'string') visit(node, key, inBreadcrumb);
  else if (Array.isArray(node)) node.forEach((entry) => walkJsonLd(entry, visit, key, inBreadcrumb));
  else if (node && typeof node === 'object') {
    const types = [].concat(node['@type'] ?? []);
    const breadcrumb = inBreadcrumb || types.includes('BreadcrumbList');
    for (const [childKey, value] of Object.entries(node)) walkJsonLd(value, visit, childKey, breadcrumb);
  }
}

const htmlFiles = files.filter((file) => file.endsWith('.html'));
for (const file of htmlFiles) {
  const page = relative(DIST, file);
  const html = readFileSync(file, 'utf8');

  for (const match of html.matchAll(/<(a|area|form|link|meta)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi)) {
    const tag = match[0];
    const name = match[1].toLowerCase();
    if (name === 'a' || name === 'area') {
      const href = attr(tag, 'href');
      if (href !== null) checkUrl(href, page, 'link');
    } else if (name === 'form') {
      const action = attr(tag, 'action');
      if (action !== null) checkUrl(action, page, 'link');
    } else if (name === 'link') {
      const rel = (attr(tag, 'rel') || '').toLowerCase();
      const href = attr(tag, 'href');
      if (href === null) continue;
      if (rel === 'canonical') checkUrl(href, page, 'canonical');
      else if (rel === 'alternate' && attr(tag, 'hreflang')) checkUrl(href, page, 'social/alternate URL');
    } else if ((attr(tag, 'property') || '').toLowerCase() === 'og:url') {
      const content = attr(tag, 'content');
      if (content !== null) checkUrl(content, page, 'social/alternate URL');
    }
  }

  for (const match of html.matchAll(/<script\b[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try {
      data = JSON.parse(match[1]);
    } catch (error) {
      fail(`JSON-LD in ${page} does not parse: ${String(error.message).split('\n')[0]}`);
      continue;
    }
    walkJsonLd(data, (value, key, inBreadcrumb) => {
      // URL templates ("...?q={search_term_string}") are not URLs.
      if (value.includes('{') || /\s/.test(value)) return;
      checkUrl(value, page, inBreadcrumb && key === 'item' ? 'breadcrumb' : 'schema');
    });
  }
}

// 5. Feeds and sitemaps.
for (const file of files.filter((f) => /(?:^|[\\/])rss\.xml$/.test(f))) {
  const xml = readFileSync(file, 'utf8');
  for (const match of xml.matchAll(/<(?:link|guid)\b[^>]*>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)) {
    checkUrl(match[1], relative(DIST, file), 'feed');
  }
  for (const match of xml.matchAll(/<(?:atom:)?link\b[^>]*\bhref=["']([^"']+)["']/g)) {
    checkUrl(match[1].replace(/&amp;/g, '&'), relative(DIST, file), 'feed');
  }
}
for (const file of files.filter((f) => /sitemap-\d+\.xml$/.test(f))) {
  for (const match of readFileSync(file, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    if (!match[1].startsWith(ORIGIN)) fail(`sitemap URL off canonical origin: ${match[1]}`);
    checkUrl(match[1], relative(DIST, file), 'sitemap');
  }
}

// A check that looked at nothing has not passed.
const pageCount = filePages.size + dirIndexPages.size;
if (pageCount === 0) fail('no pages found in the build');
if (counts.link === 0) fail('no internal links found in the build');
if (counts.canonical === 0) fail('no canonical tags found in the build');
if (counts.breadcrumb === 0) fail('no BreadcrumbList items found in the build');
if (counts.sitemap === 0) fail('no sitemap URLs found in the build');

if (errors.length) {
  console.error(`Redirect resolution check failed (${errors.length}):`);
  errors.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}

console.log(
  `Redirect resolution check passed: ${rules.length} rules, ${pageCount} pages, ${counts.link} internal links, ` +
    `${counts.canonical} canonicals, ${counts['social/alternate URL']} og:url/hreflang URLs, ` +
    `${counts.breadcrumb} breadcrumb items, ${counts.schema} other schema URLs, ${counts.feed} feed URLs, ` +
    `${counts.sitemap} sitemap URLs. On the canonical host: no chains, loops, shadowed rules, or references to ` +
    'redirected, missing or non-canonical URLs.'
);
