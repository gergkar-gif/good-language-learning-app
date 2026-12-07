// ============================================
// BUG REPORT
// ============================================
// A floating flag button, present on every screen, that files a GitHub
// issue with whatever the app can tell about where the learner was standing
// — lesson, step, language, tab — plus an optional note. Built so the two
// people testing this app can flag a mistake the instant they see it
// instead of writing it up by hand afterward.
//
// Submission goes through a small Cloudflare Worker (see
// cloudflare-worker/bug-report-proxy.js) rather than the GitHub API
// directly. An earlier version embedded a GitHub token straight in this
// file: GitHub's own push protection rejected that commit outright, and
// would very likely have revoked the token anyway once its secret scanner
// found the same string served in plaintext by the live GitHub Pages site
// — a private repo wouldn't have fixed that either, since Pages serves its
// files publicly regardless of repo visibility. A version after that
// dropped the token entirely and opened GitHub's own prefilled "new issue"
// link instead — safe, but a real tap-through-GitHub's-mobile-UI tax on a
// phone. The worker is the fix for both: it holds the token server-side,
// so this file never touches it, and submission is a single request with
// no page to navigate through. See docs/SERVICES.md for how to deploy
// the worker (one-time, ~10 minutes) and where WORKER_URL below comes from.

const BugReport = (function () {
    'use strict';

    const WORKER_URL = 'https://parlour-bug-report.gergkar.workers.dev';
    const GITHUB_REPO = 'gergkar-gif/good-language-learning-app';
    const LABEL = 'bug-report';

    let open = false;
    let noteVisible = false;

    // ----------------------------------------
    // CONTEXT
    // ----------------------------------------
    // Best-effort: every field is optional, since this button has to work
    // from screens (Home, Library, Workshop) that never touch a lesson at
    // all, not just mid-lesson.
    function captureContext() {
        const isNative = typeof window !== 'undefined' && Boolean(
            window.Capacitor &&
            typeof window.Capacitor.isNativePlatform === 'function' &&
            window.Capacitor.isNativePlatform()
        );
        const ctx = {
            url: (typeof location !== 'undefined') ? location.href : '',
            platform: isNative ? 'Android app' : 'Web',
            timestamp: new Date().toISOString(),
            lang: (typeof Lang !== 'undefined' && Lang.code) ? Lang.code() : null,
            tab: null,
            lesson: null,
            step: null,
            reading: null,
            driller: null
        };

        const activeTab = document.querySelector('.tab:not(.hidden)');
        if (activeTab) ctx.tab = activeTab.id;

        // currentLesson is a global that startLesson() sets and only
        // startLesson()/closeLesson() ever change — it stays populated with
        // whatever lesson was last opened even after navigating away to the
        // Library or another tab without formally closing it. Only trust it
        // when the lesson screen is the tab actually on screen right now,
        // or a report from the Reader ends up describing an unrelated
        // lesson from earlier in the session.
        if (ctx.tab === 'lesson-screen' && typeof currentLesson !== 'undefined' && currentLesson) {
            ctx.lesson = { id: currentLesson.id, title: currentLesson.title };
            const steps = currentLesson.steps || [];
            const step = steps[currentStepIndex];
            if (step) {
                ctx.step = {
                    index: currentStepIndex,
                    total: steps.length,
                    type: step.type,
                    id: step.id || null,
                    title: step.title || null
                };
            }
        }

        if (ctx.tab === 'reader' && typeof Reader !== 'undefined' && Reader.currentStoryId) {
            ctx.reading = {
                id: Reader.currentStoryId,
                title: Reader.currentStory ? Reader.currentStory.title : null
            };
        }

        if (ctx.tab === 'drills' && typeof Workshop !== 'undefined' && Workshop.activeDriller) {
            ctx.driller = Workshop.activeDriller();
        }

        return ctx;
    }

    function summaryLine(ctx) {
        if (ctx.step) {
            return (ctx.lesson.title || ctx.lesson.id) +
                ' — step ' + (ctx.step.index + 1) + '/' + ctx.step.total +
                ' (' + ctx.step.type + ')';
        }
        if (ctx.lesson) return ctx.lesson.title || ctx.lesson.id;
        if (ctx.reading) return 'Reading: ' + (ctx.reading.title || ctx.reading.id);
        if (ctx.driller) return 'Drills: ' + ctx.driller.title;
        if (ctx.tab) return 'Tab: ' + ctx.tab;
        return 'Unknown location';
    }

    function formatTitle(ctx) {
        const bits = [];
        if (ctx.lang) bits.push(ctx.lang.toUpperCase());
        bits.push(summaryLine(ctx));
        return '[Bug report] ' + bits.join(' — ');
    }

    function formatBody(ctx, note) {
        let body = '';
        if (note) body += note.trim() + '\n\n---\n\n';
        body += '**Context**\n';
        body += '- URL: ' + ctx.url + '\n';
        if (ctx.platform) body += '- Platform: ' + ctx.platform + '\n';
        if (ctx.lang) body += '- Language: ' + ctx.lang + '\n';
        if (ctx.tab) body += '- Tab: ' + ctx.tab + '\n';
        if (ctx.lesson) body += '- Lesson: ' + (ctx.lesson.title || '') + ' (`' + ctx.lesson.id + '`)\n';
        if (ctx.step) {
            body += '- Step: ' + (ctx.step.index + 1) + '/' + ctx.step.total +
                ', type `' + ctx.step.type + '`' +
                (ctx.step.id ? ', id `' + ctx.step.id + '`' : '') + '\n';
        }
        if (ctx.reading) body += '- Reading: ' + (ctx.reading.title || '') + ' (`' + ctx.reading.id + '`)\n';
        if (ctx.driller) body += '- Driller: ' + (ctx.driller.title || '') + ' (`' + ctx.driller.id + '`)\n';
        body += '- Reported: ' + ctx.timestamp + '\n';
        return body;
    }

    // GitHub's own prefilled "new issue" link — used only as a fallback if
    // the worker can't be reached, so a report is never a dead end even
    // when something's down.
    function fallbackUrl(note) {
        const ctx = captureContext();
        const params = new URLSearchParams({
            title: formatTitle(ctx),
            body: formatBody(ctx, note),
            labels: LABEL
        });
        return 'https://github.com/' + GITHUB_REPO + '/issues/new?' + params.toString();
    }

    // ----------------------------------------
    // SUBMIT
    // ----------------------------------------
    // Bot check: reports become public GitHub issues, so the worker refuses
    // a request without a Turnstile token once TURNSTILE_SECRET_KEY is set
    // on it. The widget lives in engine/sync.js (same site key); a failure
    // here just sends no token and lets the worker decide.
    async function turnstileToken() {
        if (typeof Sync === 'undefined' || typeof Sync.getTurnstileToken !== 'function') return null;
        try {
            return await Sync.getTurnstileToken();
        } catch (err) {
            // Sending without a token would only come back as a bare 403;
            // say what actually went wrong.
            throw new Error((err && err.message) || 'bot check failed');
        }
    }

    async function submit(note) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            throw new Error('offline — connect to send');
        }
        const ctx = captureContext();
        const token = await turnstileToken();
        const res = await fetch(WORKER_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: formatTitle(ctx),
                body: formatBody(ctx, note),
                turnstileToken: token
            })
        });
        if (!res.ok) {
            let detail = '';
            try { detail = (await res.text()).slice(0, 120); } catch {}
            throw new Error(res.status + (detail ? ': ' + detail : ''));
        }
    }

    // ----------------------------------------
    // UI
    // ----------------------------------------
    function esc(value) {
        return (typeof UI !== 'undefined' && UI.escape) ? UI.escape(value) : String(value == null ? '' : value);
    }

    function render() {
        let host = document.getElementById('bug-report-root');
        if (!host) {
            host = document.createElement('div');
            host.id = 'bug-report-root';
            document.body.appendChild(host);
            wire(host);
        }

        if (!open) {
            host.innerHTML = `
                <button type="button" id="br-flag-btn" class="br-flag-btn" aria-label="Report a problem" title="Report a problem">
                    ${(typeof Art !== 'undefined') ? Art.icon('flag') : ''}
                </button>
            `;
            return;
        }

        const ctx = captureContext();
        host.innerHTML = `
            <button type="button" id="br-flag-btn" class="br-flag-btn" aria-label="Report a problem" title="Report a problem">
                ${(typeof Art !== 'undefined') ? Art.icon('flag') : ''}
            </button>
            <div class="br-overlay" id="br-overlay">
                <div class="br-sheet" role="dialog" aria-modal="true" aria-labelledby="br-title">
                    <div class="br-header">
                        <h3 class="br-title" id="br-title">Report a problem</h3>
                        <button type="button" class="br-close" id="br-close" aria-label="Close">&times;</button>
                    </div>
                    <p class="br-context">${esc(summaryLine(ctx))}</p>
                    <div id="br-status" class="br-status" aria-live="polite"></div>
                    ${!noteVisible ? `
                        <div class="br-actions">
                            <button type="button" class="br-primary" id="br-quick">Report issue</button>
                            <button type="button" class="br-secondary" id="br-write-in">Add a note&hellip;</button>
                        </div>
                    ` : `
                        <textarea id="br-note" class="br-note" placeholder="What's wrong here?" aria-label="Describe what is wrong" autofocus></textarea>
                        <div class="br-actions">
                            <button type="button" class="br-primary" id="br-submit-note">Submit</button>
                            <button type="button" class="br-secondary" id="br-cancel-note">Cancel</button>
                        </div>
                    `}
                </div>
            </div>
        `;

        const textarea = document.getElementById('br-note');
        if (textarea) textarea.focus();
    }

    async function handleSubmit(note) {
        const status = document.getElementById('br-status');
        const actions = document.querySelector('.br-actions');
        if (actions) actions.style.display = 'none';
        if (status) status.textContent = 'Sending…';

        try {
            await submit(note);
            if (status) status.textContent = 'Reported — thank you.';
            setTimeout(() => { open = false; noteVisible = false; render(); }, 1100);
        } catch (err) {
            console.error('Bug report failed:', err);
            if (status) {
                status.innerHTML = 'Could not send (' + esc(err && err.message ? err.message : 'network error') + '). <a href="' + esc(fallbackUrl(note)) +
                    '" target="_blank" rel="noopener">Open on GitHub instead</a>';
            }
            if (actions) actions.style.display = '';
        }
    }

    function close() {
        if (!open) return false;
        open = false;
        noteVisible = false;
        render();
        return true;
    }

    function wire(host) {
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && open) {
                close();
            }
        });
        host.addEventListener('click', e => {
            if (e.target.closest('#br-flag-btn')) {
                open = !open;
                noteVisible = false;
                render();
                return;
            }
            if (e.target.closest('#br-close') || e.target === document.getElementById('br-overlay')) {
                close();
                return;
            }
            if (e.target.closest('#br-quick')) {
                handleSubmit('');
                return;
            }
            if (e.target.closest('#br-write-in')) {
                noteVisible = true;
                render();
                return;
            }
            if (e.target.closest('#br-cancel-note')) {
                noteVisible = false;
                render();
                return;
            }
            if (e.target.closest('#br-submit-note')) {
                const note = document.getElementById('br-note');
                handleSubmit(note ? note.value : '');
                return;
            }
        });
    }

    const api = { render, close, captureContext, formatTitle, formatBody, submit };
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    return api;
})();

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', BugReport.render);
    } else {
        BugReport.render();
    }
}
