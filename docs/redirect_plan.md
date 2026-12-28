# Redirect Plan

## Implemented in code

- **Host and protocol** canonicalization lives in `functions/_middleware.ts`: the apex host, plain-http requests and the production `pages.dev` alias are 308-redirected to `https://www.toptier-electrical.com` with the query preserved. The middleware runs before `_redirects`. For a GET it asks the static-asset server where the canonical host would send the path and redirects straight there, so `https://toptier-electrical.com/electrician-ada/` reaches `/electrician-ada-mi` in one hop instead of two. A POST and anything under `/api/` keep their exact path.
  - **Observed on production, 2026-12-28:** this works on the `pages.dev` alias (`toptier-electrical.pages.dev/testimonials/` reaches `/reviews` in one hop), but requests to the bare domain still take two hops (`toptier-electrical.com/electrician-ada/` -> `www.../electrician-ada/` -> `/electrician-ada-mi`). The same code serves both, so the bare-domain redirect is most likely being answered before the request reaches this middleware (for example by a redirect rule on the Cloudflare zone). Not confirmed: it needs a look at the zone's rules in the Cloudflare dashboard. Two hops still resolve correctly.
- **Path redirects** all live in `public/_redirects`, including the legacy blog-slug remaps (`/blog/electrical-safety-tips -> /blog/blog-electrical-safety`, etc.) and canonical consolidations (`/testimonials -> /reviews`, `/electrician-<city> -> /electrician-<city>-mi`). There are no page-level redirects in `src/pages`.
- **Trailing slashes**: `build.format: 'file'` emits only the no-slash form. Placeholder rules at the bottom of `_redirects` 301 `/foo/` to `/foo`.
- **Form responses**: `functions/api/contact.ts` answers a non-JavaScript form POST with a `303` to `/thank-you` on success, and with an inline error page (no redirect) on failure.

## Guardrails

- Keep single-hop redirects only. Every legacy source needs a trailing-slash twin that points straight at the same final URL with the same status, placed above the placeholder rules — otherwise `/old/` takes two hops (`/old/` -> `/old` -> final).
- Static rules go first, placeholder rules last (first match wins).
- Never add a rule whose source is a live page, and never keep a `dir/index.html` asset in `public/`: the `/:page/` rule strips the slash a directory index needs and produces a redirect loop.
- Internal links, form actions, canonical and hreflang tags, `og:url`, sitemap and feed entries, and URLs in JSON-LD must point at the final URL on `https://www.toptier-electrical.com`, never at a redirect source or at the apex/http form of the domain.
- `npm run check:redirects-cloudflare` validates rule syntax. `npm run check:redirect-resolution` (run after `npm run build`) simulates Cloudflare's path resolution on the canonical host against `dist/` and enforces the guardrails above. `npm run test:middleware` covers the host hop and that it combines with a path rule into one redirect. All three run in CI.
- Outside what these check: a zone-level **Always Use HTTPS** setting in Cloudflare would add its own `http -> https` hop on the same host before the middleware runs. Leave it off, or accept two hops for plain-http links.
