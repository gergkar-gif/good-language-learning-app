// ============================================
// XP SYSTEM
// ============================================
// XP is deliberately small. A normal day lands around 30-100 and a heavy
// day around 150 — see the calibration note above DAILY_GOALS. Nothing is
// paid for time spent, and nothing is paid for adding a word: a new word
// earns its keep only when it is successfully reviewed.
let xpData = {
    total: 0,
    // date -> { total, review, reading, grammar, reviewsDone, newWords,
    //           storiesDone, lessonsDone }
    history: {},
    // date -> words added that day, which is what the cap below limits
    dailyNewWords: {},
    // Imported streak from previous app (e.g. Duolingo)
    importedStreak: null
};

// New words introduced in review per day (docs/srs-spec.md).
const NEW_WORDS_DAILY_CAP = 20;

const REVIEW_XP = { again: 0, hard: 1, good: 2, easy: 3 };
const READING_XP = 15;
const GRAMMAR_XP = 20;

// Doing exactly the three daily activities is 20 reviews (~40 XP at a
// typical mix of ratings) + one story (15) + one lesson (20) = ~75 XP.
// Reviews only, or a lighter day, sits near 30-40; a heavy day of 40
// reviews plus a story and two lessons reaches ~150.
const DAILY_GOALS = { reviews: 20, stories: 1, lessons: 1 };
const STREAK_ACTIVITIES_REQUIRED = 2;

const RATING_LABELS = { hard: 'Hard review', good: 'Good review', easy: 'Easy review' };

function dateString(date) {
    return date.toISOString().split('T')[0];
}

function getTodayString() {
    return dateString(new Date());
}

function emptyDay() {
    return {
        total: 0,
        review: 0,
        reading: 0,
        grammar: 0,
        reviewsDone: 0,
        newWords: 0,
        storiesDone: 0,
        lessonsDone: 0
    };
}

// Read-write: creates the day if it doesn't exist yet.
function dayEntry(dateStr) {
    if (!xpData.history[dateStr]) xpData.history[dateStr] = emptyDay();
    return xpData.history[dateStr];
}

// Read-only: never writes an empty day into history.
function getDay(dateStr) {
    return xpData.history[dateStr] || emptyDay();
}

function loadXP() {
    const saved = localStorage.getItem('spanishApp_xp');
    if (!saved) {
        xpData = {
            total: 0,
            history: {},
            dailyNewWords: {},
            importedStreak: null
        };
        return;
    }

    try {
        const parsed = JSON.parse(saved);
        if (!parsed || typeof parsed !== 'object') return;
        xpData = {
            total: parsed.total || 0,
            history: {},
            dailyNewWords: parsed.dailyNewWords || {},
            importedStreak: parsed.importedStreak || null
        };

        // The first version stored a bare XP number per day. Keep the total and
        // leave the breakdown at zero — it was never recorded, so inventing a
        // split would be worse than admitting we don't have one.
        Object.keys(parsed.history || {}).forEach(date => {
            const value = parsed.history[date];
            xpData.history[date] = typeof value === 'number'
                ? Object.assign(emptyDay(), { total: value })
                : Object.assign(emptyDay(), value);
        });
    } catch (error) {
        console.warn('Corrupted XP storage, resetting to defaults:', error);
    }
}

function saveXP() {
    localStorage.setItem('spanishApp_xp', JSON.stringify(xpData));
    updateXPHeader();
    if (typeof Sync !== 'undefined' && Sync.scheduleAutoSave) {
        Sync.scheduleAutoSave();
    }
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
// RANK
// ============================================
// A cosmetic reading of the same XP total, not a second currency — nothing
// unlocks at a rank, it's a different lens on the one honest number this
// app already keeps. Escalating thresholds (100, 300, 600, 1000, 1500...)
// rather than a flat "every 100 XP": early ranks come in a couple of days
// at the normal-day pace this file's own calibration comment describes,
// later ones take real sustained effort, so the count never turns into
// daily noise once totals get large. Purely numeric ("Rank 4") rather than
// named tiers — naming dozens of tiers would be more decoration than the
// rest of this app allows itself, and the number already carries the
// meaning on its own.
//
// Deliberately distinct from this app's other "level" — A1/A2/B1/B2/C1,
// the CEFR course levels shown throughout Lessons. Those measure what a
// learner knows; Rank measures how much they've shown up. Never call this
// a "level" anywhere in the UI, for exactly that reason.
const RANK_STEP = 100; // threshold(n) - threshold(n-1) grows by this each rank

// XP total required to REACH a given rank. Rank 1 needs 0 — everyone
// starts there. threshold(2) = 100, threshold(3) = 300, threshold(4) =
// 600, threshold(5) = 1000 ...
function rankThreshold(rank) {
    const n = rank - 1;
    return RANK_STEP * n * (n + 1) / 2;
}

function rankForXP(xp) {
    let rank = 1;
    while (rankThreshold(rank + 1) <= xp) rank++;
    return rank;
}

// Everything a screen needs about the current rank in one call: the rank
// itself, and how far into it the learner is, for a progress meter toward
// the next one.
function getRank() {
    const xp = xpData.total;
    const rank = rankForXP(xp);
    const floor = rankThreshold(rank);
    const ceiling = rankThreshold(rank + 1);
    return {
        rank: rank,
        xp: xp,
        xpIntoRank: xp - floor,
        xpForNextRank: ceiling - floor,
        percent: Math.round(((xp - floor) / (ceiling - floor)) * 100)
    };
}

// ============================================
// AWARDING
// ============================================
function awardXP(amount, source, reason) {
    if (!amount) return null;

    const rankBefore = rankForXP(xpData.total);

    const day = dayEntry(getTodayString());
    day.total += amount;
    if (typeof day[source] === 'number') day[source] += amount;
    xpData.total += amount;

    const rankInfo = getRank();
    const rankedUp = rankInfo.rank > rankBefore;

    saveXP();
    const displayReason = reason || (typeof source === 'string' ? source.replace(/[-_]/g, ' ') : 'Practice');

    if (rankedUp) {
        // Lesson summary already plays Sound.complete() on arrival; trigger
        // it here for reviews, stories, and any other XP source.
        if (source !== 'grammar' && typeof Sound !== 'undefined' && typeof Sound.complete === 'function') {
            Sound.complete();
        }
        pulseRankBadges();
        showRankUpNotification(rankInfo, amount, displayReason);
    } else {
        showXPNotification(amount, displayReason);
    }

    return { rankedUp, rankBefore, rankAfter: rankInfo.rank, rankInfo };
}

// Call before the card is rescheduled — "new" means it has no reviews yet.
function recordReview(card, rating) {
    const day = dayEntry(getTodayString());
    day.reviewsDone++;

    // A word counts as learned on its first successful review, not when it
    // was added to the deck.
    if (!card.reviews && rating !== 'again') day.newWords++;

    const amount = REVIEW_XP[rating] || 0;
    if (amount) {
        return awardXP(amount, 'review', RATING_LABELS[rating]);
    }
    saveXP();
    return null;
}

// isFirstTime is false when the learner is re-reading or replaying: the
// activity still counts towards the streak, but the XP is not paid twice.
function recordStoryCompleted(isFirstTime) {
    dayEntry(getTodayString()).storiesDone++;
    if (isFirstTime) {
        return awardXP(READING_XP, 'reading', 'Story complete');
    }
    saveXP();
    return null;
}

function recordLessonCompleted(isFirstTime) {
    dayEntry(getTodayString()).lessonsDone++;
    if (isFirstTime) {
        return awardXP(GRAMMAR_XP, 'grammar', 'Lesson complete');
    }
    saveXP();
    return null;
}

function showXPNotification(amount, reason) {
    if (typeof document === 'undefined' || !document.body) return;
    const notif = document.createElement('div');
    notif.className = 'xp-toast';
    const sign = amount > 0 ? '+' : '';
    const cleanReason = String(reason == null ? '' : reason);
    notif.innerHTML = `<strong>${sign}${amount} XP</strong><span class="xp-toast-sep">·</span><span>${cleanReason}</span>`;
    document.body.appendChild(notif);
    setTimeout(() => notif.remove(), 2000);
}

function showRankUpNotification(rankInfo, amount, reason) {
    if (typeof document === 'undefined' || !document.body) return;
    const notif = document.createElement('div');
    notif.className = 'xp-toast xp-toast-rankup';
    const sign = amount > 0 ? '+' : '';
    const cleanReason = String(reason == null ? '' : reason);
    const iconHtml = (typeof Art !== 'undefined' && typeof Art.icon === 'function')
        ? `<span class="xp-toast-rank-icon">${Art.icon('flag')}</span>`
        : '';
    const xpRemaining = Math.max(0, rankInfo.xpForNextRank - rankInfo.xpIntoRank);
    notif.innerHTML = `
        ${iconHtml}
        <span class="xp-toast-rank-body">
            <strong>Rank ${rankInfo.rank} reached!</strong>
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
        // Force reflow so back-to-back rank-ups restart the animation cleanly
        void el.offsetWidth;
        el.classList.add('is-rank-up');
        setTimeout(() => el.classList.remove('is-rank-up'), 1800);
    });
}

function renderRankUpCard(rankAfter) {
    const info = (typeof getRank === 'function') ? getRank() : null;
    const rankNum = rankAfter != null ? rankAfter : (info ? info.rank : 1);
    const iconHtml = (typeof Art !== 'undefined' && typeof Art.icon === 'function')
        ? `<div class="rank-up-card-icon">${Art.icon('flag')}</div>`
        : '';
    const xpRemaining = info ? Math.max(0, info.xpForNextRank - info.xpIntoRank) : null;
    const metaHtml = info
        ? `<p class="rank-up-card-meta">${info.xp.toLocaleString()} XP total · ${xpRemaining} XP to Rank ${rankNum + 1}</p>`
        : '';
    return `
        <div class="rank-up-card lsn-summary-milestone review-summary-milestone" role="status">
            ${iconHtml}
            <div class="rank-up-card-content">
                <p class="rank-up-card-eyebrow">New milestone</p>
                <p class="rank-up-card-title">Rank up! You're now Rank ${rankNum}.</p>
                ${metaHtml}
            </div>
        </div>
    `;
}

// ============================================
// DAILY ACTIVITIES & STREAK
// ============================================
// Count due cards across the entire SRS deck.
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

// The streak is about showing up, not about points — two of the three
// activities keeps it, all three makes the day perfect.
// Review goal dynamically adjusts to "20 or everything due, whichever is
// smaller", so users with small decks or empty review queues aren't forced
// to over-read just to keep their streak.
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
        if (reviewDone) day.reviewGoalMet = true;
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

    // Icons name a section of the app, so they are ids in the art registry
    // rather than emoji: the three chips sit on Home now, next to the same
    // marks drawn in the nav, and a colour emoji beside them reads as a
    // different app.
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

function isStreakDay(dateStr) {
    return getDailyActivities(dateStr).keepsStreak;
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

function getStreak() {
    const today = new Date();
    // A day still in progress shouldn't read as a broken streak, so if today
    // hasn't qualified yet the count starts from yesterday.
    let offset = isStreakDay(dateString(today)) ? 0 : 1;
    let streak = 0;

    for (;;) {
        const day = new Date(today);
        day.setDate(day.getDate() - offset);
        if (!isStreakDay(dateString(day))) break;
        streak++;
        offset++;
    }

    const imported = getImportedStreak();
    if (imported > 0 && xpData.importedStreak) {
        const importedDate = xpData.importedStreak.importedAt || xpData.importedStreak.date;
        const todayStr = dateString(today);
        // If imported today, give full credit immediately so switching friction is zero;
        // if after import day, maintain imported streak as long as Parlour habit is active.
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

// Deliberately separate numbers rather than one blended score.
function getStats() {
    let reviewsCompleted = 0;
    let storiesCompleted = 0;
    let lessonsCompleted = 0;
    let newWordsLearned = 0;

    Object.keys(xpData.history).forEach(date => {
        const day = xpData.history[date];
        reviewsCompleted += day.reviewsDone || 0;
        storiesCompleted += day.storiesDone || 0;
        lessonsCompleted += day.lessonsDone || 0;
        newWordsLearned += day.newWords || 0;
    });

    return {
        totalXP: xpData.total,
        reviewsCompleted: reviewsCompleted,
        storiesCompleted: storiesCompleted,
        lessonsCompleted: lessonsCompleted,
        newWordsLearned: newWordsLearned,
        perfectDays: getPerfectDays(),
        currentStreak: getStreak(),
        monthlyConsistency: getConsistency(30)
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
    const xpEl = document.getElementById('header-xp');
    if (xpEl) xpEl.textContent = `Rank ${getRank().rank} · ${xpData.total} XP`;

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
            // A partial count is more use than a cross, but only where the
            // goal is big enough for progress to mean anything.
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

        // No flame, no star: the words already say it, and this line now sits
        // on Home among line-drawn marks where a colour emoji is the loudest
        // thing on the screen.
        parts.push(streak > 0 ? streak + '-day streak' : 'No streak yet');
        if (perfect > 0) parts.push(perfect + ' perfect');

        // Ink, not accent. On Home the accent already marks the one live
        // thing — the lesson to continue — and a second one here would make
        // the learner choose between two claims on the same signal.
        streakEl.textContent = parts.join(' · ');
        streakEl.style.color = streak > 0 ? 'var(--text)' : 'var(--muted)';
    }

    const navXpEl = document.getElementById('nav-xp');
    if (navXpEl) navXpEl.textContent = `Rank ${getRank().rank} · ${xpData.total} XP`;

    const navStreakEl = document.getElementById('nav-streak');
    if (navStreakEl) {
        const streak = getStreak();
        navStreakEl.textContent = streak > 0 ? `${streak}-day streak` : 'No streak yet';
    }
}

const XP = {
    award: (amount, source, reason) => awardXP(amount, source, reason),
    getRank,
    getStreak,
    renderRankUpCard,
    updateHeader: updateXPHeader,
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
        getStreak,
        renderRankUpCard,
        updateXPHeader,
        getDailyActivities,
        getCardsDueCount,
        recordLessonCompleted,
        recordStoryCompleted,
        recordReview,
        loadXP,
        saveXP,
        xpData: () => xpData
    };
}
