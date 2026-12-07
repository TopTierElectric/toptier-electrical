# Redirect Plan

## Implemented in code

- **Host and protocol** canonicalization lives in `functions/_middleware.ts`: the apex host and plain-http requests are 308-redirected to `https://www.toptier-electrical.com` with path and query preserved. The middleware runs before `_redirects`.
- **Path redirects** all live in `public/_redirects`, including the legacy blog-slug remaps (`/blog/electrical-safety-tips -> /blog/blog-electrical-safety`, etc.) and canonical consolidations (`/testimonials -> /reviews`, `/electrician-<city> -> /electrician-<city>-mi`). There are no page-level redirects in `src/pages`.
- **Trailing slashes**: `build.format: 'file'` emits only the no-slash form. Placeholder rules at the bottom of `_redirects` 301 `/foo/` to `/foo`.
- **Form responses**: `functions/api/contact.ts` answers a non-JavaScript form POST with a `303` to `/thank-you` on success, and with an inline error page (no redirect) on failure.

## Guardrails

- Keep single-hop redirects only. Every legacy source needs a trailing-slash twin that points straight at the final URL, placed above the placeholder rules — otherwise `/old/` takes two hops (`/old/` -> `/old` -> final).
- Static rules go first, placeholder rules last (first match wins).
- Never add a rule whose source is a live page, and never keep a `dir/index.html` asset in `public/`: the `/:page/` rule strips the slash a directory index needs and produces a redirect loop.
- Internal links, canonical tags, sitemap entries, and breadcrumb schema must point at the final URL, never at a redirect source.
- `npm run check:redirects-cloudflare` validates rule syntax; `npm run check:redirect-resolution` (run after `npm run build`) simulates Cloudflare's resolution against `dist/` and enforces every guardrail above. Both run in CI.
