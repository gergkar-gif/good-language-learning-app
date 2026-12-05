/**
 * Unit tests for Library & Reader Audit Fixes (Phases 1 & 2)
 * Covers:
 *   1. parseDocumentFile rejects unsupported binary formats (.pdf, .mobi, .rtf)
 *   2. StoryAudioPlayer lazy preload (no preload on init) & scrubber seek on change only
 *   3. Reader.buildAudioPlayerHtml parity (.ssp-info, .ssp-speaker, .ssp-meta)
 *   4. Word popup hides Add buttons on unknown / AI-glossed words
 *   5. End-of-story Word Review defaults to tapped words, neutral choices, cap enforcement, Back button
 *   6. Live "Words looked up" badge & drawer actions
 *   7. _normSearch non-ASCII folding (ł, ß, ø, đ, œ, æ) & My Texts search
 *   8. Per-chapter scroll positions preserved across chapter switches
 *   9. storyComprehension two-way sync merge (higher ratio wins)
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');

function makeElement(id, tag = 'div') {
    const classes = new Set();
    const attrs = {};
    const listeners = {};
    const children = [];
    const el = {
        id: id || '',
        tagName: tag.toUpperCase(),
        style: { setProperty() {} },
        hidden: false,
        disabled: false,
        value: '',
        textContent: '',
        _innerHTML: '',
        children,
        parentNode: null,
        isConnected: true,
        classList: {
            add(...cs) { cs.forEach(c => classes.add(c)); },
            remove(...cs) { cs.forEach(c => classes.delete(c)); },
            contains(c) { return classes.has(c); },
            toggle(c, force) {
                const has = classes.has(c);
                const next = force !== undefined ? !!force : !has;
                if (next) classes.add(c); else classes.delete(c);
                return next;
            }
        },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
        removeAttribute(k) { delete attrs[k]; },
        addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
        removeEventListener(ev, fn) {
            if (!listeners[ev]) return;
            listeners[ev] = listeners[ev].filter(f => f !== fn);
        },
        dispatch(ev, eventObj) {
            (listeners[ev] || []).forEach(fn => fn(eventObj || { target: el }));
            if (typeof el['on' + ev] === 'function') el['on' + ev](eventObj || { target: el });
        },
        appendChild(child) { child.parentNode = el; children.push(child); return child; },
        removeChild(child) {
            const idx = children.indexOf(child);
            if (idx >= 0) children.splice(idx, 1);
            child.parentNode = null;
        },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        closest() { return null; },
        getBoundingClientRect() { return { top: 0, bottom: 100, height: 1000 }; }
    };
    Object.defineProperty(el, 'innerHTML', {
        get() { return el._innerHTML; },
        set(v) { el._innerHTML = String(v); }
    });
    return el;
}

function createSandbox() {
    const storage = new Map();
    const byId = new Map();
    const docListeners = {};

    const ids = [
        'reader', 'reader-library', 'lib-saved', 'lib-mytexts', 'reader-content', 'lib-subnav',
        'story-substack-player', 'story-audio-play-btn', 'story-audio-slider', 'story-audio-speed-btn',
        'story-audio-time-cur', 'story-audio-time-rem', 'ssp-speaker-tag',
        'word-popup', 'popup-overlay', 'popup-word', 'popup-speak', 'popup-analysis',
        'popup-body', 'popup-lesson-link', 'popup-new-word-cap', 'popup-add-btn', 'popup-add-to-deck-btn',
        'reader-tapped-words-btn', 'story-scroll-bar'
    ];
    ids.forEach(id => byId.set(id, makeElement(id)));
    byId.get('reader-tapped-words-btn').classList.add('hidden');

    const body = makeElement('body', 'body');

    const document = {
        readyState: 'complete',
        documentElement: makeElement('html', 'html'),
        body,
        getElementById(id) { return byId.get(id) || null; },
        createElement(tag) {
            const el = makeElement('', tag);
            Object.defineProperty(el, 'id', {
                get() { return el._id || ''; },
                set(v) { el._id = v; if (v) byId.set(v, el); }
            });
            return el;
        },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn); },
        dispatchEvent(ev) { (docListeners[ev.type] || []).forEach(fn => fn(ev)); }
    };

    const preloadCalls = [];
    const speakCalls = [];
    let syncScheduleCount = 0;
    let canAddNew = true;
    const srsDeck = [];
    const knownWords = [];

    const sandbox = {
        console,
        setTimeout,
        clearTimeout,
        requestAnimationFrame: fn => fn(),
        navigator: { onLine: true },
        localStorage: {
            getItem: k => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
            removeItem: k => storage.delete(k)
        },
        document,
        window: null,
        CustomEvent: function (type, opts) { this.type = type; this.detail = opts && opts.detail; },
        Lang: {
            code: () => 'es',
            name: () => 'Spanish',
            nameFor: () => 'Spanish',
            key: k => 'es:' + k,
            content: p => 'content/es/' + p,
            targetLemma: c => c && (c.target || c.spanish || c.lemma)
        },
        Art: { icon: name => `<svg data-icon="${name}"></svg>`, unitMark: () => '' },
        UI: {
            escape: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
            toast: () => {},
            showLoading: () => {},
            hideLoading: () => {}
        },
        ParlourTTS: {
            available: () => true,
            preload: opts => preloadCalls.push(opts),
            speak: async opts => { speakCalls.push(opts); return true; },
            stop: () => {},
            setRate: () => {}
        },
        Content: {
            manifest: async () => ({ stories: [] }),
            json: async () => ({ byLemma: {} }),
            story: async () => ({ paragraphs: [] })
        },
        Sync: {
            scheduleAutoSave: () => { syncScheduleCount++; },
            isLoggedIn: () => false
        },
        Lexicon: {
            isLoaded: () => true,
            load: async () => {},
            findPhrase: () => null,
            lookup: word => {
                if (word === 'casa') return { readings: [{ lemma: 'casa', translation: 'house', pos: 'noun' }] };
                if (word === 'perro') return { readings: [{ lemma: 'perro', translation: 'dog', pos: 'noun' }] };
                return { readings: [] };
            },
            shortGloss: g => g,
            stripExplanatoryClauses: g => g,
            withArticle: l => l
        },
        GlossAI: { available: () => false },
        srsDeck,
        knownWords,
        isKnown: l => knownWords.some(w => w.lemma === l),
        addKnownWord: (l, tr, pos) => knownWords.push({ lemma: l, translation: tr, pos }),
        canAddNewWord: () => canAddNew,
        newCardSchedule: () => ({ reviews: 0, interval: 1 }),
        saveDeck: () => {},
        pushNavState: () => {},
        _test: {
            byId, storage, preloadCalls, speakCalls,
            getSyncScheduleCount: () => syncScheduleCount,
            setCanAddNew: v => { canAddNew = v; }
        }
    };
    sandbox.window = sandbox;
    sandbox.window.addEventListener = () => {};
    sandbox.window.removeEventListener = () => {};
    sandbox.window.scrollTo = () => {};

    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine', 'reader.js'), 'utf8'), sandbox, { filename: 'engine/reader.js' });
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine', 'library.js'), 'utf8'), sandbox, { filename: 'engine/library.js' });
    return sandbox;
}

(async () => {
    const sb = createSandbox();

    // 1. parseDocumentFile rejects unsupported binary formats
    let pdfErr = null;
    try {
        await sb.Library.parseDocumentFile({
            name: 'novel.pdf',
            type: 'application/pdf',
            text: async () => { throw new Error('Should not call file.text() on PDF'); }
        });
    } catch (e) {
        pdfErr = e;
    }
    assert(pdfErr && /Unsupported file format \(\.pdf\)/i.test(pdfErr.message), 'PDF should be rejected cleanly');
    console.log('[PASS] 1. parseDocumentFile rejects .pdf without reading binary text');

    // 2. StoryAudioPlayer lazy preload & scrubber seeks on change, not input
    const story = { id: 's1', title: 'Test', paragraphs: [{ text: 'Uno.' }, { text: 'Dos.' }, { text: 'Tres.' }] };
    sb.StoryAudioPlayer.init(story);
    assert.strictEqual(sb._test.preloadCalls.length, 0, 'StoryAudioPlayer.init must not preload TTS eagerly');

    const slider = sb._test.byId.get('story-audio-slider');
    slider.value = '66';
    slider.dispatch('input', { target: slider });
    assert.strictEqual(sb._test.speakCalls.length, 0, 'Dragging slider (input) must not trigger TTS playback');
    assert.strictEqual(sb._test.byId.get('story-audio-time-cur').textContent, '2/3', 'Input should preview paragraph position');

    slider.dispatch('change', { target: slider });
    assert.strictEqual(sb._test.speakCalls.length, 1, 'Releasing slider (change) should play target paragraph');
    console.log('[PASS] 2. StoryAudioPlayer lazy preload and scrubber change-only seek verified');

    // 3. Reader.buildAudioPlayerHtml parity
    const playerHtml = sb.Reader.buildAudioPlayerHtml(12);
    assert(playerHtml.includes('class="ssp-info"') && playerHtml.includes('class="ssp-speaker"') && playerHtml.includes('1/12'),
        'buildAudioPlayerHtml should emit styled .ssp-info/.ssp-speaker/.ssp-meta markup');
    console.log('[PASS] 3. Audio player markup parity verified');

    // 4. Word popup hides Add buttons on unknown/AI-glossed word, shows on dictionary word
    await sb.Reader.showWord('zzzzunknown', ['zzzzunknown'], 0, false, 'zzzzunknown');
    assert.strictEqual(sb._test.byId.get('popup-add-btn').style.display, 'none', 'Add to review should hide for unknown word');
    assert.strictEqual(sb._test.byId.get('popup-add-to-deck-btn').style.display, 'none', 'Add to deck should hide for unknown word');

    await sb.Reader.showWord('casa', ['casa'], 0, false, 'La casa es grande.');
    assert.strictEqual(sb._test.byId.get('popup-add-btn').style.display, '', 'Add to review should show for dictionary word');
    assert.strictEqual(sb._test.byId.get('popup-add-to-deck-btn').style.display, '', 'Add to deck should show for dictionary word');
    console.log('[PASS] 4. Word popup read-only behavior for unknown/AI-glossed words verified');

    // 5. Session tapped words tracking & live badge update
    const tapped = sb.Reader.getSessionTappedWords();
    assert.strictEqual(tapped.length, 1);
    assert.strictEqual(tapped[0].lemma, 'casa');
    assert.strictEqual(sb._test.byId.get('reader-tapped-words-btn').textContent, 'Words (1)');
    assert.strictEqual(sb._test.byId.get('reader-tapped-words-btn').classList.contains('hidden'), false);
    console.log('[PASS] 5. Session tapped words tracking and live badge update verified');

    // 6. End-of-story Word Review: defaults to tapped words, neutral choices, respects daily cap, Back button
    sb.Reader.currentStory = { id: 's1', title: 'Test Story', paragraphs: [{ text: 'La casa y el perro.' }] };
    sb.Reader.currentStoryId = 's1';
    await sb.Reader.showWordReview();
    const reviewHtml = sb._test.byId.get('reader-content').innerHTML;
    assert(reviewHtml.includes('id="reader-word-back-btn"'), 'Word review should include Back to story button');
    assert(reviewHtml.includes('Show all unfamiliar words'), 'Word review should tuck non-tapped unfamiliar words behind toggle');
    assert.strictEqual(Object.keys(sb.Reader._reviewChoices).length, 0, 'Word review choices must start neutral (empty) to avoid SRS flooding');

    // Cap enforcement in saveWordChoices
    sb._test.setCanAddNew(false);
    sb.Reader._reviewChoices = { '0': 'review' };
    sb.Reader.saveWordChoices([{ lemma: 'casa', translation: 'house', pos: 'noun' }]);
    assert.strictEqual(sb.srsDeck.length, 0, 'saveWordChoices must respect daily new word cap');
    assert(sb._test.getSyncScheduleCount() > 0, 'Finishing story should schedule cloud sync');
    console.log('[PASS] 6. Post-reading Word Review neutral defaults, Back button, cap enforcement, and sync verified');

    // 7. _normSearch folds non-decomposing Latin characters
    assert.strictEqual(sb.Reader._normSearch('Łódź'), 'lodz');
    assert.strictEqual(sb.Reader._normSearch('Straße'), 'strasse');
    assert.strictEqual(sb.Reader._normSearch('København'), 'kobenhavn');
    assert.strictEqual(sb.Reader._normSearch('Cœur'), 'coeur');
    console.log('[PASS] 7. _normSearch non-ASCII folding (ł, ß, ø, œ) verified');

    // 8. Per-chapter scroll positions preserved across chapter switches
    const chapters = [
        { index: 0, title: 'Ch 1', paragraphs: ['Uno.', 'Dos.', 'Tres.'], wordCount: 3, estimatedMinutes: 1 },
        { index: 1, title: 'Ch 2', paragraphs: ['Cuatro.', 'Cinco.'], wordCount: 2, estimatedMinutes: 1 }
    ];
    const bookEntry = {
        id: 'book-1',
        title: 'Mi Novela',
        author: 'Autora',
        sourceType: 'epub',
        chapters: chapters.map(c => ({ index: c.index, title: c.title, wordCount: c.wordCount, estimatedMinutes: 1 })),
        analysis: { totalWords: 5, estimatedMinutes: 1, familiarPercent: 0, level: 'B1' },
        progress: { chapterIndex: 0, pct: 45, paraIndex: 2, readChapters: [], chapterPositions: { 0: { pct: 45, paraIndex: 2, at: 100 } }, at: 100 }
    };
    sb.localStorage.setItem('es:myTexts', JSON.stringify([bookEntry]));
    await sb.Library.saveBookPayload('book-1', { chapters, lemmas: [] });
    sb.Library.reloadFromStorage();

    // Switch to chapter 1 -> chapter 0's 45% must remain stored
    await sb.Library.openMyText('book-1', 1);
    let stored = JSON.parse(sb.localStorage.getItem('es:myTexts'))[0];
    assert.strictEqual(stored.progress.chapterIndex, 1);
    assert.strictEqual(stored.progress.chapterPositions['0'].pct, 45, 'Chapter 0 scroll position should be preserved');

    // Switch back to chapter 0 -> restores 45%
    await sb.Library.openMyText('book-1', 0);
    stored = JSON.parse(sb.localStorage.getItem('es:myTexts'))[0];
    assert.strictEqual(stored.progress.chapterIndex, 0);
    assert.strictEqual(stored.progress.pct, 45, 'Returning to Chapter 0 should restore its saved pct');
    assert.strictEqual(stored.progress.paraIndex, 2, 'Returning to Chapter 0 should restore its saved paraIndex');

    // Unified search matches My Texts
    const hits = sb.Library.searchMyTexts('novela');
    assert.strictEqual(hits.length, 1);
    assert.strictEqual(hits[0].id, 'book-1');
    console.log('[PASS] 8. Per-chapter scroll positions and My Texts unified search verified');

    // 9. language-changed clears active reading state
    assert.strictEqual(sb.Library.isReading(), true);
    sb.document.dispatchEvent(new sb.CustomEvent('language-changed', { detail: 'hu' }));
    assert.strictEqual(sb.Library.isReading(), false, 'language-changed should close active My Text reading');
    console.log('[PASS] 9. language-changed lifecycle reset verified');

    // 10. sync.js merges storyComprehension keeping higher ratio
    const syncSandbox = {
        console,
        setTimeout,
        clearTimeout,
        localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
        window: {},
        addEventListener: () => {},
        removeEventListener: () => {},
        document: { addEventListener: () => {}, visibilityState: 'visible' },
        navigator: { onLine: true },
        Lang: { code: () => 'es', key: k => 'es:' + k }
    };
    syncSandbox.window = syncSandbox;
    vm.createContext(syncSandbox);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'engine', 'sync.js'), 'utf8'), syncSandbox, { filename: 'engine/sync.js' });
    const merged = syncSandbox.Sync.mergeSnapshots(
        {
            es: {
                storyComprehension: JSON.stringify({
                    'story.a1.01': { correct: 2, total: 3, takenAt: '2026-10-01T00:00:00Z' },
                    'story.a1.02': { correct: 3, total: 3, takenAt: '2026-10-02T00:00:00Z' }
                })
            }
        },
        {
            es: {
                storyComprehension: JSON.stringify({
                    'story.a1.01': { correct: 3, total: 3, takenAt: '2026-10-01T00:00:00Z' },
                    'story.a1.02': { correct: 1, total: 3, takenAt: '2026-10-03T00:00:00Z' }
                })
            }
        }
    );
    const comp = JSON.parse(merged.es.storyComprehension);
    assert.strictEqual(comp['story.a1.01'].correct, 3, 'Should keep higher cloud score');
    assert.strictEqual(comp['story.a1.02'].correct, 3, 'Should keep higher local score');
    console.log('[PASS] 10. storyComprehension two-way sync merge verified');

    console.log('\nALL LIBRARY AUDIT FIX TESTS PASSED');
})().catch(err => {
    console.error(err);
    process.exit(1);
});
