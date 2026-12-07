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
//                                   https://www origin (path and query
//                                   preserved; 308 keeps a POST a POST).
//   2. Production .pages.dev URL  → 308 redirect to canonical www host.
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
const HSTS_VALUE = 'max-age=31536000';

interface MiddlewareContext {
  request: Request;
  next: () => Promise<Response>;
}

export const onRequest = async (context: MiddlewareContext): Promise<Response> => {
  const { request, next } = context;
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();

  // Apex host or plain-http on the www host: 308 to the canonical
  // https://www origin, preserving path and query. GSC showed both
  // http://www.toptier-electrical.com/ (450 impressions) and apex
  // variants indexed as separate URLs splitting signals.
  const proto = (request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '')).toLowerCase();
  if (host === 'toptier-electrical.com' || (host === 'www.toptier-electrical.com' && proto === 'http')) {
    const headers: Record<string, string> = {
      location: CANONICAL_ORIGIN + url.pathname + url.search,
      'cache-control': 'public, max-age=3600',
    };
    // public/_headers does not apply to Function responses, so without
    // this the apex never sends HSTS at all and a repeat visitor typing the
    // bare domain makes an unprotected first request every time. HSTS is
    // only honoured over https, so skip it for plain-http hits.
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
    const target = CANONICAL_ORIGIN + url.pathname + url.search;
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
