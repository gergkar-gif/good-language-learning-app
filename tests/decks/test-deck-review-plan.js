// ========================================
// DECKS REVIEW PLAN TEST SUITE (ROADMAP 162 phase 1, docs/srs-spec.md)
// ========================================
// Review on a deck serves due words only, practice never moves a schedule,
// known words stay out, new cards are limited when reviewed, the session
// limit is per deck, and the importer reads Quizlet/CSV lines correctly.
const assert = require('assert');

global.window = global;
global.document = {
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, appendChild: () => {} }),
    getElementById: () => ({
        style: {}, dataset: {}, innerHTML: '',
        classList: { add: () => {}, remove: () => {}, contains: () => false, toggle: () => {} },
        querySelectorAll: () => [], querySelector: () => null, appendChild: () => {},
        setAttribute: () => {}, getAttribute: () => null, addEventListener: () => {}
    })
};
global.localStorage = {
    _data: {},
    getItem(k) { return this._data[k] || null; },
    setItem(k, v) { this._data[k] = String(v); },
    removeItem(k) { delete this._data[k]; }
};
global.Lang = { code: () => 'es-es', name: () => 'Spanish', key: k => `parlour_es_${k}`, content: p => p };

const DICT = {
    perro: { en: 'dog', type: 'noun', gender: 'm' },
    mesa: { en: 'table', type: 'noun', gender: 'f' },
    casa: { en: 'house', type: 'noun', gender: 'f' },
    gato: { en: 'cat', type: 'noun', gender: 'm' },
    decir: { en: 'to say', type: 'verb' },
    comer: { en: 'to eat', type: 'verb' }
};
global.Lexicon = {
    isLoaded: () => true,
    load: async () => {},
    define: w => DICT[String(w).toLowerCase()] || null,
    shortGloss: en => en ? en.split(/[,;]/)[0].trim() : '',
    withArticle: w => DICT[w] && DICT[w].gender ? (DICT[w].gender === 'f' ? 'la ' : 'el ') + w : w,
    acceptedArticles: w => DICT[w] && DICT[w].gender ? (DICT[w].gender === 'f' ? ['la', 'una'] : ['el', 'un']) : null
};
global.UI = { escape: s => s || '', toast: () => {}, showLoading: () => {}, hideLoading: () => {} };
global.esc = s => s || '';
global.saveKnownWords = () => {};
global.updateReaderWordColors = () => {};
global.updateSRSCounter = () => {};
global.awardXP = () => {};

const SRS = require('../../engine/srs.js');
const Decks = require('../../engine/decks.js');

const DAY = 24 * 60 * 60 * 1000;
const iso = ms => new Date(ms).toISOString();

function setDeck(cards) {
    SRS.setDeck(cards);
    global.srsDeck = cards;   // engine/decks.js reads the global
}

(async function run() {
    const now = Date.now();
    const deck = {
        id: 'custom-test', kind: 'custom', name: 'Test deck',
        words: ['perro', 'mesa', 'casa', 'gato', 'comer'].map(l => ({ lemma: l, translation: DICT[l].en, pos: DICT[l].type }))
    };

    console.log('--- Test 1: reviewPlan serves due words, new words, and leaves the rest for practice ---');
    setDeck([
        { spanish: 'perro', english: 'dog', reviews: 3, ease: 2.5, interval: 10, lastReviewed: iso(now - 2 * DAY), nextReview: iso(now + 8 * DAY) },
        { spanish: 'mesa', english: 'table', reviews: 2, ease: 2.5, interval: 6, lastReviewed: iso(now - 7 * DAY), nextReview: iso(now - DAY) }
    ]);
    global.isKnown = l => l === 'gato';
    let plan = Decks.reviewPlan(deck);
    assert.deepStrictEqual(plan.due.map(w => w.lemma), ['mesa', 'casa', 'comer'], 'due card first, then never-rated words');
    assert.deepStrictEqual(plan.rest.map(w => w.lemma), ['perro'], 'the not-due card is for practice only');
    assert.ok(!plan.due.concat(plan.rest).some(w => w.lemma === 'gato'), 'known words are left out');
    console.log('[PASS] reviewPlan splits due / practice and drops known words.');

    console.log('\n--- Test 2: a session limit trims the due list, never moves due words into practice ---');
    plan = Decks.reviewPlan(deck, 1);
    assert.deepStrictEqual(plan.due.map(w => w.lemma), ['mesa']);
    assert.deepStrictEqual(plan.rest.map(w => w.lemma), ['perro']);
    console.log('[PASS] limit respected.');

    console.log('\n--- Test 3: a practice round never changes a schedule or creates a card ---');
    const perro = SRS.getDeck()[0];
    const before = JSON.stringify(perro);
    const practiceWords = [deck.words[0], deck.words[2]]; // perro (has a card), casa (none)
    SRS.startReviewSession(practiceWords.map(w => w.lemma), deck.name, { words: practiceWords, practice: true });
    assert.strictEqual(SRS.isPracticeSession(), true);
    let guard = 0;
    while (SRS.getCurrentReviewCard() && guard++ < 10) SRS.rateCard('good');
    assert.strictEqual(JSON.stringify(SRS.getDeck()[0]), before, 'perro untouched by three quick passes');
    assert.ok(!SRS.getDeck().some(c => c.spanish === 'casa'), 'practising a word does not take it on');
    SRS.endReviewSession();
    console.log('[PASS] practice is schedule-neutral.');

    console.log('\n--- Test 4: new cards are limited when reviewed, not when added ---');
    global.NEW_WORDS_DAILY_CAP = 2;
    let introduced = 0;
    global.getTodayString = () => '2026-12-05';
    global.getDailyNewWords = () => introduced;
    const fresh = ['a', 'b', 'c'].map((l, i) => ({ spanish: l, english: l, reviews: 0, ease: 2.5, interval: 0, lastReviewed: null, nextReview: iso(now - (3 - i) * 1000) }));
    const old = { spanish: 'z', english: 'z', reviews: 4, ease: 2.5, interval: 5, lastReviewed: iso(now - 6 * DAY), nextReview: iso(now - DAY) };
    setDeck(fresh.concat(old));
    assert.deepStrictEqual(SRS.dueQueue(SRS.getDeck()).map(i => i.card.spanish), ['z', 'a', 'b'], 'only two new cards today, oldest first');
    assert.strictEqual(SRS.countDueToday(), 3);
    introduced = 2;
    assert.deepStrictEqual(SRS.dueQueue(SRS.getDeck()).map(i => i.card.spanish), ['z'], 'none left once two were introduced');
    delete global.NEW_WORDS_DAILY_CAP;
    console.log('[PASS] new-card limit applies in the queue.');

    console.log('\n--- Test 5: "Words to review" is stored per deck ---');
    Decks.setStoredSessionLimit(5, 'deck-a');
    assert.strictEqual(Decks.getStoredSessionLimit('deck-a'), 5);
    assert.strictEqual(Decks.getStoredSessionLimit('deck-b'), null, 'another deck is not limited');
    Decks.setStoredSessionLimit(null, 'deck-a');
    assert.strictEqual(Decks.getStoredSessionLimit('deck-a'), null);
    console.log('[PASS] per-deck limit.');

    console.log('\n--- Test 6: import parsing ---');
    let p = Decks.parseImportLines('comer - to eat, to have lunch');
    assert.strictEqual(p[0].lemma, 'comer');
    assert.strictEqual(p[0].translation, 'to eat, to have lunch', 'a dash beats a comma inside the translation');
    p = Decks.parseImportLines('"decir","to say ""hello"""', { delimiter: 'comma' });
    assert.strictEqual(p[0].translation, 'to say "hello"', 'CSV escaped quotes survive');
    p = Decks.parseImportLines('el perro\tthe dog\nla mesa\tthe table\nla casa grande\tthe big house');
    assert.deepStrictEqual(p.map(w => w.lemma), ['perro', 'mesa', 'la casa grande'], 'article dropped only before a dictionary noun');
    assert.strictEqual(p[0].inLexicon, true);
    p = Decks.parseImportLines('perro,dog\ngato,cat');
    assert.deepStrictEqual(p.map(w => [w.lemma, w.translation]), [['perro', 'dog'], ['gato', 'cat']], 'plain CSV still works');
    console.log('[PASS] import parsing.');

    console.log('\n[ALL PASS] Deck review plan tests passed.');
})().catch(err => { console.error(err); process.exit(1); });
