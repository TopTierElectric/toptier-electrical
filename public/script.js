/* global gtag */
// Basic JavaScript to handle mobile navigation toggle
document.addEventListener('DOMContentLoaded', function () {
  const menuToggle = document.querySelector('.menu-toggle');
  const nav = document.getElementById('main-nav');
  function setMobileNavOpen(open) {
    if (!menuToggle || !nav) {
      return;
    }
    nav.classList.toggle('active', open);
    menuToggle.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('menu-open', open);
  }

  if (menuToggle && nav) {
    menuToggle.addEventListener('click', function () {
      const isExpanded = menuToggle.getAttribute('aria-expanded') === 'true';
      setMobileNavOpen(!isExpanded);
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && nav.classList.contains('active')) {
        setMobileNavOpen(false);
      }
    });

    document.addEventListener('click', function (event) {
      const clickedInsideNav = nav.contains(event.target);
      const clickedToggle = menuToggle.contains(event.target);
      if (!clickedInsideNav && !clickedToggle && nav.classList.contains('active')) {
        setMobileNavOpen(false);
      }
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 1200 && nav.classList.contains('active')) {
        setMobileNavOpen(false);
      }
    });

    window.addEventListener('orientationchange', function () {
      if (nav.classList.contains('active')) {
        setMobileNavOpen(false);
      }
    });
  }

  // Highlight the current page in the navigation
  let currentPath = window.location.pathname.split('/').pop() || '';
  if (!currentPath || currentPath === 'index') {
    currentPath = '';
  }

  // Normalize legacy .html URLs to extensionless values.
  if (currentPath.endsWith('.html')) {
    currentPath = currentPath.slice(0, -5);
  }
  // Map blog articles and service detail pages to their parent nav items
  if (currentPath.startsWith('blog-')) {
    currentPath = 'blog';
  }
  if (
    [
      'panel-upgrades',
      'ev-chargers',
      'lighting',
      'electrical-repairs',
      'generators',
      'energy-solutions',
      'energy-consulting',
    ].includes(currentPath)
  ) {
    currentPath = 'services';
  }
  const navLinks = document.querySelectorAll('header nav a');
  navLinks.forEach(function (link) {
    const href = link.getAttribute('href') || '';
    let linkTarget = href.split('/').pop();
    if (linkTarget === 'index') {
      linkTarget = '';
    }
    if (linkTarget.endsWith('.html')) {
      linkTarget = linkTarget.slice(0, -5);
    }
    if (linkTarget === currentPath) {
      link.classList.add('active');
      // Mark the current page for accessibility
      link.setAttribute('aria-current', 'page');
    }
    // Close the mobile nav when a link is clicked
    link.addEventListener('click', function () {
      if (nav.classList.contains('active')) {
        setMobileNavOpen(false);
      }
    });
  });

  function tteTrack(eventName, meta) {
    window.dispatchEvent(new CustomEvent('tte:track', { detail: { eventName, meta } }));
  }

  window.addEventListener('tte:track', function (event) {
    const detail = event.detail || {};
    const eventName = detail.eventName || '';
    const meta = detail.meta || {};
    if (!eventName) return;

    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: eventName, ...meta });

    if (typeof gtag === 'function') {
      gtag('event', eventName, meta);
    }
  });

  // ---- Cloudflare Turnstile (form spam check) ----
  // A form only contains a [data-turnstile-sitekey] mount point when a site
  // key was configured at build time; without one everything below is inert.
  // The server decides whether a token is required, so this code never
  // blocks a submission itself: it attaches a token when it has one.
  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  const TURNSTILE_WAIT_MS = 10000;
  const turnstileEntries = [];
  let turnstileScriptState = 'idle';

  function settleTurnstile(entry) {
    const waiters = entry.waiters;
    entry.waiters = [];
    waiters.forEach(function (resolveWaiter) {
      resolveWaiter();
    });
  }

  function failTurnstile(entry) {
    entry.token = '';
    entry.failed = true;
    settleTurnstile(entry);
  }

  function renderTurnstile(entry) {
    if (entry.widgetId !== null || !window.turnstile) return;
    const width = entry.slot.clientWidth;
    try {
      entry.widgetId = window.turnstile.render(entry.slot, {
        sitekey: entry.slot.getAttribute('data-turnstile-sitekey'),
        action: entry.slot.getAttribute('data-turnstile-action') || undefined,
        theme: 'light',
        // The standard widget needs 300px; narrow phones get the compact one.
        size: width > 0 && width < 300 ? 'compact' : 'flexible',
        callback: function (token) {
          entry.token = token;
          entry.failed = false;
          settleTurnstile(entry);
        },
        'expired-callback': function () {
          entry.token = '';
        },
        'timeout-callback': function () {
          entry.token = '';
        },
        'error-callback': function () {
          failTurnstile(entry);
          return true;
        },
        'unsupported-callback': function () {
          failTurnstile(entry);
        },
      });
    } catch {
      failTurnstile(entry);
    }
  }

  function loadTurnstile() {
    if (turnstileScriptState !== 'idle' || !turnstileEntries.length) return;
    turnstileScriptState = 'loading';
    const script = document.createElement('script');
    script.src = TURNSTILE_SRC;
    script.async = true;
    script.onload = function () {
      turnstileScriptState = 'ready';
      turnstileEntries.forEach(renderTurnstile);
    };
    script.onerror = function () {
      // Blocked by an ad blocker or network filter, or Cloudflare is down.
      turnstileScriptState = 'failed';
      turnstileEntries.forEach(failTurnstile);
    };
    document.head.appendChild(script);
  }

  // Resolves with a token, or '' if none arrives within TURNSTILE_WAIT_MS.
  function turnstileToken(entry) {
    return new Promise(function (resolve) {
      if (!entry || entry.token || entry.failed) {
        resolve(entry ? entry.token : '');
        return;
      }
      loadTurnstile();
      let settled = false;
      const finish = function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(entry.token);
      };
      const timer = window.setTimeout(finish, TURNSTILE_WAIT_MS);
      entry.waiters.push(finish);
    });
  }

  // A token is single-use: once a request has gone out, get a fresh one.
  function resetTurnstile(entry) {
    if (!entry) return;
    entry.token = '';
    if (entry.widgetId === null || !window.turnstile) return;
    entry.failed = false;
    try {
      window.turnstile.reset(entry.widgetId);
    } catch {
      entry.failed = true;
    }
  }

  // Bound right away rather than with the deferred tracking below: until
  // this handler is attached a submit is a plain browser POST, which can
  // carry neither a spam-check token nor the timing field.
  document.querySelectorAll('form[data-enhanced-form]').forEach(function (form) {
    const submitButton = form.querySelector('button[type="submit"]');
    const status = form.querySelector('[data-form-status]');
    const originalLabel = submitButton ? submitButton.textContent : '';
    const turnstileSlot = form.querySelector('[data-turnstile-sitekey]');
    let turnstileEntry = null;
    let submitting = false;

    if (turnstileSlot) {
      turnstileEntry = { slot: turnstileSlot, widgetId: null, token: '', failed: false, waiters: [] };
      turnstileEntries.push(turnstileEntry);
      form.addEventListener('focusin', loadTurnstile, { once: true });
      form.addEventListener('pointerdown', loadTurnstile, { once: true, passive: true });
    }

    function setStatus(message, state) {
      if (!status) return;
      status.textContent = message;
      status.setAttribute('data-state', state);
    }

    function setBusy(busy) {
      if (!submitButton) return;
      submitButton.disabled = busy;
      if (busy) {
        submitButton.setAttribute('aria-busy', 'true');
        submitButton.textContent = 'Submitting...';
      } else {
        submitButton.removeAttribute('aria-busy');
        submitButton.textContent = originalLabel;
      }
    }

    form.addEventListener('submit', function (event) {
      const requiredFields = form.querySelectorAll('[required]');
      let invalidField = null;
      requiredFields.forEach(function (field) {
        if (invalidField) return;
        const isCheckable = field.type === 'checkbox' || field.type === 'radio';
        const isMissing = isCheckable ? !field.checked : !field.value || !field.value.trim();
        if (isMissing) invalidField = field;
      });

      if (invalidField) {
        event.preventDefault();
        setStatus('Please complete all required fields before submitting.', 'error');
        invalidField.focus();
        return;
      }

      // Progressive enhancement: when fetch is available, submit via AJAX so
      // success and error states surface inline. Without fetch, fall through
      // to a normal browser POST and let the server answer with a page.
      if (typeof window.fetch !== 'function') {
        setStatus("Submitting your request. We'll follow up shortly.", 'success');
        return;
      }

      event.preventDefault();
      if (submitting) return;
      submitting = true;
      setBusy(true);
      const waitingOnCheck = turnstileEntry && !turnstileEntry.token && !turnstileEntry.failed;
      setStatus(waitingOnCheck ? 'Running a quick spam check...' : 'Sending...', 'pending');

      const action = form.getAttribute('action') || '/api/contact';
      turnstileToken(turnstileEntry)
        .then(function (token) {
          setStatus('Sending...', 'pending');
          const body = new FormData(form);
          // Milliseconds since the page started loading; the server treats
          // an implausibly fast submission as a bot signal.
          body.set('_elapsed', String(Math.round(window.performance.now())));
          if (turnstileEntry) {
            if (token) body.set('cf-turnstile-response', token);
            else body.delete('cf-turnstile-response');
          }
          return fetch(action, {
            method: 'POST',
            body: body,
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
          });
        })
        .then(function (response) {
          return response
            .json()
            .catch(function () {
              // Not our JSON (an interstitial or proxy page): never report
              // that as a delivered request.
              return { ok: false };
            })
            .then(function (json) {
              return { response: response, json: json };
            });
        })
        .then(function (result) {
          if (result.response.ok && result.json.ok === true) {
            setStatus(result.json.message || "Thanks — we'll respond within one business day.", 'success');
            form.reset();
            tteTrack('generate_lead', { formName: form.getAttribute('name') || 'unnamed' });
          } else if (result.response.status === 403 && turnstileEntry && turnstileEntry.failed) {
            setStatus(
              "Our spam check couldn't load. An ad blocker or privacy filter may be blocking it. Please call or text (616) 334-7159, or pause the blocker and reload this page.",
              'error'
            );
          } else {
            const message =
              result.json && result.json.error
                ? result.json.error
                : 'Something went wrong. Please call (616) 334-7159 or email info@toptier-electrical.com.';
            setStatus(message, 'error');
          }
        })
        .catch(function () {
          setStatus('Network error. Please call (616) 334-7159 or email info@toptier-electrical.com.', 'error');
        })
        .then(function () {
          resetTurnstile(turnstileEntry);
          setBusy(false);
          submitting = false;
        });
    });

    form.addEventListener('invalid', function (event) {
      event.preventDefault();
      setStatus('Please fix highlighted fields and try again.', 'error');
    });
  });

  if (turnstileEntries.length) {
    // Start the check shortly after load so a token is usually ready by the
    // time the form is filled in, without competing with first paint.
    window.setTimeout(loadTurnstile, 2500);
    // A page restored from the back/forward cache still holds a spent token.
    window.addEventListener('pageshow', function (event) {
      if (event.persisted) turnstileEntries.forEach(resetTurnstile);
    });
  }

  function initEngagementTracking() {
    function trackCta(target) {
      if (!target) {
        return;
      }
      const ctaLabel = target.getAttribute('data-cta');
      if (ctaLabel) {
        tteTrack('cta_click', { ctaLabel });
      }
    }

    document.addEventListener('click', function (event) {
      const gaTarget = event.target.closest('[data-ga-event]');
      if (gaTarget && typeof gtag === 'function') {
        gtag('event', gaTarget.dataset.gaEvent, {
          event_label: gaTarget.dataset.gaLabel || '',
          event_destination: gaTarget.dataset.gaDestination || '',
        });
      }

      const analyticsTarget = event.target.closest('[data-analytics-event]');
      if (analyticsTarget && typeof gtag === 'function') {
        gtag('event', analyticsTarget.dataset.analyticsEvent, {
          link_url: analyticsTarget.href || window.location.href,
          page_path: window.location.pathname,
        });
      }

      const link = event.target.closest('a[href]');
      const button = event.target.closest('button[data-cta]');
      trackCta(button || link);
      if (!link) {
        return;
      }
      const href = link.getAttribute('href') || '';
      if (href.startsWith('tel:')) {
        tteTrack('phone_click', { href });
      }
      if (href.startsWith('sms:')) {
        tteTrack('sms_click', { href });
      }
      if (href.startsWith('mailto:')) {
        tteTrack('email_click', { href });
      }
    });

    document.querySelectorAll('form').forEach(function (form) {
      form.addEventListener('submit', function () {
        tteTrack('form_submit', {
          formName: form.getAttribute('name') || 'unnamed',
        });
      });
    });
  }

  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(initEngagementTracking, { timeout: 1500 });
  } else {
    window.setTimeout(initEngagementTracking, 800);
  }
});
