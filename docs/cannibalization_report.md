# Cannibalization Report

## Confirmed overlaps

1. **Cloudflare edge redirects vs Astro page redirects on blog routes** _(historical; superseded)_
   - At the time of this report, clean-slug blog routes in `src/pages/blog/*.astro` issued page-level 301 redirects, and adding reverse edge redirects created loops, so the blog rules were removed from `public/_redirects`.
   - **Current state:** there are no page-level redirects in `src/pages` any more. All path redirects, including the legacy blog-slug remaps, live in `public/_redirects`. Do not remove them. `docs/redirect_plan.md` is the source of truth.

2. **Code corrections vs electrical repairs**
   - `/code-corrections` and `/electrical-repairs` overlap on troubleshooting/corrections intent.
   - **Status:** _(corrected)_ there is no such redirect. `/code-corrections` is a live page with its own canonical; the overlap is handled by keeping the two pages' intent distinct, not by a redirect.

3. **Reviews vs testimonials**
   - `/reviews` overlaps with `/testimonials` intent.
   - **Status:** existing redirect retained (`/testimonials -> /reviews`).

## Monitoring actions

- Validate redirect hit patterns in Cloudflare logs monthly.
- Track canonical page click consolidation in GSC once API integration is live.
