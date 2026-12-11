// Shared by /api/contact and /api/health: is the Turnstile check actually
// in force on this deployment?
//
// A token can only exist if the deployed form pages contain the widget, and
// the widget is only rendered when a site key reached the BUILD
// (site.turnstileSiteKey in src/data/site.json, or a
// PUBLIC_TURNSTILE_SITE_KEY build variable). A runtime variable cannot prove
// that, and enforcing against widget-less pages would reject every visitor.
// So the deployed page itself is the source of truth: verification is
// enforced only when the secret is set AND the built /contact page contains
// the widget mount.
//
// A visitor cannot change a static asset, so this check cannot be used to
// switch enforcement off from outside.
//
// What this cannot know is whether the site key on the page is a working
// key that belongs with the secret. Only a real submission shows that; see
// docs/contact-form-setup.md.

export interface FormVerificationEnv {
  TURNSTILE_SECRET_KEY?: string;
  ASSETS?: { fetch: (input: string) => Promise<Response> };
}

export type FormVerificationState =
  // Secret set and the deployed pages contain the widget: tokens are required.
  | 'enforcing'
  // Neither half is present.
  | 'off'
  // The pages show the widget but there is no secret to check tokens with.
  | 'secret-key-missing'
  // A secret is set but the deployed pages have no widget (no site key
  // reached the build). Not enforced: nobody could obtain a token.
  | 'widget-not-built'
  // One of the two keys is one of Cloudflare's published test keys and the
  // other is not. Such a pair can never verify anyone, so it is not enforced.
  | 'test-key-mismatch'
  // A secret is set but the deployed page could not be read. Not enforced.
  | 'unknown';

// Every lead form renders the same <TurnstileWidget>, so one page answers
// for all of them. scripts/test-contact-function.mjs pins that every page
// with a form posting to /api/contact carries the widget.
const WIDGET_PAGE_PATH = '/contact';
const WIDGET_MOUNT_RE = /data-turnstile-sitekey=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/;
// Reading one static page takes milliseconds. If it ever hangs, the answer
// is "unknown" (not enforced) rather than a form that never responds.
const ASSET_READ_TIMEOUT_MS = 2000;
// Cloudflare's documented dummy keys: 1x/2x/3x, a run of zeros, two letters.
const TEST_KEY_RE = /^[123]x0{16,}[A-Z]{2}$/;

// The site key found on the deployed page ('' when the page has no widget).
// One deployment's assets never change, so a successful read is kept for the
// life of the isolate. A failed or timed-out read is not kept: the next
// request reads again.
let deployedSiteKey: string | undefined;

async function readDeployedSiteKey(env: FormVerificationEnv, requestUrl: string): Promise<string | undefined> {
  const assets = env.ASSETS;
  if (!assets) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = (async () => {
      const response = await assets.fetch(new URL(WIDGET_PAGE_PATH, requestUrl).toString());
      if (!response.ok) return undefined;
      const match = (await response.text()).match(WIDGET_MOUNT_RE);
      return match ? (match[1] || match[2] || match[3] || '').trim() : '';
    })().catch((err) => {
      console.error('form verification: could not read the deployed form page', err);
      return undefined;
    });
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => {
        console.error('form verification: reading the deployed form page timed out');
        resolve(undefined);
      }, ASSET_READ_TIMEOUT_MS);
    });
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function formVerificationState(
  env: FormVerificationEnv,
  requestUrl: string
): Promise<FormVerificationState> {
  const secret = (env.TURNSTILE_SECRET_KEY || '').trim();
  if (deployedSiteKey === undefined) {
    deployedSiteKey = await readDeployedSiteKey(env, requestUrl);
  }
  const siteKey = deployedSiteKey;
  if (siteKey === undefined) return secret ? 'unknown' : 'off';
  if (!siteKey) return secret ? 'widget-not-built' : 'off';
  if (!secret) return 'secret-key-missing';
  if (TEST_KEY_RE.test(siteKey) !== TEST_KEY_RE.test(secret)) return 'test-key-mismatch';
  return 'enforcing';
}

// Test hook: forget the cached read so each test can present its own page.
export function resetFormVerificationCache(): void {
  deployedSiteKey = undefined;
}
