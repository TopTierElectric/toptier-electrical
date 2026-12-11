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
2. **Settings** → **Variables and Secrets** → **Add**
3. Add for **Production**, with type **Secret**:

   | Variable         | Value                        |
   | ---------------- | ---------------------------- |
   | `RESEND_API_KEY` | the `re_...` key from Resend |
   - Leave the Preview environment without it. Preview deployments
     (`*.pages.dev`) refuse form submissions unless
     `ALLOW_PREVIEW_SUBMISSIONS` is set to `1` there, so they need no keys.

   > This project is configured through `wrangler.jsonc`, which makes
   > plain-text variables read-only in the dashboard. Every variable in
   > this document can be added as type **Secret** instead; the function
   > reads a secret the same way. A new or changed value takes effect on
   > the next deployment.

4. **Deployments** → top deployment → **Retry deployment** so the new env var takes effect.

### 4. (Optional) Override the recipient

If you want submissions to go to a different inbox (takes effect on the
next deployment):

| Variable            | Default                       | Purpose                        |
| ------------------- | ----------------------------- | ------------------------------ |
| `CONTACT_RECIPIENT` | `info@toptier-electrical.com` | Override the recipient address |

### 5. (Optional) SMS lead alerts via Twilio

When all four of these Pages secrets are set, a delivered lead also fires
an SMS to the owner so the lead gets a real-time ping. Submissions flagged
as possible spam, and ones delivered while Cloudflare rejects the Turnstile
secret, arrive by email only (see section 7). Response speed is the single biggest
driver of close rate in home services. Sending is best-effort — a Twilio failure does not affect the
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
on once Turnstile is set up, and it is the one that stops volume.

1. **Honeypot** — a hidden field real visitors never fill. While Turnstile
   is off, a submission with it filled is dropped silently (nothing is kept).
   With Turnstile on, one that also passes the Turnstile check came from a
   real browser, so it is delivered as `[Possible spam]` instead of dropped.
2. **Format checks** — a web link, a line break or tag-shaped text
   (`<b>…</b>`) in a short field (name, phone, city, ZIP), link code
   (`<a href=…>`, `[url=…]`) in the message, and oversized input are
   rejected with a message the visitor can read and fix. Ordinary angle
   brackets in a message (`Jim <jim@example.com>`, `<20A>`) are fine, and
   invisible characters a paste can carry are tidied away, not refused.
3. **Content screening** — sales-pitch wording (SEO, web design, lead
   generation, funding…), the shape of a sales approach (the sender talks
   about what they do for "your business" and nothing in the message is
   about electrical work), link shorteners, bulk-mail opt-out language,
   non-Latin scripts, and implausibly fast submissions add up to a score.
   A message at or over the threshold is **still emailed**, with the subject
   prefixed `[Possible spam]` and the reasons listed at the top, but it
   does **not** send the text alert or the customer auto-reply. Nothing is
   ever discarded at this layer, so a misjudged real lead is not lost.
   This layer is deliberately cautious: it is tuned so that genuine
   customers are not flagged, and a pitch written in plain, polite prose
   can still get through it.
4. **Cloudflare Turnstile** — an automated "is this a real browser" check
   (free). A small Cloudflare box appears above the submit button; for most
   visitors it completes by itself, a few are asked to tick it. A submission
   without a valid token is rejected with a message asking the visitor to
   retry or call.

Preview deployments (`*.pages.dev`), local copies, and anything else that
is not `www.toptier-electrical.com` refuse form submissions outright: they
sit outside this protection and no customer is ever sent to one.

#### Turning Turnstile on

Turnstile has two keys. The **site key** is public and is built into the
pages. The **secret key** stays in the Cloudflare dashboard.

1. https://dash.cloudflare.com → **Turnstile** → **Add widget**
   - Hostname: `toptier-electrical.com` (this also covers `www.`)
   - Widget mode: **Managed**
2. Copy the **Site key** and the **Secret key** (both come from the same
   widget; a pair from two different widgets will not work).
3. **Secret key** → **Workers & Pages** → **toptier-electrical** →
   **Settings** → **Variables and Secrets** → **Add**, type **Secret**,
   name `TURNSTILE_SECRET_KEY`, environment **Production**.
4. **Site key** → put it in `src/data/site.json` as `site.turnstileSiteKey`
   and merge that change. It is safe to share and commit: it is printed in
   the page source of every site that uses Turnstile. `npm run verify`
   refuses a value that is too long to be a site key (the secret), is not
   shaped like one, or is one of Cloudflare's test keys.
5. Merging deploys the site. If the secret was added after the last
   deployment, also use **Deployments** → top deployment → **Retry
   deployment** so it takes effect.
6. Open https://www.toptier-electrical.com/api/health and read
   `formVerification`:

   | Value                | Meaning                                                                                |
   | -------------------- | -------------------------------------------------------------------------------------- |
   | `enforcing`          | On: the secret is set and the live contact page contains the widget.                   |
   | `off`                | Not set up.                                                                            |
   | `secret-key-missing` | The widget is on the pages, but `TURNSTILE_SECRET_KEY` is not set for this deployment. |
   | `widget-not-built`   | The secret is set, but the live pages have no widget: no site key reached the build.   |
   | `test-key-mismatch`  | One of the two keys is a Cloudflare test key and the other is a real one.              |
   | `unknown`            | The secret is set, but the live form page could not be read. Treated as off.           |

   Anything other than `enforcing` means forms are still accepted **without**
   the check, and the page does not hold a visitor up waiting for one. The
   check is only enforced when the live page really has the widget, so a
   half-finished setup cannot reject visitors for a widget that is not
   there. What `enforcing` cannot tell you is whether the site key is the
   right one; step 7 does.

7. **Send one real test through `/contact`.** This is the only way to
   confirm the two keys work and belong together. Expect a small Cloudflare
   box above the submit button, the normal thank-you message, and an email
   whose second line reads `Human verification: passed (Cloudflare Turnstile)`.
   - If the form says the spam check **"hit a problem on this device"**, the
     site key is wrong (a typo, or a key from a deleted widget) or the
     hostname is not on the widget's list.
   - If it says the spam check **"expired or didn't complete"** every time,
     the site key and secret key are from different widgets: re-copy both
     from the same one.
   - Until it works, delete `TURNSTILE_SECRET_KEY` and redeploy to switch
     the check off; no lead is rejected while it is off.

> **Why the site key is in the repository.** This project is configured
> through `wrangler.jsonc`, and Cloudflare then treats that file as the
> source of truth: plain-text variables are normally read-only in the
> dashboard (secrets can still be added there). A
> `PUBLIC_TURNSTILE_SITE_KEY` build variable, where one can be set,
> overrides the value in `site.json`.

#### How failures are handled

| Situation                                             | What happens                                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Visitor's token is missing, expired, or already used  | Rejected; the form says what to do and offers call or text. What the visitor typed stays in the form. |
| Cloudflare asks the visitor to tick a box             | The form says so and waits up to two minutes for them.                                                |
| Ad blocker or filter stops the Turnstile script       | Rejected; the form explains the blocker and offers call or text.                                      |
| Cloudflare's verification service is down or erroring | Delivered anyway with the text alert (no auto-reply), subject prefixed `[Unverified]`.                |
| Cloudflare rejects the secret key (mistyped, deleted) | Delivered by email only (no text alert, no auto-reply), subject prefixed `[Unverified]`. Fix the key. |
| Site key is wrong, or the two keys do not match       | Every submission is rejected. Step 7's test submission catches this.                                  |
| The mail service refuses the visitor's email address  | Sent again without it as Reply-To (the address is still in the body), so the lead still arrives.      |
| JavaScript is off (plain form post)                   | Rejected with a plain error page that offers call, text, and the form link.                           |

To turn Turnstile off, delete `TURNSTILE_SECRET_KEY` and redeploy. The
widget may stay on the pages: the page asks `/api/health` before waiting
on it, and sends straight away when the check is off.

#### Troubleshooting

- **No widget on the form / health says `widget-not-built`** —
  `site.turnstileSiteKey` is empty in the deployed build. Add it and
  deploy. A site built on a laptop and uploaded with `npm run deploy` uses
  whatever key that build had.
- **Widget shows an error, or the form says the spam check "hit a problem
  on this device"** — the site key is wrong, the hostname is not on the
  widget's list (Cloudflare dashboard → Turnstile → the widget → Settings →
  Hostname Management), or the browser console shows a
  Content-Security-Policy block. The policy in `public/_headers` must list
  `https://challenges.cloudflare.com` under both `script-src` and
  `frame-src`. The browser console also shows
  `Turnstile spam check error <code>`; Cloudflare documents the codes.
  On preview deployments the widget reports an invalid domain unless
  `toptier-electrical.pages.dev` is added to its hostnames. That is
  harmless: previews do not accept submissions.
- **Every email says `[Unverified]`** — Cloudflare is rejecting the secret
  key, or its verification service is failing. The second line of the email
  says which. For a rejected key, re-copy the secret from the widget.
- **No emails at all since turning it on** — see step 7. To see why
  submissions are being refused, open Workers & Pages → the project → the
  latest deployment → Functions → Real-time Logs and start the stream
  **before** sending a test (logs are not kept). A token Cloudflare refused
  shows as `Turnstile rejected the token:` with its reason; a submission
  that arrived with no token at all is not logged.
- **Uptime alerts after adding a firewall or rate-limit rule** — the
  monitors in `monitoring/` fetch `/contact`, `/thank-you`, and
  `/script.js` from GitHub's servers every 30 minutes; a rule that
  challenges datacenter traffic will trip them.

#### Deployments published before this change

Every past deployment keeps its own `<hash>.toptier-electrical.pages.dev`
address with the code and keys it was published with. Deployments of this
code refuse form posts on those addresses; ones published earlier still
accept them, with no check. Those addresses are not linked or indexed and
are hard to guess, so this is a low risk, but it can be closed with either
of:

- **Workers & Pages** → the project → **Settings** → **General** →
  enable the **Access policy**, which puts the project's `*.pages.dev`
  deployment addresses behind a Cloudflare login (afterwards, confirm an
  old deployment address asks for one), or
- delete old deployments, or rotate `RESEND_API_KEY` and
  `TWILIO_AUTH_TOKEN` (old deployments keep the old values).

#### What is tested

`npm run test:contact-function` (run in CI) covers the server's decisions —
reject, flag, deliver, alert — against mocked Resend, Twilio and Cloudflare.
It posts every value each real form can send, and screens two corpora kept
in `scripts/fixtures/contact-corpus.mjs`: 377 realistic customer messages,
of which one (a customer's own `bit.ly` link) is knowingly flagged, and 75
typical pitches, of which 19 get through the wording screen and are listed
there. The page script is checked in a browser by
`node scripts/e2e-forms.mjs`, which is run by hand (it needs Chromium) and
is not part of CI.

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
npx wrangler pages dev dist --compatibility-date=2025-03-30 \
  --binding RESEND_API_KEY=re_... --binding ALLOW_PREVIEW_SUBMISSIONS=1
```

Then submit `/contact` at `http://localhost:8788/contact`.
`ALLOW_PREVIEW_SUBMISSIONS` (`1` or `true`) is what lets a local or preview
copy deliver at all; without it the form answers with a "preview copy"
message. With it,
sends go to Resend's real production API and reach the recipient inbox,
tagged `[Preview site]` and without a text alert. Use `CONTACT_RECIPIENT`
to redirect to a test inbox if needed.

To exercise Turnstile locally, build and run with Cloudflare's dummy keys:
`PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run build` (always
passes), then add `--binding TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`
to the `wrangler pages dev` command. Never put the real secret key in the
repository.
