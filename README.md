# Top Tier Electrical Website

Licensed & insured electrician serving West Michigan.

- Live site: https://toptier-electrical.com
- Deployment target: Cloudflare Pages (`wrangler.toml`, `wrangler.jsonc`)

## Canonical architecture

See [`docs/CANONICAL_ARCHITECTURE.md`](docs/CANONICAL_ARCHITECTURE.md).

Key point: `src/data/site.json` is the source-of-truth for business identity and SEO entity data. Route validation is derived against `src/pages/**`.

## Setup

```bash
npm ci
```

## Local development

```bash
npm run dev
```

## Build

```bash
npm run build
```

## Verification

```bash
npm run verify
npm run check:workflows
npm run check:redirects-cloudflare
npm run check:navigation-sim
npm run localseo:ci
```

## Deploy (Cloudflare Pages)

```bash
npm run build
npm run deploy
```

Production normally deploys from Git through Cloudflare Pages. A manual
`npm run deploy` uploads whatever `dist/` was built locally, with whatever
configuration that build had (see `docs/contact-form-setup.md` for the
form spam check).

Preview deploy:

```bash
npm run deploy:preview
```

## CI quality gate (pull requests)

The authoritative PR gate is `.github/workflows/ci.yml`: build, performance
budgets, `npm run verify`, unit tests, the redirect gates
(`check:redirects-cloudflare`, `check:redirect-resolution`,
`test:middleware`), the lead-form tests (`test:contact-function`), the
schema, sitemap and identity checks, and the security audit. That file is
the list; `npm run check:workflows` fails if a required gate is removed
from it.
