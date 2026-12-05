// ========================================
// FSRS-6 PORT TEST SUITE (ROADMAP 162 phase 2)
// ========================================
// engine/fsrs.js against the reference ts-fsrs package (dev dependency:
// `npm install` in the repo). Without it, only the self-contained checks run.
const assert = require('assert');
const FSRS = require('../../engine/fsrs.js');
const W = FSRS.DEFAULT_W;

console.log('--- Self-contained checks ---');
assert.strictEqual(W.length, 21);
// At t = stability, recall is 90% by definition.
assert.ok(Math.abs(FSRS.retrievability(W, 10, 10) - 0.9) < 1e-6, 'R(S, S) = 0.9');
assert.strictEqual(FSRS.nextInterval(W, 10, 0.9), 10, 'at 90% retention the interval is the stability');
// SM-2 conversion at 90%: stability = old interval; higher ease = easier.
const easy = FSRS.fromSm2(W, 2.8, 20, 0.9), hard = FSRS.fromSm2(W, 1.4, 20, 0.9);
assert.ok(Math.abs(easy.stability - 20) < 1e-6);
assert.ok(easy.difficulty < hard.difficulty, 'a low ease converts to a higher difficulty');
assert.ok(hard.difficulty <= 10 && easy.difficulty >= 1);
// First ratings start where the weights say.
assert.deepStrictEqual(FSRS.nextState(W, null, 0, 3).stability, W[2]);
console.log('[PASS] self-contained checks');

console.log('\n--- engine/srs.js on FSRS ---');
global.Lang = { key: k => 'es_' + k, name: () => 'Spanish', targetLemma: c => c.spanish };
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
global.document = { addEventListener: () => {}, getElementById: () => null, querySelectorAll: () => [] };
const SRS = require('../../engine/srs.js');
const T0 = new Date('2026-12-05T10:00:00');
const DAYMS = 86400000;
// A card last scheduled by SM-2 converts once: stability = its interval.
const legacy = SRS.normalizeCard({ spanish: 'perro', reviews: 4, ease: 2.5, interval: 30,
    lastReviewed: new Date(T0 - 30 * DAYMS).toISOString(), nextReview: T0.toISOString() });
assert.ok(Math.abs(legacy.stability - 30) < 1e-6, 'SM-2 interval becomes FSRS stability');
assert.ok(legacy.difficulty >= 1 && legacy.difficulty <= 10);
// A new card's first ratings follow FSRS-6's initial stabilities.
const fresh = () => ({ spanish: 'gato', reviews: 0, ease: 2.5, interval: 0, lastReviewed: null, nextReview: T0.toISOString() });
assert.strictEqual(SRS.previewSchedule(fresh(), 'again', T0).dueInMinutes, 1, 'again: back in a minute');
assert.strictEqual(SRS.previewSchedule(fresh(), 'good', T0).interval, FSRS.nextInterval(W, W[2], 0.9));
assert.ok(SRS.previewSchedule(fresh(), 'easy', T0).interval > SRS.previewSchedule(fresh(), 'good', T0).interval);
// Ease still moves as a struggle signal, but no longer sets the interval.
const c = SRS.scheduleCard(fresh(), 'hard', T0);
assert.strictEqual(c.ease, 2.35);
assert.ok(c.stability === W[1] && c.reviews === 1);
// Graduation: 5+ reviews and stability of 180+ days.
assert.strictEqual(SRS.maybeGraduate({ spanish: 'x', reviews: 5, interval: 200, stability: 120 }), false, 'stability, not interval, decides');
console.log('[PASS] srs.js schedules with FSRS, converts SM-2 cards, keeps ease as a signal');

let ref;
try {
    ref = require('ts-fsrs/models/fsrs-6');
} catch (error) {
    console.log('[SKIP] ts-fsrs not installed: run `npm install` to compare against the reference.');
    process.exit(0);
}

console.log('\n--- Against ts-fsrs FSRS6Algorithm ---');
const algo = new ref.FSRS6Algorithm(Array.from(W), true, ref.FSRS6_MODEL_BOUNDS);

// Seeded random review histories: grades and day gaps, including same-day.
let seed = 12345;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
let compared = 0;
for (let h = 0; h < 500; h++) {
    let mine = null, theirs = null;
    const steps = 1 + Math.floor(rand() * 12);
    for (let i = 0; i < steps; i++) {
        const g = 1 + Math.floor(rand() * 4);
        const t = i === 0 ? 0 : (rand() < 0.2 ? 0 : Math.floor(rand() * 120));
        mine = FSRS.nextState(W, mine, t, g);
        theirs = algo.next_state(theirs, t, g);
        assert.strictEqual(mine.stability, theirs.stability, `stability, history ${h} step ${i}`);
        assert.strictEqual(mine.difficulty, theirs.difficulty, `difficulty, history ${h} step ${i}`);
        assert.strictEqual(FSRS.nextInterval(W, mine.stability, 0.9), algo.next_interval(theirs.stability, 0.9));
        const t2 = Math.floor(rand() * 400);
        assert.strictEqual(FSRS.retrievability(W, t2, mine.stability), algo.forgetting_curve(t2, theirs.stability));
        compared++;
    }
}
console.log(`[PASS] ${compared} review steps match ts-fsrs exactly (stability, difficulty, interval, recall).`);
console.log('\n[ALL PASS] FSRS-6 port tests passed.');
