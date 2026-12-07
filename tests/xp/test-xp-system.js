/**
 * Comprehensive unit test suite for XP System v2:
 * - Local calendar dateString (no UTC rollover mismatch)
 * - Per-course XP + global account total isolation
 * - Lesson accuracy bonuses (85%+, 100%) and daily replay cap (15 XP)
 * - SRS review XP (easy == good == 2) and daily review cap (40 XP)
 * - Workshop DrillHistory practice XP and daily practice cap (40 XP)
 * - Exam XP routing and daily exam cap (60 XP)
 * - Daily Trio (+10) and Perfect Day (+15) one-time daily bonuses
 * - Weekly XP Goal presets & Monday-start calculation
 * - Earned Rest Days (earn 1 per 7 streak days, cap at 2, auto-bridge yesterday)
 * - Idempotent floor recovery for users affected by the legacy sync bug
 */

const assert = require('assert');

const storage = {};
global.localStorage = {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; },
    clear: () => { Object.keys(storage).forEach(k => delete storage[k]); }
};

let currentLang = 'es-latam';
global.Lang = {
    code: () => currentLang,
    available: () => ['es-latam', 'es-es', 'hu'],
    key: (name) => `${currentLang}:${name}`
};

global.window = global;
global.document = {
    body: null,
    getElementById: () => null
};
global.srsDeck = [];

const Xp = require('../../engine/xp.js');

function resetState() {
    global.localStorage.clear();
    global.srsDeck = [];
    currentLang = 'es-latam';
    Xp.loadXP();
}

// 1. Local date formatting
{
    const d = new Date(2026, 11, 7, 0, 15, 0); // local midnight + 15m
    assert.strictEqual(Xp.dateString(d), '2026-12-07', 'dateString must use local year/month/day');
    console.log('[PASS] 1. Local dateString formatting');
}

// 2. Lesson accuracy bonuses + replay cap + Daily Trio bonus
{
    resetState();
    // Put 20 due cards so Review is NOT auto-satisfied (isolates lesson XP)
    global.srsDeck = Array.from({ length: 20 }, (_, i) => ({
        spanish: `w${i}`, nextReview: new Date(Date.now() - 1000).toISOString()
    }));

    const r1 = Xp.recordLessonCompleted(true, 70);
    assert.strictEqual(r1.amount, 20, 'Lesson <85% awards base 20 XP');

    const r2 = Xp.recordLessonCompleted(true, 90);
    assert.strictEqual(r2.amount, 25, 'Lesson >=85% awards 25 XP');

    const r3 = Xp.recordLessonCompleted(true, 100);
    assert.strictEqual(r3.amount, 30, 'Lesson 100% awards 30 XP');

    // Replays capped at 15 XP/day (3 x 5 XP, 4th gives 0)
    assert.strictEqual(Xp.recordLessonCompleted(false).amount, 5, '1st replay awards 5 XP');
    assert.strictEqual(Xp.recordLessonCompleted(false).amount, 5, '2nd replay awards 5 XP');
    assert.strictEqual(Xp.recordStoryCompleted(false).amount, 5, '3rd replay/re-read awards 5 XP');
    // Story re-read also completed 2/3 Daily Trio -> +10 XP trio bonus!
    assert.strictEqual(Xp.recordLessonCompleted(false), null, '4th replay hits 15 XP/day replay cap');

    const d = Xp.xpData();
    assert.strictEqual(d.total, 20 + 25 + 30 + 15 + 10, 'Total includes lessons + 15 replay cap + 10 Daily Trio bonus');
    console.log('[PASS] 2. Lesson accuracy bonuses, replay cap, and Daily Trio bonus');
}

// 3. SRS review cap (40 XP/day) and easy == good == 2 XP
{
    resetState();
    global.srsDeck = Array.from({ length: 30 }, (_, i) => ({
        spanish: `c${i}`, nextReview: new Date(Date.now() - 1000).toISOString()
    }));

    let reviewXP = 0;
    for (let i = 0; i < 25; i++) {
        const res = Xp.recordReview({ reviews: 1 }, 'easy');
        if (res) reviewXP += res.amount;
    }
    assert.strictEqual(reviewXP, 40, 'SRS review XP must cap at 40 XP/day (easy=2 XP)');
    const today = Xp.xpData().history[Xp.getTodayString()];
    assert.strictEqual(today.reviewsDone, 25, 'reviewsDone continues incrementing past XP cap');
    console.log('[PASS] 3. SRS easy=2 XP and 40 XP/day cap');
}

// 4. Workshop practice XP + 40 XP/day cap + Exam cap (60 XP/day)
{
    resetState();
    global.srsDeck = Array.from({ length: 20 }, (_, i) => ({
        spanish: `c${i}`, nextReview: new Date(Date.now() - 1000).toISOString()
    }));

    assert.strictEqual(Xp.recordPractice('verbs', 3, 4), null, 'Sessions under 5 items earn no practice XP');
    let practiceXP = 0;
    for (let i = 0; i < 6; i++) {
        const res = Xp.recordPractice('verbs', 10, 10);
        if (res) practiceXP += res.amount;
    }
    assert.strictEqual(practiceXP, 40, 'Workshop practice XP caps at 40 XP/day');

    let examXP = 0;
    for (let i = 0; i < 3; i++) {
        const res = Xp.recordExam(35, 'CEFR Exam Prep');
        if (res) examXP += res.amount;
    }
    assert.strictEqual(examXP, 60, 'Exam XP caps at 60 XP/day');

    // Direct XP.award from drillers (e.g. grammar-driller, fr-grammar-studio) must also obey 40 XP/day practice cap
    resetState();
    const d1 = Xp.awardXP(25, 'fr-grammar-studio', 'French Grammar Studio', { silent: true });
    const d2 = Xp.awardXP(25, 'writing-studio', 'Writing Studio', { silent: true });
    const d3 = Xp.awardXP(20, 'speaking-driller', 'Speaking', { silent: true });
    assert.strictEqual(d1.amount, 25);
    assert.strictEqual(d2.amount, 15, 'Second direct practice award clamped to remaining 40/day cap');
    assert.strictEqual(d3, null, 'Third direct practice award returns null once 40/day cap is reached');
    assert.strictEqual(Xp.xpData().history[Xp.getTodayString()].drillsDone, 3, 'drillsDone still tracks sessions past cap');
    console.log('[PASS] 4. Workshop practice (direct & recordPractice) and Exam XP caps');
}

// 5. Per-course XP + global account total + Rank Tiers
{
    resetState();
    global.srsDeck = Array.from({ length: 20 }, (_, i) => ({
        spanish: `c${i}`, nextReview: new Date(Date.now() - 1000).toISOString()
    }));

    currentLang = 'es-latam';
    Xp.awardXP(120, 'grammar', 'ES work', { silent: true });
    currentLang = 'hu';
    Xp.awardXP(60, 'grammar', 'HU work', { silent: true });

    assert.strictEqual(Xp.getCourseXP('es-latam'), 120);
    assert.strictEqual(Xp.getCourseXP('hu'), 60);
    assert.strictEqual(Xp.xpData().total, 180, 'Account total combines all courses');
    assert.strictEqual(Xp.getRank('es-latam').rank, 2);
    assert.strictEqual(Xp.getRank('hu').rank, 1);
    assert.strictEqual(Xp.getRankTier(1), 'Foundations');
    assert.strictEqual(Xp.getRankTier(5), 'Steady Hand');
    assert.strictEqual(Xp.getRankTier(10), 'Conversant');
    assert.strictEqual(Xp.getRankTier(25), 'Scholar');
    console.log('[PASS] 5. Per-course XP isolation, global total, and rank tiers');
}

// 6. Weekly XP Goal presets
{
    resetState();
    assert.strictEqual(Xp.getWeeklyProgress().preset, 'steady');
    assert.strictEqual(Xp.getWeeklyProgress().target, 500);
    Xp.setWeeklyGoal('casual');
    Xp.awardXP(260, 'grammar', 'Study', { silent: true });
    const wk = Xp.getWeeklyProgress();
    assert.strictEqual(wk.preset, 'casual');
    assert.strictEqual(wk.target, 250);
    assert.strictEqual(wk.met, true);
    assert.strictEqual(wk.percent, 100);
    console.log('[PASS] 6. Weekly XP Goal presets and progress');
}

// 7. Earned Rest Days (1 per 7 streak days, max 2, auto-bridge yesterday)
{
    resetState();
    const today = new Date();
    const hist = {};
    // Seed 7 consecutive real streak days ending 2 days ago (days -8 .. -2), leaving yesterday (-1) missed!
    for (let offset = 2; offset <= 8; offset++) {
        const d = new Date(today);
        d.setDate(d.getDate() - offset);
        hist[Xp.dateString(d)] = {
            total: 35, grammar: 20, reading: 15,
            lessonsDone: 1, storiesDone: 1, reviewsDone: 0, reviewGoal: 20, reviewGoalMet: false
        };
    }
    // First simulate having earned 1 rest day at day -2
    localStorage.setItem('spanishApp_xp', JSON.stringify({
        version: 2,
        total: 245,
        courses: { 'es-latam': { total: 245, recovered: 0 } },
        history: hist,
        dailyNewWords: {},
        weeklyGoal: 'steady',
        restDays: { available: 1, usedDates: [], lastEarnedStreak: 7 }
    }));

    Xp.loadXP();
    const yest = new Date(today);
    yest.setDate(yest.getDate() - 1);
    const yestStr = Xp.dateString(yest);
    assert.strictEqual(Xp.isRestDay(yestStr), true, 'Yesterday should be auto-bridged by banked rest day');
    assert.strictEqual(Xp.getRestDays().available, 0, 'Banked rest day should be decremented to 0');
    assert.strictEqual(Xp.getStreak(today), 8, 'Streak should remain unbroken across bridged rest day (7 real + 1 rest)');
    console.log('[PASS] 7. Earned Rest Days auto-bridge and streak preservation');
}

// 8. Idempotent floor recovery for users zeroed by the legacy sync bug
{
    global.localStorage.clear();
    currentLang = 'es-latam';
    // Simulate a user with 5 completed lessons and 2 read stories, but 0 XP from the broken sync
    localStorage.setItem('es-latam:progress', JSON.stringify({
        'lesson.a1.01.01': true,
        'lesson.a1.01.02': true,
        'lesson.a1.01.03': true,
        'lesson.a1.01.04': true,
        'lesson.a1.01.05': true
    }));
    localStorage.setItem('es-latam:readStories', JSON.stringify(['story-1', 'story-2']));
    localStorage.setItem('spanishApp_xp', JSON.stringify({ xp: 0, history: {} }));

    Xp.loadXP();
    assert.strictEqual(Xp.getCourseXP('es-latam'), 130, 'Should recover 5*20 + 2*15 = 130 XP');
    assert.strictEqual(Xp.xpData().total, 130, 'Account total should reflect recovered XP');

    // Reloading again must be completely idempotent (0 additional delta)
    Xp.loadXP();
    assert.strictEqual(Xp.getCourseXP('es-latam'), 130, 'Floor recovery must never double-count');
    assert.strictEqual(Xp.xpData().total, 130, 'Account total must stay 130 on reload');
    console.log('[PASS] 8. Idempotent floor recovery restores missing XP without double-counting');
}

console.log('\nALL XP SYSTEM V2 TESTS PASSED!');
