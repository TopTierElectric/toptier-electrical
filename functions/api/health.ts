interface Env {
  CF_PAGES_COMMIT_SHA?: string;
  CF_PAGES_BRANCH?: string;
  CF_PAGES_URL?: string;
  TURNSTILE_SECRET_KEY?: string;
  PUBLIC_TURNSTILE_SITE_KEY?: string;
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
// the public Git repository anyway. The endpoint is rate-limited only
// implicitly through Cloudflare's per-IP defaults.
//
// `formVerification` reports whether /api/contact is enforcing Cloudflare
// Turnstile, so a half-finished key setup is visible without submitting a
// form. It reports only which keys are present, never their values.
export const onRequestGet = async (context: PagesContext<Env>): Promise<Response> => {
  const { env } = context;
  const body = {
    ok: true,
    commit: env.CF_PAGES_COMMIT_SHA || 'unknown',
    branch: env.CF_PAGES_BRANCH || 'unknown',
    deploymentUrl: env.CF_PAGES_URL || 'unknown',
    runtime: 'cloudflare-pages',
    formVerification: formVerificationState(env),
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

// Mirrors the rule in functions/api/contact.ts: enforced only when both
// keys are set.
function formVerificationState(env: Env): 'enforcing' | 'off' | 'secret-key-missing' | 'site-key-missing' {
  const hasSecret = Boolean(env.TURNSTILE_SECRET_KEY);
  const hasSiteKey = Boolean(env.PUBLIC_TURNSTILE_SITE_KEY);
  if (hasSecret && hasSiteKey) return 'enforcing';
  if (hasSiteKey) return 'secret-key-missing';
  if (hasSecret) return 'site-key-missing';
  return 'off';
}
