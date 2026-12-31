// Edge middleware for canonical-host enforcement.
//
// Without this, Cloudflare Pages exposes the site on the production
// .pages.dev URL (https://toptier-electrical.pages.dev) and any preview
// deploy URL (https://<hash>.toptier-electrical.pages.dev). Both serve
// identical content to the canonical https://www.toptier-electrical.com,
// which creates duplicate-content risk and leaks the deploy URL.
//
// Behavior:
//   1. Apex host, or plain http on www → 308 redirect to the canonical
//                                   https://www origin (query preserved;
//                                   308 keeps a POST a POST). For a GET the
//                                   redirect goes straight to the URL the
//                                   canonical host would end up serving, so
//                                   an old apex link to a legacy slug or a
//                                   trailing-slash URL costs one hop, not
//                                   two (see finalLocation below).
//                                   NOTE: as of 2026-12-31 production does
//                                   not reach this branch for the bare
//                                   domain: a redirect configured on the
//                                   Cloudflare zone answers it first (plain
//                                   host swap, so two hops for a legacy
//                                   URL). See docs/redirect_plan.md.
//   2. Production .pages.dev URL  → the same single 308 to the canonical host.
//   3. Preview .pages.dev URL     → serve normally, but tag with
//                                   X-Robots-Tag: noindex, nofollow so
//                                   QA reviewers can view the deploy
//                                   while crawlers stay out.
//   4. /robots.txt on any .pages.dev host → return Disallow: / so any
//                                           crawler that does sneak in
//                                           can't enumerate paths.
//   5. Canonical host (https://www) → pass through to static assets,
//                                   public/_redirects, and other Functions.

const CANONICAL_ORIGIN = 'https://www.toptier-electrical.com';
const PRODUCTION_PAGES_HOST = 'toptier-electrical.pages.dev';
// HSTS for the apex host itself. Deliberately without `includeSubDomains`
// or `preload`: sent from the apex, includeSubDomains would force HTTPS on
// every subdomain of toptier-electrical.com for a year, which is a decision
// for the domain owner (and a prerequisite to check before any preload-list
// submission), not something a redirect should switch on.
//
// In practice the owner has made that decision at the Cloudflare zone: the
// live bare-domain redirect is sent with the zone's own header
// (`max-age=15552000; includeSubDomains; preload`, seen 2026-12-31). The
// value below only applies if bare-domain traffic is ever routed to this
// code instead.
//
// Note for anyone considering the HSTS preload list: the `preload` token in
// public/_headers is sent by www only and has no effect on its own. Preload
// is judged on the bare domain, which would have to send
// `includeSubDomains; preload` itself and redirect http to https on the same
// host first.
const HSTS_VALUE = 'max-age=31536000';
// How many path redirects to follow when working out where a request on a
// non-canonical host will finally land. The redirect gate keeps real rules
// to one hop; this is only a ceiling.
const MAX_PATH_HOPS = 3;

interface MiddlewareEnv {
  ASSETS?: { fetch: (input: Request) => Promise<Response> };
}

interface MiddlewareContext {
  request: Request;
  next: () => Promise<Response>;
  env?: MiddlewareEnv;
}

// Where on the canonical host this request should be sent. The host hop
// alone would send https://toptier-electrical.com/old-slug/ to
// https://www.../old-slug/, which then redirects again. Instead the
// static-asset server (the engine that applies public/_redirects and the
// trailing-slash handling) is asked where the canonical host would send the
// path, and the answer is used as the one redirect target. public/_redirects
// stays the only place path rules live. Anything unexpected falls back to
// the plain host swap.
async function finalLocation(env: MiddlewareEnv | undefined, request: Request, url: URL): Promise<string> {
  const start = CANONICAL_ORIGIN + url.pathname + url.search;
  // Only for reads: a POST must arrive at the URL it was sent to, and
  // Function routes are not known to the asset server.
  if ((request.method !== 'GET' && request.method !== 'HEAD') || url.pathname.startsWith('/api/')) return start;
  if (!env || !env.ASSETS) return start;
  try {
    let current = start;
    const seen = new Set([current]);
    for (let hop = 0; hop < MAX_PATH_HOPS; hop++) {
      const probe = await env.ASSETS.fetch(new Request(current, { method: 'HEAD', redirect: 'manual' }));
      const location = probe.headers.get('location');
      // Only permanent hops are folded into this (permanent, cacheable)
      // redirect. A temporary rule is left for the canonical host to answer,
      // so it stays temporary.
      if ((probe.status !== 301 && probe.status !== 308) || !location) return current;
      const target = new URL(location, current);
      // A rule pointing off-site is left for the canonical host to apply.
      if (target.origin !== CANONICAL_ORIGIN || seen.has(target.href)) return current;
      seen.add(target.href);
      current = target.href;
    }
    return current;
  } catch {
    return start;
  }
}

export const onRequest = async (context: MiddlewareContext): Promise<Response> => {
  const { request, next, env } = context;
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();

  // Apex host or plain-http on the www host: 308 to the canonical
  // https://www origin, preserving path and query. GSC showed both
  // http://www.toptier-electrical.com/ (450 impressions) and apex
  // variants indexed as separate URLs splitting signals.
  const proto = (request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '')).toLowerCase();
  if (host === 'toptier-electrical.com' || (host === 'www.toptier-electrical.com' && proto === 'http')) {
    const headers: Record<string, string> = {
      location: await finalLocation(env, request, url),
      'cache-control': 'public, max-age=3600',
    };
    // public/_headers does not apply to Function responses, so without
    // this the apex never sends HSTS at all. Browsers only store the policy
    // from an https response, so it is sent when the apex is reached over
    // https (an https link, or a browser that tries https first) and
    // skipped for plain-http hits, where it would be ignored.
    if (proto === 'https') {
      headers['strict-transport-security'] = HSTS_VALUE;
    }
    return new Response(null, { status: 308, headers });
  }

  // Canonical host over https: serve normally.
  if (host === 'www.toptier-electrical.com') {
    return next();
  }

  // .pages.dev/robots.txt: serve a Disallow-all robots regardless of
  // whether the host is the production alias or a preview deploy.
  if (host.endsWith('.pages.dev') && url.pathname === '/robots.txt') {
    return new Response('User-agent: *\nDisallow: /\n', {
      status: 200,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'public, max-age=3600',
        'x-robots-tag': 'noindex, nofollow',
      },
    });
  }

  // Production .pages.dev alias: 308 redirect to canonical, preserving
  // path and query string.
  if (host === PRODUCTION_PAGES_HOST) {
    const target = await finalLocation(env, request, url);
    return new Response(null, {
      status: 308,
      headers: {
        location: target,
        'cache-control': 'public, max-age=3600',
        'x-robots-tag': 'noindex, nofollow',
      },
    });
  }

  // Preview deploy (<hash>.toptier-electrical.pages.dev): serve the
  // page so QA reviewers can verify the deploy, but block indexing.
  if (host.endsWith('.pages.dev')) {
    const response = await next();
    const headers = new Headers(response.headers);
    headers.set('x-robots-tag', 'noindex, nofollow');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  // Unknown host: pass through. Shouldn't happen given the routing
  // attached to this Pages project, but failing closed could break
  // health checks from monitoring tools that hit raw IPs.
  return next();
};
