const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadBugReport(overrides = {}) {
    const src = fs.readFileSync(path.resolve(__dirname, '../../engine/bugreport.js'), 'utf8');
    let keydownHandler = null;
    const elements = {};
    const doc = {
        readyState: 'complete',
        body: { appendChild: (el) => { elements[el.id] = el; } },
        createElement: () => ({ id: '', innerHTML: '', addEventListener: () => {} }),
        getElementById: (id) => elements[id] || null,
        querySelector: () => ({ id: 'home' }),
        addEventListener: (evt, fn) => { if (evt === 'keydown') keydownHandler = fn; }
    };
    const sandbox = Object.assign({
        window: {},
        document: doc,
        location: { href: 'https://parlour.me.uk/' },
        navigator: { onLine: true },
        Lang: { code: () => 'es-latam' },
        Sync: { getTurnstileToken: async () => 'tok' },
        fetch: async () => ({ ok: true, status: 200, text: async () => 'ok' }),
        console,
        setTimeout,
        clearTimeout,
        URLSearchParams
    }, overrides);
    sandbox.window = sandbox.window || {};
    const ctx = vm.createContext(sandbox);
    vm.runInContext(src + '\nthis.__BugReport = BugReport;', ctx);
    return { BugReport: ctx.__BugReport, elements, getKeydown: () => keydownHandler };
}

(async () => {
    console.log('--- Test 1: Web vs Android platform context ---');
    const webEnv = loadBugReport();
    const webCtx = webEnv.BugReport.captureContext();
    assert.strictEqual(webCtx.platform, 'Web');
    assert.match(webEnv.BugReport.formatBody(webCtx, 'Typo here'), /- Platform: Web/);

    const androidEnv = loadBugReport({
        window: { Capacitor: { isNativePlatform: () => true } },
        location: { href: 'https://localhost/' }
    });
    const androidCtx = androidEnv.BugReport.captureContext();
    assert.strictEqual(androidCtx.platform, 'Android app');
    assert.match(androidEnv.BugReport.formatBody(androidCtx, ''), /- Platform: Android app/);
    console.log('[PASS] Platform context distinguishes Web and Android app.');

    console.log('--- Test 2: Offline fast-fail skips Turnstile & fetch ---');
    let turnstileCalled = false;
    let fetchCalled = false;
    const offlineEnv = loadBugReport({
        navigator: { onLine: false },
        Sync: { getTurnstileToken: async () => { turnstileCalled = true; return 'tok'; } },
        fetch: async () => { fetchCalled = true; return { ok: true, status: 200 }; }
    });
    await assert.rejects(() => offlineEnv.BugReport.submit('Offline note'), /offline/i);
    assert.strictEqual(turnstileCalled, false, 'Should not invoke Turnstile while offline');
    assert.strictEqual(fetchCalled, false, 'Should not invoke fetch while offline');
    console.log('[PASS] Offline submit fails immediately without hanging on Turnstile.');

    console.log('--- Test 3: Dialog accessibility & Android Back close ---');
    const src = fs.readFileSync(path.resolve(__dirname, '../../engine/bugreport.js'), 'utf8');
    assert(src.includes('role="dialog" aria-modal="true" aria-labelledby="br-title"'), 'BugReport sheet needs dialog ARIA attributes');
    assert(src.includes('aria-label="Describe what is wrong"'), 'BugReport textarea needs aria-label');
    assert(src.includes("e.key === 'Escape'"), 'BugReport needs Escape key close');
    const initSrc = fs.readFileSync(path.resolve(__dirname, '../../engine/init.js'), 'utf8');
    assert(initSrc.includes("querySelector('#br-overlay')"), '_handleAppBack must close open bug report sheet');
    console.log('[PASS] Dialog ARIA, Escape close, and Android Back integration verified.');

    console.log('ALL BUG REPORT TESTS PASSED');
})().catch(err => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
