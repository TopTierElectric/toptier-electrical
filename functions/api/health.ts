import { formVerificationState } from '../_lib/form-verification.ts';
import type { FormVerificationEnv } from '../_lib/form-verification.ts';

interface Env extends FormVerificationEnv {
  CF_PAGES_COMMIT_SHA?: string;
  CF_PAGES_BRANCH?: string;
}

interface PagesContext<E> {
  request: Request;
  env: E;
}

// GET /api/health
//
// Returns a small JSON snapshot of the running deployment so we can
// detect stale-deploy state in one fetch instead of running PSI to
// notice we're serving an old build. Cloudflare Pages injects the
// CF_PAGES_* env vars at build time; if they're missing we fall back
// to "unknown" so the endpoint never errors.
//
// No secrets are exposed. Commit SHAs and branch names are visible in
// the public Git repository anyway. The per-deployment *.pages.dev URL is
// deliberately not reported: it is an alternate way in to the site that
// nothing public needs to know. The endpoint is rate-limited only
// implicitly through Cloudflare's per-IP defaults.
//
// `formVerification` reports whether /api/contact is enforcing Cloudflare
// Turnstile on THIS deployment, using the same check the form handler uses
// (functions/_lib/form-verification.ts): "enforcing" means the secret is set
// and the deployed form pages really contain the widget. Any other value
// means submissions are being accepted without the check:
//   off                - not set up
//   secret-key-missing - the widget is on the pages, TURNSTILE_SECRET_KEY is not set
//   widget-not-built   - the secret is set, but no site key reached the build
//                        (site.turnstileSiteKey or PUBLIC_TURNSTILE_SITE_KEY),
//                        so the pages have no widget
//   test-key-mismatch  - one key is a Cloudflare test key and the other is not
//   unknown            - the secret is set, but the deployed page could not be read
export const onRequestGet = async (context: PagesContext<Env>): Promise<Response> => {
  const { env, request } = context;
  const body = {
    ok: true,
    commit: env.CF_PAGES_COMMIT_SHA || 'unknown',
    branch: env.CF_PAGES_BRANCH || 'unknown',
    runtime: 'cloudflare-pages',
    formVerification: await formVerificationState(env, request.url),
    checkedAt: new Date().toISOString(),
  };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  });
};
