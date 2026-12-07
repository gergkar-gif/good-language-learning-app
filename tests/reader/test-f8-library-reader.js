const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');

function makeStorage() {
    const map = new Map();
    return {
        get length() { return map.size; },
        key(i) { return Array.from(map.keys())[i] || null; },
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(String(k), String(v)); },
        removeItem(k) { map.delete(k); },
        clear() { map.clear(); },
        _map: map
    };
}

function runGlossAiTests() {
    console.log('1. GlossAI offline fast-fail, cache hit, and 300-entry eviction cap');
    const storage = makeStorage();
    let fetchCalls = 0;
    const ctx = {
        console,
        localStorage: storage,
        navigator: { onLine: true },
        Lang: { code: () => 'hu' },
        AbortController: global.AbortController,
        setTimeout,
        clearTimeout,
        fetch: async () => {
            fetchCalls++;
            return {
                ok: true,
                json: async () => ({ found: true, lemma: 'szó', pos: 'noun', gloss: 'word' })
            };
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine/gloss-ai.js'), 'utf8'), ctx, { filename: 'engine/gloss-ai.js' });

    return (async () => {
        // Offline cache miss must not call fetch
        ctx.navigator.onLine = false;
        const offlineMiss = await ctx.GlossAI.lookup('ismeretlen', 'Egy ismeretlen szó.', 'hu');
        assert.strictEqual(offlineMiss, null);
        assert.strictEqual(fetchCalls, 0, 'offline cache miss must not hit network');

        // Online fetch populates cache
        ctx.navigator.onLine = true;
        const hit = await ctx.GlossAI.lookup('szavak', 'Sok szavak.', 'hu');
        assert.strictEqual(hit.found, true);
        assert.strictEqual(fetchCalls, 1);

        // Offline cache hit still works from localStorage
        ctx.navigator.onLine = false;
        const offlineHit = await ctx.GlossAI.lookup('szavak', 'Sok szavak.', 'hu');
        assert.strictEqual(offlineHit.found, true);
        assert.strictEqual(fetchCalls, 1);

        // Pre-seed 305 glossAi entries; writing one more prunes to <= 300 oldest-first
        for (let i = 0; i < 305; i++) {
            storage.setItem('glossAi:hu:old' + i, JSON.stringify({ found: true, lemma: 'old' + i, pos: 'noun', gloss: 'g', at: 1000 + i }));
        }
        ctx.navigator.onLine = true;
        await ctx.GlossAI.lookup('friss', 'Friss szó.', 'hu');
        const glossKeys = Array.from(storage._map.keys()).filter(k => k.startsWith('glossAi:'));
        assert(glossKeys.length <= 300, 'glossAi localStorage cache must stay capped at 300, got ' + glossKeys.length);
        assert.strictEqual(storage.getItem('glossAi:hu:old0'), null, 'oldest entry should be evicted');
        assert(storage.getItem('glossAi:hu:friss'), 'newest entry should be retained');
        console.log('   PASS');
    })();
}

function runSourceContractTests() {
    console.log('2. Source & markup contracts (deduped listeners, popup ARIA/tapId, visibility pause, HU parity, a11y)');
    const readerSrc = fs.readFileSync(path.join(ROOT, 'engine/reader.js'), 'utf8');
    const librarySrc = fs.readFileSync(path.join(ROOT, 'engine/library.js'), 'utf8');
    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

    // Reader single-delegation guard
    assert(readerSrc.includes('if (!libraryEl._readerDelegated)'), 'renderLibrary must guard delegated listeners');
    assert(!readerSrc.includes('Run build-manifest.py'), 'dev-only manifest error must not be shown to users');

    // loadStory ensures stories & clears .is-loading
    assert(readerSrc.includes('if (!this.stories || !this.stories.length)'), 'loadStory must ensureStories before lookup');
    assert(readerSrc.includes("querySelectorAll('.is-loading')"), 'loadStory must clear .is-loading states');

    // closePopup invalidates _wordPopupTapId; closeStory & language-changed clean overlays
    assert(/function closePopup\(\)\s*\{\s*_wordPopupTapId\+\+;/.test(readerSrc), 'closePopup must increment _wordPopupTapId');
    assert(readerSrc.includes('this.closeTappedWordsDrawer()'), 'closeStory must close tapped words drawer');
    assert(librarySrc.includes('Reader.closeTappedWordsDrawer()'), 'closeMyText must close tapped words drawer');

    // StoryAudioPlayer pauses on visibilitychange
    assert(readerSrc.includes("addEventListener('visibilitychange', this._onVisibility)"), 'StoryAudioPlayer must pause on visibilitychange');
    assert(readerSrc.includes("removeEventListener('visibilitychange', this._onVisibility)"), 'StoryAudioPlayer teardown must remove visibilitychange');

    // Word popup dialog ARIA & target lang
    assert(readerSrc.includes('role="dialog" aria-modal="true" aria-labelledby="popup-word"'), 'word popup sheet needs dialog ARIA');
    assert(readerSrc.includes("wordHeading.setAttribute('lang', targetLang)"), 'popup-word needs target lang attribute');

    // Search expands collapsed shelves
    assert(readerSrc.includes("shelf.querySelector('[data-shelf-toggle]')"), '_filterUniversalSearch must expand collapsed shelves on match');

    // Offline Lexicon.load() resilience in showWordReview, runAnalysis, saveText
    assert(readerSrc.includes("try { await Lexicon.load(); } catch (e) { console.warn('Reader: lexicon unavailable for word review'"), 'showWordReview must catch offline Lexicon failure');
    assert(librarySrc.includes("btn.textContent = 'Analyse text';"), 'runAnalysis must restore button on offline Lexicon failure');
    assert(librarySrc.includes('/* allow saving offline without dictionary */'), 'saveText must allow saving offline without dictionary');

    // Hungarian parity in Library
    assert(librarySrc.includes("e.g. Az arany ember"), 'Library editor title placeholder must be localized for Hungarian');
    assert(/uninstalledFeatured\.length\s*\?\s*'No texts yet\. Import an EPUB\/DOCX, select a starter classic above/.test(librarySrc), 'My Texts empty state must only mention starter classic when available');

    // index.html #lib-subnav ARIA & type="button"
    assert(indexHtml.includes('id="lib-subnav" role="tablist"'), '#lib-subnav should have role="tablist"');
    assert(indexHtml.includes('<button type="button" class="lt-subnav-btn active" role="tab" aria-selected="true" data-lib-tab="parlour">'), '#lib-subnav buttons need type="button" and tab ARIA');

    // Zero inline margin-top styles left in reader.js
    assert(!readerSrc.includes('style="margin-top:16px"'), 'inline margin-top styles should be replaced with CSS classes');
    console.log('   PASS');
}

function runVisibilityPauseBehavioralTest() {
    console.log('3. StoryAudioPlayer visibilitychange pauses playback cleanly');
    const docListeners = {};
    const winListeners = {};
    let stopCalls = 0;
    const ctx = {
        console,
        navigator: { onLine: true },
        localStorage: makeStorage(),
        ParlourTTS: {
            stop() { stopCalls++; },
            speak: async () => true,
            preload() {},
            setRate() {}
        },
        Art: { icon: (n) => '[' + n + ']' },
        Lang: { code: () => 'hu', baseCode: () => 'hu', name: () => 'Hungarian', key: (k) => 'hu:' + k, content: (p) => p },
        window: null,
        document: {
            hidden: false,
            readyState: 'complete',
            documentElement: { classList: { toggle() {} } },
            getElementById(id) {
                if (id === 'story-substack-player') return { classList: { toggle() {} }, removeAttribute() {} };
                return null;
            },
            querySelectorAll() { return []; },
            addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
            removeEventListener(ev, fn) {
                if (!docListeners[ev]) return;
                docListeners[ev] = docListeners[ev].filter(f => f !== fn);
            }
        }
    };
    ctx.window = ctx;
    ctx.addEventListener = (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); };
    ctx.removeEventListener = (ev, fn) => {
        if (!winListeners[ev]) return;
        winListeners[ev] = winListeners[ev].filter(f => f !== fn);
    };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine/reader.js'), 'utf8'), ctx, { filename: 'engine/reader.js' });

    ctx.StoryAudioPlayer.init({ id: 's1', paragraphs: [{ text: 'Szia!' }] });
    ctx.StoryAudioPlayer.isPlaying = true;
    ctx.document.hidden = true;
    (docListeners.visibilitychange || []).forEach(fn => fn());
    assert.strictEqual(ctx.StoryAudioPlayer.isPlaying, false, 'visibilitychange hidden must pause StoryAudioPlayer');
    assert(stopCalls >= 1, 'ParlourTTS.stop must be called on pause');

    ctx.StoryAudioPlayer.teardown();
    assert.strictEqual((docListeners.visibilitychange || []).length, 0, 'teardown must detach visibilitychange');
    console.log('   PASS');
}

(async () => {
    await runGlossAiTests();
    runSourceContractTests();
    runVisibilityPauseBehavioralTest();
    console.log('\nALL F8 LIBRARY & READER REGRESSION TESTS PASSED');
})().catch(err => {
    console.error('FAILED:', err);
    process.exit(1);
});
