// ============================================
// XP SYSTEM (v2)
// ============================================
// XP measures real study across lessons, reading, spaced repetition, Workshop
// drills, and exams. Per-course XP powers each language's Journey Rank, while
// an account-wide total drives the sidebar and weekly board. Daily caps keep
// review-tapping and replay-farming from dwarfing actual learning.
let xpData = {
    version: 2,
    total: 0,
    // courseCode -> { total, recovered }
    courses: {},
    // local YYYY-MM-DD -> { total, review, reading, grammar, practice, exam, bonus,
    //   reviewsDone, newWords, storiesDone, lessonsDone, drillsDone, replayXP,
    //   reviewGoal, reviewGoalMet, trioBonusAwarded, perfectBonusAwarded, byCourse }
    history: {},
    // local YYYY-MM-DD -> words first reviewed that day (capped at NEW_WORDS_DAILY_CAP)
    dailyNewWords: {},
    // Imported streak from previous app (e.g. Duolingo)
    importedStreak: null,
    // 'casual' | 'steady' | 'serious'
    weeklyGoal: 'steady',
    // Earned streak buffer: 1 earned per 7 consecutive real streak days, max 2 banked
    restDays: {
        available: 0,
        usedDates: [],
        lastEarnedStreak: 0
    }
};

// New words introduced in review per day (docs/srs-spec.md).
const NEW_WORDS_DAILY_CAP = 20;

// Base XP values
const REVIEW_XP = { again: 0, hard: 1, good: 2, easy: 2 };
const READING_XP = 15;
const GRAMMAR_XP = 20;
const LESSON_ACCURACY_85_BONUS = 5;
const LESSON_ACCURACY_100_BONUS = 10;
const REPLAY_XP = 5;
const DAILY_TRIO_BONUS_XP = 10;
const PERFECT_DAY_BONUS_XP = 15;

// Anti-farming daily caps (activities past the cap still count for FSRS/stats/streak)
const DAILY_REVIEW_XP_CAP = 40;
const DAILY_PRACTICE_XP_CAP = 40;
const DAILY_REPLAY_XP_CAP = 15;
const DAILY_EXAM_XP_CAP = 60;

const DAILY_GOALS = { reviews: 20, stories: 1, lessons: 1 };
const STREAK_ACTIVITIES_REQUIRED = 2;

const WEEKLY_GOALS = {
    casual: 250,
    steady: 500,
    serious: 1000
};

const DAILY_NEW_WORD_CAPS = {
    casual: 10,
    steady: 20,
    serious: 30
};

const REST_DAY_EARN_EVERY = 7;
const REST_DAY_MAX = 2;

const RANK_TIERS = [
    { min: 25, label: 'Scholar' },
    { min: 20, label: 'Craftsman' },
    { min: 15, label: 'Fluent Habit' },
    { min: 10, label: 'Conversant' },
    { min: 5,  label: 'Steady Hand' },
    { min: 1,  label: 'Foundations' }
];

const RATING_LABELS = { hard: 'Hard review', good: 'Good review', easy: 'Easy review' };

function activeCourseCode() {
    if (typeof Lang !== 'undefined' && typeof Lang.code === 'function') {
        return Lang.code() || 'es-latam';
    }
    return 'es-latam';
}

// Local calendar date (YYYY-MM-DD), never UTC — evening/morning study stays
// on the learner's own day rather than splitting across UTC midnight.
function dateString(date) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function getTodayString() {
    return dateString(new Date());
}

function defaultRestDays() {
    return { available: 0, usedDates: [], lastEarnedStreak: 0 };
}

function emptyDay() {
    return {
        total: 0,
        review: 0,
        reading: 0,
        grammar: 0,
        practice: 0,
        exam: 0,
        bonus: 0,
        reviewsDone: 0,
        newWords: 0,
        storiesDone: 0,
        lessonsDone: 0,
        drillsDone: 0,
        replayXP: 0,
        byCourse: {}
    };
}

function ensureCourseEntry(code) {
    const c = code || activeCourseCode();
    if (!xpData.courses || typeof xpData.courses !== 'object') xpData.courses = {};
    if (!xpData.courses[c] || typeof xpData.courses[c] !== 'object') {
        xpData.courses[c] = { total: 0, recovered: 0 };
    }
    return xpData.courses[c];
}

// Read-write: creates the day if it doesn't exist yet.
function dayEntry(dateStr) {
    if (!xpData.history[dateStr]) xpData.history[dateStr] = emptyDay();
    if (!xpData.history[dateStr].byCourse || typeof xpData.history[dateStr].byCourse !== 'object') {
        xpData.history[dateStr].byCourse = {};
    }
    return xpData.history[dateStr];
}

// Read-only: never writes an empty day into history.
function getDay(dateStr) {
    return xpData.history[dateStr] || emptyDay();
}

function _normalizeLoadedXP(parsed) {
    // Rescue legacy `.xp` field if a corrupted sync snapshot dropped `.total`.
    const rawTotal = Math.max(0, Number(parsed.total) || Number(parsed.xp) || 0);
    const courses = {};
    if (parsed.courses && typeof parsed.courses === 'object') {
        Object.keys(parsed.courses).forEach(code => {
            const c = parsed.courses[code];
            if (c && typeof c === 'object') {
                courses[code] = {
                    total: Math.max(0, Number(c.total) || 0),
                    recovered: Math.max(0, Number(c.recovered) || 0)
                };
            }
        });
    }

    const history = {};
    Object.keys(parsed.history || {}).forEach(date => {
        const value = parsed.history[date];
        if (typeof value === 'number') {
            history[date] = Object.assign(emptyDay(), { total: value });
        } else if (value && typeof value === 'object') {
            const d = Object.assign(emptyDay(), value);
            d.byCourse = (value.byCourse && typeof value.byCourse === 'object')
                ? Object.assign({}, value.byCourse)
                : {};
            history[date] = d;
        }
    });

    const rd = parsed.restDays && typeof parsed.restDays === 'object' ? parsed.restDays : {};
    const restDays = {
        available: Math.max(0, Math.min(REST_DAY_MAX, Number(rd.available) || 0)),
        usedDates: Array.isArray(rd.usedDates) ? Array.from(new Set(rd.usedDates)).sort() : [],
        lastEarnedStreak: Math.max(0, Number(rd.lastEarnedStreak) || 0)
    };

    const weeklyGoal = WEEKLY_GOALS[parsed.weeklyGoal] ? parsed.weeklyGoal : 'steady';

    const out = {
        version: 2,
        total: rawTotal,
        courses: courses,
        history: history,
        dailyNewWords: (parsed.dailyNewWords && typeof parsed.dailyNewWords === 'object') ? parsed.dailyNewWords : {},
        importedStreak: parsed.importedStreak || null,
        weeklyGoal: weeklyGoal,
        restDays: restDays
    };

    // Migrate v1 total into active course if courses map is empty.
    if (out.total > 0 && Object.keys(out.courses).length === 0) {
        out.courses[activeCourseCode()] = { total: out.total, recovered: 0 };
    }

    return out;
}

function loadXP() {
    const saved = localStorage.getItem('spanishApp_xp');
    if (!saved) {
        xpData = {
            version: 2,
            total: 0,
            courses: {},
            history: {},
            dailyNewWords: {},
            importedStreak: null,
            weeklyGoal: 'steady',
            restDays: defaultRestDays()
        };
    } else {
        try {
            const parsed = JSON.parse(saved);
            if (parsed && typeof parsed === 'object') {
                xpData = _normalizeLoadedXP(parsed);
            }
        } catch (error) {
            console.warn('Corrupted XP storage, resetting to defaults:', error);
        }
    }

    reconcileRecoveredXP();
    evaluateRestDays();
}

function saveXP(opts) {
    try {
        localStorage.setItem('spanishApp_xp', JSON.stringify(xpData));
    } catch (e) {}
    updateXPHeader();
    if (!(opts && opts.skipSync) && typeof Sync !== 'undefined' && Sync.scheduleAutoSave) {
        Sync.scheduleAutoSave();
    }
}

// ============================================
// IDEMPOTENT FLOOR RECOVERY
// ============================================
// Restores baseline XP for learners whose total was zeroed by the legacy
// sync merge bug. Computes a floor from completed lessons (20 XP) + read
// stories (15 XP) per course and tops up only if recorded course XP is lower.
function _courseStorageItem(courseCode, name) {
    const active = activeCourseCode();
    if (courseCode === active && typeof Lang !== 'undefined' && typeof Lang.key === 'function') {
        const v = localStorage.getItem(Lang.key(name));
        if (v !== null) return v;
    }
    return localStorage.getItem(`${courseCode}:${name}`);
}

function _knownCoursesForRecovery() {
    const set = new Set([activeCourseCode()]);
    if (typeof Lang !== 'undefined' && typeof Lang.available === 'function') {
        (Lang.available() || []).forEach(c => { if (c) set.add(c); });
    }
    Object.keys(xpData.courses || {}).forEach(c => { if (c) set.add(c); });
    return Array.from(set);
}

function reconcileRecoveredXP() {
    if (typeof localStorage === 'undefined') return 0;
    let totalDelta = 0;

    _knownCoursesForRecovery().forEach(course => {
        let completedLessons = 0;
        let readStories = 0;

        try {
            const progRaw = _courseStorageItem(course, 'progress');
            if (progRaw) {
                const prog = JSON.parse(progRaw);
                if (prog && typeof prog === 'object' && !Array.isArray(prog)) {
                    completedLessons = Object.keys(prog).filter(k => prog[k]).length;
                }
            }
        } catch (e) {}

        try {
            const storiesRaw = _courseStorageItem(course, 'readStories');
            if (storiesRaw) {
                const stories = JSON.parse(storiesRaw);
                if (Array.isArray(stories)) readStories = stories.length;
            }
        } catch (e) {}

        const floor = completedLessons * GRAMMAR_XP + readStories * READING_XP;
        if (floor <= 0) return;

        const entry = ensureCourseEntry(course);
        if (entry.total < floor) {
            const delta = floor - entry.total;
            entry.total += delta;
            entry.recovered = (entry.recovered || 0) + delta;
            xpData.total += delta;
            totalDelta += delta;
        }
    });

    if (totalDelta > 0) {
        saveXP();
    }
    return totalDelta;
}

// ============================================
// NEW WORD CAP
// ============================================
function getDailyNewWords(dateStr) {
    return xpData.dailyNewWords[dateStr] || 0;
}

// A word counts against the cap when it is first reviewed, not when it is
// added (rateCard() in engine/srs.js; newCardsLeftToday() reads the cap).
function recordNewWord() {
    const today = getTodayString();
    if (!xpData.dailyNewWords[today]) {
        xpData.dailyNewWords[today] = 0;
    }
    xpData.dailyNewWords[today]++;
    saveXP();
}

// ============================================
// RANK & TIERS
// ============================================
// Escalating thresholds (100, 300, 600, 1000, 1500...): early ranks arrive
// within days, later ones reward sustained study. Never called a "level" in
// the UI so it stays distinct from CEFR A1-C1.
const RANK_STEP = 100;

function rankThreshold(rank) {
    const n = rank - 1;
    return RANK_STEP * n * (n + 1) / 2;
}

function rankForXP(xp) {
    let rank = 1;
    while (rankThreshold(rank + 1) <= xp) rank++;
    return rank;
}

function getRankTier(rank) {
    const r = Math.max(1, Number(rank) || 1);
    for (let i = 0; i < RANK_TIERS.length; i++) {
        if (r >= RANK_TIERS[i].min) return RANK_TIERS[i].label;
    }
    return RANK_TIERS[RANK_TIERS.length - 1].label;
}

function getCourseXP(courseCode) {
    const c = courseCode || activeCourseCode();
    return (xpData.courses && xpData.courses[c]) ? (xpData.courses[c].total || 0) : 0;
}

function getCourseXPMap() {
    const out = {};
    Object.keys(xpData.courses || {}).forEach(c => {
        const val = xpData.courses[c] ? (xpData.courses[c].total || 0) : 0;
        if (val > 0) out[c] = val;
    });
    return out;
}

// Pass a courseCode for course-specific Rank (Journey), or omit / pass 'all'
// for account-wide Rank (sidebar & weekly board).
function getRank(courseCode) {
    const xp = (courseCode && courseCode !== 'all') ? getCourseXP(courseCode) : xpData.total;
    const rank = rankForXP(xp);
    const floor = rankThreshold(rank);
    const ceiling = rankThreshold(rank + 1);
    return {
        rank: rank,
        tier: getRankTier(rank),
        xp: xp,
        xpIntoRank: xp - floor,
        xpForNextRank: ceiling - floor,
        percent: Math.round(((xp - floor) / (ceiling - floor)) * 100)
    };
}

// ============================================
// WEEKLY GOAL
// ============================================
function getWeeklyGoalPreset() {
    return WEEKLY_GOALS[xpData.weeklyGoal] ? xpData.weeklyGoal : 'steady';
}

function getDailyNewWordCap() {
    const preset = getWeeklyGoalPreset();
    return DAILY_NEW_WORD_CAPS[preset] || NEW_WORDS_DAILY_CAP;
}

function setWeeklyGoal(preset) {
    if (!WEEKLY_GOALS[preset]) return false;
    xpData.weeklyGoal = preset;
    saveXP();
    return true;
}

function getWeeklyProgress(nowDate) {
    const today = nowDate instanceof Date ? new Date(nowDate) : new Date();
    // Monday-start local week (getDay(): Sun=0, Mon=1 .. Sat=6)
    const dow = today.getDay();
    const daysSinceMonday = dow === 0 ? 6 : dow - 1;
    let earned = 0;
    for (let i = 0; i <= daysSinceMonday; i++) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const rec = xpData.history[dateString(d)];
        if (rec) earned += rec.total || 0;
    }
    const preset = getWeeklyGoalPreset();
    const target = WEEKLY_GOALS[preset];
    return {
        earned: earned,
        target: target,
        preset: preset,
        percent: Math.min(100, Math.round((earned / target) * 100)),
        met: earned >= target
    };
}

// ============================================
// AWARDING
// ============================================
const VALID_SOURCES = new Set(['review', 'reading', 'grammar', 'practice', 'exam', 'bonus']);

function _normalizeSource(source) {
    if (VALID_SOURCES.has(source)) return source;
    if (source === 'exam-prep' || source === 'ccse-exam' || source === 'cultural-exam' || source === 'level-test' || source === 'diagnostic') {
        return 'exam';
    }
    return 'practice';
}

function awardXP(amount, source, reason, opts) {
    if (!amount || amount <= 0) return null;
    const options = opts || {};
    const course = options.course || activeCourseCode();
    const bucket = _normalizeSource(source);

    const day = dayEntry(getTodayString());
    let granted = amount;
    if (bucket === 'practice') {
        if (!options.skipDrillCount) day.drillsDone = (day.drillsDone || 0) + 1;
        const room = Math.max(0, DAILY_PRACTICE_XP_CAP - (day.practice || 0));
        granted = Math.min(amount, room);
        if (granted <= 0) {
            saveXP();
            return null;
        }
    } else if (bucket === 'exam') {
        const room = Math.max(0, DAILY_EXAM_XP_CAP - (day.exam || 0));
        granted = Math.min(amount, room);
        if (granted <= 0) return null;
    }

    const rankBefore = rankForXP(xpData.total);
    const courseRankBefore = rankForXP(getCourseXP(course));

    day.total += granted;
    if (typeof day[bucket] === 'number') day[bucket] += granted;
    day.byCourse[course] = (day.byCourse[course] || 0) + granted;

    const courseEntry = ensureCourseEntry(course);
    courseEntry.total += granted;
    xpData.total += granted;

    const rankInfo = getRank();
    const courseRankInfo = getRank(course);
    const rankedUp = rankInfo.rank > rankBefore;
    const courseRankedUp = courseRankInfo.rank > courseRankBefore;

    saveXP();
    const displayReason = reason || (typeof source === 'string' ? source.replace(/[-_]/g, ' ') : 'Practice');

    if (!options.silent) {
        if (rankedUp || courseRankedUp) {
            if (bucket !== 'grammar' && typeof Sound !== 'undefined' && typeof Sound.complete === 'function') {
                Sound.complete();
            }
            pulseRankBadges();
            showRankUpNotification(courseRankedUp ? courseRankInfo : rankInfo, granted, displayReason);
        } else {
            showXPNotification(granted, displayReason);
        }
    }

    return {
        amount: granted,
        source: bucket,
        rankedUp: rankedUp || courseRankedUp,
        rankBefore,
        rankAfter: rankInfo.rank,
        rankInfo,
        courseRankInfo
    };
}

function _checkDailyBonuses() {
    const today = getTodayString();
    const day = dayEntry(today);
    const activities = getDailyActivities(today);
    let bonusAwarded = 0;

    if (activities.keepsStreak && !day.trioBonusAwarded) {
        day.trioBonusAwarded = true;
        awardXP(DAILY_TRIO_BONUS_XP, 'bonus', 'Daily Trio complete');
        bonusAwarded += DAILY_TRIO_BONUS_XP;
    }
    if (activities.perfect && !day.perfectBonusAwarded) {
        day.perfectBonusAwarded = true;
        awardXP(PERFECT_DAY_BONUS_XP, 'bonus', 'Perfect day');
        bonusAwarded += PERFECT_DAY_BONUS_XP;
    }

    evaluateRestDays();
    return bonusAwarded;
}

// Call before the card is rescheduled — "new" means it has no reviews yet.
function recordReview(card, rating) {
    const day = dayEntry(getTodayString());
    day.reviewsDone++;

    // A word counts as learned on its first successful review, not when it
    // was added to the deck.
    if (!card.reviews && rating !== 'again') day.newWords++;

    const base = REVIEW_XP[rating] || 0;
    const remainingCap = Math.max(0, DAILY_REVIEW_XP_CAP - (day.review || 0));
    const amount = Math.min(base, remainingCap);

    let res = null;
    if (amount > 0) {
        res = awardXP(amount, 'review', RATING_LABELS[rating]);
    } else {
        saveXP();
    }
    _checkDailyBonuses();
    return res;
}

function recordStoryCompleted(isFirstTime) {
    const day = dayEntry(getTodayString());
    day.storiesDone++;
    let res = null;
    if (isFirstTime) {
        res = awardXP(READING_XP, 'reading', 'Story complete');
    } else {
        const room = Math.max(0, DAILY_REPLAY_XP_CAP - (day.replayXP || 0));
        const amt = Math.min(REPLAY_XP, room);
        if (amt > 0) {
            day.replayXP = (day.replayXP || 0) + amt;
            res = awardXP(amt, 'reading', 'Story re-read');
        } else {
            saveXP();
        }
    }
    const bonusAwarded = _checkDailyBonuses();
    if (res) res.bonusAwarded = bonusAwarded;
    return res;
}

function recordLessonCompleted(isFirstTime, accuracy) {
    const day = dayEntry(getTodayString());
    day.lessonsDone++;
    let res = null;
    let accuracyBonus = 0;

    if (isFirstTime) {
        if (typeof accuracy === 'number') {
            if (accuracy >= 100) accuracyBonus = LESSON_ACCURACY_100_BONUS;
            else if (accuracy >= 85) accuracyBonus = LESSON_ACCURACY_85_BONUS;
        }
        const totalAmt = GRAMMAR_XP + accuracyBonus;
        const label = accuracyBonus >= LESSON_ACCURACY_100_BONUS
            ? 'Lesson complete · 100%'
            : accuracyBonus > 0
                ? 'Lesson complete · high accuracy'
                : 'Lesson complete';
        res = awardXP(totalAmt, 'grammar', label);
    } else {
        const room = Math.max(0, DAILY_REPLAY_XP_CAP - (day.replayXP || 0));
        const amt = Math.min(REPLAY_XP, room);
        if (amt > 0) {
            day.replayXP = (day.replayXP || 0) + amt;
            res = awardXP(amt, 'grammar', 'Lesson review');
        } else {
            saveXP();
        }
    }

    const bonusAwarded = _checkDailyBonuses();
    if (res) {
        res.accuracyBonus = accuracyBonus;
        res.bonusAwarded = bonusAwarded;
    } else if (bonusAwarded > 0) {
        res = { amount: 0, accuracyBonus: 0, bonusAwarded };
    }
    return res;
}

// Workshop drills (called from DrillHistory.record and other drillers).
function recordPractice(drillerId, correct, total) {
    if (!total || total < 5) return null;
    const day = dayEntry(getTodayString());
    day.drillsDone = (day.drillsDone || 0) + 1;

    const acc = Math.max(0, Math.min(1, (correct || 0) / total));
    const raw = Math.min(15, Math.max(6, Math.round(total * 0.6 + acc * 6)));
    const room = Math.max(0, DAILY_PRACTICE_XP_CAP - (day.practice || 0));
    const amt = Math.min(raw, room);

    let res = null;
    if (amt > 0) {
        const label = drillerId ? `Practice · ${String(drillerId).replace(/[-_]/g, ' ')}` : 'Workshop practice';
        res = awardXP(amt, 'practice', label, { skipDrillCount: true });
    } else {
        saveXP();
    }
    _checkDailyBonuses();
    return res;
}

// Exams, Level Tests, Placement Diagnostic — routed into `exam` bucket with daily cap.
function recordExam(amount, reason) {
    if (!amount || amount <= 0) return null;
    const day = dayEntry(getTodayString());
    const room = Math.max(0, DAILY_EXAM_XP_CAP - (day.exam || 0));
    const amt = Math.min(amount, room);
    if (amt <= 0) return null;
    const res = awardXP(amt, 'exam', reason || 'Exam practice');
    _checkDailyBonuses();
    return res;
}

function _escXP(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showXPNotification(amount, reason) {
    if (typeof document === 'undefined' || !document.body) return;
    const notif = document.createElement('div');
    notif.className = 'xp-toast';
    notif.setAttribute('role', 'status');
    notif.setAttribute('aria-live', 'polite');
    const sign = amount > 0 ? '+' : '';
    const cleanReason = _escXP(reason);
    notif.innerHTML = `<strong>${sign}${amount} XP</strong><span class="xp-toast-sep">·</span><span>${cleanReason}</span>`;
    document.body.appendChild(notif);
    setTimeout(() => notif.remove(), 2000);
}

function showRankUpNotification(rankInfo, amount, reason) {
    if (typeof document === 'undefined' || !document.body) return;
    const notif = document.createElement('div');
    notif.className = 'xp-toast xp-toast-rankup';
    notif.setAttribute('role', 'status');
    notif.setAttribute('aria-live', 'polite');
    const sign = amount > 0 ? '+' : '';
    const cleanReason = _escXP(reason);
    const iconHtml = (typeof Art !== 'undefined' && typeof Art.icon === 'function')
        ? `<span class="xp-toast-rank-icon">${Art.icon('flag')}</span>`
        : '';
    const xpRemaining = Math.max(0, rankInfo.xpForNextRank - rankInfo.xpIntoRank);
    const tierSuffix = rankInfo.tier ? ` · ${_escXP(rankInfo.tier)}` : '';
    notif.innerHTML = `
        ${iconHtml}
        <span class="xp-toast-rank-body">
            <strong>Rank ${rankInfo.rank} reached${tierSuffix}</strong>
            <span class="xp-toast-rank-sub">${sign}${amount} XP · ${cleanReason} · ${xpRemaining} XP to Rank ${rankInfo.rank + 1}</span>
        </span>
    `;
    document.body.appendChild(notif);
    setTimeout(() => notif.remove(), 4000);
}

function pulseRankBadges() {
    if (typeof document === 'undefined') return;
    ['header-xp', 'nav-xp'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove('is-rank-up');
        void el.offsetWidth;
        el.classList.add('is-rank-up');
        setTimeout(() => el.classList.remove('is-rank-up'), 1800);
    });
}

function renderRankUpCard(rankAfter) {
    const info = (typeof getRank === 'function') ? getRank(activeCourseCode()) : null;
    const rankNum = rankAfter != null ? rankAfter : (info ? info.rank : 1);
    const tier = getRankTier(rankNum);
    const iconHtml = (typeof Art !== 'undefined' && typeof Art.icon === 'function')
        ? `<div class="rank-up-card-icon">${Art.icon('flag')}</div>`
        : '';
    const xpRemaining = info ? Math.max(0, info.xpForNextRank - info.xpIntoRank) : null;
    const metaHtml = info
        ? `<p class="rank-up-card-meta">${info.xp.toLocaleString()} XP · ${xpRemaining} XP to Rank ${rankNum + 1}</p>`
        : '';
    return `
        <div class="rank-up-card lsn-summary-milestone review-summary-milestone" role="status">
            ${iconHtml}
            <div class="rank-up-card-content">
                <p class="rank-up-card-eyebrow">${tier}</p>
                <p class="rank-up-card-title">Rank ${rankNum} reached.</p>
                ${metaHtml}
            </div>
        </div>
    `;
}

// ============================================
// DAILY ACTIVITIES, REST DAYS & STREAK
// ============================================
function getCardsDueCount() {
    if (typeof countDueToday === 'function') return countDueToday();
    const deck = (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) ? srsDeck : [];
    if (!deck.length) return 0;
    const now = Date.now();
    let due = 0;
    deck.forEach(card => {
        if (!card.nextReview) { due++; return; }
        const at = new Date(card.nextReview).getTime();
        if (at <= now) due++;
    });
    return due;
}

function getDailyActivities(dateStr) {
    const isToday = !dateStr || dateStr === getTodayString();
    const day = isToday ? dayEntry(getTodayString()) : getDay(dateStr);

    let reviewGoal = DAILY_GOALS.reviews;
    let reviewDone = false;

    if (isToday) {
        const remainingDue = getCardsDueCount();
        const reviewsDone = day.reviewsDone || 0;
        reviewGoal = Math.min(DAILY_GOALS.reviews, reviewsDone + remainingDue);
        reviewDone = !!day.reviewGoalMet || (reviewsDone >= reviewGoal);
        day.reviewGoal = reviewGoal;
        if (reviewDone && reviewGoal > 0) day.reviewGoalMet = true;
    } else {
        if (day.reviewGoalMet !== undefined) {
            reviewDone = !!day.reviewGoalMet;
            reviewGoal = day.reviewGoal != null ? day.reviewGoal : DAILY_GOALS.reviews;
        } else {
            reviewGoal = day.reviewGoal != null ? day.reviewGoal : DAILY_GOALS.reviews;
            reviewDone = (day.reviewsDone || 0) >= reviewGoal;
        }
    }

    const allLevelRead = (typeof Reader !== 'undefined' && typeof Reader.allStoriesReadInCurrentLevel === 'function')
        ? Reader.allStoriesReadInCurrentLevel()
        : false;

    const list = [
        {
            key: 'review',
            icon: 'decks',
            label: 'Review',
            count: day.reviewsDone || 0,
            goal: reviewGoal,
            done: reviewDone,
            nothingDue: (day.reviewsDone || 0) === 0 && reviewGoal === 0
        },
        {
            key: 'reading',
            icon: 'reader',
            label: 'Read',
            count: day.storiesDone || 0,
            goal: DAILY_GOALS.stories,
            done: (day.storiesDone || 0) >= DAILY_GOALS.stories,
            reReadsCount: allLevelRead
        },
        {
            key: 'learn',
            icon: 'lessons',
            label: 'Learn',
            count: day.lessonsDone || 0,
            goal: DAILY_GOALS.lessons,
            done: (day.lessonsDone || 0) >= DAILY_GOALS.lessons
        }
    ];

    const completed = list.filter(activity => activity.done).length;

    return {
        list: list,
        completed: completed,
        perfect: completed === list.length,
        keepsStreak: completed >= STREAK_ACTIVITIES_REQUIRED
    };
}

function isRestDay(dateStr) {
    const rd = xpData && xpData.restDays;
    return !!(rd && Array.isArray(rd.usedDates) && rd.usedDates.includes(dateStr));
}

function isStreakDay(dateStr) {
    return getDailyActivities(dateStr).keepsStreak || isRestDay(dateStr);
}

function getRestDays() {
    if (!xpData.restDays || typeof xpData.restDays !== 'object') {
        xpData.restDays = defaultRestDays();
    }
    return {
        available: xpData.restDays.available || 0,
        max: REST_DAY_MAX,
        usedDates: (xpData.restDays.usedDates || []).slice(),
        earnEvery: REST_DAY_EARN_EVERY
    };
}

// Auto-bridges yesterday with a banked rest day if the learner missed only
// yesterday after an active day, and awards +1 rest day (up to REST_DAY_MAX)
// each time the learner's consecutive real-study streak crosses a 7-day mark.
function evaluateRestDays(nowDate) {
    if (!xpData.restDays || typeof xpData.restDays !== 'object') {
        xpData.restDays = defaultRestDays();
    }
    const rd = xpData.restDays;
    const today = nowDate instanceof Date ? new Date(nowDate) : new Date();
    let changed = false;

    const yesterdayDate = new Date(today);
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayStr = dateString(yesterdayDate);

    const dayBeforeDate = new Date(today);
    dayBeforeDate.setDate(dayBeforeDate.getDate() - 2);
    const dayBeforeStr = dateString(dayBeforeDate);

    if (
        rd.available > 0 &&
        !getDailyActivities(yesterdayStr).keepsStreak &&
        !rd.usedDates.includes(yesterdayStr) &&
        isStreakDay(dayBeforeStr)
    ) {
        rd.usedDates.push(yesterdayStr);
        rd.usedDates.sort();
        rd.available = Math.max(0, rd.available - 1);
        changed = true;
    }

    // Count real (non-rest) streak days in the current unbroken run.
    let offset = isStreakDay(dateString(today)) ? 0 : 1;
    let realDays = 0;
    for (;;) {
        const d = new Date(today);
        d.setDate(d.getDate() - offset);
        const key = dateString(d);
        if (getDailyActivities(key).keepsStreak) {
            realDays++;
        } else if (!isRestDay(key)) {
            break;
        }
        offset++;
        if (offset > 3650) break;
    }

    if (realDays === 0 && rd.lastEarnedStreak > 0) {
        rd.lastEarnedStreak = 0;
        changed = true;
    } else {
        const milestone = Math.floor(realDays / REST_DAY_EARN_EVERY) * REST_DAY_EARN_EVERY;
        if (milestone > rd.lastEarnedStreak) {
            const newlyEarned = Math.floor((milestone - rd.lastEarnedStreak) / REST_DAY_EARN_EVERY);
            rd.available = Math.min(REST_DAY_MAX, rd.available + newlyEarned);
            rd.lastEarnedStreak = milestone;
            changed = true;
        }
    }

    if (changed) saveXP({ skipSync: false });
    return changed;
}

function getImportedStreak() {
    return (xpData && xpData.importedStreak && typeof xpData.importedStreak.days === 'number')
        ? xpData.importedStreak.days
        : 0;
}

function importStreak(days) {
    const count = parseInt(days, 10);
    if (isNaN(count) || count < 0) return false;
    xpData.importedStreak = {
        days: count,
        importedAt: getTodayString()
    };
    saveXP();
    return true;
}

function getStreak(nowDate) {
    const today = nowDate instanceof Date ? new Date(nowDate) : new Date();
    let offset = isStreakDay(dateString(today)) ? 0 : 1;
    let streak = 0;

    for (;;) {
        const day = new Date(today);
        day.setDate(day.getDate() - offset);
        if (!isStreakDay(dateString(day))) break;
        streak++;
        offset++;
        if (offset > 3650) break;
    }

    const imported = getImportedStreak();
    if (imported > 0 && xpData.importedStreak) {
        const importedDate = xpData.importedStreak.importedAt || xpData.importedStreak.date;
        const todayStr = dateString(today);
        if (importedDate === todayStr) {
            streak += imported;
        } else if (streak > 0) {
            streak += imported;
        }
    }

    return streak;
}

function getPerfectDays() {
    return Object.keys(xpData.history)
        .filter(date => getDailyActivities(date).perfect)
        .length;
}

function getSourceBreakdown(windowDays) {
    const totals = { grammar: 0, reading: 0, review: 0, practice: 0, exam: 0, bonus: 0 };
    const cutoff = windowDays ? (() => {
        const d = new Date();
        d.setDate(d.getDate() - (windowDays - 1));
        return dateString(d);
    })() : null;

    Object.keys(xpData.history).forEach(date => {
        if (cutoff && date < cutoff) return;
        const day = xpData.history[date];
        if (!day || typeof day !== 'object') return;
        Object.keys(totals).forEach(k => {
            totals[k] += Number(day[k]) || 0;
        });
    });
    return totals;
}

function getStats() {
    let reviewsCompleted = 0;
    let storiesCompleted = 0;
    let lessonsCompleted = 0;
    let drillsCompleted = 0;
    let newWordsLearned = 0;

    Object.keys(xpData.history).forEach(date => {
        const day = xpData.history[date];
        reviewsCompleted += day.reviewsDone || 0;
        storiesCompleted += day.storiesDone || 0;
        lessonsCompleted += day.lessonsDone || 0;
        drillsCompleted += day.drillsDone || 0;
        newWordsLearned += day.newWords || 0;
    });

    return {
        totalXP: xpData.total,
        courseXP: getCourseXP(activeCourseCode()),
        reviewsCompleted: reviewsCompleted,
        storiesCompleted: storiesCompleted,
        lessonsCompleted: lessonsCompleted,
        drillsCompleted: drillsCompleted,
        newWordsLearned: newWordsLearned,
        perfectDays: getPerfectDays(),
        currentStreak: getStreak(),
        monthlyConsistency: getConsistency(30),
        weekly: getWeeklyProgress(),
        restDays: getRestDays(),
        sources: getSourceBreakdown()
    };
}

function getConsistency(windowDays) {
    windowDays = windowDays || 30;
    const today = new Date();
    let activeDays = 0;

    for (let i = 0; i < windowDays; i++) {
        const day = new Date(today);
        day.setDate(day.getDate() - i);
        if (isStreakDay(dateString(day))) activeDays++;
    }

    return {
        activeDays: activeDays,
        windowDays: windowDays,
        percent: Math.round((activeDays / windowDays) * 100)
    };
}

// ============================================
// HEADER
// ============================================
function updateXPHeader() {
    if (typeof document === 'undefined') return;
    const todayXP = getDay(getTodayString()).total || 0;
    const weekly = getWeeklyProgress();

    const xpEl = document.getElementById('header-xp');
    if (xpEl) {
        xpEl.textContent = `+${todayXP} XP today · ${weekly.earned} / ${weekly.target} wk`;
    }

    const activities = getDailyActivities();

    const trioStatusEl = document.getElementById('daily-trio-status');
    if (trioStatusEl) {
        if (activities.perfect) {
            trioStatusEl.textContent = 'Daily Trio complete · Perfect day';
        } else if (activities.keepsStreak) {
            trioStatusEl.textContent = 'Daily Trio: 2 of 3 complete · Streak preserved';
        } else {
            trioStatusEl.textContent = `Daily Trio: ${activities.completed} of 3 complete · 2 needed for streak`;
        }
    }

    const listEl = document.getElementById('daily-activities');
    if (listEl) {
        listEl.innerHTML = activities.list.map(activity => {
            const mark = activity.done ? '✓'
                : activity.goal > 1 ? activity.count + '/' + activity.goal
                : '✗';
            const iconHtml = (typeof Art !== 'undefined') ? Art.icon(activity.icon) : '';
            let tooltip = '';
            if (activity.nothingDue) {
                tooltip = ' title="Nothing due"';
            } else if (activity.key === 'reading' && activity.reReadsCount) {
                tooltip = ' title="Re-reads count toward your streak"';
            }
            return `
                <button class="daily-activity${activity.done ? ' is-done' : ''}" data-trio-activity="${activity.key}" type="button"${tooltip}>
                    <span class="daily-activity-icon">${iconHtml}</span>
                    <span class="daily-activity-label">${activity.label}</span>
                    <span class="daily-activity-mark">${mark}</span>
                </button>
            `;
        }).join('');
    }

    const streakEl = document.getElementById('header-streak');
    if (streakEl) {
        const streak = getStreak();
        const perfect = getPerfectDays();
        const parts = [];

        parts.push(streak > 0 ? streak + '-day streak' : 'No streak yet');
        if (perfect > 0) parts.push(perfect + ' perfect');

        streakEl.textContent = parts.join(' · ');
        streakEl.style.color = streak > 0 ? 'var(--text)' : 'var(--muted)';
    }

    const navXpEl = document.getElementById('nav-xp');
    if (navXpEl) {
        const r = getRank(activeCourseCode());
        navXpEl.textContent = `Rank ${r.rank} · ${r.xp.toLocaleString()} XP`;
    }

    const navStreakEl = document.getElementById('nav-streak');
    if (navStreakEl) {
        const streak = getStreak();
        navStreakEl.textContent = streak > 0 ? `${streak}-day streak` : 'No streak yet';
    }
}

const XP = {
    award: (amount, source, reason, opts) => awardXP(amount, source, reason, opts),
    recordPractice,
    recordExam,
    getRank,
    getRankTier,
    getCourseXP,
    getCourseXPMap,
    getWeeklyProgress,
    setWeeklyGoal,
    getDailyNewWordCap,
    importStreak,
    getImportedStreak,
    getRestDays,
    evaluateRestDays,
    reconcileRecoveredXP,
    getSourceBreakdown,
    getStreak,
    isRestDay,
    dateString,
    renderRankUpCard,
    updateHeader: updateXPHeader,
    WEEKLY_GOALS,
    DAILY_NEW_WORD_CAPS,
    data: () => xpData
};

if (typeof window !== 'undefined') {
    window.XP = XP;
    window.renderRankUpCard = renderRankUpCard;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        XP,
        awardXP,
        getRank,
        getRankTier,
        getCourseXP,
        getCourseXPMap,
        getWeeklyProgress,
        setWeeklyGoal,
        getDailyNewWordCap,
        importStreak,
        getImportedStreak,
        getRestDays,
        evaluateRestDays,
        reconcileRecoveredXP,
        getSourceBreakdown,
        getStreak,
        isStreakDay,
        isRestDay,
        dateString,
        getTodayString,
        renderRankUpCard,
        updateXPHeader,
        getDailyActivities,
        getCardsDueCount,
        recordLessonCompleted,
        recordStoryCompleted,
        recordReview,
        recordPractice,
        recordExam,
        loadXP,
        saveXP,
        getStats,
        WEEKLY_GOALS,
        DAILY_NEW_WORD_CAPS,
        xpData: () => xpData
    };
}
