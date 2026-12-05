// ========================================
// RECOGNITION AND PRODUCTION SCHEDULES (ROADMAP 162 phase 3, docs/srs-spec.md)
// ========================================
// Each word has a recognition schedule (on the card) and, once that is
// stable for 3 days, a production one (card.prod). Review serves one
// direction of a word at a time; rating it moves the other to tomorrow.
const assert = require('assert');

global.localStorage = {
    _data: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._data, k) ? this._data[k] : null; },
    setItem(k, v) { this._data[k] = String(v); },
    removeItem(k) { delete this._data[k]; }
};
global.Lang = { key: k => 'es:' + k, name: () => 'Spanish', targetLemma: c => c.spanish };
const stubEl = () => ({ style: {}, dataset: {}, textContent: '', innerHTML: '', value: '',
    classList: { add() {}, remove() {}, contains: () => false, toggle() {} },
    querySelectorAll: () => [], querySelector: () => null, appendChild() {},
    setAttribute() {}, getAttribute: () => null, addEventListener() {}, focus() {} });
global.document = { addEventListener: () => {}, getElementById: stubEl, querySelectorAll: () => [], querySelector: () => null, createElement: stubEl };
global.Lexicon = { define: () => null, shortGloss: s => s, withArticle: s => s, isLoaded: () => true };
global.esc = s => s || '';
global.UI = { escape: s => s || '', toast: () => {} };
global.updateReaderWordColors = () => {};
global.updateSRSCounter = () => {};
global.awardXP = () => {};
global.ReviewLog = require('../../engine/reviewLog.js');
const SRS = require('../../engine/srs.js');

const DAY = 86400000;
const iso = t => new Date(t).toISOString();
const tomorrowStart = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); };

console.log('--- Test 1: production starts once recognition reaches 3 days ---');
{
    const now = new Date();
    const fresh = () => ({ spanish: 'sol', english: 'sun', reviews: 0, ease: 2.5, interval: 0, lastReviewed: null, nextReview: iso(now) });
    const good = SRS.scheduleCard(fresh(), 'good', now);
    assert.ok(good.stability < 3 && !good.prod, 'Good on a new word (stability ' + good.stability + ') does not start production');
    const easy = SRS.scheduleCard(fresh(), 'easy', now);
    assert.ok(easy.stability >= 3 && easy.prod, 'Easy (stability ' + easy.stability + ') starts production');
    assert.strictEqual(new Date(easy.prod.nextReview).getTime(), tomorrowStart(now), 'production is due tomorrow');
    assert.strictEqual(easy.prod.reviews, 0);
    console.log('[PASS] unlock at stability 3, due tomorrow');
}

console.log('\n--- Test 2: cards from before directions ---');
{
    const now = Date.now();
    const legacy = () => ({ spanish: 'perro', reviews: 4, ease: 2.5, interval: 10, lapses: 1,
        lastReviewed: iso(now - 10 * DAY), nextReview: iso(now + 2 * DAY) });
    const copied = SRS.normalizeCard(legacy());
    assert.ok(copied.prod, 'reviewed English-first (the default): production gets the history');
    assert.strictEqual(copied.prod.stability, copied.stability);
    assert.strictEqual(copied.prod.nextReview, copied.nextReview);
    assert.strictEqual(copied.prod.lapses, 1);
    localStorage.setItem('app_reviewDirection', 'es-en');
    const fresh = SRS.normalizeCard(legacy());
    assert.strictEqual(fresh.prod.reviews, 0, 'reviewed word-first: production starts new');
    assert.strictEqual(fresh.prod.nextReview, fresh.nextReview, '...when recognition is next due');
    localStorage.removeItem('app_reviewDirection');
    const young = SRS.normalizeCard({ spanish: 'gato', reviews: 1, interval: 1, lastReviewed: iso(now - DAY), nextReview: iso(now) });
    assert.ok(!young.prod, 'a card under 3 days waits for its unlock');
    console.log('[PASS] migration');
}

console.log('\n--- Test 3: one direction per word in the queue ---');
{
    const now = Date.now();
    const both = { spanish: 'mesa', reviews: 3, interval: 5, stability: 5, difficulty: 5, lastReviewed: iso(now - 6 * DAY), nextReview: iso(now - DAY),
        prod: { reviews: 2, interval: 4, stability: 4, difficulty: 5, lapses: 0, lastReviewed: iso(now - 7 * DAY), nextReview: iso(now - 3 * DAY) } };
    const prodOnly = { spanish: 'casa', reviews: 3, interval: 9, stability: 9, difficulty: 5, lastReviewed: iso(now - DAY), nextReview: iso(now + 8 * DAY),
        prod: { reviews: 1, interval: 1, stability: 3, difficulty: 5, lapses: 0, lastReviewed: iso(now - 2 * DAY), nextReview: iso(now - DAY) } };
    const notYet = { spanish: 'pan', reviews: 3, interval: 9, stability: 9, difficulty: 5, lastReviewed: iso(now - DAY), nextReview: iso(now + 8 * DAY),
        prod: { reviews: 0, interval: 0, lapses: 0, lastReviewed: null, nextReview: iso(now + DAY) } };
    assert.strictEqual(SRS.reviewDirFor(both, now), 'prod', 'both due: the more overdue first');
    assert.strictEqual(SRS.reviewDirFor(prodOnly, now), 'prod');
    assert.strictEqual(SRS.reviewDirFor(notYet, now), null);
    const queue = SRS.dueQueue([both, prodOnly, notYet], now);
    assert.deepStrictEqual(queue.map(i => i.card.spanish + ':' + i.dir), ['mesa:prod', 'casa:prod']);
    // A word's first production review is not a new word.
    global.NEW_WORDS_DAILY_CAP = 0; global.getDailyNewWords = () => 0; global.getTodayString = () => 'x';
    const brandNew = { spanish: 'luz', reviews: 0, lastReviewed: null, nextReview: iso(now - 1) };
    const firstProd = Object.assign({}, notYet, { spanish: 'mar', prod: Object.assign({}, notYet.prod, { nextReview: iso(now - 1) }) });
    assert.deepStrictEqual(SRS.dueQueue([brandNew, firstProd], now).map(i => i.card.spanish), ['mar'], 'new-word cap holds back luz only');
    delete global.NEW_WORDS_DAILY_CAP; delete global.getDailyNewWords; delete global.getTodayString;
    console.log('[PASS] queue');
}

console.log('\n--- Test 4: a review rates the direction shown and buries the other ---');
{
    const now = Date.now();
    const card = { spanish: 'mesa', english: 'table', reviews: 3, ease: 2.5, interval: 5, stability: 5, difficulty: 5, lapses: 0,
        lastReviewed: iso(now - 6 * DAY), nextReview: iso(now - DAY),
        prod: { reviews: 2, interval: 4, stability: 4, difficulty: 5, lapses: 0, lastReviewed: iso(now - 7 * DAY), nextReview: iso(now - 3 * DAY) } };
    SRS.setDeck([card]);
    SRS.startReviewSession(null, '', {});
    assert.strictEqual(SRS.getCurrentReviewDir(), 'prod', 'production shown first (more overdue)');
    const recogBefore = card.stability;
    SRS.rateCard('good');
    assert.ok(card.prod.reviews === 3 && card.prod.stability > 4, 'production moved');
    assert.strictEqual(card.stability, recogBefore, 'recognition memory untouched');
    assert.strictEqual(new Date(card.nextReview).getTime(), tomorrowStart(now), 'recognition buried until tomorrow');
    assert.strictEqual(SRS.getCurrentReviewCard(), null, 'nothing else due today');
    const last = ReviewLog.entries().slice(-1)[0];
    assert.strictEqual(last.dir, 'prod', 'logged as production');
    console.log('[PASS] rating by direction');
}

console.log('\n--- Test 5: graduation needs both directions ---');
{
    const strong = { spanish: 'agua', reviews: 6, stability: 200, interval: 200 };
    assert.strictEqual(SRS.maybeGraduate(Object.assign({}, strong)), false, 'no production yet');
    assert.strictEqual(SRS.maybeGraduate(Object.assign({}, strong, { prod: { stability: 90 } })), false, 'production not there yet');
    SRS.setDeck([]);
    assert.strictEqual(SRS.maybeGraduate(Object.assign({}, strong, { prod: { stability: 190 } })), true);
    console.log('[PASS] graduation');
}

console.log('\n--- Test 6: trouble words leave Review and come back fresh ---');
{
    const now = Date.now();
    const trouble = { spanish: 'llave', english: 'kee', reviews: 0, ease: 1.3, interval: 0, stability: 0.5, difficulty: 9, lapses: 8,
        lastReviewed: iso(now - DAY), nextReview: iso(now - 1) };
    const prodTrouble = { spanish: 'cerrar', english: 'to close', reviews: 2, interval: 3, stability: 4, difficulty: 8, lapses: 2,
        lastReviewed: iso(now - 3 * DAY), nextReview: iso(now - 1),
        prod: { reviews: 0, interval: 0, stability: 0.4, difficulty: 9, lapses: 8, lastReviewed: iso(now - DAY), nextReview: iso(now - 1) } };
    const fine = { spanish: 'abrir', english: 'to open', reviews: 2, interval: 3, stability: 4, difficulty: 5, lapses: 7,
        lastReviewed: iso(now - 3 * DAY), nextReview: iso(now - 1) };
    SRS.setDeck([trouble, prodTrouble, fine]);
    assert.ok(SRS.isTroubleWord(trouble) && SRS.isTroubleWord(prodTrouble) && !SRS.isTroubleWord(fine), '8 misses in either direction');
    assert.deepStrictEqual(SRS.dueQueue(SRS.getDeck(), now).map(i => i.card.spanish), ['abrir'], 'trouble words are not served');
    assert.deepStrictEqual(SRS.troubleWords().map(c => c.spanish), ['llave', 'cerrar']);
    assert.deepStrictEqual(SRS.troubleWords(['cerrar', 'abrir']).map(c => c.spanish), ['cerrar'], 'scoped to a deck');
    assert.ok(SRS.setCardTranslation('llave', '  key '), 'translation edited');
    assert.strictEqual(trouble.english, 'key');
    assert.ok(SRS.returnTroubleWord('llave'));
    assert.ok(!SRS.isTroubleWord(trouble) && trouble.lapses === 0 && trouble.reviews === 0 && !trouble.lastReviewed, 'fresh schedule');
    assert.ok(trouble.stability === undefined && trouble.prod === undefined);
    assert.ok(SRS.isNewCard(trouble), 'back as a new word');
    assert.ok(SRS.returnTroubleWord('cerrar') && !cerrarProd(), 'production restarts too');
    function cerrarProd() { return SRS.getDeck().find(c => c.spanish === 'cerrar').prod; }
    assert.strictEqual(SRS.returnTroubleWord('abrir'), false, 'only trouble words come back this way');
    console.log('[PASS] trouble words');
}

console.log('\n[ALL PASS] Direction and trouble word tests passed.');
