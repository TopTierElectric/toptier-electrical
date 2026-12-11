import { formVerificationState } from '../_lib/form-verification.ts';
import type { FormVerificationEnv, FormVerificationState } from '../_lib/form-verification.ts';

interface Env extends FormVerificationEnv {
  RESEND_API_KEY?: string;
  CONTACT_RECIPIENT?: string;
  // Optional Twilio SMS alert to the owner. Active when all four are set.
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_FROM_NUMBER?: string;
  OWNER_PHONE?: string;
  // Optional customer auto-confirmation email. Active when truthy.
  SEND_CUSTOMER_CONFIRMATION?: string;
  // Cloudflare Turnstile secret. Verification is enforced only when this is
  // set AND the deployed form pages actually contain the widget; see
  // functions/_lib/form-verification.ts for why the page is checked.
  TURNSTILE_SECRET_KEY?: string;
  // Lets a preview deployment or a local copy of the site deliver form
  // submissions (email only, tagged). Off by default: those hosts are not
  // covered by the spam check, and no customer ever lands on them.
  ALLOW_PREVIEW_SUBMISSIONS?: string;
}

interface PagesContext<E> {
  request: Request;
  env: E;
  waitUntil: (promise: Promise<unknown>) => void;
}

const RECIPIENT_FALLBACK = 'info@toptier-electrical.com';
// Resend's domain verification covers the apex; the `send.` subdomain is
// only where Resend installed the SPF/MX records. Send-from address must
// match the verified domain that the API key is scoped to (the apex), or
// Resend rejects with 403 "API key is not authorized to send from ...".
const SENDER_DOMAIN = 'toptier-electrical.com';
const FROM_ADDRESS = `noreply@${SENDER_DOMAIN}`;
const FROM_NAME = 'Top Tier Electrical Contact Form';
const OWNER_PHONE_DISPLAY = '(616) 334-7159';
const OWNER_BUSINESS_NAME = 'Top Tier Electrical';

// Cross-origin posts are only accepted from the site's own two hosts. A
// same-origin post (the normal case, including preview deployments posting
// to themselves) is always accepted.
const ALLOWED_ORIGINS = new Set(['https://toptier-electrical.com', 'https://www.toptier-electrical.com']);
// The one host customers use. Every other host this code can be reached on
// (a preview deployment, a local copy, an unusual spelling of either) is
// treated as a preview; see the top of the handler.
const PRODUCTION_HOSTS = new Set(['www.toptier-electrical.com']);

// form_name feeds the email subject and the SMS body, so only labels the
// site's own forms send are accepted; anything else falls back.
const DEFAULT_FORM_NAME = 'Contact form';
const KNOWN_FORM_NAMES = new Set([
  DEFAULT_FORM_NAME,
  'Booking form',
  'Fast Estimate Request',
  'Ad Landing — Panel Upgrade Quote',
]);

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_FIELD = 'cf-turnstile-response';
const TURNSTILE_MAX_TOKEN_LENGTH = 2048;
// siteverify codes that are a verdict on the TOKEN: the submission is
// rejected. `bad-request` is included because it can depend on what the
// client sent as a token.
const TURNSTILE_TOKEN_REJECTIONS = new Set([
  'missing-input-response',
  'invalid-input-response',
  'timeout-or-duplicate',
  'bad-request',
]);
// Codes that mean OUR secret is wrong. These must not cost a lead, so the
// submission is still emailed, but as "[Unverified]" and without the text
// alert or the auto-reply: if a sender ever found a way to provoke one of
// these, all it would buy is a flagged email.
const TURNSTILE_SECRET_ERRORS = new Set(['missing-input-secret', 'invalid-input-secret', 'invalid-parsed-secret']);

const MAX_BODY_BYTES = 100_000;
const MAX_FIELDS = 40;
const MAX_NAME_LENGTH = 80;
const MAX_EMAIL_LENGTH = 254;
const MAX_FIELD_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 5000;
// Submissions faster than this after page load are flagged, never dropped:
// the three-field ad forms can legitimately be autofilled in a few seconds.
const MIN_HUMAN_ELAPSED_MS = 2000;
const QUARANTINE_SCORE = 3;

const MESSAGE_FIELDS = new Set(['message', 'notes']);
// Field names the site's forms use are short identifiers. Anything else is
// left out of the email, so a crafted key cannot forge lines in it.
const FIELD_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
// A browser cannot put a line break in a one-line field, so one there means
// the request was not typed into the form. Other control characters a paste
// can carry (a tab, Word's soft line break, a Unicode line separator) are
// turned into spaces before this runs; see oneLine().
const LINE_BREAK_RE = /[\r\n]/;
const CONTROL_OR_SEPARATOR_RE = /[\p{Cc}\u2028\u2029]/gu;
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
// Single-line fields (name, phone, city, ...) never legitimately contain
// anything tag-shaped. Run only after the length cap.
const TAG_RE = /<\s*\/?\s*[a-z][^<>]*>/i;
// The message box is different: people paste "Jim <jim@example.com>",
// "<https://a.co/...>", a model number in brackets, or write "< 20A ... > 30A".
// Only real link markup is refused there; the email is plain text, so
// angle brackets on their own are harmless.
const LINK_MARKUP_RE = /<\s*a\s[^<>]*href\s*=|<\s*\/\s*a\s*>|\[\s*(?:url|link)\s*=/i;

// Link shorteners, chat handles and freelancer marketplaces: a homeowner
// asking for electrical work has no reason to send one. Product links
// (a.co, amzn.to, homedepot.com, youtu.be, ...) are deliberately absent —
// customers paste those for chargers and fixtures.
const SHORTENER_HOSTS = ['bit.ly', 'tinyurl.com', 'cutt.ly', 'rb.gy', 'is.gd', 't.me', 'fiverr.com', 'upwork.com'];
// Scheduling and link-in-bio pages also sit in plenty of genuine email
// signatures (realtors, contractors, a cafe), so one is a weaker signal
// than a shortener and never flags on its own.
const SCHEDULING_HOSTS = ['calendly.com', 'cal.com', 'tidycal.com', 'meetings.hubspot.com', 'linktr.ee', 'wa.me'];
// The text alert is laid out as "Phone: ...", "Email: ...". A name carrying
// one of those labels is trying to pass for one of those lines.
const NAME_LABEL_RE = /\b(?:phone|tel|email|e-mail|service|note|subject|from)\s*:/i;

// Pitch wording that is rare in a genuine request for electrical work; each
// hit scores 2, so one alone does not flag (one plus a link, or one sent
// without the page script, does). Everyday words ("website",
// "leads", "panel", "financing", "free") are intentionally NOT here —
// customers use them. These are matched in the message and in the short
// text fields; only the bare word "seo" is limited to the message, because
// "Seo" is a surname.
const STRONG_PITCH_PHRASES = [
  'passive income',
  'weight loss',
  'sports betting',
  'search engine optimization',
  'seo services',
  'seo expert',
  'seo specialist',
  'seo agency',
  'seo company',
  'seo audit',
  'seo packages',
  'local seo',
  'google rankings',
  'google ranking',
  'search rankings',
  'search engine rankings',
  'keyword rankings',
  'rank higher on google',
  'rank on the first page',
  'get you on the first page',
  'outrank your competitors',
  'ahead of your competitors',
  'organic traffic',
  'website traffic',
  'drive traffic',
  'more traffic to your',
  'online presence',
  'online visibility',
  'online reputation',
  'reputation management',
  'digital marketing',
  'social media marketing',
  'social media management',
  'manage your google ads',
  'google ads campaign',
  'pay per click',
  'ppc campaign',
  'backlinks',
  'link building',
  'link exchange',
  'guest post',
  'guest posting',
  'sponsored post',
  'sponsored article',
  'domain authority',
  'dofollow',
  'do-follow',
  'lead generation',
  'generate more leads',
  'more leads for your',
  'exclusive leads',
  'qualified leads',
  'pay per lead',
  'appointment setting',
  'electrician leads',
  'leads for electricians',
  'grow your business',
  'scale your business',
  'help you grow',
  'increase your revenue',
  'increase your sales',
  'get more customers',
  'conversion rate',
  'businesses like yours',
  'contractors like you',
  'home service businesses',
  'website redesign',
  'redesign your website',
  'redesign of your website',
  'revamp your website',
  'improve your website',
  'new version of your homepage',
  'mockup of your',
  'free mockup',
  'web design services',
  'web design agency',
  'web design company',
  'web development services',
  'web development company',
  'website development',
  'website maintenance',
  'website audit',
  'free audit',
  'page speed',
  'mobile friendly',
  'responsive website',
  'web hosting',
  'wordpress developer',
  'freelance web',
  'app development',
  'full stack developer',
  'ui/ux',
  'graphic design services',
  'explainer video',
  'video editing services',
  'content writing',
  'chatbot',
  'ai receptionist',
  'virtual receptionist',
  'ai voice agent',
  'missed call text back',
  'never miss a call',
  'never miss another call',
  'virtual assistant',
  'virtual assistants',
  'outsource your',
  'outsourcing',
  'offshore team',
  'white label',
  'data entry services',
  'bookkeeping services',
  'cold calling',
  'telemarketing',
  'merchant cash advance',
  'business funding',
  'working capital',
  'business line of credit',
  'funding in as little as',
  'merchant services',
  'cash discount program',
  'employee retention credit',
  'sell your business',
  'selling your business',
  'buy your business',
  'acquire your business',
  'business valuation',
  'business opportunity',
  'investment opportunity',
  'partnership opportunity',
  'collaboration opportunity',
  'mutually beneficial',
  'book a demo',
  'free demo',
  'share our portfolio',
  'view our portfolio',
  'send you our portfolio',
  'samples of our work',
  'affordable packages',
  'guaranteed results',
  'get more reviews',
  'more 5-star reviews',
  'buy google reviews',
  'remove negative reviews',
  'website visitors',
  'visitors to your website',
  'talk with web visitor',
  'contact form marketing',
  'millions of contact forms',
  'professional manufacturer',
  'factory price',
  'oem/odm',
  'minimum order quantity',
  'our product catalog',
  'send you our catalog',
  'commercial cleaning services',
  'janitorial services',
  'website accessibility',
  'wcag',
];

// Vendor-voice wording. One hit carries little weight on its own; see the
// scoring in screenSubmission.
const WEAK_PITCH_PHRASES = [
  'your website is not',
  'your website could',
  'your website needs',
  'issues with your website',
  'errors on your website',
  '15 minute call',
  'hop on a call',
  'affordable price',
  'we specialize in',
  'team of experts',
  'freelancer',
  'you have been selected',
];

// Wording customers use as naturally as vendors do ("found you at the top
// of Google", "if you are not interested in a job this small", "we need to
// schedule a demo of the old panel"). Any number of these together count as
// a single weak hit.
const AMBIGUOUS_PHRASES = [
  'i came across your website',
  'i noticed your website',
  'i visited your website',
  'i was browsing your website',
  'first page of google',
  'top of google',
  'no obligation',
  'schedule a call',
  'years of experience',
  'decision maker',
  'would you be interested',
  'reply to this email',
  'opt out',
  'opt-out',
  'to stop receiving',
  'if you are not interested',
  'this is not spam',
  'schedule a demo',
  'booked appointments',
  'business loan',
  'credit card processing',
  'not ada compliant',
  'leading manufacturer',
  'we are a team of',
  'send you a proposal',
  'press release',
  'logo design',
  'electricians like you',
  'ai automation',
];

const OPT_OUT_PHRASES = ['unsubscribe', 'reply stop', 'remove you from our list'];

const BOT_TOPIC_PHRASES = [
  'online casino',
  'casino bonus',
  'free spins',
  'viagra',
  'cialis',
  'forex trading',
  'binary options',
  'crypto investment',
  'bitcoin investment',
  'earn money online',
  'adult dating',
  'replica watches',
  'essay writing',
];

const PHISHING_PHRASES = [
  'copyright infringement',
  'dmca',
  'copyrighted images',
  'your domain name',
  'domain expiration',
  'domain renewal',
  'your website has been hacked',
  'i have hacked',
];

const VENDOR_SELF_ID_RE =
  /\b(?:i am|i'm|we are|we're)\s+an?\s+(?:[\w-]+\s+){0,3}(?:seo|web designer|web developer|digital marketer|app developer|virtual assistant|marketing agency|software company)\b/;

// Selling language: a verb aimed at the reader's own website or business,
// or the sender's services. A bare mention of "your website" or "help you"
// is not enough ("found your website on Google", "photos would help you
// quote it" are customers).
const VENDOR_OFFER_RE =
  /\b(?:help|helping|assist|assisting|improve|improving|redesign|redesigning|revamp|rebuild|optimi[sz]e|boost|grow|growing|increase|rank|manage|managing|handle|fix|fixing|update|build|design) (?:you )?(?:with )?(?:out )?(?:on )?your (?:website|web site|site|business|brand|online|google|search|rankings?|seo|leads|sales|revenue|admin|social)\b|\b(?:help|helping) you (?:get|grow|rank|generate|build|with your|with a new|increase|save)\b|\b(?:our|my) (?:services|packages|portfolio|rates? (?:is|are|start))\b|\bi can (?:redesign|optimi[sz]e|boost|increase|rank|fix them|handle your|manage your|build you|design you)\b|\bwe can (?:redesign|optimi[sz]e|boost|increase|rank|get you (?:on|more|to the))\b/;

// Solicitations rarely reuse a stock phrase, but they share a shape: the
// sender talks about what THEY do for YOUR business, and nothing in the
// message is about electrical work. Each pattern is one "selling" cue; see
// the scoring in screenSubmission.
const SELLER_CUES = [
  // first person, offering something
  /\b(?:we|i) (?:help|offer|provide|create|develop|produce|represent|work with|specialize|do marketing|run (?:facebook|google) ads|built an?|rebuilt|made a|can (?:add|build you|eliminate|fund|get you|send you))\b/,
  // the reader's own business assets
  /\byour (?:website|site|homepage|business(?:'s)?|company|listing|blog|google business|competitors?)\b/,
  // commercial hooks
  /\b(?:free (?:trial|report|samples?|audit|demo)|no upfront fee|no card required|pre-approved|price list|pay after|per (?:review|post|lead|booked job|employee)|quick (?:chat|call|video)|open to a)\b|\$\d+ ?(?:\/|per) ?(?:hour|hr|mo|month)\b|\bstarting at \$/,
  // the reader's trade spoken of in the third person ("for contractors",
  // "electricians using it"): how a vendor describes its market
  /\b(?:for|with|helps?|helping) (?:local |other )?(?:contractors|electricians|home service|field service)\b|\b(?:contractors|electricians) (?:using|in (?:ohio|michigan|your))\b|\bhome services? compan/,
  // the business addressed by its own name or domain, as a mail-merge does
  /\b(?:toptier-electrical\.com|top tier electrical)\b/,
];
// Words a request for electrical work nearly always contains at least one of.
const TRADE_WORDS_RE =
  /\b(?:outlets?|receptacles?|plugs?|breakers?|fuses?|panels?|subpanels?|circuits?|wir(?:e|es|ed|ing)|rewir(?:e|ed|ing)|lights?|lighting|fixtures?|lamps?|switch(?:es)?|dimmers?|chargers?|charging|generators?|amps?|volts?|voltage|\d+ ?(?:a|v|kw|amp)|gfci|afci|electric(?:al|ity)?|power|meters?|install(?:ed|ing|ation)?|hook ?up|quote|estimate|bid|inspect(?:ion|or)|permit|hot tub|fans?|conduit|transformer|pump|furnace|dryer|range|oven|sauna|pool|solar|tesla|shock|spark(?:s|ed|ing)?|tripp?(?:s|ed|ing)?|flicker(?:s|ing)?|knob and tube|mini ?split|heat pump|thermostat|doorbell|detectors?|ballasts?|bulbs?|sconces?|chandeliers?|recessed|luz|electricista|enchufe|cargador)\b/;

export interface Screening {
  score: number;
  reasons: string[];
  quarantined: boolean;
  phishing: boolean;
}

export interface Field {
  key: string;
  value: string;
  multiline: boolean;
}

type Verification =
  | { status: 'pass' }
  | { status: 'not-enforced'; state: FormVerificationState }
  | { status: 'fail'; codes: string[] }
  // 'unreachable' = Cloudflare did not answer (outage, timeout, 5xx).
  // 'keys' = Cloudflare rejected our secret. 'unrecognized' = an answer
  // that is neither a pass nor a known verdict on the token.
  | { status: 'unavailable'; cause: 'unreachable' | 'keys' | 'unrecognized'; codes: string[] };

export const onRequestPost = async (context: PagesContext<Env>): Promise<Response> => {
  const { request, env, waitUntil } = context;
  const url = new URL(request.url);

  const origin = request.headers.get('Origin') || '';
  // "null" is what a browser sends when it will not name the page (a privacy
  // setting, a sandboxed frame). It is treated like no Origin at all: a
  // script can simply leave the header off, so refusing it would only turn
  // real visitors away.
  if (origin && origin !== 'null' && origin !== url.origin && !ALLOWED_ORIGINS.has(origin)) {
    return errorResponse(
      request,
      `This form can only be sent from our own website. Please use www.toptier-electrical.com/contact, or call or text ${OWNER_PHONE_DISPLAY}.`,
      403
    );
  }

  // Preview deployments (*.pages.dev) and local copies run outside the
  // production spam check, with whatever keys that environment happens to
  // hold. No customer is ever sent to one, so anything that is not the
  // production host delivers nothing unless that is switched on deliberately.
  const previewHost = !PRODUCTION_HOSTS.has(url.hostname.toLowerCase().replace(/\.+$/, ''));
  if (previewHost && !/^(?:1|true)$/i.test((env.ALLOW_PREVIEW_SUBMISSIONS || '').trim())) {
    return errorResponse(
      request,
      `This is a preview copy of our website, so this form can't send your request. Please use www.toptier-electrical.com/contact, or call or text ${OWNER_PHONE_DISPLAY}.`,
      403
    );
  }

  const data = await readFormData(request);
  if (data === 'too-large') {
    return errorResponse(
      request,
      `That is too much to send through this form. Please shorten it, or call or text ${OWNER_PHONE_DISPLAY}.`,
      413
    );
  }
  if (data === null) {
    return errorResponse(request, 'Could not parse form data', 400);
  }

  const verificationState = await formVerificationState(env, request.url);
  const enforced = verificationState === 'enforcing';
  if (verificationState !== 'enforcing' && verificationState !== 'off' && verificationState !== 'secret-key-missing') {
    const why = {
      'widget-not-built': 'the deployed form pages were built without the widget, so no visitor could obtain a token.',
      'test-key-mismatch': 'one of the two Turnstile keys is a Cloudflare test key and the other is not.',
      unknown: 'the deployed form page could not be read.',
    }[verificationState];
    console.error(
      `contact: TURNSTILE_SECRET_KEY is set but verification is OFF (${verificationState}): ${why} See docs/contact-form-setup.md.`
    );
  }

  const honeypotFilled = Boolean(str(data.get('_gotcha')));
  if (honeypotFilled && !enforced) {
    // Nothing can vouch for this sender, so it is treated as the bot it
    // almost certainly is. Answer like a success so the bot does not adapt.
    // The submission is not kept anywhere. (With Turnstile enforcing, a
    // filled honeypot from a verified browser is delivered flagged instead:
    // see below.)
    console.log('contact: dropped submission with honeypot filled');
    return successResponse(request, 'Thanks.');
  }

  const collected = collectFields(data);
  if (collected === null) {
    return errorResponse(
      request,
      'One of the form fields is not in the expected format. Please check it and try again.',
      422
    );
  }
  const { fields, omitted } = collected;
  const name = str(data.get('name'));
  const email = normalizeEmail(str(data.get('email')));
  const phone = str(data.get('phone'));
  const message = fields
    .filter((field) => field.multiline)
    .map((field) => field.value)
    .join('\n\n');
  const service = str(data.get('service') || data.get('service_type'));
  const submittedFormName = str(data.get('form_name'));
  const formName = KNOWN_FORM_NAMES.has(submittedFormName) ? submittedFormName : DEFAULT_FORM_NAME;

  // Ad landing pages submit name + phone + zip with no email field, so a
  // phone number is accepted in place of email as the contact channel.
  if (!name || (!email && !phone)) {
    return errorResponse(request, 'Please fill in your name and a phone number or email.', 422);
  }
  if (email && (email.length > MAX_EMAIL_LENGTH || !isValidEmail(email))) {
    return errorResponse(request, 'Please enter a valid email address.', 422);
  }
  if (!message && !service) {
    return errorResponse(request, 'Please tell us what you need help with.', 422);
  }

  // Shape checks a person can read and fix. These run before the token is
  // spent so a correctable mistake does not also cost a verification.
  const shapeError = validateShape(fields, name, message);
  if (shapeError) {
    return errorResponse(request, shapeError, 422);
  }

  let verification: Verification = { status: 'not-enforced', state: verificationState };
  if (enforced) {
    const token = str(data.get(TURNSTILE_FIELD));
    if (!token || token.length > TURNSTILE_MAX_TOKEN_LENGTH) {
      return errorResponse(
        request,
        `We couldn't verify your submission. Please refresh the page and try again, or call or text ${OWNER_PHONE_DISPLAY}.`,
        403,
        'verification-missing'
      );
    }
    verification = await verifyTurnstile(
      (env.TURNSTILE_SECRET_KEY || '').trim(),
      token,
      request.headers.get('CF-Connecting-IP') || ''
    );
    if (verification.status === 'fail') {
      return errorResponse(
        request,
        `The spam check expired or didn't complete. Please try again, or call or text ${OWNER_PHONE_DISPLAY}.`,
        403,
        'verification-rejected'
      );
    }
    if (honeypotFilled && verification.status !== 'pass') {
      console.log('contact: dropped submission with honeypot filled (verification unavailable)');
      return successResponse(request, 'Thanks.');
    }
  }

  const screening = screenSubmission({
    name,
    message,
    // Every short field is read for pitch wording too, apart from the
    // email address. The name is only read when there is no message box
    // (the landing-page forms), where it is the one free-text field: with a
    // message, a business name such as "Lakeshore Digital Marketing" would
    // otherwise start a real customer half way to a flag.
    otherText: fields
      .filter((field) => !field.multiline && field.key !== 'email' && (field.key !== 'name' || !message))
      .map((field) => field.value)
      .join(' '),
    elapsedMs: parseElapsed(data.get('_elapsed')),
    // True when no token vouches for the browser. A token proves a real
    // browser ran the page script, so the timing signals and the weaker
    // content signals only carry full weight without one.
    expectTimingSignal: verification.status !== 'pass',
    // Only reachable with a verified token: a real browser filled the
    // hidden field (an autofill tool, most likely). Delivered, flagged.
    honeypotFilled,
  });

  // Who gets told, beyond the inbox. A flagged or unvouched submission still
  // reaches the inbox, but it must not buzz the owner's phone or make this
  // domain email a submitter-supplied address.
  const vouched = verification.status === 'pass' || verification.status === 'not-enforced';
  const cloudflareDown = verification.status === 'unavailable' && verification.cause === 'unreachable';
  const alertOwner = !screening.quarantined && !previewHost && (vouched || cloudflareDown);
  const replyToCustomer = !screening.quarantined && !previewHost && vouched;

  // Every system line goes ABOVE the submitted fields, and every line of a
  // multi-line answer below is indented, so nothing typed into the form can
  // pass itself off as one of them.
  const bodyLines: string[] = [
    `Submission: ${formName}`,
    `Human verification: ${describeVerification(verification)}`,
    `User-Agent: ${truncate(oneLine(request.headers.get('User-Agent') || 'unknown'), 300)}`,
    `Origin: ${origin || 'unknown'}`,
  ];
  if (previewHost) {
    bodyLines.push(`Sent from a preview or local copy of the site (${url.host}), not the live site.`);
  }
  bodyLines.push('');
  if (screening.quarantined) {
    bodyLines.push(
      'FLAGGED AS POSSIBLE SPAM — delivered to this inbox only (no text alert was sent).',
      ...screening.reasons.map((reason) => `  - ${reason}`)
    );
    if (screening.phishing) {
      bodyLines.push('  Caution: do not open links or attachments from this message.');
    }
    bodyLines.push('');
  } else if (!alertOwner) {
    bodyLines.push('No text alert was sent for this submission.', '');
  }
  bodyLines.push('--- Submitted fields ---');
  for (const field of fields) {
    bodyLines.push(`${labelize(field.key)}: ${field.value.replace(/\n/g, '\n    ')}`);
  }
  if (omitted > 0) {
    bodyLines.push(`(${omitted} unexpected field${omitted === 1 ? '' : 's'} left out)`);
  }

  const recipient = env.CONTACT_RECIPIENT || RECIPIENT_FALLBACK;
  const subjectTags = [
    screening.quarantined ? '[Possible spam] ' : '',
    verification.status === 'unavailable' ? '[Unverified] ' : '',
    previewHost ? '[Preview site] ' : '',
  ].join('');
  const subject = `${subjectTags}${formName} from ${name}`;

  if (!env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY env var is not set on this Pages environment');
    return errorResponse(request, 'Email delivery is not configured. Please call (616) 334-7159.', 502);
  }

  const sendOwnerEmail = (replyTo: string) =>
    fetchWithTimeout(
      'https://api.resend.com/emails',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${env.RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: `${FROM_NAME} <${FROM_ADDRESS}>`,
          to: [recipient],
          ...(replyTo ? { reply_to: replyTo } : {}),
          subject,
          text: (replyTo === email
            ? bodyLines
            : ['Reply-To was left off: the mail service did not accept the address as typed.', ...bodyLines]
          ).join('\n'),
        }),
      },
      12_000,
      async (resp) => ({ ok: resp.ok, status: resp.status, detail: resp.ok ? '' : await resp.text().catch(() => '') })
    );

  try {
    let sent = await sendOwnerEmail(email);
    // The reply address is the one part of this request the visitor wrote.
    // If the mail service refuses the request as invalid, send it once more
    // without that header: the address is still in the body, and a typo in
    // it must not cost the lead.
    if (!sent.ok && email && (sent.status === 400 || sent.status === 422)) {
      console.error('Resend rejected the email; retrying without reply_to', sent.status, sent.detail);
      sent = await sendOwnerEmail('');
    }
    if (!sent.ok) {
      console.error('Resend send rejected', sent.status, sent.detail);
      return errorResponse(request, 'Email delivery failed. Please call (616) 334-7159.', 502);
    }
  } catch (err) {
    console.error('Resend fetch failed', err);
    return errorResponse(request, 'Email delivery failed. Please call (616) 334-7159.', 502);
  }

  // Fire-and-forget side effects after the primary email succeeds. Both are
  // wrapped in waitUntil so the user gets the success response immediately
  // and these run in the background. Either failing only logs — it must not
  // turn a successful lead capture into a user-facing error.
  if (screening.quarantined) {
    console.log(`contact: quarantined (score ${screening.score}): ${screening.reasons.join('; ')}`);
  }
  if (alertOwner) {
    waitUntil(sendOwnerSms(env, formName, name, email, phone, service, message));
  }
  if (replyToCustomer) {
    waitUntil(sendCustomerConfirmation(env, name, email, formName));
  }

  return successResponse(request, "Thanks — we'll respond within one business day.");
};

// The string fields that will be emailed, in submission order. Returns null
// when there are implausibly many. Files and fields with unexpected names
// are counted and left out.
function collectFields(data: FormData): { fields: Field[]; omitted: number } | null {
  const fields: Field[] = [];
  let omitted = 0;
  for (const [key, raw] of data.entries()) {
    if (key.startsWith('_') || key === 'form_name' || key === TURNSTILE_FIELD) continue;
    if (typeof raw !== 'string' || !FIELD_NAME_RE.test(key)) {
      omitted++;
      continue;
    }
    const multiline = MESSAGE_FIELDS.has(key);
    const value = multiline ? tidyMessage(raw) : oneLine(raw);
    if (!value) continue;
    if (fields.length >= MAX_FIELDS) return null;
    fields.push({ key, value, multiline });
  }
  return { fields, omitted };
}

// Reads the request body, stopping as soon as it is larger than any real
// form could be, whatever the Content-Length header claims.
async function readFormData(request: Request): Promise<FormData | 'too-large' | null> {
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY_BYTES) return 'too-large';
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return 'too-large';
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const contentType = request.headers.get('content-type') || '';
    return await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
  } catch {
    return null;
  }
}

// One-line fields: control characters a paste can carry (a tab, Word's soft
// line break, a Unicode line separator) become spaces. Real line breaks are
// left in place for validateShape to refuse.
function oneLine(value: string): string {
  return value.replace(CONTROL_OR_SEPARATOR_RE, (char) => (char === '\n' || char === '\r' ? char : ' ')).trim();
}

// Message boxes: browsers send line breaks as \r\n; count and store them as
// one character. Unicode line separators become line breaks, other control
// characters are dropped, and runs of blank lines are collapsed so a
// message cannot push the rest of the email off screen.
function tidyMessage(value: string): string {
  return value
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(CONTROL_OR_SEPARATOR_RE, (char) => (char === '\n' ? char : char === '\t' ? ' ' : ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// What people actually paste: "mailto:" in front, a full stop or a comma
// behind, an invisible character inside. None of it is part of the address.
function normalizeEmail(value: string): string {
  return value
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/^mailto:/i, '')
    .replace(/[.,;]+$/, '')
    .trim();
}

// Returns a visitor-facing message when the submission is malformed in a
// way a real person can correct, or '' when it is fine. Lengths are checked
// before any pattern runs.
export function validateShape(fields: Field[], name: string, message: string): string {
  if (name.length > MAX_NAME_LENGTH) {
    return 'Please shorten the name field and try again.';
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return `Please shorten your message to ${MAX_MESSAGE_LENGTH.toLocaleString('en-US')} characters or fewer, or call ${OWNER_PHONE_DISPLAY}.`;
  }
  for (const { key, value, multiline } of fields) {
    if (multiline) continue;
    // Everything else is a single-line field. A browser cannot put a line
    // break in one, and these values feed the email subject and SMS body.
    if (value.length > (key === 'email' ? MAX_EMAIL_LENGTH + 20 : MAX_FIELD_LENGTH) || LINE_BREAK_RE.test(value)) {
      return 'One of the form fields is not in the expected format. Please check it and try again.';
    }
    if (TAG_RE.test(value)) {
      return 'Please remove the < and > characters from the name, email, phone, and city fields and try again.';
    }
    if (key !== 'email' && hasUrl(value)) {
      return 'Please remove web links from the name, phone, city, and ZIP fields and try again.';
    }
  }
  if (LINK_MARKUP_RE.test(message)) {
    return 'Please remove the link code (<a href=...> or [url=...]) from your message and try again. A plain web address is fine.';
  }
  return '';
}

// Scores the message for spam signals. Nothing here rejects: a submission
// at or above QUARANTINE_SCORE is still emailed (flagged), just without the
// text alert, so a misjudged real lead is never lost.
export function screenSubmission(input: {
  name: string;
  message: string;
  otherText?: string;
  elapsedMs: number | null;
  expectTimingSignal: boolean;
  honeypotFilled?: boolean;
}): Screening {
  const reasons: string[] = [];
  let score = 0;
  let phishing = false;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };

  const text = normalizeText(input.message);

  const allLinks = input.message.match(URL_RE) || [];
  const shortener =
    allLinks.map(linkHost).find((host) => hostIn(host, SHORTENER_HOSTS)) || findBareHost(text, SHORTENER_HOSTS);
  const scheduling =
    allLinks.map(linkHost).find((host) => hostIn(host, SCHEDULING_HOSTS)) || findBareHost(text, SCHEDULING_HOSTS);
  // A scheduling link is scored on its own line below, not also as "a link".
  const links = allLinks.filter((link) => !hostIn(linkHost(link), SCHEDULING_HOSTS));

  // One or two links are normal (a charger, a fixture). Three or four are
  // common for a lighting job. A longer list is a link dump.
  if (links.length >= 5) add(3, `${links.length} links in the message`);
  else if (links.length >= 3) add(2, `${links.length} links in the message`);
  else if (links.length > 0) add(1, links.length === 1 ? 'a link in the message' : '2 links in the message');

  if (shortener) add(3, `link to ${shortener} (link shortener, chat handle or freelancer page)`);
  if (scheduling) add(1, `link to ${scheduling} (scheduling or contact page)`);

  const strong = findPhrases(text, STRONG_PITCH_PHRASES);
  // The bare word "seo" is checked in the message only, and not at all when
  // it is the sender's own name: "Seo" is a surname.
  if (
    /\bseo\b/.test(text) &&
    !/\bseo\b/.test(normalizeText(input.name)) &&
    !strong.some((phrase) => phrase.includes('seo'))
  ) {
    strong.push('seo');
  }
  for (const phrase of findPhrases(normalizeText(input.otherText || ''), STRONG_PITCH_PHRASES)) {
    if (!strong.includes(phrase)) strong.push(phrase);
  }
  if (strong.length) add(Math.min(strong.length * 2, 6), `sales-pitch wording: ${quoteList(strong)}`);

  // Vendor-voice phrases count one each. Phrases a customer uses just as
  // naturally ("found you at the top of Google", "would you be interested
  // in quoting...") count as ONE hit however many appear. Two hits alone
  // stay under the threshold; three, or two plus a link, cross it.
  const weak = findPhrases(text, WEAK_PITCH_PHRASES);
  const ambiguous = findPhrases(text, AMBIGUOUS_PHRASES);
  const weakHits = weak.length + (ambiguous.length ? 1 : 0);
  if (weakHits >= 2) add(Math.min(weakHits, 3), `generic outreach wording: ${quoteList([...weak, ...ambiguous])}`);

  // Two selling cues and not one word about electrical work is a
  // solicitation. Two cues in a message that is about electrical work (a
  // lead-seller, or a contractor introducing their firm) needs a second
  // signal, and so does a single cue in an off-topic message.
  const sellerCues = SELLER_CUES.filter((cue) => cue.test(text)).length;
  const onTopic = TRADE_WORDS_RE.test(text);
  if (sellerCues >= 2) {
    add(
      onTopic ? 2 : 3,
      `reads like a sales approach to the business${onTopic ? '' : ', with nothing about electrical work'}`
    );
  } else if (sellerCues === 1 && !onTopic) {
    add(2, 'talks about the business rather than electrical work');
  }

  const optOut = findPhrases(text, OPT_OUT_PHRASES);
  if (optOut.length) add(3, `bulk-mail opt-out wording: ${quoteList(optOut)}`);

  // Saying what you do for a living is not a pitch ("I'm a web developer
  // and my office breaker trips"); it only counts next to an offer.
  if (VENDOR_SELF_ID_RE.test(text) && VENDOR_OFFER_RE.test(text)) {
    add(3, 'sender describes themselves as a marketing or web vendor');
  }

  const botTopics = findPhrases(text, BOT_TOPIC_PHRASES);
  if (botTopics.length) add(3, `off-topic spam wording: ${quoteList(botTopics)}`);

  const threats = findPhrases(text, PHISHING_PHRASES);
  if (threats.length) {
    phishing = true;
    add(3, `legal-threat or account-warning wording: ${quoteList(threats)}`);
  }

  if (text && text === normalizeText(input.name)) add(3, 'message is identical to the name');
  if (
    input.message.length >= 20 &&
    !/\s/.test(input.message) &&
    allLinks.length === 0 &&
    !isValidEmail(input.message)
  ) {
    add(3, 'message is one unbroken string of characters');
  }
  // The name is the first line of the text alert. One carrying a
  // "Phone:"-style label is dressing that line up. A phone-length number in
  // the name is odd, but people do type it there, so it needs company.
  if (NAME_LABEL_RE.test(input.name)) {
    add(3, 'name field contains label text ("Phone:", "Email:", ...)');
  } else if ((input.name.match(/\d/g) || []).length >= 10) {
    add(input.expectTimingSignal ? 2 : 1, 'name field contains a phone-length number');
  }

  const script = scriptProfile(input.message.replace(URL_RE, ' '));
  if (script.letters >= 10 && script.nonLatin / script.letters >= 0.3) {
    add(3, 'message is largely written in a non-Latin script');
  } else if (script.mixedWord) {
    add(3, 'words mix Latin and Cyrillic letters');
  }

  if (input.elapsedMs !== null && input.elapsedMs < MIN_HUMAN_ELAPSED_MS) {
    // With a verified token this is a fast human (autofill, or a form the
    // browser restored), so it needs a second signal before it flags.
    add(
      input.expectTimingSignal ? 3 : 1,
      `submitted ${Math.max(0, Math.round(input.elapsedMs))} ms after the page loaded`
    );
  } else if (input.elapsedMs === null && input.expectTimingSignal) {
    add(1, 'sent without the page script running');
  }

  if (input.honeypotFilled) add(3, 'the hidden anti-spam field was filled in');

  return { score, reasons, quarantined: score >= QUARANTINE_SCORE, phishing };
}

// Asks Cloudflare whether the token is good. One retry, with the same
// idempotency key so Cloudflare answers it as a repeat of the first request
// instead of reporting the token as already spent.
async function verifyTurnstile(secret: string, token: string, ip: string): Promise<Verification> {
  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', token);
  if (ip) body.set('remoteip', ip);
  body.set('idempotency_key', crypto.randomUUID());

  let lastCodes: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const retryNote = attempt === 0 ? '(retrying)' : '(giving up)';
    try {
      const { status, result } = await fetchWithTimeout(
        TURNSTILE_VERIFY_URL,
        {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        },
        5_000,
        // The body is read inside the timeout: an answer that stalls after
        // its headers must not hang the submission.
        async (resp) => {
          let parsed: { success?: unknown; 'error-codes'?: unknown } | null = null;
          try {
            const json: unknown = JSON.parse(await resp.text());
            if (json && typeof json === 'object') parsed = json;
          } catch {
            // Not JSON: an error page, or the body was cut off.
          }
          return { status: resp.status, result: parsed };
        }
      );
      // Not a verdict on the token: Cloudflare is failing or throttling.
      if (status >= 500 || status === 429) {
        console.error('Turnstile siteverify answered HTTP', status, retryNote);
        continue;
      }
      const ok = status >= 200 && status < 300;
      if (!result) {
        if (ok) {
          console.error('Turnstile siteverify answer was unreadable', retryNote);
          continue;
        }
        console.error('Turnstile siteverify answered HTTP', status, 'with an unreadable body');
        return { status: 'unavailable', cause: 'unrecognized', codes: [`http-${status}`] };
      }
      if (ok && result.success === true) return { status: 'pass' };

      const rawCodes = Array.isArray(result['error-codes']) ? result['error-codes'] : [];
      const codes: string[] = rawCodes.filter((code: unknown): code is string => typeof code === 'string');
      lastCodes = codes;
      if (codes.some((code) => code !== 'bad-request' && TURNSTILE_TOKEN_REJECTIONS.has(code))) {
        console.log('contact: Turnstile rejected the token:', codes.join(','));
        return { status: 'fail', codes };
      }
      if (codes.some((code) => TURNSTILE_SECRET_ERRORS.has(code))) {
        console.error('Turnstile rejected our secret; check TURNSTILE_SECRET_KEY:', codes.join(','));
        return { status: 'unavailable', cause: 'keys', codes };
      }
      if (codes.includes('internal-error')) {
        console.error('Turnstile internal-error', retryNote);
        continue;
      }
      if (codes.includes('bad-request')) {
        console.log('contact: Turnstile rejected the request as malformed:', codes.join(','));
        return { status: 'fail', codes };
      }
      console.error('Turnstile siteverify gave an unrecognized answer: HTTP', status, codes.join(',') || '(no codes)');
      return { status: 'unavailable', cause: 'unrecognized', codes };
    } catch (err) {
      // Network failure or timeout (including a body that stalls).
      console.error('Turnstile siteverify failed', retryNote, err);
    }
  }
  return { status: 'unavailable', cause: 'unreachable', codes: lastCodes };
}

function describeVerification(verification: Verification): string {
  switch (verification.status) {
    case 'pass':
      return 'passed (Cloudflare Turnstile)';
    case 'unavailable':
      if (verification.cause === 'keys') {
        return 'could not be checked — Cloudflare rejected TURNSTILE_SECRET_KEY (re-copy the secret key). Delivered by email only.';
      }
      if (verification.cause === 'unrecognized') {
        return `could not be checked — unexpected answer from Cloudflare Turnstile (${verification.codes.join(', ') || 'no error code'}). Delivered by email only.`;
      }
      return 'could not be checked — Cloudflare Turnstile did not answer; delivered anyway';
    case 'not-enforced':
      if (verification.state === 'widget-not-built') {
        return 'NOT RUNNING — a Turnstile secret is set, but the site was built without the widget (see docs/contact-form-setup.md)';
      }
      if (verification.state === 'test-key-mismatch') {
        return 'NOT RUNNING — one Turnstile key is a Cloudflare test key and the other is not (see docs/contact-form-setup.md)';
      }
      if (verification.state === 'secret-key-missing') {
        return 'NOT RUNNING — the widget is on the form, but TURNSTILE_SECRET_KEY is not set';
      }
      if (verification.state === 'unknown') {
        return 'NOT RUNNING — could not confirm the widget is on the form';
      }
      return 'not configured';
    default:
      return 'rejected';
  }
}

function parseElapsed(value: FormDataEntryValue | null): number | null {
  if (typeof value !== 'string' || !/^\d{1,12}$/.test(value.trim())) return null;
  return Number(value.trim());
}

function normalizeText(value: string): string {
  return (
    value
      .toLowerCase()
      // Zero-width characters and soft hyphens are invisible to a reader but
      // would split a phrase ("s\u200beo services") past the matcher.
      .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function findPhrases(text: string, phrases: string[]): string[] {
  return phrases.filter((phrase) => {
    // Require word boundaries so "wcag" does not match inside another word
    // and "page speed" does not match "homepage speed". Every occurrence is
    // checked, not only the first. A plain plural is the same phrase
    // ("guest posts", "business loans").
    for (let index = text.indexOf(phrase); index !== -1; index = text.indexOf(phrase, index + 1)) {
      const before = index === 0 ? ' ' : text[index - 1];
      if (/[a-z0-9]/.test(before)) continue;
      let end = index + phrase.length;
      if (text[end] === 's') end += 1;
      else if (text.startsWith('es', end)) end += 2;
      const after = end >= text.length ? ' ' : text[end];
      if (!/[a-z0-9]/.test(after)) return true;
    }
    return false;
  });
}

function quoteList(items: string[]): string {
  return items
    .slice(0, 4)
    .map((item) => `"${item}"`)
    .join(', ');
}

function hasUrl(value: string): boolean {
  return /(?:https?:\/\/|www\.)\S/i.test(value);
}

function linkHost(link: string): string {
  return link
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^[^/?#]*@/, '')
    .replace(/^www\./, '')
    .split(/[/?#:]/)[0]
    .replace(/\.$/, '');
}

function hostIn(host: string, list: string[]): boolean {
  return list.some((target) => host === target || host.endsWith(`.${target}`));
}

// Finds one of `hosts` written without "https://" ("bit.ly/3xYz",
// "calendly.com/someone"). `text` is already lower-cased.
function findBareHost(text: string, hosts: string[]): string {
  for (const host of hosts) {
    const needle = `${host}/`;
    for (let index = text.indexOf(needle); index !== -1; index = text.indexOf(needle, index + 1)) {
      const before = index === 0 ? ' ' : text[index - 1];
      // A letter, digit or hyphen before it means a longer hostname
      // ("medical.com/" is not "cal.com/"); a slash means it is part of
      // someone else's path ("rentcafe.com/t.me/").
      if (!/[a-z0-9/-]/.test(before)) return host;
    }
  }
  return '';
}

function scriptProfile(value: string): { letters: number; nonLatin: number; mixedWord: boolean } {
  let letters = 0;
  let nonLatin = 0;
  let mixedWord = false;
  for (const word of value.split(/\s+/)) {
    let latin = 0;
    let cyrillic = 0;
    for (const char of word) {
      if (/\p{Script=Latin}/u.test(char)) {
        letters++;
        latin++;
      } else if (
        /[\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}]/u.test(
          char
        )
      ) {
        letters++;
        nonLatin++;
        if (/\p{Script=Cyrillic}/u.test(char)) cyrillic++;
      }
    }
    if (latin > 0 && cyrillic > 0) mixedWord = true;
  }
  return { letters, nonLatin, mixedWord };
}

async function sendOwnerSms(
  env: Env,
  formName: string,
  name: string,
  email: string,
  phone: string,
  service: string,
  message: string
): Promise<void> {
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_FROM_NUMBER || !env.OWNER_PHONE) {
    return;
  }
  const lines = [
    `New ${formName.toLowerCase()}: ${name}`,
    phone ? `Phone: ${phone}` : '',
    email ? `Email: ${email}` : '',
    service ? `Service: ${service}` : '',
    message ? `Note: ${truncate(message, 160)}` : '',
  ].filter(Boolean);
  const body = lines.join('\n');

  const url = `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`;
  const auth = btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`);
  const params = new URLSearchParams();
  params.set('From', env.TWILIO_FROM_NUMBER);
  params.set('To', env.OWNER_PHONE);
  params.set('Body', body);

  try {
    const sent = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      },
      8_000,
      async (resp) => ({ ok: resp.ok, status: resp.status, detail: resp.ok ? '' : await resp.text().catch(() => '') })
    );
    if (!sent.ok) {
      console.error('Twilio SMS rejected', sent.status, sent.detail);
    }
  } catch (err) {
    console.error('Twilio SMS fetch failed', err);
  }
}

// The auto-reply goes to an address the submitter typed, from this domain,
// so it carries nothing else they typed: no service text, and a greeting
// name only when it looks like a name.
async function sendCustomerConfirmation(env: Env, name: string, email: string, formName: string): Promise<void> {
  if (!email || !env.RESEND_API_KEY || !env.SEND_CUSTOMER_CONFIRMATION) {
    return;
  }
  const heading = formName.toLowerCase().includes('booking') ? 'booking request' : 'message';
  const text = [
    `Hi ${greetingName(name)},`,
    '',
    `Thanks for sending us your ${heading}. We typically reply within one business day with next steps.`,
    '',
    `If your situation is urgent, please call ${OWNER_PHONE_DISPLAY} — we keep the line open Monday through Friday 8 am to 6 pm and Saturday 9 am to 1 pm.`,
    '',
    'Once the work is complete we may follow up to ask for a quick Google review. Honest feedback helps us serve other West Michigan homeowners.',
    '',
    `— The ${OWNER_BUSINESS_NAME} team`,
    'MI License #6220430 · Licensed & Insured',
    `https://www.toptier-electrical.com`,
  ].join('\n');

  try {
    const sent = await fetchWithTimeout(
      'https://api.resend.com/emails',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${env.RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: `${OWNER_BUSINESS_NAME} <${FROM_ADDRESS}>`,
          to: [email],
          reply_to: env.CONTACT_RECIPIENT || RECIPIENT_FALLBACK,
          subject: `We received your ${heading} — ${OWNER_BUSINESS_NAME}`,
          text,
        }),
      },
      8_000,
      async (resp) => ({ ok: resp.ok, status: resp.status, detail: resp.ok ? '' : await resp.text().catch(() => '') })
    );
    if (!sent.ok) {
      console.error('Customer confirmation rejected', sent.status, sent.detail);
    }
  } catch (err) {
    console.error('Customer confirmation fetch failed', err);
  }
}

function greetingName(name: string): string {
  const first = name.split(/\s+/)[0] || '';
  return /^\p{L}[\p{L}'\u2019-]{0,29}$/u.test(first) ? first : 'there';
}

// Wraps fetch with an AbortController-based timeout so a slow upstream
// (Resend, Twilio, Turnstile) can't hang the Pages Function past
// Cloudflare's edge timeout and surface as a 504 to the user. `read` runs
// inside the same timeout, so a response that sends its headers and then
// stalls is aborted too.
async function fetchWithTimeout<T>(
  input: string,
  init: RequestInit,
  timeoutMs: number,
  read: (response: Response) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await read(await fetch(input, { ...init, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

function str(v: FormDataEntryValue | null): string {
  return typeof v === 'string' ? oneLine(v) : '';
}

// Linear-time on any input: each part excludes the characters that end it.
// Callers cap the length first.
function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value);
}

function labelize(key: string): string {
  return key.replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max - 1) + '…';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wantsJson(request: Request): boolean {
  return (request.headers.get('Accept') || '').includes('application/json');
}

function successResponse(request: Request, message: string): Response {
  if (wantsJson(request)) {
    return new Response(JSON.stringify({ ok: true, message }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  const url = new URL(request.url);
  return Response.redirect(`${url.origin}/thank-you`, 303);
}

// `code` is a stable label for the page script (public/script.js), which
// can give better advice than the server when it knows the widget's state.
function errorResponse(request: Request, message: string, status: number, code?: string): Response {
  if (wantsJson(request)) {
    return new Response(JSON.stringify({ ok: false, error: message, ...(code ? { code } : {}) }), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }
  // Plain form POST (the page script had not taken over, or scripts are
  // off). Answer with the error itself: a redirect back to the form would
  // drop the message, and the visitor would see an empty form and no reason.
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>We couldn't send your request | ${OWNER_BUSINESS_NAME}</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#0f172a;color:#111;line-height:1.6}
main{max-width:34rem;margin:12vh auto;padding:2rem;background:#fff;border-radius:10px;border-top:4px solid #d4af37}
h1{font-size:1.4rem;margin:0 0 .75rem}
a{color:#7a5a06;font-weight:700}
.actions{margin-top:1.5rem;display:flex;flex-wrap:wrap;gap:.75rem 1.5rem}
</style>
</head>
<body>
<main>
<h1>We couldn't send your request</h1>
<p>${escapeHtml(message)}</p>
<p>Nothing was sent. Use your browser's Back button to return to the form with what you typed, or reach us directly:</p>
<p class="actions"><a href="tel:+16163347159">Call ${OWNER_PHONE_DISPLAY}</a><a href="sms:+16163347159">Text ${OWNER_PHONE_DISPLAY}</a><a href="/contact">Open the contact form</a></p>
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}
