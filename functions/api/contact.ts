interface Env {
  RESEND_API_KEY?: string;
  CONTACT_RECIPIENT?: string;
  // Optional Twilio SMS alert to the owner. Active when all four are set.
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_FROM_NUMBER?: string;
  OWNER_PHONE?: string;
  // Optional customer auto-confirmation email. Active when truthy.
  SEND_CUSTOMER_CONFIRMATION?: string;
  // Cloudflare Turnstile. Verification is enforced only when BOTH are set:
  // the site key is what puts the widget in the page at build time, so a
  // secret without a site key would reject every visitor.
  TURNSTILE_SECRET_KEY?: string;
  PUBLIC_TURNSTILE_SITE_KEY?: string;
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

const ALLOWED_ORIGINS = new Set(['https://toptier-electrical.com', 'https://www.toptier-electrical.com']);

const PAGES_PREVIEW_RE = /^https:\/\/[a-z0-9-]+\.toptier-electrical\.pages\.dev$/i;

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
// siteverify error codes that mean OUR secret is wrong. A visitor cannot
// cause these, so they must not cost a lead: deliver, but flag it. Every
// other failure code (including `bad-request`, which can depend on what the
// client sent as a token) rejects the submission.
const TURNSTILE_CONFIG_ERRORS = new Set(['missing-input-secret', 'invalid-input-secret']);

const MAX_NAME_LENGTH = 80;
const MAX_FIELD_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 5000;
// Submissions faster than this after page load are flagged, never dropped:
// the three-field ad forms can legitimately be autofilled in a few seconds.
const MIN_HUMAN_ELAPSED_MS = 2000;
const QUARANTINE_SCORE = 3;

const MESSAGE_FIELDS = new Set(['message', 'notes']);
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const MARKUP_RE = /<\s*\/?\s*[a-z][^>]*>|\[\s*(?:url|link)\s*=/i;

// Hosts a homeowner asking for electrical work has no reason to send:
// link shorteners, chat handles, and "book time with me" pages. Product
// links (a.co, amzn.to, homedepot.com, youtu.be, ...) are deliberately
// absent — customers paste those for chargers and fixtures.
const SUSPECT_LINK_HOSTS = [
  'bit.ly',
  'tinyurl.com',
  'cutt.ly',
  'rb.gy',
  'is.gd',
  't.me',
  'wa.me',
  'calendly.com',
  'cal.com',
  'tidycal.com',
  'meetings.hubspot.com',
  'fiverr.com',
  'upwork.com',
  'linktr.ee',
];

// Multi-word pitch phrases that do not occur in a genuine request for
// electrical work. Single ambiguous words ("website", "leads", "panel",
// "financing", "free") are intentionally NOT here — customers use them.
// Matching is on the message only, never the name ("Seo" is a surname).
const STRONG_PITCH_PHRASES = [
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
  'booked appointments',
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
  'small businesses like',
  'contractors like you',
  'electricians like you',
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
  'page speed',
  'mobile friendly',
  'responsive website',
  'web hosting',
  'wordpress developer',
  'freelance web',
  'app development',
  'full stack developer',
  'ui/ux',
  'logo design',
  'graphic design services',
  'explainer video',
  'video editing services',
  'content writing',
  'chatbot',
  'ai receptionist',
  'virtual receptionist',
  'ai voice agent',
  'ai automation',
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
  'business loan',
  'funding in as little as',
  'credit card processing',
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
  'schedule a demo',
  'free demo',
  'share our portfolio',
  'view our portfolio',
  'send you our portfolio',
  'samples of our work',
  'send you a proposal',
  'affordable packages',
  'guaranteed results',
  'we are a team of',
  'get more reviews',
  'more 5-star reviews',
  'buy google reviews',
  'remove negative reviews',
  'website visitors',
  'visitors to your website',
  'talk with web visitor',
  'contact form marketing',
  'millions of contact forms',
  'leading manufacturer',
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
  'not ada compliant',
  'press release',
];

// Each of these is something a real customer can write on its own ("I came
// across your website and need a quote"), so one hit carries little weight.
const WEAK_PITCH_PHRASES = [
  'i came across your website',
  'i noticed your website',
  'i visited your website',
  'i was browsing your website',
  'your website is not',
  'your website could',
  'your website needs',
  'issues with your website',
  'errors on your website',
  'first page of google',
  'top of google',
  'no obligation',
  'schedule a call',
  '15 minute call',
  'hop on a call',
  'affordable price',
  'we specialize in',
  'team of experts',
  'years of experience',
  'freelancer',
  'decision maker',
  'would you be interested',
  'reply to this email',
  'you have been selected',
];

const OPT_OUT_PHRASES = [
  'unsubscribe',
  'opt out',
  'opt-out',
  'reply stop',
  'to stop receiving',
  'remove you from our list',
  'if you are not interested',
  'this is not spam',
];

const BOT_TOPIC_PHRASES = [
  'online casino',
  'casino bonus',
  'free spins',
  'sports betting',
  'viagra',
  'cialis',
  'forex trading',
  'binary options',
  'crypto investment',
  'bitcoin investment',
  'earn money online',
  'passive income',
  'adult dating',
  'weight loss',
  'replica watches',
  'essay writing',
];

const PHISHING_PHRASES = [
  'copyright infringement',
  'dmca',
  'copyrighted images',
  'domain name',
  'your website has been hacked',
  'i have hacked',
];

const VENDOR_SELF_ID_RE =
  /\b(?:i am|i'm|we are|we're)\s+an?\s+(?:[\w-]+\s+){0,3}(?:seo|web designer|web developer|digital marketer|app developer|virtual assistant|marketing agency|software company)\b/;

export interface Screening {
  score: number;
  reasons: string[];
  quarantined: boolean;
  phishing: boolean;
}

export const onRequestPost = async (context: PagesContext<Env>): Promise<Response> => {
  const { request, env, waitUntil } = context;

  const origin = request.headers.get('Origin') || '';
  const isAllowedOrigin = !origin || ALLOWED_ORIGINS.has(origin) || PAGES_PREVIEW_RE.test(origin);
  if (origin && !isAllowedOrigin) {
    return errorResponse(request, 'Submission origin not allowed', 403);
  }

  let data: FormData;
  try {
    data = await request.formData();
  } catch {
    return errorResponse(request, 'Could not parse form data', 400);
  }

  if (str(data.get('_gotcha'))) {
    // Answer like a success so the bot does not adapt; log so a false
    // positive (an autofill tool filling the hidden field) is traceable.
    console.log('contact: dropped submission with honeypot filled');
    return successResponse(request, 'Thanks.');
  }

  const name = str(data.get('name'));
  const email = str(data.get('email'));
  const phone = str(data.get('phone'));
  const message = str(data.get('message') || data.get('notes'));
  const service = str(data.get('service') || data.get('service_type'));
  const submittedFormName = str(data.get('form_name'));
  const formName = KNOWN_FORM_NAMES.has(submittedFormName) ? submittedFormName : DEFAULT_FORM_NAME;

  // Ad landing pages submit name + phone + zip with no email field, so a
  // phone number is accepted in place of email as the contact channel.
  if (!name || (!email && !phone)) {
    return errorResponse(request, 'Please fill in your name and a phone number or email.', 422);
  }
  if (email && !isValidEmail(email)) {
    return errorResponse(request, 'Please enter a valid email address.', 422);
  }
  if (!message && !service) {
    return errorResponse(request, 'Please tell us what you need help with.', 422);
  }

  // Shape checks a person can read and fix. These run before the token is
  // spent so a correctable mistake does not also cost a verification.
  const shapeError = validateShape(data, name, message);
  if (shapeError) {
    return errorResponse(request, shapeError, 422);
  }

  const turnstileEnforced = Boolean(env.TURNSTILE_SECRET_KEY && env.PUBLIC_TURNSTILE_SITE_KEY);
  if (env.TURNSTILE_SECRET_KEY && !env.PUBLIC_TURNSTILE_SITE_KEY) {
    console.error(
      'contact: TURNSTILE_SECRET_KEY is set but PUBLIC_TURNSTILE_SITE_KEY is not; verification is OFF until both are set'
    );
  }

  let verification: 'passed' | 'not-configured' | 'unavailable' = 'not-configured';
  if (turnstileEnforced) {
    const token = str(data.get(TURNSTILE_FIELD));
    if (!token || token.length > TURNSTILE_MAX_TOKEN_LENGTH) {
      return errorResponse(
        request,
        `We couldn't verify your submission. Please refresh the page and try again, or call or text ${OWNER_PHONE_DISPLAY}.`,
        403
      );
    }
    const outcome = await verifyTurnstile(
      env.TURNSTILE_SECRET_KEY as string,
      token,
      request.headers.get('CF-Connecting-IP') || ''
    );
    if (outcome === 'fail') {
      return errorResponse(
        request,
        `The spam check expired or didn't complete. Please try again, or call or text ${OWNER_PHONE_DISPLAY}.`,
        403
      );
    }
    verification = outcome === 'pass' ? 'passed' : 'unavailable';
  }

  const screening = screenSubmission({
    name,
    message,
    // The landing-page forms have no message box, so a pitch sent through
    // them lands in whatever short text fields exist.
    otherText: [name, str(data.get('city')), str(data.get('zip'))].join(' '),
    elapsedMs: parseElapsed(data.get('_elapsed')),
    // A token proves a real browser ran the page script, so a missing
    // timing field only means something when there is no token.
    expectTimingSignal: verification !== 'passed',
  });

  const bodyLines: string[] = [`Submission: ${formName}`, ''];
  if (screening.quarantined) {
    bodyLines.push(
      'FLAGGED AS POSSIBLE SPAM — delivered to this inbox only (no text alert was sent).',
      ...screening.reasons.map((reason) => `  - ${reason}`)
    );
    if (screening.phishing) {
      bodyLines.push('  Caution: do not open links or attachments from this message.');
    }
    bodyLines.push('');
  }
  for (const [key, value] of data.entries()) {
    if (key.startsWith('_') || key === 'form_name' || key === TURNSTILE_FIELD) continue;
    bodyLines.push(`${labelize(key)}: ${String(value)}`);
  }
  bodyLines.push(
    '',
    `Human verification: ${describeVerification(verification)}`,
    `User-Agent: ${request.headers.get('User-Agent') || 'unknown'}`,
    `Origin: ${origin || 'unknown'}`
  );

  const recipient = env.CONTACT_RECIPIENT || RECIPIENT_FALLBACK;
  const subjectTag = screening.quarantined ? '[Possible spam] ' : verification === 'unavailable' ? '[Unverified] ' : '';
  const subject = `${subjectTag}${formName} from ${name}`;

  if (!env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY env var is not set on this Pages environment');
    return errorResponse(request, 'Email delivery is not configured. Please call (616) 334-7159.', 502);
  }

  try {
    const resp = await fetchWithTimeout(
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
          ...(email ? { reply_to: email } : {}),
          subject,
          text: bodyLines.join('\n'),
        }),
      },
      12_000
    );
    if (!resp.ok) {
      console.error('Resend send rejected', resp.status, await resp.text().catch(() => ''));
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
  //
  // A flagged submission still reaches the inbox, but it must not buzz the
  // owner's phone or make this domain email a submitter-supplied address.
  if (screening.quarantined) {
    console.log(`contact: quarantined (score ${screening.score}): ${screening.reasons.join('; ')}`);
  } else {
    waitUntil(sendOwnerSms(env, formName, name, email, phone, service, message));
    waitUntil(sendCustomerConfirmation(env, name, email, formName, service));
  }

  return successResponse(request, "Thanks — we'll respond within one business day.");
};

// Returns a visitor-facing message when the submission is malformed in a
// way a real person can correct, or '' when it is fine.
export function validateShape(data: FormData, name: string, message: string): string {
  if (name.length > MAX_NAME_LENGTH) {
    return 'Please shorten the name field and try again.';
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return `Please shorten your message to ${MAX_MESSAGE_LENGTH.toLocaleString('en-US')} characters or fewer, or call ${OWNER_PHONE_DISPLAY}.`;
  }
  for (const [key, value] of data.entries()) {
    if (typeof value !== 'string' || key.startsWith('_') || key === TURNSTILE_FIELD) continue;
    if (MARKUP_RE.test(value)) {
      return 'Please remove HTML or link formatting from the form and try again.';
    }
    if (MESSAGE_FIELDS.has(key)) continue;
    // Everything else is a single-line field. A browser cannot put a line
    // break in one, and these values feed the email subject and SMS body.
    if (/[\r\n]/.test(value) || value.length > MAX_FIELD_LENGTH) {
      return 'One of the form fields is not in the expected format. Please check it and try again.';
    }
  }
  for (const key of ['name', 'phone', 'zip', 'city']) {
    const value = data.get(key);
    if (typeof value === 'string' && hasUrl(value)) {
      return 'Please remove web links from the name, phone, city, and ZIP fields and try again.';
    }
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
}): Screening {
  const reasons: string[] = [];
  let score = 0;
  let phishing = false;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };

  const text = normalizeText(input.message);

  const links = input.message.match(URL_RE) || [];
  if (links.length >= 3) add(3, `${links.length} links in the message`);
  else if (links.length > 0) add(1, links.length === 1 ? 'a link in the message' : '2 links in the message');

  const suspectHost = links.map(linkHost).find((host) => SUSPECT_LINK_HOSTS.some((bad) => hostMatches(host, bad)));
  if (suspectHost) add(3, `link to ${suspectHost} (shortener, chat, or scheduling page)`);

  const strong = findPhrases(text, STRONG_PITCH_PHRASES);
  // The bare word is checked in the message only: "Seo" is a surname.
  if (/\bseo\b/.test(text) && !strong.some((phrase) => phrase.includes('seo'))) strong.push('seo');
  for (const phrase of findPhrases(normalizeText(input.otherText || ''), STRONG_PITCH_PHRASES)) {
    if (!strong.includes(phrase)) strong.push(phrase);
  }
  if (strong.length) add(Math.min(strong.length * 2, 6), `sales-pitch wording: ${quoteList(strong)}`);

  // Two of these together still read like a real commercial inquiry ("I came
  // across your website and would you be interested in quoting..."), so two
  // alone stay under the threshold; three, or two plus a link, cross it.
  const weak = findPhrases(text, WEAK_PITCH_PHRASES);
  if (weak.length >= 2) add(Math.min(weak.length, 3), `generic outreach wording: ${quoteList(weak)}`);

  const optOut = findPhrases(text, OPT_OUT_PHRASES);
  if (optOut.length) add(3, `bulk-mail opt-out wording: ${quoteList(optOut)}`);

  if (VENDOR_SELF_ID_RE.test(text)) add(3, 'sender describes themselves as a marketing or web vendor');

  const botTopics = findPhrases(text, BOT_TOPIC_PHRASES);
  if (botTopics.length) add(3, `off-topic spam wording: ${quoteList(botTopics)}`);

  const threats = findPhrases(text, PHISHING_PHRASES);
  if (threats.length) {
    phishing = true;
    add(3, `legal-threat or account-warning wording: ${quoteList(threats)}`);
  }

  if (text && text === normalizeText(input.name)) add(3, 'message is identical to the name');
  if (input.message.length >= 20 && !/\s/.test(input.message) && links.length === 0) {
    add(3, 'message is one unbroken string of characters');
  }

  const script = scriptProfile(input.message.replace(URL_RE, ' '));
  if (script.letters >= 10 && script.nonLatin / script.letters >= 0.3) {
    add(3, 'message is largely written in a non-Latin script');
  } else if (script.mixedWord) {
    add(3, 'words mix Latin and Cyrillic letters');
  }

  if (input.elapsedMs !== null && input.elapsedMs < MIN_HUMAN_ELAPSED_MS) {
    add(3, `submitted ${Math.max(0, Math.round(input.elapsedMs))} ms after the page loaded`);
  } else if (input.elapsedMs === null && input.expectTimingSignal) {
    add(1, 'sent without the page script running');
  }

  return { score, reasons, quarantined: score >= QUARANTINE_SCORE, phishing };
}

// 'pass' = token is valid. 'fail' = Cloudflare says the token is bad,
// expired, or already used. 'unavailable' = we could not get an answer
// (network, Cloudflare error, or our own keys are wrong); the caller
// delivers the lead flagged as unverified instead of losing it.
async function verifyTurnstile(secret: string, token: string, ip: string): Promise<'pass' | 'fail' | 'unavailable'> {
  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', token);
  if (ip) body.set('remoteip', ip);
  // The same key on the retry lets Cloudflare answer it as a repeat of the
  // first request instead of reporting the token as already spent.
  body.set('idempotency_key', crypto.randomUUID());

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetchWithTimeout(
        TURNSTILE_VERIFY_URL,
        {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        },
        5_000
      );
      const result = (await resp.json()) as { success?: boolean; 'error-codes'?: string[] };
      if (result.success === true) return 'pass';
      const codes = Array.isArray(result['error-codes']) ? result['error-codes'] : [];
      if (codes.some((code) => TURNSTILE_CONFIG_ERRORS.has(code))) {
        console.error('Turnstile rejected our request; check TURNSTILE_SECRET_KEY', codes.join(','));
        return 'unavailable';
      }
      if (codes.includes('internal-error')) {
        console.error('Turnstile internal-error', attempt === 0 ? '(retrying)' : '(giving up)');
        continue;
      }
      return 'fail';
    } catch (err) {
      console.error('Turnstile siteverify failed', attempt === 0 ? '(retrying)' : '(giving up)', err);
    }
  }
  return 'unavailable';
}

function describeVerification(verification: 'passed' | 'not-configured' | 'unavailable'): string {
  if (verification === 'passed') return 'passed (Cloudflare Turnstile)';
  if (verification === 'unavailable') {
    return 'could not be checked — Turnstile did not answer or its keys are wrong; delivered anyway';
  }
  return 'not configured';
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
    // checked, not only the first.
    for (let index = text.indexOf(phrase); index !== -1; index = text.indexOf(phrase, index + 1)) {
      const before = index === 0 ? ' ' : text[index - 1];
      const after = index + phrase.length >= text.length ? ' ' : text[index + phrase.length];
      if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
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
    .replace(/^www\./, '')
    .split(/[/?#:]/)[0];
}

function hostMatches(host: string, target: string): boolean {
  return host === target || host.endsWith(`.${target}`);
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
    const resp = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      },
      8_000
    );
    if (!resp.ok) {
      console.error('Twilio SMS rejected', resp.status, await resp.text().catch(() => ''));
    }
  } catch (err) {
    console.error('Twilio SMS fetch failed', err);
  }
}

async function sendCustomerConfirmation(
  env: Env,
  name: string,
  email: string,
  formName: string,
  service: string
): Promise<void> {
  if (!email || !env.RESEND_API_KEY || !env.SEND_CUSTOMER_CONFIRMATION) {
    return;
  }
  const heading = formName.toLowerCase().includes('booking') ? 'booking request' : 'message';
  const text = [
    `Hi ${name.split(/\s+/)[0] || 'there'},`,
    '',
    `Thanks for sending us your ${heading}${service ? ` about ${service}` : ''}. We typically reply within one business day with next steps.`,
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
    const resp = await fetchWithTimeout(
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
      8_000
    );
    if (!resp.ok) {
      console.error('Customer confirmation rejected', resp.status, await resp.text().catch(() => ''));
    }
  } catch (err) {
    console.error('Customer confirmation fetch failed', err);
  }
}

// Wraps fetch with an AbortController-based timeout so a slow upstream
// (Resend, Twilio, Turnstile) can't hang the Pages Function past
// Cloudflare's edge timeout and surface as a 504 to the user.
async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function str(v: FormDataEntryValue | null): string {
  return typeof v === 'string' ? v.trim() : '';
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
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

function errorResponse(request: Request, message: string, status: number): Response {
  if (wantsJson(request)) {
    return new Response(JSON.stringify({ ok: false, error: message }), {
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
