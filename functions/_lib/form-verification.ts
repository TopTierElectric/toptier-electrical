// Shared by /api/contact and /api/health: is the Turnstile check actually
// in force on this deployment?
//
// A token can only exist if the deployed form pages contain the widget, and
// the widget is only rendered when PUBLIC_TURNSTILE_SITE_KEY reached the
// BUILD. A runtime variable cannot prove that (a local build uploaded with
// `wrangler pages deploy`, or a variable that never reached the build, ships
// pages with no widget), and enforcing against widget-less pages would
// reject every visitor. So the deployed page itself is the source of truth:
// verification is enforced only when the secret is set AND the built
// /contact page contains the widget mount.
//
// A visitor cannot change a static asset, so this check cannot be used to
// switch enforcement off from outside.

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
  // A secret is set but the deployed pages have no widget (the site key did
  // not reach the build). Not enforced: nobody could obtain a token.
  | 'widget-not-built'
  // A secret is set but the deployed page could not be read. Not enforced.
  | 'unknown';

// Every lead form renders the same <TurnstileWidget>, so one page answers
// for all of them. scripts/test-contact-function.mjs pins that this page
// keeps the widget.
const WIDGET_PAGE_PATH = '/contact';
const WIDGET_MOUNT_RE = /data-turnstile-sitekey=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/;

// One deployment's assets never change, so a successful read is kept for the
// life of the isolate. A failed read is not kept: the next request retries.
let widgetLookup: Promise<boolean | null> | undefined;

async function readDeployedWidget(env: FormVerificationEnv, requestUrl: string): Promise<boolean | null> {
  if (!env.ASSETS) return null;
  try {
    const response = await env.ASSETS.fetch(new URL(WIDGET_PAGE_PATH, requestUrl).toString());
    if (!response.ok) return null;
    const match = (await response.text()).match(WIDGET_MOUNT_RE);
    return Boolean(match && (match[1] || match[2] || match[3] || '').trim());
  } catch (err) {
    console.error('form verification: could not read the deployed form page', err);
    return null;
  }
}

function deployedWidget(env: FormVerificationEnv, requestUrl: string): Promise<boolean | null> {
  if (!widgetLookup) {
    const lookup = readDeployedWidget(env, requestUrl);
    widgetLookup = lookup;
    void lookup.then((found) => {
      if (found === null && widgetLookup === lookup) widgetLookup = undefined;
    });
  }
  return widgetLookup;
}

export async function formVerificationState(
  env: FormVerificationEnv,
  requestUrl: string
): Promise<FormVerificationState> {
  const hasSecret = Boolean((env.TURNSTILE_SECRET_KEY || '').trim());
  const widget = await deployedWidget(env, requestUrl);
  if (widget === null) return hasSecret ? 'unknown' : 'off';
  if (hasSecret && widget) return 'enforcing';
  if (widget) return 'secret-key-missing';
  return hasSecret ? 'widget-not-built' : 'off';
}

// Test hook: forget the cached lookup so each test can present its own page.
export function resetFormVerificationCache(): void {
  widgetLookup = undefined;
}
