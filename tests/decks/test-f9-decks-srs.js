const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');

function makeStorage() {
    const map = new Map();
    return {
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(String(k), String(v)); },
        removeItem(k) { map.delete(k); }
    };
}

async function testDecksOfflineRecoveryAndSync() {
    console.log('1. Decks.load() offline recovery (no cache poisoning) & setStoredSessionLimit sync');
    let online = false;
    let fetchCalls = 0;
    let autoSaves = 0;
    let blastStopped = 0;
    let matchStopped = 0;
    const docListeners = {};

    const ctx = {
        console,
        localStorage: makeStorage(),
        Lang: {
            code: () => 'hu',
            baseCode: () => 'hu',
            name: () => 'Hungarian',
            key: (k) => 'hu:' + k,
            content: (p) => 'content/hu/' + p,
            targetLemma: (c) => c.target || c.spanish
        },
        Lexicon: {
            load: async () => { if (!online) throw new Error('offline'); },
            shortGloss: (s) => s,
            withArticle: (w) => w
        },
        Sync: { scheduleAutoSave: () => { autoSaves++; } },
        DeckBlast: { stop: () => { blastStopped++; } },
        DeckMatch: { stop: () => { matchStopped++; } },
        srsDeck: [],
        knownWords: [],
        fetch: async () => {
            fetchCalls++;
            if (!online) throw new Error('network down');
            return { ok: true, json: async () => ({ decks: [{ id: 'hu-a1-01', name: 'Unit 1', lemmas: ['szia'] }] }) };
        },
        document: {
            addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
            getElementById() { return null; }
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine/decks.js'), 'utf8'), ctx, { filename: 'engine/decks.js' });

    // Offline load must not throw and must not poison catalogue
    const offlineCat = await ctx.Decks.load();
    assert.strictEqual(offlineCat.decks.length, 0);
    assert.strictEqual(fetchCalls, 1);

    // Coming back online must retry and load real decks
    online = true;
    const onlineCat = await ctx.Decks.load();
    assert.strictEqual(onlineCat.decks.length, 1);
    assert.strictEqual(fetchCalls, 2);

    // Subsequent call uses cached catalogue
    await ctx.Decks.load();
    assert.strictEqual(fetchCalls, 2);

    // setStoredSessionLimit triggers Sync.scheduleAutoSave
    ctx.Decks.setStoredSessionLimit(15, 'hu-a1-01');
    assert.strictEqual(autoSaves, 1);

    // language-changed stops study modes
    (docListeners['language-changed'] || []).forEach(fn => fn());
    assert.strictEqual(blastStopped, 1);
    assert.strictEqual(matchStopped, 1);
    console.log('   PASS');
}

function testSourceAndMarkupContracts() {
    console.log('2. Source, lifecycle, a11y, HU parity & DESIGN.md contracts');
    const decksSrc = fs.readFileSync(path.join(ROOT, 'engine/decks.js'), 'utf8');
    const srsSrc = fs.readFileSync(path.join(ROOT, 'engine/srs.js'), 'utf8');
    const blastSrc = fs.readFileSync(path.join(ROOT, 'engine/decks/blast.js'), 'utf8');
    const matchSrc = fs.readFileSync(path.join(ROOT, 'engine/decks/match.js'), 'utf8');
    const learnSrc = fs.readFileSync(path.join(ROOT, 'engine/decks/learn.js'), 'utf8');
    const initSrc = fs.readFileSync(path.join(ROOT, 'engine/init.js'), 'utf8');
    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'styles/components.css'), 'utf8');

    // Tab leave stops DeckBlast/DeckMatch
    assert(initSrc.includes('Decks.stopStudyModes()'), 'init.js showTab must stop Decks study modes on tab leave');

    // srs.js language-changed cleans relearning queue & closes open session
    assert(srsSrc.includes('sessionRelearningQueue = [];') && srsSrc.includes('endReviewSession();'), 'srs.js language-changed must reset relearning queue and end open review session');

    // Blast & Match pause on visibilitychange; Match guards setTimeout with _sessionGen
    assert(blastSrc.includes("addEventListener('visibilitychange', _onVisibility)"), 'DeckBlast must pause on visibilitychange');
    assert(blastSrc.includes("removeEventListener('visibilitychange', _onVisibility)"), 'DeckBlast.stop must detach visibilitychange');
    assert(matchSrc.includes("addEventListener('visibilitychange', _onVisibility)"), 'DeckMatch must pause timer on visibilitychange');
    assert(matchSrc.includes('if (gen !== _sessionGen) return;'), 'DeckMatch must guard setTimeout callbacks with _sessionGen');

    // Deck picker dialog ARIA + Escape cleanup + Enter submit
    assert(decksSrc.includes('role="dialog" aria-modal="true" aria-labelledby="deck-picker-title"'), 'deck picker must have dialog ARIA');
    assert(decksSrc.includes('_pickerEscHandler'), 'deck picker must bind and clean up Escape handler');
    assert(decksSrc.includes("kutya&#9;dog"), 'import placeholder must be localized for Hungarian');

    // Target lang attributes in Learn & Match
    assert(learnSrc.includes('function _targetLangAttr()'), 'DeckLearn must tag target-language prompts/options');
    assert(matchSrc.includes('lang="${_escapeHtml(baseLang)}"'), 'DeckMatch must tag target-language tiles');

    // #review-session buttons have type="button"
    assert(indexHtml.includes('<button type="button" id="show-answer-btn"'), '#show-answer-btn must have type="button"');
    assert(indexHtml.includes('<button type="button" class="review-rate review-rate-again"'), 'rating buttons must have type="button"');

    // DESIGN.md: no drop shadow on .review-type-hint kbd
    assert(!css.includes('box-shadow: 0 1px 0 rgba(0, 0, 0, 0.1)'), '.review-type-hint kbd must not use drop shadow');
    console.log('   PASS');
}

(async () => {
    await testDecksOfflineRecoveryAndSync();
    testSourceAndMarkupContracts();
    console.log('\nALL F9 DECKS & SRS REGRESSION TESTS PASSED');
})().catch(err => {
    console.error('FAILED:', err);
    process.exit(1);
});
