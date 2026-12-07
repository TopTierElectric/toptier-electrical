# Contact form setup — Cloudflare Pages Function + Resend

All four lead forms (`/contact`, `/booking`, `/fast-estimate`, `/panel-upgrade-quote`)
POST to `/api/contact`, a Cloudflare Pages Function (`functions/api/contact.ts`)
that screens the submission for spam and sends email via [Resend](https://resend.com).

The function runs on Cloudflare's edge for free. Resend's free tier covers
3,000 emails per month and 100 per day — well above this site's volume.

> **Why Resend instead of MailChannels?** MailChannels deprecated the free
> Cloudflare Workers tier, and Cloudflare's own Email Service requires the
> Workers Paid plan ($5/mo). Resend stays free, and Cloudflare publishes an
> [official tutorial](https://developers.cloudflare.com/workers/tutorials/send-emails-with-resend/)
> for this exact integration.

## What you need to do once before this works

### 1. Create a Resend account and verify the domain

1. Sign up at https://resend.com (free, no credit card)
2. **Domains** → **Add Domain** → enter `toptier-electrical.com`
3. Resend will display a list of DNS records — typically:
   - 1× MX record (e.g. `feedback-smtp.us-east-1.amazonses.com`)
   - 1× SPF TXT record at the apex (`v=spf1 include:amazonses.com ~all` or similar — Resend's exact value)
   - 1× DKIM TXT record (long base64 public key under `resend._domainkey`)
   - 1× DMARC TXT record (optional, recommended)
4. Add each record to **Cloudflare DNS** for `toptier-electrical.com`:
   - **DNS → Records → Add record** for each
   - Use the exact Type / Name / Content Resend gives you
   - TTL: Auto, Proxy: DNS only (gray cloud)
5. Wait for Resend dashboard to mark the domain as **Verified** (1–5 min once DNS propagates)

> **SPF merge:** Cloudflare DNS will reject a second SPF record. If
> `toptier-electrical.com` already has a `v=spf1 ...` record (e.g. for
> Microsoft 365), edit the existing record to merge Resend's include into
> the same line — for example:
> `v=spf1 include:spf.protection.outlook.com include:amazonses.com ~all`

### 2. Generate an API key

1. In Resend dashboard → **API Keys** → **Create API Key**
2. Permission: **Sending access** is enough
3. Copy the key (shown once). Format: `re_xxxxxxxxxxxxxxxxxxx`

### 3. Add the API key to Cloudflare Pages

1. https://dash.cloudflare.com → **Workers & Pages** → **toptier-electrical** project
2. **Settings** → **Environment variables**
3. Add for **both** Production and Preview:

   | Variable         | Value                        |
   | ---------------- | ---------------------------- |
   | `RESEND_API_KEY` | the `re_...` key from Resend |
   - Click **Encrypt** so the key is treated as a secret.

4. **Deployments** → top deployment → **Retry deployment** so the new env var takes effect.

### 4. (Optional) Override the recipient

If you want submissions to go to a different inbox without redeploying:

| Variable            | Default                       | Purpose                        |
| ------------------- | ----------------------------- | ------------------------------ |
| `CONTACT_RECIPIENT` | `info@toptier-electrical.com` | Override the recipient address |

### 5. (Optional) SMS lead alerts via Twilio

When all four of these Pages secrets are set, every successful form
submission also fires an SMS to the owner so the lead gets a real-time
ping (response speed is the single biggest driver of close rate in home
services). Sending is best-effort — a Twilio failure does not affect the
user-facing success response.

| Variable             | Value                                                          |
| -------------------- | -------------------------------------------------------------- |
| `TWILIO_ACCOUNT_SID` | from https://console.twilio.com (starts with `AC...`)          |
| `TWILIO_AUTH_TOKEN`  | from https://console.twilio.com (Secret in Pages dashboard)    |
| `TWILIO_FROM_NUMBER` | a verified Twilio number, E.164 format e.g. `+16165550100`     |
| `OWNER_PHONE`        | destination phone for alerts, E.164 format e.g. `+16163347159` |

Without all four set, the SMS path is silently skipped and the rest of
the function works unchanged.

### 6. (Optional) Customer auto-confirmation email

Sends a friendly "we got your message" reply to the customer right after
submission. Sets expectation, builds the relationship, and primes the
review-request workflow that runs after each completed job.

| Variable                     | Value to enable          | Purpose                                 |
| ---------------------------- | ------------------------ | --------------------------------------- |
| `SEND_CUSTOMER_CONFIRMATION` | any non-empty (e.g. `1`) | Turn on the customer auto-confirm email |

Uses the same `RESEND_API_KEY`. If unset or empty, the auto-confirm is
silently skipped.

### 7. Spam protection (Cloudflare Turnstile)

The forms are screened in layers. Layers 1–3 are always on; layer 4 turns
on when its two keys are set.

1. **Honeypot** — a hidden field real visitors never fill. A filled
   honeypot is dropped silently.
2. **Format checks** — links or line breaks in the name/phone/ZIP fields,
   HTML or BBCode link markup, and oversized fields are rejected with a
   message the visitor can read and fix.
3. **Content screening** — sales-pitch wording (SEO, web design, lead
   generation, funding…), link shorteners, bulk-mail opt-out language,
   non-Latin scripts, and implausibly fast submissions add up to a score.
   A message over the threshold is **still emailed**, with the subject
   prefixed `[Possible spam]` and the reasons listed at the top, but it
   does **not** send the text alert or the customer auto-reply. Nothing is
   ever discarded at this layer, so a misjudged real lead is not lost.
4. **Cloudflare Turnstile** — an automated "is this a real browser" check
   (free, no puzzles for normal visitors). A submission without a valid
   token is rejected with a message asking the visitor to retry or call.

#### Turning Turnstile on

1. https://dash.cloudflare.com → **Turnstile** → **Add widget**
   - Hostname: `toptier-electrical.com` (this also covers `www.`)
   - Widget mode: **Managed**
2. Copy the **Site key** and the **Secret key**.
3. **Workers & Pages** → **toptier-electrical** → **Settings** →
   **Environment variables** → add to **Production**:

   | Variable                    | Value          | Type               |
   | --------------------------- | -------------- | ------------------ |
   | `PUBLIC_TURNSTILE_SITE_KEY` | the site key   | Plain text         |
   | `TURNSTILE_SECRET_KEY`      | the secret key | Secret (encrypted) |

4. **Deployments** → top deployment → **Retry deployment**. The site key
   is baked into the pages at build time, so the redeploy is required.
5. Check https://www.toptier-electrical.com/api/health — `formVerification`
   should read `"enforcing"`. Then send one real test through `/contact`:
   a small Cloudflare box appears above the submit button, and the email
   that arrives ends with `Human verification: passed (Cloudflare Turnstile)`.

Both keys are required. With only one set, verification stays **off** (the
health endpoint says which one is missing) rather than rejecting visitors.
Leave the Preview environment without keys: preview deployments run on
`*.pages.dev` hostnames the widget does not cover.

#### How failures are handled

| Situation                                            | What happens                                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| Visitor's token is missing, expired, or already used | Rejected; the form shows a retry / call-or-text message                         |
| Ad blocker stops the Turnstile script                | Rejected; the form explains the blocker and offers call or text                 |
| Cloudflare's verification service is unreachable     | Delivered anyway, subject prefixed `[Unverified]`                               |
| The secret key is wrong                              | Delivered anyway, subject prefixed `[Unverified]` — fix the key if you see this |
| JavaScript is off (plain form post)                  | Rejected with a plain error page that offers call, text, and the form link      |

To turn Turnstile off, delete either variable and redeploy.

#### Troubleshooting

- **No widget on the form** — `PUBLIC_TURNSTILE_SITE_KEY` was not present
  at build time. Confirm it is set for Production and redeploy.
- **Widget shows an error** — the hostname is not on the widget's list
  (Cloudflare dashboard → Turnstile → the widget → Hostnames), or the
  browser console shows a Content-Security-Policy block. The policy in
  `public/_headers` must list `https://challenges.cloudflare.com` under
  both `script-src` and `frame-src`.
- **Every email says `[Unverified]`** — the secret key does not match the
  site key. Re-copy both from the same widget.
- **Uptime alerts after adding a firewall or rate-limit rule** — the
  monitors in `monitoring/` fetch `/contact`, `/thank-you`, and
  `/script.js` from GitHub's servers every 30 minutes; a rule that
  challenges datacenter traffic will trip them.

The decision logic is covered by `npm run test:contact-function`.

## Cleanup of the old MailChannels records (optional)

These records were added during the abandoned MailChannels attempt and are
no longer needed. They're inert — leave them or remove them at your leisure:

- TXT at `_mailchannels.toptier-electrical.com` (`v=mc1 cfid=...`)
- The `include:relay.mailchannels.net` fragment in the apex SPF record (you
  can drop just that include, leaving the rest of the SPF intact)

## Local testing

Pages Functions don't run under `astro dev`. To exercise the function
locally:

```bash
npm run build
RESEND_API_KEY=re_... npx wrangler pages dev dist --compatibility-date=2025-03-30
```

Then submit `/contact` at `http://localhost:8788/contact`. Sends go to
Resend's real production API — submissions will reach the recipient inbox.
Use `CONTACT_RECIPIENT` to redirect to a test inbox if needed.

To exercise Turnstile locally, build and run with Cloudflare's dummy keys
(`PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA` always passes, paired
with `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`). Never put
real keys in the repository.
