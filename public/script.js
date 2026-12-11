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
  // How long a submit waits for an automatic check, and for one where
  // Cloudflare is showing the visitor a box to tick.
  const TURNSTILE_WAIT_MS = 10000;
  const TURNSTILE_INTERACTIVE_WAIT_MS = 120000;
  // Error-code families Turnstile retries by itself (Cloudflare's
  // client-side error table). Any other code cannot fix itself on this page.
  const TURNSTILE_RETRYABLE = /^(?:1106|2005|300|600)/;
  const CALL_OR_TEXT = 'call or text (616) 334-7159';
  const turnstileEntries = [];
  // idle | loading | ready | failed
  let turnstileScriptState = 'idle';
  let enforcementLookup = null;

  // Per-form widget state:
  //   failed      there is no widget: the script or the render failed. Tried
  //               again on the next submit.
  //   gaveUp      there is a widget but it is not going to produce a token
  //               (a fatal error code, or an error that did not clear within
  //               a wait). Cleared only when a token arrives. A submit does
  //               not wait while either flag is set.
  //   errored     the widget reported a problem Turnstile is retrying.
  //   interactive Cloudflare is showing the visitor a box to tick.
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

  // Tells a submit that is waiting on this widget what just changed.
  function notifyTurnstile(entry, change) {
    if (entry.onChange) entry.onChange(change);
  }

  function renderTurnstile(entry) {
    if (entry.widgetId !== null || !window.turnstile) return;
    const width = entry.slot.clientWidth;
    let widgetId;
    try {
      widgetId = window.turnstile.render(entry.slot, {
        sitekey: entry.slot.getAttribute('data-turnstile-sitekey'),
        action: entry.slot.getAttribute('data-turnstile-action') || undefined,
        theme: 'light',
        // The standard widget needs 300px; narrower slots get the compact
        // one. The stylesheet reserves the matching height the same way.
        size: width > 0 && width < 300 ? 'compact' : 'flexible',
        callback: function (token) {
          entry.token = token;
          entry.failed = false;
          entry.gaveUp = false;
          entry.errored = false;
          entry.interactive = false;
          settleTurnstile(entry);
        },
        'expired-callback': function () {
          entry.token = '';
        },
        'timeout-callback': function () {
          // The box was shown and not ticked in time.
          entry.token = '';
          entry.interactive = false;
          notifyTurnstile(entry, 'timeout');
        },
        'before-interactive-callback': function () {
          entry.interactive = true;
          notifyTurnstile(entry, 'interactive');
        },
        'after-interactive-callback': function () {
          entry.interactive = false;
          notifyTurnstile(entry, 'checking');
        },
        'error-callback': function (code) {
          const text = String(code || 'unknown');
          entry.token = '';
          if (TURNSTILE_RETRYABLE.test(text)) {
            entry.errored = true;
            notifyTurnstile(entry, 'error');
          } else {
            entry.gaveUp = true;
            settleTurnstile(entry);
          }
          if (window.console && console.warn) {
            console.warn('Turnstile spam check error ' + text + ' (see docs/contact-form-setup.md).');
          }
          // Handled here; stops Turnstile from also throwing.
          return true;
        },
        'unsupported-callback': function () {
          entry.token = '';
          entry.gaveUp = true;
          settleTurnstile(entry);
        },
      });
    } catch {
      widgetId = undefined;
    }
    // render() returns undefined when it could not create the widget.
    if (typeof widgetId === 'string' && widgetId) entry.widgetId = widgetId;
    else failTurnstile(entry);
  }

  function loadTurnstile() {
    if (turnstileScriptState !== 'idle' || !turnstileEntries.length) return;
    turnstileScriptState = 'loading';
    const script = document.createElement('script');
    const fail = function () {
      // Blocked by an ad blocker or network filter, a dropped connection,
      // or Cloudflare is down.
      turnstileScriptState = 'failed';
      if (script.parentNode) script.parentNode.removeChild(script);
      turnstileEntries.forEach(failTurnstile);
    };
    script.src = TURNSTILE_SRC;
    script.async = true;
    script.onload = function () {
      // A filter can answer the request with an empty or substitute script.
      if (!window.turnstile || typeof window.turnstile.render !== 'function') {
        fail();
        return;
      }
      turnstileScriptState = 'ready';
      turnstileEntries.forEach(renderTurnstile);
    };
    script.onerror = fail;
    document.head.appendChild(script);
  }

  // A failed load or render gets one fresh attempt per submit: a phone that
  // dropped its signal for a moment is not an ad blocker.
  function retryTurnstile(entry) {
    if (turnstileScriptState === 'failed') {
      turnstileScriptState = 'idle';
      turnstileEntries.forEach(function (other) {
        if (other.widgetId === null) other.failed = false;
      });
      loadTurnstile();
    } else if (turnstileScriptState === 'ready' && entry.failed && entry.widgetId === null) {
      entry.failed = false;
      renderTurnstile(entry);
    }
  }

  // The page cannot tell by itself whether the server wants a token (the
  // widget can be on the page while the check is switched off). /api/health
  // says. Resolves true when it does, or when that cannot be learned.
  function serverWantsToken() {
    if (!enforcementLookup) {
      enforcementLookup = fetch('/api/health', { headers: { Accept: 'application/json' }, credentials: 'omit' })
        .then(function (response) {
          return response.ok ? response.json() : null;
        })
        .then(function (health) {
          if (!health || typeof health.formVerification !== 'string') {
            enforcementLookup = null;
            return true;
          }
          return health.formVerification === 'enforcing';
        })
        .catch(function () {
          enforcementLookup = null;
          return true;
        });
    }
    return enforcementLookup;
  }

  // Resolves with a token, or '' if none arrives in time. `report` is told
  // 'tick' when Cloudflare asks the visitor to tick a box while we wait,
  // and 'checking' when it goes back to working on its own.
  function turnstileToken(entry, report) {
    return new Promise(function (resolve) {
      if (!entry) {
        resolve('');
        return;
      }
      if (!entry.token) retryTurnstile(entry);
      if (entry.token || entry.failed || entry.gaveUp) {
        resolve(entry.token);
        return;
      }
      loadTurnstile();
      let settled = false;
      let timer = 0;
      let interactiveDeadline = 0;
      const finish = function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        entry.onChange = null;
        resolve(entry.token);
      };
      const waitFor = function (ms) {
        window.clearTimeout(timer);
        timer = window.setTimeout(function () {
          // Turnstile's own retry did not recover in time: stop waiting on
          // later submits until a token arrives. Not while a box is showing:
          // then the visitor can still finish it.
          if (entry.errored && !entry.token && !entry.interactive) entry.gaveUp = true;
          finish();
        }, ms);
      };
      entry.waiters.push(finish);
      entry.onChange = function (change) {
        if (settled) return;
        if (change === 'interactive') {
          // One deadline for the whole wait, however often the box is shown.
          if (!interactiveDeadline) interactiveDeadline = Date.now() + TURNSTILE_INTERACTIVE_WAIT_MS;
          report('tick');
          waitFor(Math.max(0, interactiveDeadline - Date.now()));
        } else if (change === 'timeout') {
          // The box went unticked. Hand the button back with advice.
          finish();
        } else {
          // The visitor ticked the box, or Turnstile is retrying after an
          // error: it is working on its own again, for the ordinary wait.
          report('checking');
          waitFor(TURNSTILE_WAIT_MS);
        }
      };
      if (entry.interactive) entry.onChange('interactive');
      else waitFor(TURNSTILE_WAIT_MS);
      // If the server is not asking for a token there is nothing to wait for.
      serverWantsToken().then(function (wanted) {
        if (!wanted) finish();
      });
    });
  }

  // Starts the widget over. A token is single-use, so this follows every
  // request that carried one; it also gives a widget that gave up another
  // try in the background (gaveUp itself is only cleared by a token).
  function resetTurnstile(entry) {
    if (!entry) return;
    entry.token = '';
    if (entry.widgetId === null || !window.turnstile) return;
    entry.errored = false;
    entry.interactive = false;
    try {
      window.turnstile.reset(entry.widgetId);
    } catch {
      entry.gaveUp = true;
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
    let restoreFocus = false;
    // True from a successful send until the visitor types again: a second
    // Enter landing on the freshly emptied form must not replace "Thanks".
    let justSent = false;

    if (turnstileSlot) {
      turnstileEntry = {
        slot: turnstileSlot,
        widgetId: null,
        token: '',
        failed: false,
        gaveUp: false,
        errored: false,
        interactive: false,
        onChange: null,
        waiters: [],
      };
      turnstileEntries.push(turnstileEntry);
      form.addEventListener('focusin', loadTurnstile, { once: true });
      form.addEventListener('pointerdown', loadTurnstile, { once: true, passive: true });
    }

    form.addEventListener('input', function () {
      justSent = false;
    });

    function setStatus(message, state) {
      if (!status) return;
      status.textContent = message;
      status.setAttribute('data-state', state);
    }

    function setBusy(busy) {
      if (!submitButton) return;
      // A disabled button drops keyboard focus to the top of the page;
      // remember it so the visitor is put back where they were.
      if (busy) restoreFocus = document.activeElement === submitButton;
      submitButton.disabled = busy;
      if (busy) {
        submitButton.setAttribute('aria-busy', 'true');
        submitButton.textContent = 'Submitting...';
      } else {
        submitButton.removeAttribute('aria-busy');
        submitButton.textContent = originalLabel;
        const active = document.activeElement;
        if (restoreFocus && (!active || active === document.body)) submitButton.focus();
        restoreFocus = false;
      }
    }

    form.addEventListener('submit', function (event) {
      if (justSent) {
        event.preventDefault();
        return;
      }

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
      const waitingOnCheck =
        turnstileEntry && !turnstileEntry.token && !turnstileEntry.failed && !turnstileEntry.gaveUp;
      setStatus(waitingOnCheck ? 'Running a quick spam check...' : 'Sending...', 'pending');

      const action = form.getAttribute('action') || '/api/contact';
      // What was true when the request went out; the widget can change
      // state again before the answer arrives.
      let sentToken = '';
      let scriptBlocked = false;
      let widgetFailed = false;
      turnstileToken(turnstileEntry, function (what) {
        setStatus(
          what === 'tick'
            ? 'One more step: please tick the "Verify you are human" box just above the button.'
            : 'Running a quick spam check...',
          'pending'
        );
      })
        .then(function (token) {
          sentToken = token;
          scriptBlocked = turnstileScriptState === 'failed';
          widgetFailed = Boolean(turnstileEntry && (turnstileEntry.failed || turnstileEntry.gaveUp));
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
          const json = result.json || {};
          if (result.response.ok && json.ok === true) {
            setStatus(json.message || "Thanks — we'll respond within one business day.", 'success');
            form.reset();
            justSent = true;
            tteTrack('generate_lead', { formName: form.getAttribute('name') || 'unnamed' });
          } else if (json.code === 'verification-missing' && turnstileEntry && !sentToken) {
            // The server wanted a spam-check token and this page had none to
            // send. Say why, as far as this page knows; the typed details
            // are still in the form.
            if (scriptBlocked) {
              setStatus(
                "Our spam check couldn't load. An ad blocker or privacy filter may be blocking it. Please " +
                  CALL_OR_TEXT +
                  ', or pause the blocker and press the button again.',
                'error'
              );
            } else if (widgetFailed) {
              setStatus(
                'Our spam check hit a problem on this device. Please ' + CALL_OR_TEXT + ', or try again in a minute.',
                'error'
              );
            } else {
              setStatus(
                'The spam check didn\'t finish in time. Your details are still here: if a "Verify you are human" box is showing above the button, tick it, then press the button again. Or ' +
                  CALL_OR_TEXT +
                  '.',
                'error'
              );
            }
          } else {
            setStatus(
              json.error || 'Something went wrong. Please call (616) 334-7159 or email info@toptier-electrical.com.',
              'error'
            );
          }
        })
        .catch(function () {
          setStatus('Network error. Please call (616) 334-7159 or email info@toptier-electrical.com.', 'error');
        })
        .then(function () {
          // A token is single-use: once one has gone out, get a fresh one,
          // and give a widget that has given up another try. If no token
          // went out and the widget is healthy, a check may still be in
          // progress (or a token may have just arrived), so it is left
          // alone for the next press.
          if (sentToken || (turnstileEntry && (turnstileEntry.failed || turnstileEntry.gaveUp))) {
            resetTurnstile(turnstileEntry);
          }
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
