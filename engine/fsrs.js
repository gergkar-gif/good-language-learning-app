// ============================================
// FSRS-6 — the memory model behind word review
// ============================================
// Ported from the open-spaced-repetition reference implementations
// (docs/srs-spec.md, ROADMAP 162 phase 2):
//   - the algorithm and default weights: ts-fsrs 6.0.1,
//     src/models/fsrs-6 (MIT). tests/decks/test-fsrs.js checks this port
//     against that package (a dev dependency only, never shipped).
//   - the SM-2 conversion: fsrs-rs src/model_v6.rs, memory_state_from_sm2.
// Pure functions, no state: engine/srs.js decides when to call them.
//
// A card's memory is { stability, difficulty }: stability is the number of
// days after which the chance of recalling it has fallen to 90%; difficulty
// runs from 1 (easy) to 10. Grades: 1 again, 2 hard, 3 good, 4 easy.

const FSRS = (function () {
    'use strict';

    const DEFAULT_W = Object.freeze([
        0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666,
        0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658,
        0.1542
    ]);
    const S_MIN = 0.001;
    const S_MAX = 36500;
    const GRADE = Object.freeze({ again: 1, hard: 2, good: 3, easy: 4 });

    function clamp(value, min, max) {
        return Math.min(Math.max(value, min), max);
    }

    function roundTo(num, decimals) {
        const factor = 10 ** decimals;
        return Math.round(num * factor) / factor;
    }

    function decayFactor(w) {
        const decay = -w[20];
        const factor = roundTo(Math.exp(Math.pow(decay, -1) * Math.log(0.9)) - 1, 8);
        return { decay, factor };
    }

    // Chance of recall after t days at stability s.
    function retrievability(w, t, s) {
        const { decay, factor } = decayFactor(w);
        return roundTo(Math.pow(1 + factor * t / s, decay), 8);
    }

    function initStability(w, g) {
        return clamp(w[g - 1], S_MIN, S_MAX);
    }

    function initDifficulty(w, g) {
        return roundTo(w[4] - Math.exp((g - 1) * w[5]) + 1, 8);
    }

    // Whole days until recall falls to `retention`; at least 1.
    function nextInterval(w, s, retention) {
        const { decay, factor } = decayFactor(w);
        return Math.max(Math.round(s / factor * (Math.pow(retention, 1 / decay) - 1)), 1);
    }

    function nextDifficulty(w, d, g) {
        const deltaD = -w[6] * (g - 3);
        const damped = d + roundTo(deltaD * (10 - d) / 9, 8);
        const reverted = roundTo(w[7] * initDifficulty(w, GRADE.easy) + (1 - w[7]) * damped, 8);
        return clamp(reverted, 1, 10);
    }

    function nextRecallStability(w, d, s, r, g) {
        const hardPenalty = g === GRADE.hard ? w[15] : 1;
        const easyBonus = g === GRADE.easy ? w[16] : 1;
        const next = s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9])
            * (Math.exp((1 - r) * w[10]) - 1) * hardPenalty * easyBonus);
        return roundTo(clamp(next, S_MIN, S_MAX), 8);
    }

    function nextForgetStability(w, d, s, r) {
        const next = w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - r) * w[14]);
        return roundTo(clamp(next, S_MIN, S_MAX), 8);
    }

    // A second rating on the same day (t = 0).
    function nextShortTermStability(w, s, g) {
        const sinc = Math.pow(s, -w[19]) * Math.exp(w[17] * (g - 3 + w[18]));
        const masked = g >= GRADE.hard ? Math.max(sinc, 1) : sinc;
        return roundTo(clamp(s * masked, S_MIN, S_MAX), 8);
    }

    // The memory state after grade g, t whole days after the last rating.
    // `state` is null for a card never rated.
    function nextState(w, state, t, g) {
        if (!state) {
            return { difficulty: clamp(initDifficulty(w, g), 1, 10), stability: initStability(w, g) };
        }
        const d = state.difficulty;
        const s = state.stability;
        let nextS;
        if (t === 0) {
            nextS = nextShortTermStability(w, s, g);
        } else {
            const r = retrievability(w, t, s);
            if (g === GRADE.again) {
                const floor = roundTo(s / Math.exp(w[17] * w[18]), 8);
                nextS = clamp(floor, S_MIN, nextForgetStability(w, d, s, r));
            } else {
                nextS = nextRecallStability(w, d, s, r, g);
            }
        }
        return { difficulty: nextDifficulty(w, d, g), stability: nextS };
    }

    // A card scheduled by SM-2 before the switch: its interval becomes its
    // stability and its ease its difficulty (fsrs-rs memory_state_from_sm2,
    // FSRS-6). sm2Retention is the recall rate SM-2 was achieving; 0.9 makes
    // stability equal the old interval.
    function fromSm2(w, ease, interval, sm2Retention) {
        const retention = sm2Retention || 0.9;
        const { decay, factor } = decayFactor(w);
        const stability = Math.max(interval, S_MIN) * factor / (Math.pow(retention, 1 / decay) - 1);
        const difficulty = 11 - (ease - 1)
            / (Math.exp(w[8]) * Math.pow(stability, -w[9]) * (Math.exp((1 - retention) * w[10]) - 1));
        if (!isFinite(stability) || !isFinite(difficulty)) return null;
        return { stability: clamp(stability, S_MIN, S_MAX), difficulty: clamp(difficulty, 1, 10) };
    }

    return {
        DEFAULT_W, S_MIN, S_MAX, GRADE,
        retrievability, initStability, initDifficulty, nextInterval, nextState, fromSm2
    };
})();

if (typeof window !== 'undefined') window.FSRS = FSRS;
if (typeof module !== 'undefined' && module.exports) module.exports = FSRS;
