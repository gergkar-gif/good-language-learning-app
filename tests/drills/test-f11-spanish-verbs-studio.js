/**
 * tests/drills/test-f11-spanish-verbs-studio.js
 * Regression & contract tests for F11: Spanish Verb Driller & Spanish Grammar Studio.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
function check(cond, msg) {
    assert(cond, msg);
    passed++;
}

function makeEl(tag) {
    const el = {
        tagName: (tag || 'div').toUpperCase(),
        className: '',
        dataset: {},
        style: {},
        value: '',
        readOnly: false,
        disabled: false,
        textContent: '',
        _html: '',
        _attrs: {},
        _listeners: {},
        classList: {
            _set: new Set(),
            add(...cs) { cs.forEach(c => this._set.add(c)); },
            remove(...cs) { cs.forEach(c => this._set.delete(c)); },
            toggle(c, force) {
                if (force === undefined) {
                    if (this._set.has(c)) this._set.delete(c); else this._set.add(c);
                } else if (force) this._set.add(c);
                else this._set.delete(c);
            },
            contains(c) { return this._set.has(c); }
        },
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return this._attrs[k] || null; },
        addEventListener(ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
        click() { (this._listeners.click || []).forEach(fn => fn.call(el)); },
        focus() {},
        querySelector() { return null; },
        querySelectorAll() { return []; }
    };
    return el;
}

// =========================================================================
// 1. VerbsTable: no speculative TTS preload, hidden audio until check,
//    collapsed whitespace, offline retry UI, target lang + type="button"
// =========================================================================
(function testVerbsTable() {
    let preloadCalls = 0;
    const sb = {
        console, Math, Date,
        window: { matchMedia: () => ({ matches: true }) },
        document: { getElementById: () => null },
        Lang: { code: () => 'es-latam', baseCode: () => 'es', paradigm: () => ({ persons: { yo: { label: 'yo' }, tu: { label: 'tú' } } }) },
        UI: { escape: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') },
        ParlourTTS: {
            button: (text, opts) => `<button type="button" class="speak-btn" aria-label="${opts.label}">♪</button>`,
            preload: () => { preloadCalls++; }
        }
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'engine/verbs/table.js'), 'utf8') + '\nthis.VerbsTable = VerbsTable;', sb);

    const rows = [];
    const checkBtn = makeEl('button');
    const revealBtn = makeEl('button');
    const nextBtn = makeEl('button');
    const retryBtn = makeEl('button');
    const feedback = makeEl('p');
    const root = {
        _html: '',
        set innerHTML(html) {
            this._html = html;
            rows.length = 0;
            const re = /<div class="vtable-row">[\s\S]*?<input[^>]*data-person="([^"]+)" data-correct="([^"]*)"[\s\S]*?<span class="vtable-correction[^>]*><\/span>([\s\S]*?)<\/div>/g;
            let m;
            while ((m = re.exec(html)) !== null) {
                const inp = makeEl('input');
                inp.dataset.person = m[1];
                inp.dataset.correct = m[2];
                const corr = makeEl('span');
                corr.classList.add('hidden');
                const audioWrap = makeEl('span');
                if (m[3].includes('vtable-row-audio hidden')) audioWrap.classList.add('hidden');
                rows.push({
                    input: inp,
                    corr,
                    audioWrap,
                    querySelector(sel) {
                        if (sel === '.vtable-input') return inp;
                        if (sel === '.vtable-correction') return corr;
                        if (sel === '.vtable-row-audio') return audioWrap;
                        return null;
                    }
                });
            }
        },
        get innerHTML() { return this._html; },
        querySelectorAll(sel) {
            if (sel === '.vtable-row') return rows;
            if (sel === '.vtable-input') return rows.map(r => r.input);
            return [];
        },
        querySelector(sel) {
            if (sel === '[data-action="check"]') return checkBtn;
            if (sel === '[data-action="reveal"]') return revealBtn;
            if (sel === '[data-action="next"]') return nextBtn;
            if (sel === '[data-action="retry"]') return retryBtn;
            if (sel === '.vtable-feedback') return feedback;
            if (sel === '.vtable-input') return rows[0] ? rows[0].input : null;
            return null;
        }
    };

    // Offline load error shows Retry UI
    let retried = false;
    sb.VerbsTable.render(root, {
        verb: null,
        loadError: true,
        tensePath: 'indicativo.presente',
        tenseLabel: 'Present',
        persons: ['yo'],
        onRetry: () => { retried = true; }
    });
    check(root.innerHTML.includes('Could not load verb data') && root.innerHTML.includes('data-action="retry"'),
        'VerbsTable must show offline Retry UI when loadError is true');
    retryBtn.click();
    check(retried, 'VerbsTable Retry button must invoke onRetry');

    // Normal render: zero speculative TTS preloads, row audio hidden & non-spoiling, lang="es", type="button"
    sb.VerbsTable.render(root, {
        verb: { infinitivo: 'hablar', indicativo: { presentePerfecto: { yo: 'he hablado', tu: 'has hablado' } } },
        tensePath: 'indicativo.presentePerfecto',
        tenseLabel: 'Present Perfect',
        persons: ['yo', 'tu'],
        meaning: 'to speak',
        onNext: () => {}
    });
    check(preloadCalls === 0, `VerbsTable must not speculatively preload TTS forms (got ${preloadCalls})`);
    check(!root.innerHTML.includes('Listen to he hablado'), 'VerbsTable audio aria-label must not spoil conjugated answer');
    check(rows[0].audioWrap.classList.contains('hidden'), 'VerbsTable row audio must be hidden before checking');
    check(root.innerHTML.includes('lang="es"') && root.innerHTML.includes('type="button"'),
        'VerbsTable must tag target language and button types');

    // Collapsed internal whitespace accepted & audio revealed on check
    rows[0].input.value = '  he   hablado ';
    rows[1].input.value = 'has hablado';
    checkBtn.click();
    check(rows[0].input.classList.contains('vtable-correct'), 'VerbsTable must collapse internal whitespace in compound tenses');
    check(!rows[0].audioWrap.classList.contains('hidden'), 'VerbsTable must reveal row audio after checking');
})();

// =========================================================================
// 2. VerbsSpeed: Change Settings preserves verbList, offline cap stops
//    after 3 consecutive errors, visibilitychange pauses timer
// =========================================================================
async function testVerbsSpeed() {
    const docListeners = {};
    let now = 1000000;
    const intervals = [];
    const sb = {
        console, Math,
        Date: { now: () => now },
        navigator: { onLine: true },
        setTimeout: (fn) => { sb._lastTimeout = fn; return 99; },
        clearTimeout: () => {},
        setInterval: (fn) => { intervals.push(fn); return intervals.length; },
        clearInterval: () => {},
        document: {
            hidden: false,
            getElementById: (id) => sb._elements[id] || null,
            addEventListener: (ev, fn) => { (docListeners[ev] = docListeners[ev] || []).push(fn); },
            removeEventListener: (ev, fn) => {
                if (docListeners[ev]) docListeners[ev] = docListeners[ev].filter(f => f !== fn);
            }
        },
        Lang: { code: () => 'es-latam', baseCode: () => 'es', paradigm: () => ({ persons: { yo: { label: 'yo' } } }) },
        UI: { escape: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') },
        VerbsStats: {
            init() {},
            record() {},
            getStats: () => ({ correct: 1, wrong: 0, accuracy: 100, weakestTense: '—', weakestPerson: '—' })
        },
        VerbsLeaderboard: { best: () => null, record: () => null },
        _elements: {}
    };

    let fetchCount = 0;
    let shouldFail = false;
    const hablar = JSON.parse(fs.readFileSync(path.join(ROOT, 'imports/verbs/hablar.json'), 'utf8'));
    sb.Content = {
        verb: () => {
            fetchCount++;
            if (shouldFail) return Promise.reject(new Error('offline'));
            return Promise.resolve(hablar);
        }
    };

    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'engine/verbs/speed.js'), 'utf8') + '\nthis.VerbsSpeed = VerbsSpeed;', sb);

    const qEl = makeEl('div');
    const playArea = makeEl('div');
    const timerEl = makeEl('div');
    const scoreEl = makeEl('span');
    const feedbackEl = makeEl('div');
    const startBtn = makeEl('button');
    const timerSel = makeEl('select');
    const submitBtn = makeEl('button');
    const ansInput = makeEl('input');
    const changeSettingsBtn = makeEl('button');
    const playAgainBtn = makeEl('button');
    sb._elements['vspeed-answer'] = ansInput;
    qEl.querySelector = (sel) => sel === '[data-action="submit"]' ? submitBtn : null;
    playArea.querySelector = (sel) => {
        if (sel === '[data-action="play-again"]') return playAgainBtn;
        if (sel === '[data-action="change-settings"]') return changeSettingsBtn;
        return null;
    };
    const root = {
        _html: '',
        set innerHTML(h) {
            this._html = h;
            startBtn._listeners = {};
            timerSel._listeners = {};
        },
        get innerHTML() { return this._html; },
        querySelector(sel) {
            if (sel === '#vspeed-timer') return timerSel;
            if (sel === '[data-action="start"]') return startBtn;
            if (sel === '.vspeed-question') return qEl;
            if (sel === '.vspeed-play-area') return playArea;
            if (sel === '.vspeed-timer-display') return timerEl;
            if (sel === '.vspeed-score-value') return scoreEl;
            if (sel === '.vspeed-feedback') return feedbackEl;
            if (sel === '[data-action="submit"]') return submitBtn;
            return null;
        }
    };

    // Start session, pause via visibilitychange, resume, then expire to results
    sb.VerbsSpeed.render(root, {
        tense: 'indicativo.presente',
        tenseLabel: 'Present',
        tenseOptions: [{ value: 'indicativo.presente', label: 'Present' }],
        persons: ['yo'],
        verbList: ['hablar', 'comer', 'vivir', 'tener', 'hacer'],
        duration: 60,
        autoStart: true
    });
    await new Promise(r => setTimeout(r, 10));
    check(qEl.innerHTML.includes('HABLAR') && qEl.innerHTML.includes('lang="es"'), 'VerbsSpeed must render question with lang="es"');

    // Simulate 30s hidden in background: remaining time must NOT drop
    sb.document.hidden = true;
    (docListeners.visibilitychange || []).forEach(fn => fn());
    now += 30000;
    sb.document.hidden = false;
    (docListeners.visibilitychange || []).forEach(fn => fn());
    intervals[intervals.length - 1]();
    check(timerEl.textContent === '01:00', `VerbsSpeed must pause countdown while hidden (got ${timerEl.textContent})`);

    // Expire session -> Results -> Change Settings -> Start again (must NOT wipe verbList)
    now += 65000;
    intervals[intervals.length - 1]();
    check(playArea.innerHTML.includes('Session Results'), 'VerbsSpeed must render results when timer ends');
    changeSettingsBtn.click();
    check(root.innerHTML.includes('data-action="start"'), 'Change Settings must return to settings view');
    qEl.innerHTML = '';
    startBtn.click();
    await new Promise(r => setTimeout(r, 10));
    check(qEl.innerHTML.includes('HABLAR') && !qEl.innerHTML.includes('No questions available'),
        'VerbsSpeed Start after Change Settings must preserve verbList and persons');

    // Offline fetch storm guard: caps at 3 consecutive failures
    sb.VerbsSpeed.reset();
    fetchCount = 0;
    shouldFail = true;
    sb.VerbsSpeed.render(root, {
        tense: 'indicativo.presente',
        tenseLabel: 'Present',
        tenseOptions: [{ value: 'indicativo.presente', label: 'Present' }],
        persons: ['yo'],
        verbList: Array.from({ length: 100 }, (_, i) => 'verb' + i),
        autoStart: true
    });
    await new Promise(r => setTimeout(r, 30));
    check(fetchCount === 3, `VerbsSpeed must stop after 3 consecutive fetch errors (got ${fetchCount})`);
    check(qEl.innerHTML.includes('Could not load verb data'), 'VerbsSpeed must show offline error message');
    sb.VerbsSpeed.reset();
}

// =========================================================================
// 3. VerbsLeaderboard calls Sync.scheduleAutoSave()
// =========================================================================
(function testLeaderboardSync() {
    let syncCalls = 0;
    const store = {};
    const sb = {
        Date,
        Lang: { key: k => 'es-latam_' + k },
        localStorage: {
            getItem: k => store[k] || null,
            setItem: (k, v) => { store[k] = String(v); }
        },
        Sync: { scheduleAutoSave: () => { syncCalls++; } }
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'engine/verbs/leaderboard.js'), 'utf8') + '\nthis.VerbsLeaderboard = VerbsLeaderboard;', sb);
    sb.VerbsLeaderboard.record({ correct: 0, wrong: 5, accuracy: 0, tenseLabel: 'Present', timerMinutes: 2 });
    check(syncCalls === 1, 'VerbsLeaderboard.record() must trigger Sync.scheduleAutoSave()');
})();

// =========================================================================
// 4. EsGrammarStudio: zero vosotros across all 150 items, modal/input
//    keydown guards, double-answer guard, no inline style attributes
// =========================================================================
(function testEsGrammarStudio() {
    const src = fs.readFileSync(path.join(ROOT, 'engine/drills/es-grammar-studio.js'), 'utf8');
    const inlineStyles = (src.match(/style="[^"]*"/g) || []).filter(s => !s.includes('progressPct'));
    check(inlineStyles.length === 0, `es-grammar-studio.js must not contain static inline style attributes (found: ${inlineStyles.join(', ')})`);

    const docListeners = {};
    let modalOpen = false;
    const drillsTab = makeEl('div');
    const sb = {
        console, Math,
        window: {},
        document: {
            addEventListener: (ev, fn) => { (docListeners[ev] = docListeners[ev] || []).push(fn); },
            getElementById: (id) => id === 'drills' ? drillsTab : null,
            querySelector: (sel) => (modalOpen && sel.includes('wp-overlay')) ? makeEl('div') : null,
            createElement: () => {
                let txt = '';
                return {
                    set textContent(v) { txt = String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); },
                    get innerHTML() { return txt; }
                };
            }
        }
    };
    vm.runInNewContext(src + '\nthis.EsGrammarStudio = EsGrammarStudio;', sb);
    const Studio = sb.EsGrammarStudio;

    // Zero vosotros in any sentence or option across all 150 items
    const vosotrosRe = /\b(vosotros|vosotras|vuestro|vuestra|vuestros|vuestras|sois|estáis|vais|dais|veis|habéis|[a-záéíóúñ]+(áis|éis|asteis|isteis|abais|íais|aréis|eréis|iréis|aríais|eríais|iríais|arais|ierais|aseis|ieseis))\b/i;
    let totalItems = 0;
    for (const tab of Studio.TABS) {
        const pool = Studio._poolFor(tab.id);
        check(pool.length >= 30, `${tab.id} must have >= 30 items`);
        for (const item of pool) {
            totalItems++;
            check(item.sentence.includes('___'), `${tab.id} item missing ___`);
            check(item.options.includes(item.answer), `${tab.id} answer not in options`);
            check(!vosotrosRe.test(item.sentence), `vosotros leak in ${tab.id} sentence: ${item.sentence}`);
            for (const opt of item.options) {
                check(!vosotrosRe.test(opt), `vosotros leak in ${tab.id} option: ${opt}`);
            }
        }
    }
    check(totalItems === 150, `EsGrammarStudio should have 150 items (got ${totalItems})`);

    // Global keydown must not fire when modal is open or target is TEXTAREA
    let optClicks = 0;
    const fakeOpt = makeEl('button');
    fakeOpt.dataset.opt = 'está';
    fakeOpt.click = () => { optClicks++; };
    const startBtn = makeEl('button');
    const container = {
        innerHTML: '',
        querySelector(sel) {
            if (sel === '#es-start-btn') return startBtn;
            return null;
        },
        querySelectorAll(sel) {
            if (sel === '.gd-option') return [fakeOpt];
            return [];
        }
    };
    Studio.render(container);
    startBtn.click(); // enter quiz phase

    modalOpen = true;
    (docListeners.keydown || []).forEach(fn => fn({ key: '1', target: makeEl('div'), preventDefault() {} }));
    check(optClicks === 0, 'EsGrammarStudio keydown must ignore keys while a modal overlay is open');

    modalOpen = false;
    (docListeners.keydown || []).forEach(fn => fn({ key: '1', target: makeEl('textarea'), preventDefault() {} }));
    check(optClicks === 0, 'EsGrammarStudio keydown must ignore keys when focus is in a textarea');

    (docListeners.keydown || []).forEach(fn => fn({ key: '1', target: makeEl('div'), preventDefault() {} }));
    check(optClicks === 1, 'EsGrammarStudio keydown must click option 1 during active quiz');
    Studio.stop();
})();

// =========================================================================
// 5. CSS dark-mode scoping, Spanish 656-verb dataset & es-es index parity
// =========================================================================
(function testAssetsAndParity() {
    const verbsCss = fs.readFileSync(path.join(ROOT, 'styles/verbs.css'), 'utf8');
    check(!/\[data-theme="dark"\] \.vbtn-primary,\s*\r?\n:root:not\(\[data-theme="light"\]\)/.test(verbsCss),
        'styles/verbs.css must not apply :root:not([data-theme="light"]) .vbtn rules outside prefers-color-scheme: dark');
    check(verbsCss.includes('@media (prefers-color-scheme: dark)') && verbsCss.includes('flex-wrap: wrap;'),
        'styles/verbs.css must scope system-dark .vbtn rules and wrap .vtable-row on narrow screens');

    const esEsSkills = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/es-es/indexes/verb-tense-skills.json'), 'utf8'));
    const esLatamSkills = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/es-latam/indexes/verb-tense-skills.json'), 'utf8'));
    check(JSON.stringify(esEsSkills['subjuntivo.imperfecto']) === JSON.stringify(esLatamSkills['subjuntivo.imperfecto']),
        'es-es and es-latam verb-tense-skills.json must match on subjuntivo.imperfecto');

    const vlCtx = {};
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'imports/verbs/verb-list.js'), 'utf8') + '; this.ALL_VERBS = ALL_VERBS;', vlCtx);
    check(vlCtx.ALL_VERBS.length === 656, `ALL_VERBS should contain 656 verbs (got ${vlCtx.ALL_VERBS.length})`);
    for (const v of vlCtx.ALL_VERBS) {
        const fp = path.join(ROOT, 'imports/verbs', `${v}.json`);
        assert(fs.existsSync(fp), `Missing Spanish verb JSON: ${v}`);
    }
    passed++;
})();

testVerbsSpeed().then(() => {
    console.log(`[ALL PASS] F11 Spanish Verb Driller & Spanish Grammar Studio (${passed} checks passed).`);
}).catch((err) => {
    console.error('[FAIL]', err);
    process.exit(1);
});
