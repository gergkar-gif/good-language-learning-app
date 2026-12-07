// ============================================
// CLOUD SYNC
// ============================================
// Step 7 (last step) of the Learner model & personalized path roadmap
// initiative. Opt-in backup/restore of a learner's local progress via a
// small Cloudflare Worker + D1 (see cloudflare-worker/sync-worker.js) —
// see docs/SERVICES.md for how to deploy it and where WORKER_URL
// below comes from, same one-time-setup pattern engine/bugreport.js
// already established for its own worker.
//
// Deliberately last-write-wins, not an automatic merge: the learner picks
// a direction (Back up / Restore), nothing silent happens in the
// background. A smarter per-field merge (e.g. "keep whichever SRS card
// is more advanced" instead of overwriting) is a real future need, not
// built here — most use is expected to be a single primary device.
//
// An account spans both courses, so its own keys (syncToken/syncEmail)
// are bare, not Lang.key()-scoped, unlike almost everything else in this
// app. The synced snapshot itself is built by walking every course in
// Lang.available() directly (`${course}:${name}`) rather than through
// Lang.key(), which only ever answers for the CURRENTLY selected course.

const Sync = (function () {
    'use strict';

    const WORKER_URL = 'https://parlour-sync.gergkar.workers.dev';

    // Public Turnstile site key (safe to ship client-side — it's the secret
    // key, held only by the Worker, that actually matters). Empty until a
    // Turnstile widget is created in the Cloudflare dashboard; while empty,
    // getTurnstileToken() is a no-op and the Worker skips verification too
    // (see docs/SERVICES.md), so requestLink() keeps working unprotected
    // rather than breaking sign-in before the widget exists.
    const TURNSTILE_SITE_KEY = '0x4AAAAAAE5nXnu8zfuPH7yB';

    // Public Google OAuth 2.0 Web Client ID (safe to ship client-side — see
    // docs/SERVICES.md). Enables 1-tap Google Sign-In button and prompt.
    const GOOGLE_CLIENT_ID = '191870279923-7ed8193v1av9q5tpm9u1h046idqc6k7s.apps.googleusercontent.com';

    const TOKEN_STORAGE_KEY = 'syncToken';
    const EMAIL_STORAGE_KEY = 'syncEmail';
    const FIRST_VISIT_PROMPT_KEY = 'syncPromptSeen';
    const LAST_SYNCED_KEY = 'syncLastSyncedAt';

    function esc(value) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(value) : String(value == null ? '' : value);
    }

    // Per-course stores worth backing up — everything that represents real
    // learner progress. Deliberately excludes device/UI preferences
    // (app_language, app_sound_muted, app_reviewDirection, app_reviewMode),
    // each already documented in its own file as a per-device setting that
    // shouldn't silently change on restore.
    const COURSE_KEYS = [
        'progress', 'srsDeck', 'knownWords', 'srsResetLog', 'recycleSchedule', 'testResults',
        'readStories', 'storyProgress', 'storyComprehension', 'savedReadings', 'myTexts', 'myTextsResetLog', 'myDecks',
        'verbSpeedScores', 'unitPracticeDismissed', 'miniGameDismissed',
        'milestonesSeen', 'lastActivity', 'productionEvidence', 'assessmentHistory',
        'wordLookups', 'distractorErrors', 'recommendationOutcomes', 'electiveResolvedAt', 'listeningLog',
        'reviewLog', 'reviewDay',
        'competencyRecords', 'diagnosticResult', 'diagnosticOnboardingDismissed',
        'readingScores', 'listeningScores', 'deckBlastBest', 'deckSessionLimits'
    ];
    // Per-course, but with a variable suffix (one key per deck/driller) —
    // matched by prefix instead of an exact name.
    const COURSE_KEY_PREFIXES = ['deckMatchBest:stream:', 'drillHistory:'];

    // Not Lang.key()-scoped at all — a habit stat or exam progress store
    // (see engine/lang.js's own header comment on this exact point).
    const GLOBAL_KEYS = ['spanishApp_xp', 'parlour_es_ccse_exam_v1', 'parlour_hu_cultural_exam_v1'];
    const GLOBAL_KEY_PREFIXES = ['parlour_cefr_v1_'];

    function _decodeBase64(str) {
        if (typeof atob === 'function') {
            try { return atob(str); } catch (e) {}
        }
        if (typeof Buffer !== 'undefined') {
            try { return Buffer.from(str, 'base64').toString('binary'); } catch (e) {}
        }
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
        let output = '';
        let i = 0;
        const clean = str.replace(/[^A-Za-z0-9+/=]/g, '');
        while (i < clean.length) {
            const enc1 = chars.indexOf(clean.charAt(i++));
            const enc2 = chars.indexOf(clean.charAt(i++));
            const enc3 = chars.indexOf(clean.charAt(i++));
            const enc4 = chars.indexOf(clean.charAt(i++));
            if (enc1 < 0 || enc2 < 0) break;
            const chr1 = (enc1 << 2) | (enc2 >> 4);
            output += String.fromCharCode(chr1);
            if (enc3 >= 0 && enc3 !== 64) {
                const chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
                output += String.fromCharCode(chr2);
            }
            if (enc4 >= 0 && enc4 !== 64) {
                const chr3 = ((enc3 & 3) << 6) | enc4;
                output += String.fromCharCode(chr3);
            }
        }
        return output;
    }

    function _isTokenExpired(token) {
        if (!token || typeof token !== 'string') return false;
        const parts = token.split('.');
        if (parts.length !== 3) return false;
        try {
            const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((parts[1].length + 3) % 4);
            const binary = _decodeBase64(padded);
            if (!binary) return false;
            const payload = JSON.parse(binary);
            if (payload && typeof payload.exp === 'number' && payload.exp < Date.now()) {
                return true;
            }
        } catch (e) {
            // If decoding fails, defer to server validation
        }
        return false;
    }

    function _handleUnauthorized() {
        try {
            localStorage.removeItem(TOKEN_STORAGE_KEY);
            localStorage.removeItem(LAST_SYNCED_KEY);
        } catch (error) { /* private browsing */ }
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            try {
                window.dispatchEvent(new CustomEvent('sync-session-expired'));
            } catch (e) {}
        }
    }

    function getToken() {
        try {
            const t = localStorage.getItem(TOKEN_STORAGE_KEY);
            if (!t || t === 'undefined' || t === 'null') return null;
            if (_isTokenExpired(t)) {
                _handleUnauthorized();
                return null;
            }
            return t;
        } catch (error) { return null; }
    }

    function isLoggedIn() {
        return !!getToken();
    }

    function email() {
        try { return localStorage.getItem(EMAIL_STORAGE_KEY) || ''; }
        catch (error) { return ''; }
    }

    function logout() {
        try {
            localStorage.removeItem(TOKEN_STORAGE_KEY);
            localStorage.removeItem(EMAIL_STORAGE_KEY);
            localStorage.removeItem('parlour_user_name');
            localStorage.removeItem(LAST_SYNCED_KEY);
        } catch (error) { /* private browsing — nothing to clear */ }
    }

    function getUserName() {
        try {
            return localStorage.getItem('parlour_user_name') || '';
        } catch (e) {
            return '';
        }
    }

    // ----------------------------------------
    // FIRST-VISIT PROMPT
    // ----------------------------------------
    // A one-time, friendly invite to back up progress — shown once ever
    // per device, whether the learner signs up or dismisses it. Reachable
    // afterward via My Journey's own Account card either way, so
    // dismissing here loses nothing, just stops the one-time ask from
    // repeating. Same wp-overlay/wp-sheet body-level pattern used
    // elsewhere (e.g. engine/decks.js's add-to-deck picker).
    function ensurePromptHost() {
        let el = document.getElementById('sync-first-visit-prompt');
        if (el) return el;
        el = document.createElement('div');
        el.id = 'sync-first-visit-prompt';
        document.body.appendChild(el);
        return el;
    }

    let _promptEscHandler = null;

    function closeFirstVisitPrompt() {
        if (_promptEscHandler && typeof document !== 'undefined') {
            document.removeEventListener('keydown', _promptEscHandler);
            _promptEscHandler = null;
        }
        const el = document.getElementById('sync-first-visit-prompt');
        if (el) el.innerHTML = '';
    }

    function _promptFormHtml(options) {
        const opts = options || {};
        const title = opts.title || 'Keep your progress safe';
        const blurb = opts.blurb || 'Sign in to sync your progress across devices &mdash; no password, and you won\'t need to log in again on this browser.';
        const cancelLabel = opts.cancelLabel || 'Not now';
        const googleSection = isGoogleAuthAvailable() ? `
            <div id="sync-prompt-google-btn" class="jr-google-signin-container"></div>
            <div class="jr-account-divider"><span>or sign in with email</span></div>
        ` : '';

        return `
            <div class="wp-overlay" id="sync-prompt-overlay">
                <div class="wp-sheet sync-prompt-sheet" role="dialog" aria-modal="true" aria-labelledby="sync-prompt-title">
                    <div class="wp-header">
                        <h2 class="sync-prompt-title" id="sync-prompt-title">${esc(title)}</h2>
                        <button type="button" class="wp-close" data-sync-prompt-close="1" aria-label="Close">&times;</button>
                    </div>
                    <p class="jr-account-blurb">${blurb}</p>
                    ${googleSection}
                    <div class="jr-account-login">
                        <input type="email" id="sync-prompt-email-input" class="dk-editor-input"
                            placeholder="you@example.com" maxlength="254" aria-label="Email address" autocomplete="email">
                        <button type="button" class="dk-secondary" data-sync-prompt-send="1">Send me a link</button>
                    </div>
                    <p class="jr-account-status" id="sync-prompt-status" role="status"></p>
                    <p class="jr-account-legal">Accounts are for ages 16 and over. Signing in means you accept the <a href="terms.html">Terms</a> and the <a href="privacy.html">Privacy Policy</a>.</p>
                    <button type="button" class="jr-account-logout" data-sync-prompt-close="1">${esc(cancelLabel)}</button>
                </div>
            </div>
        `;
    }

    function _promptConfirmationHtml(sentEmail) {
        return `
            <div class="wp-overlay" id="sync-prompt-overlay">
                <div class="wp-sheet sync-prompt-sheet" role="dialog" aria-modal="true" aria-labelledby="sync-prompt-title">
                    <div class="wp-header">
                        <h2 class="sync-prompt-title" id="sync-prompt-title">Check your email</h2>
                        <button type="button" class="wp-close" data-sync-prompt-close="1" aria-label="Close">&times;</button>
                    </div>
                    <p class="jr-account-blurb">We sent a link to ${esc(sentEmail)}. Tap it and
                        you're all set — no password, no need to log in again on this browser.</p>
                    <button type="button" class="dk-secondary" data-sync-prompt-close="1">Got it</button>
                </div>
            </div>
        `;
    }

    function _openSignInPrompt(options) {
        const host = ensurePromptHost();
        host.innerHTML = _promptFormHtml(options);

        function wireClose() {
            host.querySelectorAll('[data-sync-prompt-close]').forEach(el => {
                el.addEventListener('click', closeFirstVisitPrompt);
            });
            const ov = document.getElementById('sync-prompt-overlay');
            if (ov) ov.addEventListener('click', e => { if (e.target === ov) closeFirstVisitPrompt(); });
        }
        wireClose();

        if (_promptEscHandler) document.removeEventListener('keydown', _promptEscHandler);
        _promptEscHandler = e => { if (e.key === 'Escape') closeFirstVisitPrompt(); };
        document.addEventListener('keydown', _promptEscHandler);

        if (isGoogleAuthAvailable()) {
            renderGoogleButton('sync-prompt-google-btn', {
                onStart: () => {
                    const statusEl = host.querySelector('#sync-prompt-status');
                    if (statusEl) statusEl.textContent = 'Signing in with Google\u2026';
                },
                onSuccess: () => {
                    try { localStorage.setItem('parlour_first_open_completed', 'true'); } catch (e) {}
                    closeFirstVisitPrompt();
                    location.reload();
                },
                onError: (err) => {
                    const statusEl = host.querySelector('#sync-prompt-status');
                    if (statusEl) statusEl.textContent = err.message || 'Google sign-in failed.';
                }
            });
        }

        const sendBtn = host.querySelector('[data-sync-prompt-send]');
        const emailInput = host.querySelector('#sync-prompt-email-input');
        function submitEmail() {
            if (!sendBtn || sendBtn.disabled) return;
            const statusEl = host.querySelector('#sync-prompt-status');
            const value = emailInput ? emailInput.value.trim() : '';
            if (!value) {
                if (statusEl) statusEl.textContent = 'Enter an email first.';
                return;
            }
            sendBtn.disabled = true;
            if (statusEl) statusEl.textContent = 'Sending…';
            requestLink(value)
                .then(() => { host.innerHTML = _promptConfirmationHtml(value); wireClose(); })
                .catch(error => {
                    sendBtn.disabled = false;
                    if (statusEl) statusEl.textContent = error.message || 'Something went wrong.';
                });
        }
        if (sendBtn) sendBtn.addEventListener('click', submitEmail);
        if (emailInput) {
            emailInput.addEventListener('keydown', e => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    submitEmail();
                }
            });
        }
    }

    function openSignInModal() {
        if (isLoggedIn()) return;
        _openSignInPrompt({
            title: 'Sign in to Parlour',
            blurb: 'Restore your progress and saved words on this device &mdash; no password needed.',
            cancelLabel: 'Cancel'
        });
    }

    function maybeShowFirstVisitPrompt() {
        if (isLoggedIn()) return;

        // Defer until the learner has actual progress to protect (at least 1 lesson completed or XP earned).
        // Never interrupt a brand new user on their very first visit before they even know what Parlour is.
        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        const completedCount = Object.keys(progress).length;
        const xp = (typeof xpData !== 'undefined' && xpData) ? (xpData.total || xpData.xp || 0) : 0;
        if (completedCount === 0 && xp === 0) return;

        try {
            if (localStorage.getItem(FIRST_VISIT_PROMPT_KEY)) return;
            localStorage.setItem(FIRST_VISIT_PROMPT_KEY, '1');
        } catch (error) {
            return; // private browsing with storage disabled — nothing to persist the ask against
        }

        _openSignInPrompt();
    }

    // ----------------------------------------
    // TURNSTILE (bot check before requestLink emails anyone)
    // ----------------------------------------
    // Invisible widget: no checkbox in the UI, just a token minted in the
    // background and handed to the Worker, which verifies it with
    // Cloudflare before sending the magic-link email. Loaded lazily — most
    // visits never open the sign-in form, so there's no reason to fetch
    // Cloudflare's script on every page load.
    let _turnstileLoadPromise = null;
    let _turnstileWidgetId = null;
    let _turnstileResolve = null;
    let _turnstileReject = null;
    let _turnstileUsed = false;

    function _loadTurnstileScript() {
        if (_turnstileLoadPromise) return _turnstileLoadPromise;
        _turnstileLoadPromise = new Promise((resolve, reject) => {
            if (window.turnstile) { resolve(window.turnstile); return; }
            const script = document.createElement('script');
            script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
            script.async = true;
            script.onload = () => resolve(window.turnstile);
            script.onerror = () => reject(new Error('Could not load Turnstile'));
            document.head.appendChild(script);
        });
        return _turnstileLoadPromise;
    }

    async function getTurnstileToken() {
        if (!TURNSTILE_SITE_KEY) return null; // not configured yet — Worker skips verification too
        const turnstile = await _loadTurnstileScript();
        if (_turnstileWidgetId === null) {
            const host = document.createElement('div');
            host.style.display = 'none';
            document.body.appendChild(host);
            _turnstileWidgetId = turnstile.render(host, {
                sitekey: TURNSTILE_SITE_KEY,
                size: 'invisible',
                // Without this the widget starts a challenge as soon as it is
                // rendered, and the execute() below then lands on a widget
                // that is already running (Turnstile warns, and the token
                // that comes back can fail siteverify).
                execution: 'execute',
                callback: token => { if (_turnstileResolve) _turnstileResolve(token); },
                'error-callback': code => { if (_turnstileReject) _turnstileReject(new Error('bot check failed' + (code ? ' (' + code + ')' : ''))); return true; }
            });
        }
        return new Promise((resolve, reject) => {
            // A challenge that never calls back (blocked frame, stuck
            // widget) would leave sign-in and bug reports on "Sending…"
            // for good; fail visibly instead.
            const timer = setTimeout(() => reject(new Error('bot check timed out')), 15000);
            _turnstileResolve = token => { clearTimeout(timer); resolve(token); };
            _turnstileReject = err => { clearTimeout(timer); reject(err); };
            // A token is single-use, and an already-solved widget has to be
            // reset before it will mint another (a second sign-in request, or
            // a bug report after signing in).
            if (_turnstileUsed) { try { turnstile.reset(_turnstileWidgetId); } catch {} }
            _turnstileUsed = true;
            turnstile.execute(_turnstileWidgetId);
        });
    }

    async function requestLink(userEmail) {
        let turnstileToken = null;
        try {
            turnstileToken = await getTurnstileToken();
        } catch (error) {
            // Surface the actual Turnstile failure reason instead of falling
            // through with null and getting a cryptic missing-token 403.
            throw new Error((error && error.message) || 'Verification check failed — please try again.');
        }

        const res = await fetch(WORKER_URL + '/auth/request-link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: userEmail, turnstileToken })
        });
        if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.error || 'Could not send link');
        }
    }

    // ----------------------------------------
    // GOOGLE SIGN-IN (OpenID Connect / Google Identity Services)
    // ----------------------------------------
    let _gsiLoadPromise = null;

    function _isNativePlatform() {
        return typeof window !== 'undefined' && Boolean(
            window.Capacitor &&
            typeof window.Capacitor.isNativePlatform === 'function' &&
            window.Capacitor.isNativePlatform()
        );
    }

    function _getNativeGoogleAuthPlugin() {
        if (!_isNativePlatform()) return null;
        const plugins = window.Capacitor && window.Capacitor.Plugins;
        if (!plugins) return null;
        return plugins.GoogleAuth || plugins.SocialLogin || null;
    }

    // Google blocks Web GIS OAuth inside Android WebViews (disallowed_useragent).
    // On native Capacitor builds, only advertise Google Sign-In when a native
    // Credential Manager plugin is installed; email magic links always work.
    function isGoogleAuthAvailable() {
        if (!GOOGLE_CLIENT_ID) return false;
        if (_isNativePlatform()) return Boolean(_getNativeGoogleAuthPlugin());
        return true;
    }

    function getGoogleClientId() {
        return GOOGLE_CLIENT_ID;
    }

    function _loadGoogleScript() {
        if (_gsiLoadPromise) return _gsiLoadPromise;
        _gsiLoadPromise = new Promise((resolve, reject) => {
            if (typeof window !== 'undefined' && window.google && window.google.accounts && window.google.accounts.id) {
                resolve(window.google.accounts.id);
                return;
            }
            if (typeof document === 'undefined') {
                reject(new Error('Document not available'));
                return;
            }
            const script = document.createElement('script');
            script.src = 'https://accounts.google.com/gsi/client?hl=en';
            script.async = true;
            script.defer = true;
            script.onload = () => {
                if (window.google && window.google.accounts && window.google.accounts.id) {
                    resolve(window.google.accounts.id);
                } else {
                    reject(new Error('Google Identity Services SDK failed to initialize'));
                }
            };
            script.onerror = () => reject(new Error('Could not load Google Sign-In SDK'));
            document.head.appendChild(script);
        });
        return _gsiLoadPromise;
    }

    async function loginWithGoogle(credential) {
        if (!credential) throw new Error('Missing Google credential');

        const res = await fetch(WORKER_URL + '/auth/google', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credential })
        });

        if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.error || 'Google sign-in failed');
        }

        const data = await res.json();
        localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
        localStorage.setItem(EMAIL_STORAGE_KEY, data.email);

        let userName = data.name || '';
        if (!userName) {
            try {
                const parts = credential.split('.');
                if (parts.length === 3) {
                    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
                    const decoded = JSON.parse(decodeURIComponent(escape(atob(b64))));
                    userName = decoded.given_name || decoded.name || '';
                }
            } catch (e) {
                console.warn('Sync: could not decode name from Google credential', e);
            }
        }
        if (userName) {
            localStorage.setItem('parlour_user_name', userName);
        }

        // Merge local state with cloud backup upon login so progress is never lost
        try {
            const cloudData = await status();
            if (cloudData && cloudData.state) {
                const localSnapshot = gatherSnapshot();
                const merged = mergeSnapshots(localSnapshot, cloudData.state);
                applySnapshot(merged);
                const cloudUpdatedAt = cloudData.updatedAt ? new Date(cloudData.updatedAt).getTime() : Date.now();
                localStorage.setItem(LAST_SYNCED_KEY, String(cloudUpdatedAt));
                if (differsFromCloud(merged, cloudData.state)) {
                    await backup();
                }
            }
        } catch (err) {
            console.warn('Sync: initial auto-merge skipped', err);
        }

        return data;
    }

    async function renderGoogleButton(target, options = {}) {
        if (!isGoogleAuthAvailable()) return;
        const container = (typeof target === 'string') ? document.getElementById(target) : target;
        if (!container) return;

        // Native Capacitor hook: if a native Credential Manager plugin is wired,
        // avoid loading Web GIS (blocked in Android WebView).
        if (_isNativePlatform()) return;

        try {
            const gsi = await _loadGoogleScript();
            gsi.initialize({
                client_id: GOOGLE_CLIENT_ID,
                callback: async (response) => {
                    if (!response || !response.credential) return;
                    try {
                        if (options.onStart) options.onStart();
                        const result = await loginWithGoogle(response.credential);
                        if (options.onSuccess) options.onSuccess(result);
                        else location.reload();
                    } catch (err) {
                        if (options.onError) options.onError(err);
                        else console.error('Google sign-in error:', err);
                    }
                },
                auto_select: false,
                cancel_on_tap_outside: true
            });

            const isDark = (typeof document !== 'undefined') &&
                document.documentElement.getAttribute('data-theme') === 'dark';

            const btnConfig = Object.assign({
                type: 'standard',
                shape: 'rectangular',
                theme: isDark ? 'filled_black' : 'outline',
                text: 'signin_with',
                size: 'large',
                logo_alignment: 'left',
                width: options.width || 250
            }, options.buttonConfig || {});

            container.innerHTML = '';
            gsi.renderButton(container, btnConfig);

            if (options.enableOneTap) {
                gsi.prompt(options.onPromptNotification);
            }
        } catch (error) {
            console.warn('Google Sign-In initialization skipped or failed:', error.message || error);
        }
    }

    async function promptGoogleOneTap(options = {}) {
        if (!isGoogleAuthAvailable() || _isNativePlatform() || isLoggedIn()) return;
        try {
            const gsi = await _loadGoogleScript();
            gsi.initialize({
                client_id: GOOGLE_CLIENT_ID,
                callback: async (response) => {
                    if (!response || !response.credential) return;
                    try {
                        const result = await loginWithGoogle(response.credential);
                        if (options.onSuccess) options.onSuccess(result);
                        else location.reload();
                    } catch (err) {
                        if (options.onError) options.onError(err);
                    }
                },
                cancel_on_tap_outside: true
            });
            gsi.prompt(options.onPromptNotification);
        } catch (error) {
            // Silently ignore One Tap failure
        }
    }

    function _notifyUser(message, type) {
        if (typeof UI !== 'undefined' && typeof UI.toast === 'function') {
            UI.toast(message, type || 'info');
        } else if (typeof showToast === 'function') {
            showToast(message, type || 'info');
        }
    }

    // Called once at boot (engine/init.js). If the page was opened from a
    // magic-link email (?verify=<token>), exchanges it for a session and
    // strips the token from the URL either way — it's single-use, so it
    // must never linger in the address bar or browser history.
    async function completeVerify() {
        const params = new URLSearchParams(location.search);
        const token = params.get('verify');
        if (!token) return;

        params.delete('verify');
        const cleanUrl = location.pathname + (params.toString() ? '?' + params.toString() : '');
        history.replaceState(null, '', cleanUrl);

        try {
            const res = await fetch(WORKER_URL + '/auth/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token })
            });
            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                _notifyUser(
                    (errBody && errBody.error ? errBody.error + ' — ' : '') +
                    'Request a new sign-in link in Journey.',
                    'warning'
                );
                return;
            }
            const data = await res.json();
            localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
            localStorage.setItem(EMAIL_STORAGE_KEY, data.email);
            try { localStorage.setItem('parlour_first_open_completed', 'true'); } catch (e) {}

            // Merge local state with cloud backup upon login so progress is never lost
            try {
                const cloudData = await status();
                if (cloudData && cloudData.state) {
                    const localSnapshot = gatherSnapshot();
                    const merged = mergeSnapshots(localSnapshot, cloudData.state);
                    applySnapshot(merged);
                    const cloudUpdatedAt = cloudData.updatedAt ? new Date(cloudData.updatedAt).getTime() : Date.now();
                    localStorage.setItem(LAST_SYNCED_KEY, String(cloudUpdatedAt));
                    if (differsFromCloud(merged, cloudData.state)) {
                        await backup();
                    }
                }
            } catch (err) {
                console.warn('Sync: initial auto-merge skipped', err);
            }
            _notifyUser('Signed in as ' + data.email, 'success');
        } catch (error) {
            _notifyUser('Could not verify sign-in link — check your connection and try again.', 'warning');
        }
    }

    // ----------------------------------------
    // SNAPSHOT (gather / apply)
    // ----------------------------------------

    function _storageKeys() {
        if (typeof localStorage.length === 'number' && typeof localStorage.key === 'function') {
            const keys = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k !== null) keys.push(k);
            }
            return keys;
        }
        return Object.keys(localStorage);
    }

    function gatherSnapshot() {
        const snapshot = {};
        const courses = (typeof Lang !== 'undefined') ? Lang.available() : ['es'];
        const allKeys = _storageKeys();

        courses.forEach(course => {
            const data = {};
            COURSE_KEYS.forEach(name => {
                const raw = localStorage.getItem(course + ':' + name);
                if (raw === null) return;
                // The review log syncs its newest year within a byte budget
                // (engine/reviewLog.js); the device keeps more.
                data[name] = (name === 'reviewLog' && typeof ReviewLog !== 'undefined') ? ReviewLog.forSync(raw) : raw;
            });
            allKeys.forEach(key => {
                const prefix = course + ':';
                if (!key.startsWith(prefix)) return;
                const rest = key.slice(prefix.length);
                if (COURSE_KEY_PREFIXES.some(p => rest.startsWith(p))) {
                    data[rest] = localStorage.getItem(key);
                }
            });
            snapshot[course] = data;
        });

        const globals = {};
        GLOBAL_KEYS.forEach(name => {
            const raw = localStorage.getItem(name);
            if (raw !== null) globals[name] = raw;
        });
        allKeys.forEach(key => {
            if (GLOBAL_KEY_PREFIXES.some(p => key.startsWith(p))) {
                const raw = localStorage.getItem(key);
                if (raw !== null) globals[key] = raw;
            }
        });
        snapshot._global = globals;

        return snapshot;
    }

    function applySnapshot(snapshot) {
        if (!snapshot || typeof snapshot !== 'object') return;

        Object.keys(snapshot).forEach(course => {
            if (course === '_global') return;
            const data = snapshot[course] || {};
            Object.keys(data).forEach(name => {
                localStorage.setItem(course + ':' + name, data[name]);
            });
        });

        const globals = snapshot._global || {};
        Object.keys(globals).forEach(name => {
            localStorage.setItem(name, globals[name]);
        });

        if (typeof loadDeck === 'function') {
            try { loadDeck(); } catch (e) {}
        }
        if (typeof loadKnownWords === 'function') {
            try { loadKnownWords(); } catch (e) {}
        }
        if (typeof loadXP === 'function') {
            try { loadXP(); } catch (e) {}
        }
        if (typeof XP !== 'undefined' && typeof XP.updateHeader === 'function') {
            try { XP.updateHeader(); } catch (e) {}
        }
        if (typeof Library !== 'undefined' && typeof Library.reloadFromStorage === 'function') {
            try { Library.reloadFromStorage(); } catch (e) {}
        }
    }

    // ----------------------------------------
    // BOOK PAYLOAD SYNC (/sync/book)
    // ----------------------------------------
    // Multi-chapter book bodies live in IndexedDB locally and in the
    // user_books table in D1 remotely, compressed with deflate-raw + base64
    // so full novels transfer quickly without bloating /sync/state.

    function _bytesToBase64(bytes) {
        if (typeof Buffer !== 'undefined') {
            try { return Buffer.from(bytes).toString('base64'); } catch (e) {}
        }
        let binary = '';
        const chunk = 8192;
        for (let i = 0; i < bytes.length; i += chunk) {
            const sub = bytes.subarray(i, Math.min(bytes.length, i + chunk));
            for (let j = 0; j < sub.length; j++) {
                binary += String.fromCharCode(sub[j]);
            }
        }
        if (typeof btoa === 'function') {
            try { return btoa(binary); } catch (e) {}
        }
        return '';
    }

    function _base64ToBytes(b64) {
        if (typeof Buffer !== 'undefined') {
            try { return new Uint8Array(Buffer.from(b64, 'base64')); } catch (e) {}
        }
        const binary = _decodeBase64(b64);
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            out[i] = binary.charCodeAt(i);
        }
        return out;
    }

    async function _compressBookPayload(payload) {
        if (!payload || typeof payload !== 'object') return payload;
        const clean = {
            chapters: payload.chapters || [],
            lemmas: payload.lemmas || null
        };
        const jsonStr = JSON.stringify(clean);
        try {
            if (typeof CompressionStream !== 'undefined' && typeof TextEncoder !== 'undefined') {
                const rawBytes = new TextEncoder().encode(jsonStr);
                const cs = new CompressionStream('deflate-raw');
                const writer = cs.writable.getWriter();
                writer.write(rawBytes);
                writer.close();
                const reader = cs.readable.getReader();
                const chunks = [];
                let totalLen = 0;
                while (true) {
                    const step = await reader.read();
                    if (step.done) break;
                    chunks.push(step.value);
                    totalLen += step.value.byteLength;
                }
                const out = new Uint8Array(totalLen);
                let offset = 0;
                for (const c of chunks) {
                    out.set(c, offset);
                    offset += c.byteLength;
                }
                const b64 = _bytesToBase64(out);
                if (b64) return { encoding: 'deflate-base64', data: b64 };
            }
            if (typeof require === 'function') {
                const zlib = require('zlib');
                const compressed = zlib.deflateRawSync(Buffer.from(jsonStr, 'utf8'));
                return { encoding: 'deflate-base64', data: compressed.toString('base64') };
            }
        } catch (e) {
            // Fall back to plain object if compression stream is unavailable
        }
        return clean;
    }

    async function _decompressBookPayload(stored) {
        if (!stored || typeof stored !== 'object') return null;
        if (stored.encoding === 'deflate-base64' && typeof stored.data === 'string') {
            try {
                const compressedBytes = _base64ToBytes(stored.data);
                if (typeof DecompressionStream !== 'undefined' && typeof TextDecoder !== 'undefined') {
                    const ds = new DecompressionStream('deflate-raw');
                    const writer = ds.writable.getWriter();
                    writer.write(compressedBytes);
                    writer.close();
                    const reader = ds.readable.getReader();
                    const chunks = [];
                    let totalLen = 0;
                    while (true) {
                        const step = await reader.read();
                        if (step.done) break;
                        chunks.push(step.value);
                        totalLen += step.value.byteLength;
                    }
                    const out = new Uint8Array(totalLen);
                    let offset = 0;
                    for (const c of chunks) {
                        out.set(c, offset);
                        offset += c.byteLength;
                    }
                    const jsonStr = new TextDecoder('utf-8').decode(out);
                    return JSON.parse(jsonStr);
                }
                if (typeof require === 'function') {
                    const zlib = require('zlib');
                    const raw = zlib.inflateRawSync(Buffer.from(compressedBytes));
                    return JSON.parse(raw.toString('utf8'));
                }
            } catch (e) {
                return null;
            }
        }
        if (Array.isArray(stored.chapters)) {
            return stored;
        }
        return null;
    }

    async function saveBook(bookKey, payload) {
        const token = getToken();
        if (!token || !bookKey || !payload) return false;
        try {
            const compressed = await _compressBookPayload(payload);
            const res = await fetch(WORKER_URL + '/sync/book', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + token
                },
                body: JSON.stringify({ key: bookKey, payload: compressed })
            });
            if (res && res.status === 401) {
                _handleUnauthorized();
                return false;
            }
            return Boolean(res && res.ok);
        } catch (err) {
            return false;
        }
    }

    async function loadBook(bookKey) {
        const token = getToken();
        if (!token || !bookKey) return null;
        try {
            const res = await fetch(WORKER_URL + '/sync/book?key=' + encodeURIComponent(bookKey), {
                headers: { 'Authorization': 'Bearer ' + token }
            });
            if (res && res.status === 401) {
                _handleUnauthorized();
                return null;
            }
            if (!res || !res.ok) return null;
            const data = await res.json();
            if (!data || !data.payload) return null;
            const unpacked = await _decompressBookPayload(data.payload);
            if (!unpacked) return null;
            return {
                chapters: unpacked.chapters || [],
                lemmas: unpacked.lemmas || null,
                updatedAt: data.updatedAt || null
            };
        } catch (err) {
            return null;
        }
    }

    async function deleteBook(bookKey) {
        const token = getToken();
        if (!token || !bookKey) return false;
        try {
            const res = await fetch(WORKER_URL + '/sync/book', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + token
                },
                body: JSON.stringify({ key: bookKey, deleted: true })
            });
            if (res && res.status === 401) {
                _handleUnauthorized();
                return false;
            }
            return Boolean(res && res.ok);
        } catch (err) {
            return false;
        }
    }

    async function deleteAccount() {
        const token = getToken();
        if (!token) throw new Error('Not signed in');

        if (_autoSaveTimer) {
            clearTimeout(_autoSaveTimer);
            _autoSaveTimer = null;
        }
        _isDirty = false;

        const res = await fetch(WORKER_URL + '/auth/delete', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + token
            }
        });
        if (res.status === 401) {
            _handleUnauthorized();
            throw new Error('Session expired — please sign in again.');
        }
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || 'Could not delete account.');
        }

        logout();
        return { ok: true };
    }

    // ----------------------------------------
    // BACKUP / RESTORE
    // ----------------------------------------

    // The server stores whatever it's sent, so a device that hasn't pulled
    // yet would overwrite another device's newer save. Merge the cloud copy
    // in first whenever it's newer than what this device last synced. If
    // the cloud can't be read, don't upload at all rather than risk it.
    async function backup(options = {}) {
        const token = getToken();
        if (!token) throw new Error('Not signed in');

        let state = gatherSnapshot();
        let mergedRemote = false;
        const lastSynced = Number(localStorage.getItem(LAST_SYNCED_KEY) || '0');
        // A save sent as the page closes (keepalive) must start its request
        // straight away: the page is gone before a read-then-merge finishes.
        // It sends the cloud version it last saw instead, and the worker
        // refuses it (409) if another device has saved since; the data stays
        // local and is merged next session.
        const leaving = !!options.keepalive;
        if (!leaving) {
            const cloud = await status({ timeoutMs: 8000 });
            const cloudAt = (cloud && cloud.updatedAt) ? new Date(cloud.updatedAt).getTime() : 0;
            if (cloud && cloud.state && cloudAt > lastSynced) {
                const preMerge = state;
                state = mergeSnapshots(state, cloud.state);
                applySnapshot(state);
                mergedRemote = differsFromCloud(state, preMerge);
            }
        }

        const body = JSON.stringify(leaving ? { state, baseUpdatedAt: lastSynced } : { state });
        const fetchInit = {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + token
            },
            body
        };
        // Browsers reject keepalive bodies over 64 KB outright, and any
        // real progress is bigger than that — use it only when it fits.
        if (options.keepalive && body.length < 60000) {
            fetchInit.keepalive = true;
        }

        const res = await fetch(WORKER_URL + '/sync/state', fetchInit);
        if (res.status === 401) {
            _handleUnauthorized();
            throw new Error('Session expired. Please sign in again.');
        }
        if (!res.ok) throw new Error('Backup failed (' + res.status + ')');
        const data = await res.json();
        _isDirty = false;
        if (data && data.updatedAt) {
            _lastSavedAt = new Date(data.updatedAt).getTime();
            // After merging another device's save, this page's in-memory
            // state (srsDeck, xpData…) still predates it — leave the marker
            // behind so the next foreground check pulls and reloads.
            if (!mergedRemote) {
                try {
                    localStorage.setItem(LAST_SYNCED_KEY, String(_lastSavedAt));
                } catch (e) {}
            }
        }
        return data;
    }

    // Returns the cloud's last-backed-up timestamp without touching local
    // data — used to label the Restore button so the learner can see how
    // stale it is before choosing to overwrite local data with it.
    async function status(options = {}) {
        const token = getToken();
        if (!token) return null;

        const controller = (typeof AbortController !== 'undefined' && options.timeoutMs) ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), options.timeoutMs) : null;

        try {
            const res = await fetch(WORKER_URL + '/sync/state', {
                headers: { 'Authorization': 'Bearer ' + token },
                signal: controller ? controller.signal : undefined
            });
            if (res.status === 401) {
                _handleUnauthorized();
                throw new Error('Session expired. Please sign in again.');
            }
            if (!res.ok) throw new Error('Could not reach cloud (' + res.status + ')');
            return await res.json();
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    // Overwrites local data with the cloud copy, then reloads the page —
    // not optional: most modules (srsDeck, xpData, myDecks, etc.) load
    // their in-memory state once at boot from localStorage, so swapping
    // the underlying storage in place would leave those globals stale
    // until the next reload happens anyway.
    async function restore() {
        const data = await status();
        if (!data || !data.state) throw new Error('Nothing backed up yet');
        applySnapshot(data.state);
        _isDirty = false;
        if (data && data.updatedAt) {
            _lastSavedAt = new Date(data.updatedAt).getTime();
            try {
                localStorage.setItem(LAST_SYNCED_KEY, String(_lastSavedAt));
            } catch (e) {}
        }
        location.reload();
    }

    // ----------------------------------------
    // ADDITIVE MERGING (Multi-Device Resolution)
    // ----------------------------------------

    function safeJsonParse(raw, fallback) {
        if (!raw || typeof raw !== 'string') return fallback;
        try {
            return JSON.parse(raw);
        } catch (e) {
            return fallback;
        }
    }

    function _wordKey(item) {
        if (!item || typeof item !== 'object') return '';
        return item.target || item.spanish || item.lemma || item.hungarian || item.word || '';
    }

    function _itemActivityTime(item) {
        if (!item || typeof item !== 'object') return 0;
        const addedAt = item.added ? (Date.parse(item.added) || 0) : 0;
        const reviewedAt = item.lastReviewed ? (Date.parse(item.lastReviewed) || 0) : 0;
        return Math.max(addedAt, reviewedAt);
    }

    function _parseResetLog(raw) {
        const obj = (raw && typeof raw === 'object') ? raw : safeJsonParse(raw, null);
        if (!obj || typeof obj !== 'object') return { resetAt: 0, lemmas: {} };
        const resetAt = Number(obj.resetAt) || 0;
        const lemmas = {};
        if (obj.lemmas && typeof obj.lemmas === 'object') {
            for (const [k, v] of Object.entries(obj.lemmas)) {
                const t = Number(v) || 0;
                if (t > resetAt) lemmas[k] = t;
            }
        }
        return { resetAt, lemmas };
    }

    function mergeSrsResetLog(localRaw, cloudRaw) {
        const lLog = _parseResetLog(localRaw);
        const cLog = _parseResetLog(cloudRaw);
        const resetAt = Math.max(lLog.resetAt, cLog.resetAt);
        const lemmas = {};
        for (const k of new Set([...Object.keys(lLog.lemmas), ...Object.keys(cLog.lemmas)])) {
            const t = Math.max(lLog.lemmas[k] || 0, cLog.lemmas[k] || 0);
            if (t > resetAt) lemmas[k] = t;
        }
        return JSON.stringify({ resetAt, lemmas });
    }

    function _isResetByLog(item, key, resetLog) {
        if (!resetLog) return false;
        const cutoff = Math.max(
            Number(resetLog.resetAt) || 0,
            (resetLog.lemmas && key) ? (Number(resetLog.lemmas[key]) || 0) : 0
        );
        if (cutoff <= 0) return false;
        return _itemActivityTime(item) <= cutoff;
    }

    function mergeProgress(localRaw, cloudRaw) {
        const lProg = safeJsonParse(localRaw, {});
        const cProg = safeJsonParse(cloudRaw, {});
        const allIds = new Set([...Object.keys(lProg || {}), ...Object.keys(cProg || {})]);
        const res = {};
        allIds.forEach(id => {
            const l = lProg[id];
            const c = cProg[id];
            if (l && c) {
                const lTime = l.completedAt ? new Date(l.completedAt).getTime() : 0;
                const cTime = c.completedAt ? new Date(c.completedAt).getTime() : 0;
                const bestTime = (lTime && cTime)
                    ? new Date(Math.min(lTime, cTime)).toISOString()
                    : (l.completedAt || c.completedAt);
                res[id] = Object.assign({}, c, l, { completedAt: bestTime });
                // The latest attempt's accuracy wins (ROADMAP 154: a retake
                // on another device must not be undone by an older score).
                if (c.accuracyAt && (!l.accuracyAt || c.accuracyAt > l.accuracyAt)) {
                    res[id].accuracy = c.accuracy;
                    res[id].accuracyAt = c.accuracyAt;
                }
            } else {
                res[id] = l || c;
            }
        });
        return JSON.stringify(res);
    }

    function mergeKnownWords(localRaw, cloudRaw, resetLog) {
        const lWords = safeJsonParse(localRaw, []);
        const cWords = safeJsonParse(cloudRaw, []);
        const map = new Map();
        [...cWords, ...lWords].forEach(w => {
            if (!w) return;
            const key = _wordKey(w);
            if (!key) return;
            if (_isResetByLog(w, key, resetLog)) return;
            if (!map.has(key)) {
                map.set(key, w);
            } else {
                const existing = map.get(key);
                const t1 = existing.added ? new Date(existing.added).getTime() : Infinity;
                const t2 = w.added ? new Date(w.added).getTime() : Infinity;
                map.set(key, Object.assign({}, existing, w, {
                    added: (t1 < t2 ? existing.added : w.added) || existing.added
                }));
            }
        });
        return JSON.stringify(Array.from(map.values()));
    }

    function mergeSrsDeck(localRaw, cloudRaw, resetLog) {
        const lCards = safeJsonParse(localRaw, []);
        const cCards = safeJsonParse(cloudRaw, []);
        const cardMap = new Map();
        [...cCards, ...lCards].forEach(card => {
            if (!card) return;
            const key = _wordKey(card);
            if (!key) return;
            if (_isResetByLog(card, key, resetLog)) return;
            if (!cardMap.has(key)) {
                cardMap.set(key, card);
            } else {
                const existing = cardMap.get(key);
                // Most recently reviewed copy wins: "Again" resets reviews
                // to 0, so a review count says nothing about which is newer.
                const exAt = existing.lastReviewed ? new Date(existing.lastReviewed).getTime() : 0;
                const newAt = card.lastReviewed ? new Date(card.lastReviewed).getTime() : 0;
                if (exAt !== newAt) {
                    if (newAt > exAt) cardMap.set(key, card);
                    return;
                }
                const exReviews = existing.reviews || 0;
                const newReviews = card.reviews || 0;
                const exInterval = existing.interval || 0;
                const newInterval = card.interval || 0;
                if (newReviews > exReviews || (newReviews === exReviews && newInterval > exInterval)) {
                    cardMap.set(key, card);
                }
            }
        });
        // Production (card.prod, docs/srs-spec.md phase 3) is a schedule of
        // its own: the most recently reviewed copy wins it, whichever copy
        // won recognition.
        const prodAt = p => (p && p.lastReviewed) ? new Date(p.lastReviewed).getTime() : (p ? 0 : -1);
        [...cCards, ...lCards].forEach(card => {
            if (!card || !card.prod) return;
            const winner = cardMap.get(_wordKey(card));
            if (winner && winner !== card && prodAt(card.prod) > prodAt(winner.prod)) {
                cardMap.set(_wordKey(card), Object.assign({}, winner, { prod: card.prod }));
            }
        });
        return JSON.stringify(Array.from(cardMap.values()));
    }

    // New words first reviewed per day: the higher count of the same day, so
    // a device that took on fewer cannot overwrite one that took on more.
    function mergeDailyCounts(local, cloud) {
        const out = Object.assign({}, cloud || {});
        Object.keys(local || {}).forEach(d => { out[d] = Math.max(local[d] || 0, out[d] || 0); });
        return out;
    }

    function mergeXP(localRaw, cloudRaw) {
        const lXP = safeJsonParse(localRaw, {});
        const cXP = safeJsonParse(cloudRaw, {});

        const lHist = (lXP.history && typeof lXP.history === 'object') ? lXP.history : {};
        const cHist = (cXP.history && typeof cXP.history === 'object') ? cXP.history : {};
        const allDates = new Set([...Object.keys(lHist), ...Object.keys(cHist)]);

        const history = {};
        const courseFromHistory = {};
        let historyTotalSum = 0;

        allDates.forEach(d => {
            const lh = typeof lHist[d] === 'number' ? { total: lHist[d] } : (lHist[d] || {});
            const ch = typeof cHist[d] === 'number' ? { total: cHist[d] } : (cHist[d] || {});

            const review = Math.max(lh.review || 0, ch.review || 0);
            const reading = Math.max(lh.reading || 0, ch.reading || 0);
            const grammar = Math.max(lh.grammar || 0, ch.grammar || 0);
            const practice = Math.max(lh.practice || 0, ch.practice || 0);
            const exam = Math.max(lh.exam || 0, ch.exam || 0);
            const bonus = Math.max(lh.bonus || 0, ch.bonus || 0);
            const catSum = review + reading + grammar + practice + exam + bonus;
            const dayTotal = Math.max(lh.total || 0, ch.total || 0, catSum);

            const byCourse = {};
            const lbc = (lh.byCourse && typeof lh.byCourse === 'object') ? lh.byCourse : {};
            const cbc = (ch.byCourse && typeof ch.byCourse === 'object') ? ch.byCourse : {};
            new Set([...Object.keys(lbc), ...Object.keys(cbc)]).forEach(code => {
                const v = Math.max(Number(lbc[code]) || 0, Number(cbc[code]) || 0);
                if (v > 0) {
                    byCourse[code] = v;
                    courseFromHistory[code] = (courseFromHistory[code] || 0) + v;
                }
            });

            const entry = {
                total: dayTotal,
                review,
                reading,
                grammar,
                practice,
                exam,
                bonus,
                reviewsDone: Math.max(lh.reviewsDone || 0, ch.reviewsDone || 0),
                newWords: Math.max(lh.newWords || 0, ch.newWords || 0),
                storiesDone: Math.max(lh.storiesDone || 0, ch.storiesDone || 0),
                lessonsDone: Math.max(lh.lessonsDone || 0, ch.lessonsDone || 0),
                drillsDone: Math.max(lh.drillsDone || 0, ch.drillsDone || 0),
                replayXP: Math.max(lh.replayXP || 0, ch.replayXP || 0),
                byCourse
            };
            if (lh.reviewGoal != null || ch.reviewGoal != null) {
                entry.reviewGoal = lh.reviewGoal != null && ch.reviewGoal != null
                    ? Math.max(lh.reviewGoal, ch.reviewGoal)
                    : (lh.reviewGoal != null ? lh.reviewGoal : ch.reviewGoal);
            }
            if (lh.reviewGoalMet || ch.reviewGoalMet) entry.reviewGoalMet = true;
            if (lh.trioBonusAwarded || ch.trioBonusAwarded) entry.trioBonusAwarded = true;
            if (lh.perfectBonusAwarded || ch.perfectBonusAwarded) entry.perfectBonusAwarded = true;

            history[d] = entry;
            historyTotalSum += dayTotal;
        });

        const lCourses = (lXP.courses && typeof lXP.courses === 'object') ? lXP.courses : {};
        const cCourses = (cXP.courses && typeof cXP.courses === 'object') ? cXP.courses : {};
        const allCourses = new Set([
            ...Object.keys(lCourses),
            ...Object.keys(cCourses),
            ...Object.keys(courseFromHistory)
        ]);
        const courses = {};
        let coursesTotalSum = 0;
        allCourses.forEach(code => {
            const lc = lCourses[code] || {};
            const cc = cCourses[code] || {};
            const recovered = Math.max(Number(lc.recovered) || 0, Number(cc.recovered) || 0);
            const total = Math.max(
                Number(lc.total) || 0,
                Number(cc.total) || 0,
                (courseFromHistory[code] || 0) + recovered
            );
            courses[code] = { total, recovered };
            coursesTotalSum += total;
        });

        const lTotal = Math.max(0, Number(lXP.total) || Number(lXP.xp) || 0);
        const cTotal = Math.max(0, Number(cXP.total) || Number(cXP.xp) || 0);
        const total = Math.max(lTotal, cTotal, coursesTotalSum, historyTotalSum);

        const lImp = lXP.importedStreak && typeof lXP.importedStreak === 'object' ? lXP.importedStreak : null;
        const cImp = cXP.importedStreak && typeof cXP.importedStreak === 'object' ? cXP.importedStreak : null;
        let importedStreak = null;
        if (lImp && cImp) {
            importedStreak = (Number(lImp.days) || 0) >= (Number(cImp.days) || 0) ? lImp : cImp;
        } else {
            importedStreak = lImp || cImp;
        }

        const lRest = (lXP.restDays && typeof lXP.restDays === 'object') ? lXP.restDays : {};
        const cRest = (cXP.restDays && typeof cXP.restDays === 'object') ? cXP.restDays : {};
        const usedDates = Array.from(new Set([
            ...(Array.isArray(lRest.usedDates) ? lRest.usedDates : []),
            ...(Array.isArray(cRest.usedDates) ? cRest.usedDates : [])
        ])).sort();
        const restDays = {
            available: Math.max(0, Math.min(2, Math.max(Number(lRest.available) || 0, Number(cRest.available) || 0))),
            usedDates,
            lastEarnedStreak: Math.max(Number(lRest.lastEarnedStreak) || 0, Number(cRest.lastEarnedStreak) || 0)
        };

        const mXP = {
            version: 2,
            total,
            courses,
            history,
            dailyNewWords: mergeDailyCounts(lXP.dailyNewWords, cXP.dailyNewWords),
            importedStreak,
            weeklyGoal: lXP.weeklyGoal || cXP.weeklyGoal || 'steady',
            restDays
        };
        return JSON.stringify(mXP);
    }

    function mergeArrayById(localRaw, cloudRaw) {
        const lArr = safeJsonParse(localRaw, []);
        const cArr = safeJsonParse(cloudRaw, []);
        const map = new Map();
        [...cArr, ...lArr].forEach(item => {
            if (!item) return;
            const key = item.id || item.spanish || item.lemma || (typeof item === 'string' ? item : null);
            if (key) {
                if (!map.has(key)) map.set(key, item);
                else map.set(key, Object.assign({}, map.get(key), item));
            } else {
                map.set(JSON.stringify(item), item);
            }
        });
        return JSON.stringify(Array.from(map.values()));
    }

    function _parseTextResetLog(raw) {
        const obj = (raw && typeof raw === 'object') ? raw : safeJsonParse(raw, null);
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
        const out = {};
        for (const [k, v] of Object.entries(obj)) {
            const t = Number(v) || 0;
            if (t > 0) out[k] = t;
        }
        return out;
    }

    function mergeMyTextsResetLog(localRaw, cloudRaw) {
        const lLog = _parseTextResetLog(localRaw);
        const cLog = _parseTextResetLog(cloudRaw);
        const merged = {};
        for (const k of new Set([...Object.keys(lLog), ...Object.keys(cLog)])) {
            merged[k] = Math.max(lLog[k] || 0, cLog[k] || 0);
        }
        return JSON.stringify(merged);
    }

    function mergeMyTexts(localRaw, cloudRaw, textResetLog) {
        const lArr = safeJsonParse(localRaw, []);
        const cArr = safeJsonParse(cloudRaw, []);
        const resetMap = textResetLog || {};
        const map = new Map();

        [...cArr, ...lArr].forEach(item => {
            if (!item || typeof item !== 'object') return;
            const id = item.id;
            if (!id) return;
            const deletedAt = Number(resetMap[id]) || 0;
            const itemTime = Math.max(
                item.modified ? (Date.parse(item.modified) || 0) : 0,
                item.created ? (Date.parse(item.created) || 0) : 0
            );
            if (deletedAt > 0 && itemTime <= deletedAt) return;

            if (!map.has(id)) {
                map.set(id, item);
                return;
            }

            const existing = map.get(id);
            const exMod = Math.max(
                existing.modified ? (Date.parse(existing.modified) || 0) : 0,
                existing.created ? (Date.parse(existing.created) || 0) : 0
            );
            const newMod = itemTime;

            const base = (newMod >= exMod)
                ? Object.assign({}, existing, item)
                : Object.assign({}, item, existing);

            if (!base.text && (existing.text || item.text)) {
                const exChLen = Array.isArray(existing.chapters) ? existing.chapters.length : 1;
                const newChLen = Array.isArray(item.chapters) ? item.chapters.length : 1;
                if (exChLen === newChLen && exChLen <= 1) {
                    base.text = existing.text || item.text;
                }
            }

            const exProg = existing.progress || null;
            const newProg = item.progress || null;
            if (exProg || newProg) {
                const p1 = exProg || { chapterIndex: 0, pct: 0, paraIndex: 0, readChapters: [], at: 0 };
                const p2 = newProg || { chapterIndex: 0, pct: 0, paraIndex: 0, readChapters: [], at: 0 };
                const readSet = new Set([
                    ...(Array.isArray(p1.readChapters) ? p1.readChapters : []),
                    ...(Array.isArray(p2.readChapters) ? p2.readChapters : [])
                ]);
                const t1 = Number(p1.at) || 0;
                const t2 = Number(p2.at) || 0;
                const newerProg = (t2 >= t1) ? p2 : p1;
                base.progress = {
                    chapterIndex: newerProg.chapterIndex || 0,
                    pct: newerProg.pct || 0,
                    paraIndex: newerProg.paraIndex || 0,
                    readChapters: Array.from(readSet).sort((a, b) => a - b),
                    at: Math.max(t1, t2)
                };
            }

            map.set(id, base);
        });

        return JSON.stringify(Array.from(map.values()));
    }

    // An array that went through the old Object.assign fallback came back
    // as {"0": …, "1": …} — turn it back into the array it was.
    function _isArrayLike(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        const keys = Object.keys(value);
        return keys.length > 0 && keys.every(k => /^\d+$/.test(k));
    }

    function _repairArrayLike(raw) {
        try {
            const value = JSON.parse(raw);
            return _isArrayLike(value) ? JSON.stringify(Object.values(value)) : raw;
        } catch (e) {
            return raw;
        }
    }

    // Today's answered reviews ({ date, done: ['lemma|dir', …] }, engine/srs.js),
    // so the daily review ceiling holds across devices: the same day joins
    // both lists, otherwise the later day wins.
    function mergeReviewDay(localRaw, cloudRaw) {
        const l = safeJsonParse(localRaw, null), c = safeJsonParse(cloudRaw, null);
        const ok = d => d && typeof d.date === 'string' && Array.isArray(d.done);
        if (!ok(l)) return ok(c) ? cloudRaw : (localRaw || cloudRaw);
        if (!ok(c)) return localRaw;
        if (l.date !== c.date) return l.date > c.date ? localRaw : cloudRaw;
        return JSON.stringify({ date: l.date, done: Array.from(new Set(l.done.concat(c.done))) });
    }

    function mergeStoryComprehension(localRaw, cloudRaw) {
        const lObj = safeJsonParse(localRaw, {});
        const cObj = safeJsonParse(cloudRaw, {});
        const merged = Object.assign({}, cObj);
        Object.keys(lObj || {}).forEach(id => {
            const l = lObj[id];
            const c = merged[id];
            if (!l || !l.total) return;
            if (!c || !c.total) {
                merged[id] = l;
                return;
            }
            const lRatio = (l.correct || 0) / l.total;
            const cRatio = (c.correct || 0) / c.total;
            if (lRatio > cRatio || (lRatio === cRatio && String(l.takenAt || '') >= String(c.takenAt || ''))) {
                merged[id] = l;
            }
        });
        return JSON.stringify(merged);
    }

    function mergeField(name, localRaw, cloudRaw, resetLog, textResetLog) {
        if (localRaw) localRaw = _repairArrayLike(localRaw);
        if (cloudRaw) cloudRaw = _repairArrayLike(cloudRaw);
        if (name === 'srsResetLog') return mergeSrsResetLog(localRaw, cloudRaw);
        if (name === 'myTextsResetLog') return mergeMyTextsResetLog(localRaw, cloudRaw);
        if (name === 'knownWords' && resetLog) return mergeKnownWords(localRaw, cloudRaw, resetLog);
        if (name === 'srsDeck' && resetLog) return mergeSrsDeck(localRaw, cloudRaw, resetLog);
        if (name === 'myTexts') return mergeMyTexts(localRaw, cloudRaw, textResetLog);
        if (name === 'reviewLog' && typeof ReviewLog !== 'undefined') return ReviewLog.merge(localRaw, cloudRaw);
        if (!localRaw) return cloudRaw;
        if (!cloudRaw) return localRaw;
        if (localRaw === cloudRaw) return localRaw;

        if (name === 'progress') return mergeProgress(localRaw, cloudRaw);
        if (name === 'reviewDay') return mergeReviewDay(localRaw, cloudRaw);
        if (name === 'knownWords') return mergeKnownWords(localRaw, cloudRaw, resetLog);
        if (name === 'srsDeck') return mergeSrsDeck(localRaw, cloudRaw, resetLog);
        if (name === 'spanishApp_xp') return mergeXP(localRaw, cloudRaw);
        if (name === 'readStories' || name === 'savedReadings' || name === 'myDecks') {
            return mergeArrayById(localRaw, cloudRaw);
        }
        if (name === 'storyComprehension') {
            return mergeStoryComprehension(localRaw, cloudRaw);
        }
        if (name === 'deckBlastBest') {
            const lNum = Number(localRaw) || 0;
            const cNum = Number(cloudRaw) || 0;
            return String(Math.max(lNum, cNum));
        }
        if (name === 'diagnosticOnboardingDismissed') {
            return (localRaw === 'true' || cloudRaw === 'true') ? 'true' : localRaw;
        }
        if (name.startsWith('drillHistory:')) {
            return mergeArrayById(localRaw, cloudRaw);
        }

        // Generic JSON object fallback
        try {
            const lObj = JSON.parse(localRaw);
            const cObj = JSON.parse(cloudRaw);
            // Array stores (assessmentHistory, listeningLog, milestonesSeen,
            // recommendationOutcomes, …) must stay arrays — Object.assign
            // would turn them into {"0": …} objects.
            if (Array.isArray(lObj) && Array.isArray(cObj)) {
                return mergeArrayById(localRaw, cloudRaw);
            }
            if (Array.isArray(lObj)) return localRaw;
            if (Array.isArray(cObj)) return cloudRaw;
            if (typeof lObj === 'object' && lObj !== null && typeof cObj === 'object' && cObj !== null) {
                return JSON.stringify(Object.assign({}, cObj, lObj));
            }
        } catch (e) {}

        return cloudRaw;
    }

    function mergeSnapshots(local, cloud) {
        if (!cloud || typeof cloud !== 'object') return local || {};
        if (!local || typeof local !== 'object') return cloud || {};

        const merged = {};
        const courses = new Set([...Object.keys(local), ...Object.keys(cloud)]);

        courses.forEach(course => {
            if (course === '_global') return;
            const lData = local[course] || {};
            const cData = cloud[course] || {};
            const mData = {};
            const keys = new Set([...Object.keys(lData), ...Object.keys(cData)]);

            let resetLog = null;
            if (lData.srsResetLog !== undefined || cData.srsResetLog !== undefined) {
                mData.srsResetLog = mergeSrsResetLog(lData.srsResetLog, cData.srsResetLog);
                const parsed = _parseResetLog(mData.srsResetLog);
                if (parsed.resetAt > 0 || Object.keys(parsed.lemmas).length > 0) {
                    resetLog = parsed;
                }
            }

            let textResetLog = null;
            if (lData.myTextsResetLog !== undefined || cData.myTextsResetLog !== undefined) {
                mData.myTextsResetLog = mergeMyTextsResetLog(lData.myTextsResetLog, cData.myTextsResetLog);
                const parsedTexts = _parseTextResetLog(mData.myTextsResetLog);
                if (Object.keys(parsedTexts).length > 0) {
                    textResetLog = parsedTexts;
                }
            }

            keys.forEach(key => {
                if (key === 'srsResetLog' || key === 'myTextsResetLog') return;
                const lRaw = lData[key];
                const cRaw = cData[key];
                if ((key === 'srsDeck' || key === 'knownWords') && resetLog) {
                    mData[key] = mergeField(key, lRaw, cRaw, resetLog, textResetLog);
                } else if (key === 'myTexts' && textResetLog) {
                    mData[key] = mergeField(key, lRaw, cRaw, resetLog, textResetLog);
                } else if (lRaw === undefined) {
                    mData[key] = cRaw;
                } else if (cRaw === undefined) {
                    mData[key] = lRaw;
                } else {
                    mData[key] = mergeField(key, lRaw, cRaw, resetLog, textResetLog);
                }
            });

            // Preserve the invariant that knownWords and srsDeck are mutually
            // exclusive: if a word graduated/was marked known on one device
            // while still sitting in srsDeck on another, keep whichever state
            // was touched more recently.
            if (mData.srsDeck && mData.knownWords) {
                const cards = safeJsonParse(mData.srsDeck, []);
                const known = safeJsonParse(mData.knownWords, []);
                if (cards.length > 0 && known.length > 0) {
                    const knownByKey = new Map();
                    known.forEach(w => {
                        const k = _wordKey(w);
                        if (k) knownByKey.set(k, w);
                    });
                    const dropFromKnown = new Set();
                    const filteredCards = cards.filter(card => {
                        const k = _wordKey(card);
                        if (!k || !knownByKey.has(k)) return true;
                        const w = knownByKey.get(k);
                        const cardTime = _itemActivityTime(card);
                        const knownTime = _itemActivityTime(w);
                        if (cardTime > knownTime) {
                            dropFromKnown.add(k);
                            return true;
                        }
                        return false;
                    });
                    if (filteredCards.length !== cards.length) {
                        mData.srsDeck = JSON.stringify(filteredCards);
                    }
                    if (dropFromKnown.size > 0) {
                        mData.knownWords = JSON.stringify(known.filter(w => !dropFromKnown.has(_wordKey(w))));
                    }
                }
            }

            merged[course] = mData;
        });

        // Merge _global
        const lGlobal = local._global || {};
        const cGlobal = cloud._global || {};
        const mGlobal = {};
        const gKeys = new Set([...Object.keys(lGlobal), ...Object.keys(cGlobal)]);

        gKeys.forEach(key => {
            const lRaw = lGlobal[key];
            const cRaw = cGlobal[key];
            if (lRaw === undefined) {
                mGlobal[key] = cRaw;
            } else if (cRaw === undefined) {
                mGlobal[key] = lRaw;
            } else {
                mGlobal[key] = mergeField(key, lRaw, cRaw);
            }
        });
        merged._global = mGlobal;

        return merged;
    }

    // Does the merged result hold anything the cloud doesn't? Compares
    // every stored value, so deck reviews, drill history etc. count too,
    // not just lessons/known words/XP. A false positive costs one upload.
    function differsFromCloud(merged, cloudSnapshot) {
        if (!cloudSnapshot) return true;
        for (const course of Object.keys(merged)) {
            const m = merged[course] || {};
            const c = cloudSnapshot[course] || {};
            for (const key of Object.keys(m)) {
                if (m[key] !== c[key]) return true;
            }
        }
        return false;
    }

    function hasAnyProgress(snapshot) {
        if (!snapshot || typeof snapshot !== 'object') return false;
        for (const course of Object.keys(snapshot)) {
            if (course === '_global') continue;
            const data = snapshot[course] || {};
            const prog = safeJsonParse(data.progress, {});
            if (Object.keys(prog).length > 0) return true;
        }
        const xp = safeJsonParse(snapshot._global?.spanishApp_xp, {});
        if ((xp.total || xp.xp || 0) > 0) return true;
        return false;
    }

    // ----------------------------------------
    // AUTOMATIC BACKGROUND SYNC
    // ----------------------------------------
    let _autoSaveTimer = null;
    let _isSaving = false;
    let _isDirty = false;
    let _lastSavedAt = null;

    function scheduleAutoSave() {
        if (!isLoggedIn()) return;
        _isDirty = true;
        if (_autoSaveTimer) clearTimeout(_autoSaveTimer);
        _autoSaveTimer = setTimeout(() => {
            performAutoSave();
        }, 2500);
    }

    async function performAutoSave(options = {}) {
        if (!isLoggedIn()) return;
        // A save already in flight gathered its snapshot before this
        // change — queue another rather than dropping it.
        if (_isSaving) { scheduleAutoSave(); return; }
        _isSaving = true;
        try {
            // backup() sets the last-synced marker itself (and deliberately
            // doesn't after merging another device's save).
            const data = await backup(options);
            _lastSavedAt = (data && data.updatedAt) ? new Date(data.updatedAt).getTime() : Date.now();
            if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                window.dispatchEvent(new CustomEvent('sync-saved', { detail: { timestamp: _lastSavedAt } }));
            }
        } catch (error) {
            console.warn('Sync: background auto-save failed', error);
        } finally {
            _isSaving = false;
        }
    }

    function lastSavedAt() {
        return _lastSavedAt;
    }

    async function syncOnStartup() {
        if (!isLoggedIn()) return false;
        try {
            const cloudData = await status({ timeoutMs: 3500 });
            if (!cloudData) return false;

            const cloudUpdatedAt = cloudData.updatedAt ? new Date(cloudData.updatedAt).getTime() : 0;
            const lastSyncedAt = Number(localStorage.getItem(LAST_SYNCED_KEY) || '0');

            if (!cloudData.state) {
                const localSnapshot = gatherSnapshot();
                if (hasAnyProgress(localSnapshot)) {
                    await backup();
                }
                return false;
            }

            const localSnapshot = gatherSnapshot();

            if (cloudUpdatedAt > lastSyncedAt || !lastSyncedAt) {
                const merged = mergeSnapshots(localSnapshot, cloudData.state);
                applySnapshot(merged);
                _lastSavedAt = cloudUpdatedAt;
                try {
                    localStorage.setItem(LAST_SYNCED_KEY, String(cloudUpdatedAt));
                } catch (e) {}
                _isDirty = false;

                if (differsFromCloud(merged, cloudData.state)) {
                    await backup();
                }
                return true;
            } else if (_isDirty) {
                await backup();
            }
        } catch (err) {
            console.warn('Sync: startup check skipped or timed out', err);
        }
        return false;
    }

    let _lastFocusCheck = 0;
    async function checkForRemoteUpdates() {
        if (!isLoggedIn()) return false;
        const now = Date.now();
        if (now - _lastFocusCheck < 10000) return false;
        _lastFocusCheck = now;

        if (typeof document !== 'undefined') {
            const lessonEl = document.getElementById('lesson-screen');
            if (lessonEl && !lessonEl.classList.contains('hidden')) return false;
        }

        try {
            const cloudData = await status({ timeoutMs: 3000 });
            if (!cloudData || !cloudData.state) return false;

            const cloudUpdatedAt = cloudData.updatedAt ? new Date(cloudData.updatedAt).getTime() : 0;
            const lastSyncedAt = Number(localStorage.getItem(LAST_SYNCED_KEY) || '0');

            if (cloudUpdatedAt > lastSyncedAt) {
                const localSnapshot = gatherSnapshot();
                const merged = mergeSnapshots(localSnapshot, cloudData.state);
                applySnapshot(merged);
                _lastSavedAt = cloudUpdatedAt;
                try {
                    localStorage.setItem(LAST_SYNCED_KEY, String(cloudUpdatedAt));
                } catch (e) {}

                if (differsFromCloud(merged, cloudData.state)) {
                    await backup();
                }

                if (typeof location !== 'undefined' && location.reload) {
                    location.reload();
                }
                return true;
            }
        } catch (err) {
            console.warn('Sync: remote update check failed', err);
        }
        return false;
    }

    // Flush pending auto-saves when the user switches tabs or navigates away
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                if (isLoggedIn() && (_autoSaveTimer || _isDirty)) {
                    if (_autoSaveTimer) {
                        clearTimeout(_autoSaveTimer);
                        _autoSaveTimer = null;
                    }
                    performAutoSave({ keepalive: true });
                }
            } else if (document.visibilityState === 'visible') {
                if (isLoggedIn()) {
                    checkForRemoteUpdates();
                }
            }
        });
        window.addEventListener('pagehide', () => {
            if (isLoggedIn() && (_autoSaveTimer || _isDirty)) {
                if (_autoSaveTimer) {
                    clearTimeout(_autoSaveTimer);
                    _autoSaveTimer = null;
                }
                performAutoSave({ keepalive: true });
            }
        });
        window.addEventListener('beforeunload', () => {
            if (isLoggedIn() && (_autoSaveTimer || _isDirty)) {
                if (_autoSaveTimer) {
                    clearTimeout(_autoSaveTimer);
                    _autoSaveTimer = null;
                }
                performAutoSave({ keepalive: true });
            }
        });
        window.addEventListener('online', () => {
            if (isLoggedIn() && (_autoSaveTimer || _isDirty)) {
                if (_autoSaveTimer) {
                    clearTimeout(_autoSaveTimer);
                    _autoSaveTimer = null;
                }
                performAutoSave();
            }
        });
    }

    const api = {
        isLoggedIn, email, getUserName, getToken, getWorkerUrl: () => WORKER_URL,
        logout, requestLink, completeVerify, getTurnstileToken,
        loginWithGoogle, renderGoogleButton, promptGoogleOneTap,
        isGoogleAuthAvailable, getGoogleClientId,
        gatherSnapshot, applySnapshot, backup, restore, status,
        saveBook, loadBook, deleteBook, deleteAccount,
        openSignInModal, maybeShowFirstVisitPrompt, scheduleAutoSave, performAutoSave,
        lastSavedAt, syncOnStartup, checkForRemoteUpdates, mergeSnapshots,
        isDirty: () => _isDirty
    };

    if (typeof window !== 'undefined') {
        window.Sync = api;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }

    return api;
})();
