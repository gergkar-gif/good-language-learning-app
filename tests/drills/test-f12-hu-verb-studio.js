/**
 * F12 regression test suite: Hungarian Verb Studio & Morphology Drills
 * Covers offline retry, _renderGen cancellation, visibilitychange timer pause,
 * HuPrefixDriller _type crash fix & bare-lemma frequency pool, HuMorphologyDriller
 * multi-lemma diversity, verb-tense-skills & prefixes.json completeness,
 * build-mobile.js Android bundle, dark-mode tab scoping, and HU lang/button a11y.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
function check(label, cond) {
    assert.strictEqual(Boolean(cond), true, `FAIL: ${label}`);
    passed++;
}

// ---------------------------------------------------------------------------
// 1. Static / Data / CSS / Mobile Bundle Contracts
// ---------------------------------------------------------------------------
const buildMobileSrc = fs.readFileSync(path.join(ROOT, 'scripts/build-mobile.js'), 'utf8');
check('build-mobile.js does not skip reference/', !/SKIP_CONTENT_DIRS[\s\S]*?'reference'/.test(buildMobileSrc));
check('build-mobile.js includes imports/dictionary/hungarian-en.json', buildMobileSrc.includes('imports/dictionary/hungarian-en.json'));
check('build-mobile.js includes imports/dictionary/spanish-en.json', buildMobileSrc.includes('imports/dictionary/spanish-en.json'));

const vts = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/hu/indexes/verb-tense-skills.json'), 'utf8'));
const huSkillsRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills/hu.json'), 'utf8'));
const huSkills = huSkillsRaw.skills || huSkillsRaw;
const expectedCells = ['pres.indef', 'pres.def', 'past.indef', 'past.def', 'cond.indef', 'cond.def', 'imp.indef', 'imp.def'];
for (const cell of expectedCells) {
    check(`verb-tense-skills.json has ${cell}`, Array.isArray(vts[cell]) && vts[cell].length > 0);
    for (const slug of vts[cell]) {
        check(`verb-tense-skills.json ${cell} slug ${slug} exists in skills/hu.json`, Boolean(huSkills[slug]));
    }
}

const hmCtx = { console, window: {} };
vm.createContext(hmCtx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine/morphology/hungarian.js'), 'utf8') + '\nthis.HM = HungarianMorphology;', hmCtx);
const HM = hmCtx.HM;

const prefRef = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/hu/reference/prefixes.json'), 'utf8'));
const allPrefixes = HM.prefixList();
check('HungarianMorphology.prefixList() has 21 entries', allPrefixes.length === 21);

// Strictly intransitive verbs must return null for definite conjugation across all tenses
for (const verb of ['kapcsolódik', 'sérül', 'kezdődik', 'gondolkodik', 'találkozik', 'történik']) {
    for (const tense of ['pres', 'past', 'cond', 'imp']) {
        check(`${verb} returns null for definite ${tense}`, HM.conjugate(verb, { tense, person: 3, number: 'sg', definite: true }) === null);
    }
    check(`${verb} still conjugates indefinite pres 1sg`, Boolean(HM.conjugate(verb, { tense: 'pres', person: 1, number: 'sg', definite: false })));
}
check('transitive verb olvas still conjugates definite pres 3sg', HM.conjugate('olvas', { tense: 'pres', person: 3, number: 'sg', definite: true }) === 'olvassa');
for (const p of allPrefixes) {
    check(`prefixes.json covers ${p.prefix}`, Boolean(prefRef[p.prefix] && prefRef[p.prefix].explanation && prefRef[p.prefix].example));
}

const casesRef = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/hu/reference/cases.json'), 'utf8'));
check('cases.json has cases, plural, possessive', Boolean(casesRef.cases && casesRef.plural && casesRef.possessive));

const workshopCss = fs.readFileSync(path.join(ROOT, 'styles/workshop.css'), 'utf8');
check('workshop.css scopes :root:not([data-theme="light"]) .sp-studio-tab.active in prefers-color-scheme: dark',
    /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\.sp-studio-tab\.active/.test(workshopCss));
check('workshop.css does not leave unscoped dark ochre :root:not([data-theme="light"]) .sp-studio-tab.active',
    !/\[data-theme="dark"\]\s*\.sp-studio-tab\.active,\s*:root:not\(\[data-theme="light"\]\)\s*\.sp-studio-tab\.active\s*\{[^}]*color:\s*var\(--accent\)/.test(workshopCss));

const runnerSrc = fs.readFileSync(path.join(ROOT, 'engine/drills/grammar-runner.js'), 'utf8');
check('grammar-runner.js supports ex.optionsLang', runnerSrc.includes('ex.optionsLang'));

const studioSrc = fs.readFileSync(path.join(ROOT, 'engine/drills/hu-verb-studio.js'), 'utf8');
check('hu-verb-studio.js has aria-label on tablist', /role="tablist"\s+aria-label=/.test(studioSrc));
check('hu-verb-studio.js has role="tabpanel"', /id="hu-studio-sub-mount"\s+role="tabpanel"/.test(studioSrc));
check('hu-verb-studio.js scopes mount query to _container', studioSrc.includes("_container.querySelector('#hu-studio-sub-mount')"));

for (const file of ['hu-verb.js', 'hu-suffix.js', 'hu-prefix.js', 'hu-morphology.js']) {
    const src = fs.readFileSync(path.join(ROOT, 'engine/drills', file), 'utf8');
    const bareButtons = src.match(/<button(?![^>]*\btype=)/g) || [];
    check(`${file} has zero <button> without type attribute`, bareButtons.length === 0);
    check(`${file} has visibilitychange timer pause`, src.includes("addEventListener('visibilitychange'"));
    check(`${file} has _renderGen cancellation guard`, src.includes('_renderGen'));
    check(`${file} has offline retry UI`, src.includes('data-action="retry-load"'));
    check(`${file} uses _seen for Count-mode progress`, /_seen\s*\/\s*Math\.max\(1,\s*_queue\.length\)/.test(src));
}

// ---------------------------------------------------------------------------
// 2. Runtime VM Tests (Offline Retry, _renderGen, Prefix _type, Pool Diversity)
// ---------------------------------------------------------------------------
function makeFakeContainer() {
    const handlers = {};
    const el = {
        _html: '',
        get innerHTML() { return this._html; },
        set innerHTML(v) { this._html = String(v); },
        querySelector(sel) {
            if (sel === '.gd-exercise') return { _html: '', innerHTML: '', querySelector() { return null; }, querySelectorAll() { return []; } };
            if (sel === '.gd-hud-score' || sel === '.vspeed-timer-display') return { textContent: '' };
            if (sel === '.driller-progress-bar') return { style: {} };
            return {
                value: '',
                addEventListener(ev, fn) { handlers[sel + ':' + ev] = fn; },
                click() { if (handlers[sel + ':click']) handlers[sel + ':click'](); }
            };
        },
        querySelectorAll() { return []; },
        _handlers: handlers
    };
    return el;
}

function makeEnv(opts = {}) {
    const docListeners = {};
    const timers = new Set();
    const document = {
        hidden: false,
        addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
        removeEventListener(ev, fn) {
            if (docListeners[ev]) docListeners[ev] = docListeners[ev].filter(f => f !== fn);
        },
        _emit(ev) { (docListeners[ev] || []).slice().forEach(fn => fn()); },
        _listeners: docListeners
    };
    const renderedExercises = [];
    const ctx = {
        console,
        Date,
        Math,
        Set,
        Map,
        Promise,
        navigator: { onLine: opts.onLine !== undefined ? opts.onLine : true },
        document,
        window: {},
        setInterval(fn) { const id = { fn }; timers.add(id); return id; },
        clearInterval(id) { timers.delete(id); },
        _timers: timers,
        fetch: opts.fetch || (() => Promise.reject(new Error('offline'))),
        Content: {
            json: opts.contentJson || (() => Promise.reject(new Error('offline')))
        },
        Lang: { content: p => 'content/hu/' + p },
        Lexicon: {
            load: opts.lexiconLoad || (() => Promise.resolve()),
            frequencyRank: opts.frequencyRank || (() => 10),
            define: () => ({ en: 'house' }),
            shortGloss: s => String(s || '')
        },
        TaughtWords: {
            load: () => Promise.resolve(),
            isReached: () => true
        },
        HungarianMorphology: HM,
        DrillInfo: { buttonHtml: () => '', attach: () => {} },
        GrammarRunner: {
            render(root, { exercise, onResult, onNext }) {
                renderedExercises.push({ exercise, onResult, onNext });
            }
        },
        _renderedExercises: renderedExercises
    };
    vm.createContext(ctx);
    return ctx;
}

async function runAsyncTests() {
    // 2a. Offline failure -> Retry UI -> reconnect succeeds (HuVerbDriller)
    let online = false;
    const sampleDict = {
        olvas: [{ type: 'verb', en: 'to read' }],
        beszél: [{ type: 'verb', en: 'to speak' }],
        elolvas: [{ type: 'verb', en: 'to read through' }],
        kinyit: [{ type: 'verb', en: 'to open' }],
        nyit: [{ type: 'verb', en: 'to open' }],
        bemegy: [{ type: 'verb', en: 'to go in' }],
        megy: [{ type: 'verb', en: 'to go' }],
        felkel: [{ type: 'verb', en: 'to get up' }],
        kel: [{ type: 'verb', en: 'to rise' }]
    };
    const vCtx = makeEnv({
        onLine: false,
        fetch: () => online ? Promise.resolve({ ok: true, json: () => Promise.resolve(sampleDict) }) : Promise.reject(new Error('offline'))
    });
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine/drills/hu-verb.js'), 'utf8') + '\nthis.HuVerbDriller = HuVerbDriller;', vCtx);
    const vRoot = makeFakeContainer();
    await vCtx.HuVerbDriller.render(vRoot, {});
    check('HuVerbDriller offline shows retry button', vRoot.innerHTML.includes('data-action="retry-load"'));
    check('HuVerbDriller offline mentions offline', vRoot.innerHTML.toLowerCase().includes('offline'));

    online = true;
    vCtx.navigator.onLine = true;
    await vCtx.HuVerbDriller.render(vRoot, {});
    check('HuVerbDriller recovers on retry after offline failure', vRoot.innerHTML.includes('Verb Practice'));

    // 2b. _renderGen cancellation: calling stop() mid-load prevents stale render
    let resolveDelayed;
    const raceCtx = makeEnv({
        fetch: () => new Promise(r => { resolveDelayed = () => r({ ok: true, json: () => Promise.resolve(sampleDict) }); })
    });
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine/drills/hu-verb.js'), 'utf8') + '\nthis.HuVerbDriller = HuVerbDriller;', raceCtx);
    const raceRoot = makeFakeContainer();
    const p = raceCtx.HuVerbDriller.render(raceRoot, {});
    raceCtx.HuVerbDriller.stop();
    raceRoot.innerHTML = 'OTHER_TAB';
    resolveDelayed();
    await p;
    check('HuVerbDriller stop() cancels stale in-flight render', raceRoot.innerHTML === 'OTHER_TAB');

    // 2c. HuPrefixDriller: options.type does not throw ReferenceError + Timed visibilitychange pause
    const pCtx = makeEnv({
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(sampleDict) }),
        contentJson: () => Promise.resolve(prefRef)
    });
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine/drills/hu-prefix.js'), 'utf8') + '\nthis.HuPrefixDriller = HuPrefixDriller;', pCtx);
    const pRoot = makeFakeContainer();
    await pCtx.HuPrefixDriller.render(pRoot, { autoStart: true, count: 5, type: 'ignored' });
    check('HuPrefixDriller render with options.type does not throw and starts session', pCtx._renderedExercises.length === 1);

    // 2d. Real-data pool size checks: HuPrefixDriller (> 500 pairs) & HuMorphologyDriller (>= 50 lemmas)
    const realDict = JSON.parse(fs.readFileSync(path.join(ROOT, 'imports/dictionary/hungarian-en.json'), 'utf8'));
    const realFreq = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/hu/indexes/frequency.json'), 'utf8'));
    const freqMap = new Map(realFreq.map((w, i) => [w, i]));

    const realPCtx = makeEnv({
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(realDict) }),
        contentJson: () => Promise.resolve(prefRef),
        frequencyRank: w => freqMap.has(w) ? freqMap.get(w) : null
    });
    vm.runInContext(
        fs.readFileSync(path.join(ROOT, 'engine/drills/hu-prefix.js'), 'utf8')
            .replace('return { render, stop };', 'return { render, stop, _pairCount: () => (_pairs ? _pairs.length : 0) };')
            + '\nthis.HuPrefixDriller = HuPrefixDriller;',
        realPCtx
    );
    await realPCtx.HuPrefixDriller.render(makeFakeContainer(), {});
    const pairCount = realPCtx.HuPrefixDriller._pairCount();
    check(`HuPrefixDriller loads > 500 attested pairs (got ${pairCount})`, pairCount > 500);

    const realWi = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/hu/indexes/word-index.json'), 'utf8'));
    const realMCtx = makeEnv({
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(realDict) }),
        contentJson: url => Promise.resolve(url.includes('word-index') ? realWi : casesRef),
        frequencyRank: w => freqMap.has(w) ? freqMap.get(w) : null
    });
    vm.runInContext(
        fs.readFileSync(path.join(ROOT, 'engine/drills/hu-morphology.js'), 'utf8')
            .replace('return { render, stop };', 'return { render, stop, _distinctLemmas: () => new Set((_stacked || []).concat(_single || []).map(e => e.lemma)).size };')
            + '\nthis.HuMorphologyDriller = HuMorphologyDriller;',
        realMCtx
    );
    await realMCtx.HuMorphologyDriller.render(makeFakeContainer(), {});
    const lemmaCount = realMCtx.HuMorphologyDriller._distinctLemmas();
    check(`HuMorphologyDriller spans >= 50 distinct lemmas (got ${lemmaCount})`, lemmaCount >= 50);

    // 2e. Visibilitychange pauses Timed timer and stop() detaches listener
    const tCtx = makeEnv({
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(sampleDict) }),
        contentJson: () => Promise.resolve(prefRef)
    });
    vm.runInContext(
        fs.readFileSync(path.join(ROOT, 'engine/drills/hu-verb.js'), 'utf8')
            .replace('return { render, stop };', 'return { render, stop, _startTimed: () => { _mode = MODE.TIMED; _startSession(); } };')
            + '\nthis.HuVerbDriller = HuVerbDriller;',
        tCtx
    );
    const tRoot = makeFakeContainer();
    await tCtx.HuVerbDriller.render(tRoot, {});
    tCtx.HuVerbDriller._startTimed();
    check('Timed session starts timer interval', tCtx._timers.size === 1);
    tCtx.document.hidden = true;
    tCtx.document._emit('visibilitychange');
    check('Timed session pauses interval when document.hidden=true', tCtx._timers.size === 0);
    tCtx.document.hidden = false;
    tCtx.document._emit('visibilitychange');
    check('Timed session resumes interval when document.hidden=false', tCtx._timers.size === 1);
    tCtx.HuVerbDriller.stop();
    check('stop() clears interval and detaches visibilitychange listener',
        tCtx._timers.size === 0 && (tCtx.document._listeners.visibilitychange || []).length === 0);

    console.log(`[PASS] F12 Hungarian Verb Studio & Morphology Drills (${passed} checks).`);
}

runAsyncTests().catch(err => {
    console.error(err);
    process.exit(1);
});
