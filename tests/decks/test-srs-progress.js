// ========================================
// WORD PROGRESS, RETENTION AND FORECAST (ROADMAP 162 phase 3, docs/srs-spec.md)
// ========================================
const assert = require('assert');

global.localStorage = {
    _data: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._data, k) ? this._data[k] : null; },
    setItem(k, v) { this._data[k] = String(v); },
    removeItem(k) { delete this._data[k]; }
};
global.Lang = { key: k => 'es:' + k, name: () => 'Spanish', targetLemma: c => c.spanish };
global.document = { addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => [], querySelector: () => null };
global.ReviewLog = require('../../engine/reviewLog.js');
const SRS = require('../../engine/srs.js');

const DAY = 86400000;
const NOW = new Date(2026, 11, 5, 12, 0, 0).getTime();
const iso = t => new Date(t).toISOString();
const card = (stability, extra) => Object.assign({ spanish: 'w', reviews: 3, stability: stability, difficulty: 5, lapses: 0,
    lastReviewed: iso(NOW - DAY), nextReview: iso(NOW + DAY) }, extra || {});

console.log('--- Test 1: states from stability ---');
assert.strictEqual(SRS.wordState({ spanish: 'n', reviews: 0, lastReviewed: null }), 'new');
assert.strictEqual(SRS.wordState(card(2.9)), 'learning');
assert.strictEqual(SRS.wordState(card(3)), 'young');
assert.strictEqual(SRS.wordState(card(20.9)), 'young');
assert.strictEqual(SRS.wordState(card(21)), 'mature');
assert.strictEqual(SRS.wordState(card(40, { reviews: 1 })), 'mature', 'review count no longer decides');
assert.strictEqual(SRS.wordState(card(40, { prod: { reviews: 0, lastReviewed: null, nextReview: iso(NOW) } })), 'mature', 'unstarted production is ignored');
assert.strictEqual(SRS.wordState(card(40, { prod: { reviews: 1, stability: 5, lastReviewed: iso(NOW - DAY) } })), 'young', 'the weaker reviewed direction');
console.log('[PASS] states');

console.log('\n--- Test 2: true retention leaves out first ratings, relearning and credits ---');
const at = (daysAgo, h) => NOW - daysAgo * DAY + (h || 0) * 3600000;
[
    { lemma: 'a', grade: 3, at: at(40) },                  // outside 30 days
    { lemma: 'b', grade: 1, at: at(5), first: true },      // new word
    { lemma: 'c', grade: 1, at: at(4) },                   // a lapse: counts
    { lemma: 'c', grade: 3, at: at(4, 1) },                // same day, relearning: skipped
    { lemma: 'c', grade: 3, at: at(2) },                   // next review: counts
    { lemma: 'd', grade: 3, at: at(1), dir: 'prod' },      // counts
    { lemma: 'd', grade: 4, at: at(1, 2) },                // other direction, same day: counts
    { lemma: 'e', grade: 2, at: at(1), source: 1 }         // practice credit: skipped
].forEach(e => ReviewLog.record(e.lemma, e.grade, { at: e.at, first: e.first, dir: e.dir, source: e.source }));
const r = SRS.retentionStats(30, NOW);
assert.deepStrictEqual([r.passed, r.total], [3, 4]);
assert.strictEqual(r.rate, 0.75);
console.log('[PASS] retention ' + r.passed + '/' + r.total);

console.log('\n--- Test 3: seven-day forecast ---');
SRS.setDeck([
    card(10, { spanish: 'overdue', nextReview: iso(NOW - 3 * DAY) }),
    card(10, { spanish: 'today', nextReview: iso(NOW + 3600000), prod: { reviews: 1, stability: 4, lastReviewed: iso(NOW - DAY), nextReview: iso(NOW + 2 * DAY) } }),
    card(10, { spanish: 'later', nextReview: iso(NOW + 6 * DAY) }),
    card(10, { spanish: 'far', nextReview: iso(NOW + 30 * DAY) }),
    card(1, { spanish: 'trouble', lapses: 8, nextReview: iso(NOW) }),
    { spanish: 'nuevo', reviews: 0, lastReviewed: null, nextReview: iso(NOW) }
]);
assert.deepStrictEqual(SRS.reviewForecast(7, NOW), [2, 0, 1, 0, 0, 0, 1]);
console.log('[PASS] forecast');

console.log('\n[ALL PASS] Progress tests passed.');
