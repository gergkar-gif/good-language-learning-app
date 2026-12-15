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

    // Render My Decks with >= 2 custom decks (regression: decks.map(deckCard) passed array index 1 into highlightMatch)
    ctx.localStorage.setItem('hu:myDecks', JSON.stringify([
        { id: 'c1', kind: 'custom', name: 'First deck', words: [{ lemma: 'szia', translation: 'hi' }] },
        { id: 'c2', kind: 'custom', name: 'Second deck', words: [{ lemma: 'köszönöm', translation: 'thanks' }] }
    ]));
    const fakeHost = {
        innerHTML: '',
        querySelector: () => null,
        querySelectorAll: () => []
    };
    ctx.document.getElementById = (id) => (id === 'decks-root' ? fakeHost : null);
    await ctx.Decks.render();
    assert(fakeHost.innerHTML.includes('First deck') && fakeHost.innerHTML.includes('Second deck'), 'Rendering 2+ custom decks must succeed without TypeError');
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

    // Step 1 hardening contracts (2026-12-15)
    assert(!indexHtml.includes('class="review-clear-btn"'), 'active #review-session must not contain course-wiping Reset button');
    assert(indexHtml.includes('id="dk-direction-toggle"') && indexHtml.includes('<button type="button" id="dk-direction-es"') && indexHtml.includes('<button type="button" id="dk-direction-en"'), '#review-session must restore clickable 2-way Target <-> English direction toggle');
    assert(!css.includes('#review-type-continue-btn {\n    display: none !important;'), 'mobile Type mode must not hide #review-type-continue-btn');
    assert(!css.includes('.review-type-input .review-type-check-btn {\n    display: none !important;'), 'mobile Type mode must not hide #review-check-btn');
    assert(!learnSrc.includes("querySelector('[data-learn-exit]')"), 'DeckLearn must bind all [data-learn-exit] buttons via querySelectorAll');
    assert(!learnSrc.includes('if (!ok) input.value = correctAnswerText;'), 'DeckLearn must preserve wrong typed input so learners see their typo');
    assert(matchSrc.includes('_selected = _selected.filter(id => id !== tileId)'), 'DeckMatch must allow deselecting an already-selected tile');
    assert(!decksSrc.includes("importDraft.flipped ? 'Translation'"), 'Import preview <thead> must not invert when Swap Columns is toggled');
    assert(decksSrc.includes('id="dk-dropzone" role="button" tabindex="0"'), 'Import file dropzone must be keyboard-accessible');
    assert(srsSrc.includes("cardEl.dataset.swipe = isAnswerShown()"), 'Pre-flip swipe drag must not flash Again/Good rating cues');

    // Step 3 layout & focus-mode contracts (2026-12-15)
    const workshopCss = fs.readFileSync(path.join(ROOT, 'styles/workshop.css'), 'utf8');
    assert(decksSrc.includes('id="dk-search-results"'), 'Universal search must render cross-tab #dk-search-results');
    assert(decksSrc.includes('dk-study-primary') && decksSrc.includes('dk-study-secondary'), 'Deck detail must weight Review primary CTA above secondary modes');
    assert(workshopCss.includes('body:has(.dkl) .nav') && workshopCss.includes('body:has(.dkm) .nav'), 'Learn and Match must hide nav/header in focus mode');

    // Step 4 Composed Room polish contracts (2026-12-15)
    const artSrc = fs.readFileSync(path.join(ROOT, 'engine/art.js'), 'utf8');
    assert(artSrc.includes("cards: `<rect class=\"mk-line\"") && artSrc.includes('mk-accline'), 'THUMBS.cards must carry .mk-accline for ochre due cues');
    assert(decksSrc.includes('class="dk-state-sq"'), 'Deck detail word rows must render DESIGN.md word status squares');
    assert(decksSrc.includes('role="tablist"'), '#dk-subnav must declare tablist/tab ARIA semantics');
    assert(!decksSrc.includes('prompt(') && !decksSrc.includes('confirm('), 'engine/decks.js must use .wp-sheet dialogs instead of native confirm()/prompt()');
    assert(!css.includes('#d97706'), 'Hard assessment badge must use --ochre-text instead of low-contrast #d97706');
    assert(!css.includes('.dk-import-word, .dk-import-trans'), 'Import preview table cells must not inherit text-input inset borders');
    assert(srsSrc.includes("Art.heroSvg('complete')"), 'Review session summary must include pine completion art');

    // Step 5 polish contracts (2026-12-15, snapshot 2026-12-15T04-04-43Z__engine-decks-js)
    const baseCss = fs.readFileSync(path.join(ROOT, 'styles/base.css'), 'utf8');
    assert(matchSrc.includes('_captureFocusAnchor') && matchSrc.includes('_restoreFocus'), 'DeckMatch must preserve keyboard focus across re-renders');
    assert(matchSrc.includes('const elapsed = _elapsedMs()'), 'DeckMatch._render must compute timer from _elapsedMs()');
    assert(learnSrc.includes('_diagnoseTypedMiss') && learnSrc.includes('function stop()'), 'DeckLearn must diagnose typed misses and clean up keyboard shortcuts');
    assert(blastSrc.includes('if (!reduced) t.rotation += t.vRot * timeScale;') && !blastSrc.includes('if (reduced) continue;'), 'DeckBlast must suppress decorative rotation/shake/shatter under prefers-reduced-motion without freezing target movement');
    assert(decksSrc.includes('function _attachSheetKeys('), 'openConfirmSheet/openPromptSheet/openPicker must share Tab trap and Escape handling');
    assert(decksSrc.includes('Discard unsaved changes?') && decksSrc.includes('Discard this import?'), 'Editor and Importer must guard dirty drafts on close');
    assert(decksSrc.includes('data-retry-decks="1"'), 'Parlour Decks must render an offline/load-failure retry state');
    assert(decksSrc.includes("Art.icon('search')"), 'Decks search bar must use search lens icon');
    assert(indexHtml.includes('<button type="button" id="dk-mode-flip"') && indexHtml.includes('<button type="button" id="dk-mode-type"'), 'Flip/Type labels must be clickable buttons');
    assert(indexHtml.includes('id="review-type-reveal-btn"') && indexHtml.includes('id="review-type-override"'), 'Review Type mode must provide Show answer and one-tap grade override');
    assert(srsSrc.includes('getTypedCardElapsedMs') && srsSrc.includes("addEventListener('visibilitychange'"), 'Review Type mode timer must pause on visibilitychange');
    assert(!baseCss.includes('[data-theme="dark"] .dk-level-badge'), 'Dark-mode .dk-level-badge must stay hollow outlined');
    assert(css.includes('[data-theme="dark"] .dk-confirm-danger'), 'Dark-mode .dk-confirm-danger must use var(--bg) for WCAG AA contrast');
    assert(workshopCss.includes('body:has(#review:not(.hidden) .dk-detail-head) .page-header'), 'Deck Detail/Editor/Importer must hide .page-header only while Decks tab is visible');
    assert(workshopCss.includes('body:has(.dkb-lobby) .br-flag-btn') && workshopCss.includes('body:has(.dkb-game) .br-flag-btn'), 'Mobile Blast must hide .br-flag-btn');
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
