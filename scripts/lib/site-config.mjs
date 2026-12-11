import fs from 'node:fs';

const siteConfigPath = new URL('../../src/data/site.json', import.meta.url);

export const loadSiteConfig = () => JSON.parse(fs.readFileSync(siteConfigPath, 'utf8'));

export const validateSiteConfig = (config) => {
  const errors = [];
  const phoneDigits = (config.business?.phoneE164 ?? '').replace(/\D/g, '');
  if (phoneDigits.includes('555')) errors.push('business.phoneE164 must not contain placeholder 555 digits.');

  const reviewUrl = config.seo?.googleReviewUrl ?? '';
  if (!/^https:\/\/g\.page\//.test(reviewUrl) || /example|placeholder/i.test(reviewUrl)) {
    errors.push('seo.googleReviewUrl must be a real g.page review URL.');
  }

  if (!Array.isArray(config.seo?.socialProfiles) || config.seo.socialProfiles.length === 0) {
    errors.push('seo.socialProfiles must contain at least one production social profile URL.');
  }

  if (config.site?.origin) {
    const originHost = new URL(config.site.origin).hostname.replace(/^www\./, '');
    const domain = (config.site.domain ?? '').replace(/^www\./, '');
    if (originHost !== domain) errors.push('site.origin host must match site.domain.');
  }

  // The Turnstile SITE key is public (it is printed in the page source).
  // The SECRET key is longer and must never be committed.
  const turnstileSiteKey = config.site?.turnstileSiteKey ?? '';
  if (typeof turnstileSiteKey !== 'string') {
    errors.push('site.turnstileSiteKey must be a string (empty until Turnstile is set up).');
  } else if (turnstileSiteKey.length > 30) {
    errors.push(
      'site.turnstileSiteKey is too long to be a Turnstile SITE key (about 24 characters). It looks like the ' +
        'secret key, which belongs only in the Cloudflare dashboard and must never be committed.'
    );
  } else if (/^[123]x0+/.test(turnstileSiteKey)) {
    errors.push(
      "site.turnstileSiteKey is one of Cloudflare's test keys. Test keys are for local runs only, through the " +
        'PUBLIC_TURNSTILE_SITE_KEY build variable; with the real secret they reject every visitor.'
    );
  } else if (turnstileSiteKey && !/^0x[0-9A-Za-z_-]{18,28}$/.test(turnstileSiteKey)) {
    errors.push(
      'site.turnstileSiteKey does not look like a Turnstile site key (it should start with 0x and be about 24 ' +
        'characters, with no spaces or quotes). Copy it again from Cloudflare dashboard > Turnstile > the widget.'
    );
  }

  const placeholderPattern = /your\s+business|example|placeholder|acme/i;
  if (placeholderPattern.test(config.business?.name ?? '')) {
    errors.push('business.name contains placeholder identity text.');
  }

  return errors;
};
