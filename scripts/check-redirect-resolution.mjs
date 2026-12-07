// Post-build redirect resolution gate.
//
// scripts/check-redirects-cloudflare.mjs validates the *syntax* of
// public/_redirects. This gate validates *behaviour*: it simulates how
// Cloudflare Pages resolves a request (the _redirects rules in order,
// first match wins, then Pages' automatic HTML handling) against the
// built site in dist/ and fails when
//   - a redirect rule's source is a live page (the rule shadows it),
//   - a rule is shadowed by an earlier rule and can never fire,
//   - a rule ends in a 404, a loop, or a multi-hop chain,
//   - the trailing-slash form of a live page or of a legacy redirect
//     source does not reach its final URL in exactly one hop,
//   - an internal link, sitemap URL, canonical tag, or BreadcrumbList
//     item points at a URL that redirects or 404s.
//
// Run after `npm run build`: node scripts/check-redirect-resolution.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const DIST = process.argv[2] || 'dist';
const ORIGIN = 'https://www.toptier-electrical.com';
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

const rules = [];
readFileSync(join(DIST, '_redirects'), 'utf8')
  .split(/\r?\n/)
  .forEach((line, index) => {
    const text = line.trim();
    if (!text || text.startsWith('#')) return;
    const [from, to, status] = text.split(/\s+/);
    rules.push({ line: index + 1, from, to, status: Number(status || 302) });
  });

function matchRule(rule, path) {
  const fromSegments = rule.from.split('/');
  const pathSegments = path.split('/');
  const params = {};
  for (let i = 0; i < fromSegments.length; i++) {
    const segment = fromSegments[i];
    if (segment === '*') {
      params.splat = pathSegments.slice(i).join('/');
      return params;
    }
    if (i >= pathSegments.length) return null;
    if (segment.startsWith(':')) {
      if (pathSegments[i] === '') return null;
      params[segment.slice(1)] = pathSegments[i];
    } else if (segment !== pathSegments[i]) {
      return null;
    }
  }
  return fromSegments.length === pathSegments.length ? params : null;
}

function applyRule(rule, params) {
  return rule.to.replace(/:([A-Za-z_]+)/g, (whole, key) => (key in params ? params[key] : whole));
}

function step(path) {
  for (const rule of rules) {
    const params = matchRule(rule, path);
    if (params) {
      return { type: 'redirect', to: applyRule(rule, params), status: rule.status, via: `_redirects:${rule.line}` };
    }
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
  if (filePages.has(path) || dirIndexPages.has(path) || assetPaths.has(path)) return { type: '200' };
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
    if (/^https?:\/\//.test(result.to)) return { final: result.to, result: 'external', hops };
    if (seen.has(result.to)) return { final: result.to, result: 'LOOP', hops };
    seen.add(result.to);
    current = result.to;
  }
  return { final: current, result: 'TOO-MANY-HOPS', hops };
}

const errors = [];
const fail = (message) => errors.push(message);
const describe = (r) => (r.hops.length ? ` [${r.hops.join(' ; ')}]` : '');

// 1. Static rules: one hop to a live URL, not shadowing a page, not shadowed.
const staticRules = rules.filter((rule) => !rule.from.includes(':') && !rule.from.includes('*'));
for (const rule of staticRules) {
  const label = `_redirects:${rule.line} (${rule.from} -> ${rule.to})`;
  if (filePages.has(rule.from) || dirIndexPages.has(rule.from)) fail(`${label}: source is a live page`);
  const first = step(rule.from);
  if (first.type === 'redirect' && first.via !== `_redirects:${rule.line}`) {
    fail(`${label}: never fires, ${first.via} matches first`);
    continue;
  }
  const resolved = resolve(rule.from);
  if (resolved.result !== '200') fail(`${label}: ends in ${resolved.result}${describe(resolved)}`);
  else if (resolved.hops.length !== 1) fail(`${label}: ${resolved.hops.length}-hop chain${describe(resolved)}`);
}

// 2. Trailing-slash form of every legacy redirect source: one hop.
for (const rule of staticRules) {
  if (rule.from.endsWith('/') || /\.[a-z0-9]+$/i.test(rule.from)) continue;
  const resolved = resolve(`${rule.from}/`);
  if (resolved.result !== '200') fail(`${rule.from}/: ends in ${resolved.result}${describe(resolved)}`);
  else if (resolved.hops.length !== 1) fail(`${rule.from}/: ${resolved.hops.length}-hop chain${describe(resolved)}`);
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

// 4. Internal links, canonical tags, and BreadcrumbList items in built HTML.
const toPath = (url) => {
  if (url.startsWith(ORIGIN)) return url.slice(ORIGIN.length) || '/';
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//') || url.startsWith('#')) return null;
  return url.startsWith('/') ? url : null;
};
const mustBeDirect = (url, source) => {
  const path = toPath(url);
  if (path === null) return;
  const clean = decodeURI(path.split('#')[0].split('?')[0] || '/');
  const resolved = resolve(clean);
  if (resolved.result !== '200' || resolved.hops.length) {
    fail(`${source} -> ${clean}: ${resolved.result}${describe(resolved)}`);
  }
};

const htmlFiles = files.filter((file) => file.endsWith('.html'));
let linkCount = 0;
let breadcrumbCount = 0;
const reported = new Set();
const once = (url, source, kind) => {
  const key = `${kind}:${url}`;
  if (reported.has(key)) return;
  const before = errors.length;
  mustBeDirect(url, `${kind} in ${source}`);
  if (errors.length > before) reported.add(key);
};

for (const file of htmlFiles) {
  const page = relative(DIST, file);
  const html = readFileSync(file, 'utf8');

  for (const match of html.matchAll(/<a\b[^>]*?\bhref="([^"]*)"/g)) {
    linkCount++;
    once(match[1].replace(/&amp;/g, '&'), page, 'link');
  }

  const canonical = html.match(/<link\b[^>]*\brel="canonical"[^>]*>/);
  const canonicalHref = canonical && (canonical[0].match(/\bhref="([^"]+)"/) || [])[1];
  if (canonicalHref) once(canonicalHref, page, 'canonical');

  for (const match of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let data;
    try {
      data = JSON.parse(match[1]);
    } catch {
      continue;
    }
    const nodes = Array.isArray(data) ? data : [data];
    for (const node of nodes) {
      if (!node || node['@type'] !== 'BreadcrumbList' || !Array.isArray(node.itemListElement)) continue;
      for (const entry of node.itemListElement) {
        const item = typeof entry.item === 'string' ? entry.item : entry.item && entry.item['@id'];
        if (!item) continue;
        breadcrumbCount++;
        once(item, page, 'breadcrumb');
      }
    }
  }
}

// 5. Sitemap URLs.
let sitemapCount = 0;
for (const file of files.filter((f) => /sitemap-\d+\.xml$/.test(f))) {
  for (const match of readFileSync(file, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    sitemapCount++;
    if (!match[1].startsWith(ORIGIN)) fail(`sitemap URL off canonical origin: ${match[1]}`);
    else once(match[1], relative(DIST, file), 'sitemap');
  }
}

if (errors.length) {
  console.error(`Redirect resolution check failed (${errors.length}):`);
  errors.forEach((message) => console.error(`- ${message}`));
  process.exit(1);
}

console.log(
  `Redirect resolution check passed: ${rules.length} rules, ${filePages.size + dirIndexPages.size} pages, ` +
    `${linkCount} internal links, ${breadcrumbCount} breadcrumb items, ${sitemapCount} sitemap URLs — ` +
    'no chains, loops, shadowed rules, or links to redirected/missing URLs.'
);
