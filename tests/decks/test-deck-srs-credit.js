// ========================================
// DECK STUDY MODES -> SRS CREDIT TEST SUITE
// ========================================
// creditPractice() (engine/srs.js): what Learn/Match/Blast outcomes do to
// a word's SRS card.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const store = {};
const ctx = {
    console,
    Date, Math, JSON, Map, Set,
    localStorage: {
        getItem: k => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: k => { delete store[k]; }
    },
    Lang: { key: k => 'es_' + k, name: () => 'Spanish' },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    window: { addEventListener: () => {}, dispatchEvent: () => {} },
    CustomEvent: function () {}
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../engine/fsrs.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../engine/srs.js'), 'utf8'), ctx);

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-09-25T12:00:00Z');

// FSRS-6 (engine/fsrs.js) schedules word cards: the expected interval for
// a converted SM-2 card (ease 2.5, interval 10) rated `grade` 10 days on,
// before fuzz (±15%, srs.js fuzzInterval()).
const FSRS = require('../../engine/fsrs.js');
function fsrsDays(grade) {
    const memory = FSRS.fromSm2(FSRS.DEFAULT_W, 2.5, 10, 0.9);
    const next = FSRS.nextState(FSRS.DEFAULT_W, memory, 10, grade);
    return FSRS.nextInterval(FSRS.DEFAULT_W, next.stability, 0.9);
}
const within = (got, expected) => got >= Math.floor(expected * 0.85) && got <= Math.ceil(expected * 1.15);

function card(spanish, overrides) {
    return Object.assign({
        spanish, english: spanish, reviews: 3, ease: 2.5, interval: 10, lapses: 0,
        lastReviewed: new Date(now - 10 * DAY).toISOString(),
        nextReview: new Date(now - 1000).toISOString() // due
    }, overrides || {});
}

function reset(cards) {
    vm.runInContext('srsDeck = ' + JSON.stringify(cards) + '; knownWords = [];', ctx);
}
function get(lemma) {
    return vm.runInContext('srsDeck', ctx).find(c => c.spanish === lemma);
}
function credit(results) {
    ctx.__r = results; ctx.__now = now;
    vm.runInContext('creditPractice(__r, __now)', ctx);
}

// 1. 'again' applies even when the card isn't due.
reset([card('perro', { nextReview: new Date(now.getTime() + 5 * DAY).toISOString() })]);
credit([{ lemma: 'perro', rating: 'again' }]);
assert.strictEqual(get('perro').interval, 0, 'again resets the interval');
assert.strictEqual(get('perro').lapses, 1, 'again counts a lapse');
assert.strictEqual(get('perro').reviews, 0);
console.log('✓ a miss is AGAIN even on a card that is not due');

// 1b. Weighted 'again' (Blast's 0.2 weak signal) nudges stability/ease gently
// without resetting reviews or collapsing the card on a single miss; 5 misses = 1 lapse.
const due5 = new Date(now.getTime() + 5 * DAY).toISOString();
reset([card('lobo', { stability: 15, difficulty: 5, interval: 15, nextReview: due5 })]);
credit([{ lemma: 'lobo', rating: 'again', weight: 0.2 }]);
const lobo1 = get('lobo');
assert.ok(lobo1.stability < 15 && lobo1.stability > 10, '0.2 weak again reduces stability gently, got ' + lobo1.stability);
assert.strictEqual(lobo1.lapses, 0, 'single 0.2 miss does not count a full lapse');
assert.strictEqual(lobo1.reviews, 3, 'single 0.2 miss preserves review count');
assert.ok(Math.abs(lobo1.ease - 2.46) < 0.001, '0.2 weak again nudges ease by -0.04, got ' + lobo1.ease);
assert.ok(new Date(lobo1.nextReview).getTime() <= new Date(due5).getTime(), '0.2 miss never postpones nextReview');
for (let i = 0; i < 4; i++) credit([{ lemma: 'lobo', rating: 'again', weight: 0.2 }]);
assert.strictEqual(get('lobo').lapses, 1, '5 x 0.2 weak misses accumulate to 1 full lapse');
console.log('✓ 0.2 weak again (Blast) nudges stability/ease gently and accumulates to 1 lapse at 5 misses');

// 2. 'weak' on a due card grows at the hard pace, ease untouched.
reset([card('gato')]);
credit([{ lemma: 'gato', rating: 'weak' }]);
assert.strictEqual(get('gato').ease, 2.5, 'weak leaves ease alone');
assert.ok(within(get('gato').interval, fsrsDays(2)), 'weak is graded FSRS Hard, got ' + get('gato').interval + ', expected ~' + fsrsDays(2));
assert.ok(get('gato').interval > 10, 'a correct hit still grows the interval');
console.log('✓ a correct game hit is graded FSRS Hard, no ease change');

// 3. 'weak' and 'good' do nothing to a card that isn't due.
const future = new Date(now.getTime() + 5 * DAY).toISOString();
reset([card('casa', { nextReview: future }), card('mesa', { nextReview: future })]);
credit([{ lemma: 'casa', rating: 'weak' }, { lemma: 'mesa', rating: 'good' }]);
assert.strictEqual(get('casa').nextReview, future);
assert.strictEqual(get('mesa').nextReview, future);
console.log('✓ correct answers on not-yet-due cards are ignored');

// 4. 'good' on a due card is a full good. A typed answer is production:
// these SM-2 cards were reviewed English-first (the old default), so their
// history was copied to card.prod, and that is the schedule that moves.
reset([card('libro')]);
credit([{ lemma: 'libro', rating: 'good' }]);
assert.ok(within(get('libro').prod.interval, fsrsDays(3)), 'good follows FSRS, got ' + get('libro').prod.interval + ', expected ~' + fsrsDays(3));
assert.strictEqual(get('libro').interval, 10, 'recognition is left alone');
assert.ok(fsrsDays(3) > fsrsDays(2), 'good grows more than hard');
console.log('✓ Learn stage 4 counts as a full good');

// 4b. 'hard' on a due card: 1.2x growth with the ease cut; ignored if not due.
reset([card('mano'), card('pie', { nextReview: future })]);
credit([{ lemma: 'mano', rating: 'hard' }, { lemma: 'pie', rating: 'hard' }]);
assert.strictEqual(get('mano').ease, 2.35, 'hard cuts ease');
assert.ok(within(get('mano').prod.interval, fsrsDays(2)), 'hard follows FSRS, got ' + get('mano').prod.interval);
assert.strictEqual(get('pie').nextReview, future);
assert.strictEqual(get('pie').prod.nextReview, future);

// 4c. Before production has started, a typed answer moves recognition.
reset([card('sol', { reviews: 1, interval: 1, stability: 1.3, difficulty: 5,
    lastReviewed: new Date(now - DAY).toISOString() })]);
credit([{ lemma: 'sol', rating: 'good' }]);
assert.ok(get('sol').reviews === 2 && get('sol').interval >= 1, 'recognition moved');
console.log('✓ Learn stage 4 wrong counts as hard (due cards only)');

// 4d. A trouble word (8 misses) is out of review: credits leave it alone.
reset([card('llave', { lapses: 8 })]);
const llaveBefore = JSON.stringify(get('llave'));
credit([{ lemma: 'llave', rating: 'again' }, { lemma: 'llave', rating: 'weak' }]);
assert.strictEqual(JSON.stringify(get('llave')), llaveBefore);
console.log('✓ trouble words take no practice credit');

// 5. Words with no card are not enrolled.
reset([]);
credit([{ lemma: 'nuevo', rating: 'again' }, { lemma: 'otro', rating: 'weak' }]);
assert.strictEqual(vm.runInContext('srsDeck.length', ctx), 0);
console.log('✓ words without a card are left alone');

// 6. Who opts Match/Blast into SRS credit, and how much.
const src = f => fs.readFileSync(path.join(__dirname, '../../engine', f), 'utf8');
assert.strictEqual((src('decks.js').match(/srsCredit: true/g) || []).length, 2, 'Decks opts Match and Blast in');
assert.ok(src('studyPlanRunner.js').includes('srsCredit: true'), 'study plan Match credits fully');
assert.ok(src('recommendationEngine.js').includes('srsCredit: true'), 'weakest-words Match credits fully');
assert.ok(!src('lessons.js').includes('summaryReinforceHtml'), 'post-lesson Quick Reinforce removed in favour of RecommendationEngine');
const matchJs = src('decks/match.js');
assert.ok(/_wrongUids\.forEach\(uid => results\.push\(\{ lemma: _wordsByUid\[uid\]\.lemma, rating: 'again' \}\)\)/.test(matchJs),
    'Match credits wrong pairs, not words left over at time-out');
console.log('✓ Match credit: full in Decks/study plan/recommendations');

console.log('\nAll deck SRS credit tests passed!');
