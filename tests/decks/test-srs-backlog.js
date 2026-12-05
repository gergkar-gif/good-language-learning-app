// ========================================
// DAILY REVIEW CEILING (ROADMAP 162 phase 3, docs/srs-spec.md)
// ========================================
// At most 150 due reviews a day per course, closest to being forgotten
// first; an "Again" coming back takes no new slot; new words pause while
// more than 150 reviews are due.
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
const SRS = require('../../engine/srs.js');

const DAY = 86400000;
const iso = t => new Date(t).toISOString();
const NOW = Date.now();

// A due review card: `daysAgo` since its last review at stability 10, so
// the longer ago, the less likely it is to be recalled.
function review(word, daysAgo) {
    return { spanish: word, english: word, reviews: 3, ease: 2.5, interval: 10, stability: 10, difficulty: 5, lapses: 0,
        lastReviewed: iso(NOW - daysAgo * DAY), nextReview: iso(NOW - DAY) };
}
function fresh(word) {
    return { spanish: word, english: word, reviews: 0, ease: 2.5, interval: 0, lapses: 0, lastReviewed: null, nextReview: iso(NOW - DAY) };
}

console.log('--- Test 1: at most 150 reviews, most forgotten first ---');
{
    const cards = [];
    for (let i = 0; i < 200; i++) cards.push(review('w' + i, 11 + (i % 50)));
    cards.push(fresh('nuevo'));
    SRS.setDeck(cards);
    const queue = SRS.dueQueue(cards, NOW);
    assert.strictEqual(queue.length, 150, 'ceiling: ' + queue.length);
    assert.ok(queue.every(i => i.card.spanish !== 'nuevo'), 'new words paused with 200 due');
    const chances = queue.map(i => SRS.recallChance(i.card, i.dir, NOW));
    assert.ok(chances.every((r, k) => k === 0 || chances[k - 1] <= r), 'ordered by recall chance, lowest first');
    assert.strictEqual(SRS.countDueToday(), 150);
    assert.ok(SRS.newWordsPaused(NOW));
    assert.strictEqual(SRS.reviewsHeldBack(NOW), 50);
    console.log('[PASS] ceiling and order');
}

console.log('\n--- Test 2: new words come back once the backlog is under the ceiling ---');
{
    const cards = [];
    for (let i = 0; i < 150; i++) cards.push(review('v' + i, 12));
    cards.push(fresh('nuevo'));
    SRS.setDeck(cards);
    assert.ok(!SRS.newWordsPaused(NOW), '150 due is not over the ceiling');
    assert.ok(SRS.dueQueue(cards, NOW).some(i => i.card.spanish === 'nuevo'));
    console.log('[PASS] pause lifts');
}

console.log('\n--- Test 3: answered reviews use up the day; an Again coming back does not ---');
{
    const cards = [review('perro', 20), review('gato', 15)];
    SRS.setDeck(cards);
    SRS.startReviewSession(null, '', {});
    const first = SRS.getCurrentReviewCard().spanish;
    SRS.rateCard('again');
    assert.strictEqual(SRS.reviewsLeftToday(NOW), 149, 'one review answered');
    const again = cards.find(c => c.spanish === first);
    again.nextReview = iso(NOW - 1000);   // its minute is up
    SRS.endReviewSession();
    cards.push(fresh('casa'));
    // Fill the rest of the day.
    const day = JSON.parse(localStorage.getItem('es:reviewDay'));
    for (let i = 0; i < 149; i++) day.done.push('x' + i + '|recog');
    localStorage.setItem('es:reviewDay', JSON.stringify(day));
    assert.strictEqual(SRS.reviewsLeftToday(NOW), 0);
    const queue = SRS.dueQueue(cards, NOW).map(i => i.card.spanish);
    assert.ok(queue.includes(first), 'the Again card still comes back');
    assert.ok(!queue.includes(first === 'perro' ? 'gato' : 'perro'), 'no new review past the ceiling');
    assert.ok(queue.includes('casa'), 'new words are separate from the review ceiling');
    // A new word's first rating is not a review.
    localStorage.removeItem('es:reviewDay');
    SRS.setDeck([fresh('luz')]);
    SRS.startReviewSession(null, '', {});
    SRS.rateCard('good');
    assert.strictEqual(SRS.reviewsLeftToday(NOW), 150, 'a first rating does not count');
    console.log('[PASS] daily count');
}

console.log('\n[ALL PASS] Backlog tests passed.');
