// ========================================
// REVIEW LOG TEST SUITE (ROADMAP 162 phase 2, engine/reviewLog.js)
// ========================================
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
const ReviewLog = global.ReviewLog;

const NOW = new Date('2026-12-05T10:00:00Z').getTime();
const DAY = 86400000;

console.log('--- Test 1: encode/decode round trip ---');
const sample = [
    { lemma: 'perro', at: NOW - 3 * DAY, grade: 3, ms: 4200, source: 0, dir: 'recog', first: true },
    { lemma: 'gato', at: NOW - DAY, grade: 1, ms: 9000, source: 0, dir: 'prod', first: false },
    { lemma: 'perro', at: NOW, grade: 2, ms: 0, source: 1, dir: 'prod', first: false },
    { lemma: 'perro', at: NOW, grade: 2, ms: 0, source: 1, dir: 'recog', first: false }
];
const back = ReviewLog.decode(ReviewLog.encode(sample));
assert.deepStrictEqual(back, sample);
console.log('[PASS] round trip (minute resolution, answer time in tenths of a second, direction, first rating)');

console.log('\n--- Test 2: sync copy keeps the newest year within the byte budget ---');
const many = [];
for (let i = 0; i < 40000; i++) {
    many.push({ lemma: 'w' + (i % 3000), at: NOW - Math.floor(i / 100) * DAY - i * 1000 * 60, grade: 1 + (i % 4), ms: 3000, source: 0 });
}
const synced = ReviewLog.forSync(ReviewLog.encode(many), NOW);
assert.ok(synced.length <= ReviewLog.SYNC_BUDGET_BYTES, 'within budget: ' + synced.length);
const kept = ReviewLog.decode(synced);
assert.ok(kept.length > 1000, 'keeps a useful history: ' + kept.length);
const newest = Math.max(...many.map(e => e.at));
assert.ok(kept.some(e => e.at === newest), 'the newest rating is kept');
assert.ok(kept.every(e => e.at >= NOW - 365 * DAY), 'nothing older than a year');
console.log(`[PASS] ${kept.length} of ${many.length} ratings fit in ${synced.length} bytes`);

console.log('\n--- Test 3: merge is a union without duplicates ---');
const a = ReviewLog.encode(sample.slice(0, 2));
const b = ReviewLog.encode(sample.slice(1));
const merged = ReviewLog.decode(ReviewLog.merge(a, b, NOW));
assert.strictEqual(merged.length, 4, 'the same moment in two directions is two ratings');
assert.deepStrictEqual(ReviewLog.decode(ReviewLog.merge(null, b, NOW)).length, 3);
console.log('[PASS] merge');

console.log('\n--- Test 4: a Review rating and a practice credit are logged; a practice round is not ---');
const SRS = require('../../engine/srs.js');
const words = [{ lemma: 'casa', translation: 'house', pos: 'noun' }];
SRS.startReviewSession(['casa'], 'Deck', { words });
SRS.rateCard('good');
let log = ReviewLog.entries();
assert.strictEqual(log.length, 1);
assert.strictEqual(log[0].lemma, 'casa');
assert.strictEqual(log[0].grade, 3);
assert.strictEqual(log[0].source, 0);
SRS.startReviewSession(['casa'], 'Deck', { words, practice: true });
SRS.rateCard('easy');
assert.strictEqual(ReviewLog.entries().length, 1, 'practice is not logged');
console.log('[PASS] rateCard logs real reviews only');

console.log('\n[ALL PASS] Review log tests passed.');
