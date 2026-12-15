// ============================================
// USER DATA & LOCAL STORAGE
// ============================================
let srsDeck = [];
// Set by showWord() — the resolved lemma and its dictionary entry, so
// addToSRS() saves the dictionary form rather than the tapped surface form.
let currentWord = null;
let currentWordTranslation = null;
let currentWordPos = null;

function cardLemma(card) {
    if (!card) return '';
    if (typeof card === 'string') return card;
    return (typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(card) : (card.target || card.lemma || card.spanish || card.hungarian || '');
}

function loadSrsResetLog() {
    try {
        const raw = localStorage.getItem(Lang.key('srsResetLog'));
        const parsed = raw ? JSON.parse(raw) : null;
        if (!parsed || typeof parsed !== 'object') return { resetAt: 0, lemmas: {} };
        return {
            resetAt: Number(parsed.resetAt) || 0,
            lemmas: (parsed.lemmas && typeof parsed.lemmas === 'object') ? parsed.lemmas : {}
        };
    } catch (error) {
        return { resetAt: 0, lemmas: {} };
    }
}

function saveSrsResetLog(log) {
    try {
        localStorage.setItem(Lang.key('srsResetLog'), JSON.stringify({
            resetAt: Number(log && log.resetAt) || 0,
            lemmas: (log && log.lemmas && typeof log.lemmas === 'object') ? log.lemmas : {}
        }));
    } catch (error) {}
}

function srsItemTimestamp(item) {
    if (!item || typeof item !== 'object') return 0;
    const addedAt = item.added ? (Date.parse(item.added) || 0) : 0;
    const reviewedAt = item.lastReviewed ? (Date.parse(item.lastReviewed) || 0) : 0;
    return Math.max(addedAt, reviewedAt);
}

function isSrsItemReset(item, resetLog) {
    if (!resetLog) return false;
    const lemma = cardLemma(item);
    const cutoff = Math.max(
        Number(resetLog.resetAt) || 0,
        (resetLog.lemmas && lemma) ? (Number(resetLog.lemmas[lemma]) || 0) : 0
    );
    if (cutoff <= 0) return false;
    return srsItemTimestamp(item) <= cutoff;
}

function recordSrsReset(timestamp) {
    const at = typeof timestamp === 'number' ? timestamp : Date.now();
    saveSrsResetLog({ resetAt: at, lemmas: {} });
}

function recordSrsLemmaReset(lemmas, timestamp) {
    if (!Array.isArray(lemmas) || !lemmas.length) return;
    const at = typeof timestamp === 'number' ? timestamp : Date.now();
    const log = loadSrsResetLog();
    lemmas.forEach(lemma => {
        if (lemma) log.lemmas[lemma] = at;
    });
    saveSrsResetLog(log);
}

function clearSrsLemmaReset(lemma) {
    if (!lemma) return;
    const log = loadSrsResetLog();
    if (log.lemmas && Object.prototype.hasOwnProperty.call(log.lemmas, lemma)) {
        delete log.lemmas[lemma];
        saveSrsResetLog(log);
    }
}

function loadDeck() {
    const saved = localStorage.getItem(Lang.key('srsDeck'));
    if (saved) {
        try {
            srsDeck = JSON.parse(saved);
        } catch (error) {
            console.warn('Corrupted srsDeck storage, resetting to empty:', error);
            srsDeck = [];
        }
        if (!Array.isArray(srsDeck)) srsDeck = [];
        const resetLog = loadSrsResetLog();
        if (resetLog.resetAt > 0 || Object.keys(resetLog.lemmas).length > 0) {
            srsDeck = srsDeck.filter(card => !isSrsItemReset(card, resetLog));
        }
        // Enrich cards that were added before dictionary loaded
        for (const card of srsDeck) {
            if (card.english === 'unknown' || !card.english) {
                const entry = (typeof Lexicon !== 'undefined' && typeof Lexicon.define === 'function') ? Lexicon.define(cardLemma(card)) : null;
                if (entry) {
                    card.english = entry.en;
                    card.type = entry.type;
                }
            }
            normalizeCard(card);
        }
        updateSRSCounter();
    } else {
        srsDeck = [];
        updateSRSCounter();
    }
}

function saveDeck() {
    localStorage.setItem(Lang.key('srsDeck'), JSON.stringify(srsDeck));
    updateSRSCounter();
    if (typeof Sync !== 'undefined' && Sync.scheduleAutoSave) {
        Sync.scheduleAutoSave();
    }
}

// ============================================
// KNOWN WORDS ("My Dictionary")
// ============================================
// A word here is retired from review entirely — distinct from a "mastered"
// SRS card (3+ successful reviews, engine/decks.js), which still comes back
// on its schedule. A word gets here three ways: the learner says so at the
// end of a lesson, they add it directly in My Dictionary, or a long-lived
// SRS card graduates on its own (see maybeGraduate() below). Known and
// reviewing are mutually exclusive on purpose — marking a word known always
// retires any active card for it, so the same word never sits in both.
let knownWords = [];

function loadKnownWords() {
    try {
        const saved = localStorage.getItem(Lang.key('knownWords'));
        knownWords = saved ? JSON.parse(saved) : [];
        if (!Array.isArray(knownWords)) knownWords = [];
        const resetLog = loadSrsResetLog();
        if (resetLog.resetAt > 0 || Object.keys(resetLog.lemmas).length > 0) {
            knownWords = knownWords.filter(w => !isSrsItemReset(w, resetLog));
        }
    } catch (error) {
        knownWords = [];
    }
}

function saveKnownWords() {
    localStorage.setItem(Lang.key('knownWords'), JSON.stringify(knownWords));
    if (typeof Sync !== 'undefined' && Sync.scheduleAutoSave) {
        Sync.scheduleAutoSave();
    }
}

function isKnown(lemma) {
    return knownWords.some(w => cardLemma(w) === lemma);
}

function addKnownWord(spanish, english, type, source) {
    if (!spanish || isKnown(spanish)) return false;
    clearSrsLemmaReset(spanish);
    srsDeck = srsDeck.filter(card => cardLemma(card) !== spanish);
    knownWords.push({
        target: spanish,
        spanish: spanish,
        english: english || 'unknown',
        type: type || 'unknown',
        source: source || 'manual',
        added: new Date().toISOString()
    });
    saveDeck();
    saveKnownWords();
    return true;
}

// A learner who tests out of a level (placement or level test) never met its
// lessons, so none of their words reached the deck — and the Reader, "% familiar"
// and "Within reach" then treat every A1 word as unknown to someone placed into
// A2. Credit the words those lessons teach as known instead — read from each
// lesson's own vocabulary, the same list its "Add to Review" step offers, so
// the forms and translations match what finishing it would have stored
// (source 'level-test', so they can be told apart; My Dictionary can send any
// back to review). Words already in the deck or known are left alone.
async function creditTestedOutWords(lessonIds) {
    if (!(lessonIds && lessonIds.length) || typeof loadLesson !== 'function') return 0;
    const course = Lang.code();
    const vocab = await Promise.all(lessonIds.map(async id => {
        const lesson = await loadLesson(id).catch(() => null);
        return lesson ? collectLessonVocabulary(lesson).catch(() => []) : [];
    }));
    if (Lang.code() !== course) return 0; // course switched mid-fetch

    const inDeck = new Set(srsDeck.map(card => cardLemma(card)));
    const added = new Date().toISOString();
    let count = 0;
    vocab.flat().forEach(word => {
        if (!word.lemma || inDeck.has(word.lemma) || isKnown(word.lemma)) return;
        clearSrsLemmaReset(word.lemma);
        knownWords.push({
            target: word.lemma,
            spanish: word.lemma,
            english: word.translation || 'unknown',
            type: word.pos || 'unknown',
            source: 'level-test',
            added
        });
        count++;
    });
    if (count) saveKnownWords();
    return count;
}

// The undo, from My Dictionary: back into review as a fresh card rather than
// restoring whatever schedule it had before — a word retired long enough ago
// to need pulling back deserves to start over, not resume mid-interval.
function moveKnownToReview(spanish) {
    const word = knownWords.find(w => cardLemma(w) === spanish);
    if (!word) return;
    clearSrsLemmaReset(spanish);
    knownWords = knownWords.filter(w => cardLemma(w) !== spanish);
    srsDeck.push(Object.assign({
        target: word.target || word.spanish,
        spanish: word.spanish,
        english: word.english,
        type: word.type,
        source: word.source,
        added: new Date().toISOString()
    }, newCardSchedule()));
    saveKnownWords();
    saveDeck();
}

// A card that has held up for months across several successful reviews has
// earned its way out of the queue — SRS keeps testing what's still fragile,
// and by this point this word isn't. Checked right after every rating
// (rateCard(), below) rather than on a timer, so graduation only ever
// follows a review that just confirmed the word is solid.
const GRADUATION_MIN_REVIEWS = 5;
const GRADUATION_MIN_STABILITY_DAYS = 180;

function maybeGraduate(card) {
    if (!card || card.reviews < GRADUATION_MIN_REVIEWS) return false;
    // FSRS stability: about half a year before recall drops to 90%, both
    // ways round (recognition on the card, production in card.prod).
    const stability = (typeof card.stability === 'number') ? card.stability : card.interval;
    if (stability < GRADUATION_MIN_STABILITY_DAYS) return false;
    if (!card.prod || !(card.prod.stability >= GRADUATION_MIN_STABILITY_DAYS)) return false;
    const lemma = cardLemma(card);
    if (isKnown(lemma)) return false;

    clearSrsLemmaReset(lemma);
    srsDeck = srsDeck.filter(c => cardLemma(c) !== lemma);
    knownWords.push({
        target: lemma,
        spanish: card.spanish || lemma,
        english: card.english,
        type: card.type,
        source: card.source,
        added: new Date().toISOString(),
        graduated: true
    });
    saveKnownWords();
    return true;
}

function clearDeck(options) {
    const course = (typeof Lang !== 'undefined' && Lang.name) ? Lang.name() : 'course';
    if (!(options && options.skipConfirm)) {
        if (!confirm(`Are you sure you want to reset your ${course} flashcards and known words? Your global XP and streak will be preserved.`)) {
            return false;
        }
    }
    srsDeck = [];
    knownWords = [];
    sessionRelearningQueue = [];
    recordSrsReset();
    try {
        localStorage.removeItem('spanishApp_srsDeck');
        localStorage.setItem('app_legacyKeysMigrated', '1');
    } catch (error) {}
    saveDeck();
    saveKnownWords();
    if (typeof Sync !== 'undefined' && typeof Sync.performAutoSave === 'function') {
        Sync.performAutoSave();
    }
    updateReviewStats();
    if (typeof UI !== 'undefined' && UI.toast) {
        UI.toast('Flashcard deck reset.', 'info');
    }
    endReviewSession();
    return true;
}

// ============================================
// SCHEDULING (FSRS-6 for words; SM-2 settings kept for grammar recycle)
// ============================================
// Word cards are scheduled by FSRS-6 (engine/fsrs.js, docs/srs-spec.md):
// each card carries `stability` and `difficulty`, and its next review is
// when recall is predicted to fall to TARGET_RETENTION. `ease` is still
// updated by EASE_DELTA on every rating, but only as a struggle signal
// for the learner model and recommendations (engine/learnerModel.js,
// engine/recommendationEngine.js); it no longer sets intervals. The SM-2
// values below still drive engine/recycle.js (grammar recycle).
const SRS_CONFIG = {
    START_EASE: 2.5,
    MIN_EASE: 1.3,
    MAX_EASE: 3.0,
    // How each rating moves the card's ease factor.
    // `weak` is never a button: it is what a correct Match/Blast hit is
    // worth (see creditPractice()) — the 'hard' pace of growth without
    // 'hard''s ease cut, since recognising a word isn't struggling with it.
    EASE_DELTA: { again: -0.20, hard: -0.15, weak: 0, good: 0, easy: 0.15 },
    AGAIN_MINUTES: 1,
    // Fixed ramp for the first two successful reviews; after that the
    // interval is driven by the ease factor.
    FIRST_INTERVAL: { hard: 1, weak: 1, good: 1, easy: 4 },
    SECOND_INTERVAL: { hard: 3, weak: 3, good: 6, easy: 8 },
    HARD_MULTIPLIER: 1.2,
    EASY_BONUS: 1.3,
    MAX_INTERVAL: 365,
    // A card that has been rated "again" this many times total (not in a
    // row — SM-2 has no concept of "in a row" here) is flagged a leech: it
    // keeps failing regardless of how the schedule adjusts, which is a
    // different problem than "not due enough yet" and worth surfacing
    // rather than silently cycling forever. Same default Anki uses. A word
    // at this count leaves Review as a trouble word (isTroubleWord()).
    LEECH_THRESHOLD: 8,
    // Spreads reviews that would otherwise land on the exact same future
    // date (e.g. a batch reviewed together today, all rated "good") across
    // a few days either side, so a backlog doesn't re-clump every time it
    // recurs. Only applied to the ease-driven growth phase (reviews >= 2)
    // — the fixed FIRST_INTERVAL/SECOND_INTERVAL ramp stays exact, and an
    // interval this short fuzzing to 0 (or flipping order with its
    // neighbour) isn't worth it anyway.
    FUZZ_MIN_INTERVAL_DAYS: 3,
    FUZZ_RANGE: 0.15,
    // FSRS: the recall chance a review is scheduled for (agreed with the
    // user 2026-12-05).
    TARGET_RETENTION: 0.9
};

// The FSRS weights in use. Default weights until personal ones are fitted
// from the review log (docs/srs-spec.md, phase 2).
function srsWeights() {
    return fsrsLib().DEFAULT_W;
}

// engine/fsrs.js: a global in the browser (loaded just before this file),
// required when this file runs under node.
let _fsrsLib = null;
function fsrsLib() {
    if (_fsrsLib) return _fsrsLib;
    _fsrsLib = (typeof FSRS !== 'undefined') ? FSRS
        : (typeof require === 'function' ? require('./fsrs.js') : null);
    return _fsrsLib;
}

// Whole calendar days between two moments in the learner's own time zone:
// two reviews on the same date are 0 apart, which is what FSRS's
// same-day rule expects.
function calendarDaysBetween(from, to) {
    const a = new Date(from), b = new Date(to);
    const dayA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const dayB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.max(0, Math.round((dayB - dayA) / DAY_MS));
}

// A card's FSRS memory, or null when it has never been rated. A card last
// scheduled by SM-2 is converted from its interval and ease (FSRS.fromSm2).
function memoryOf(card) {
    if (typeof card.stability === 'number' && typeof card.difficulty === 'number'
        && isFinite(card.stability) && isFinite(card.difficulty) && card.stability > 0) {
        return { stability: card.stability, difficulty: card.difficulty };
    }
    if (isNewCard(card)) return null;
    const interval = (typeof card.interval === 'number' && isFinite(card.interval) && card.interval >= 0)
        ? card.interval : inferInterval(card);
    const ease = (typeof card.ease === 'number' && isFinite(card.ease)) ? card.ease : SRS_CONFIG.START_EASE;
    return fsrsLib().fromSm2(srsWeights(), ease, interval, SRS_CONFIG.TARGET_RETENTION);
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Deterministic 0..1 pseudo-random from a string (FNV-1a-ish hash) — used
// only for interval fuzz. Must be deterministic: the interval preview a
// learner sees on the rating buttons (updateRatingLabels(), a
// previewSchedule() call) and the interval actually saved when they click
// (rateCard() -> scheduleCard() -> another previewSchedule() call) need to
// agree, and they're two separate calls with no shared state to fuzz from
// other than the card/rating/interval themselves.
function fuzzSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10000) / 10000;
}

function fuzzInterval(interval, card, rating) {
    if (interval < SRS_CONFIG.FUZZ_MIN_INTERVAL_DAYS) return interval;
    const seed = fuzzSeed(`${cardLemma(card)}|${rating}|${interval}`);
    const delta = interval * SRS_CONFIG.FUZZ_RANGE * (seed * 2 - 1);
    return Math.min(SRS_CONFIG.MAX_INTERVAL, Math.max(1, Math.round(interval + delta)));
}

function newCardSchedule() {
    return {
        reviews: 0,
        ease: SRS_CONFIG.START_EASE,
        interval: 0,
        lastReviewed: null,
        nextReview: new Date().toISOString()
    };
}

// A card is new until its first rating ("again" later resets `reviews` to
// 0 but leaves `lastReviewed`, so that is what tells the two apart).
function isNewCard(card) {
    return !card.lastReviewed && !(card.reviews > 0);
}

// ---- Directions (docs/srs-spec.md, phase 3) ----
// Every word has two schedules: recognition ('recog': see the word, recall
// the meaning) on the card itself, and production ('prod': see the
// English, recall the word) in card.prod, which holds the same schedule
// fields (reviews, interval, stability, difficulty, lapses, lastReviewed,
// nextReview). card.prod appears once recognition stability reaches
// PROD_UNLOCK_STABILITY_DAYS, so a new word costs one card on day one.
// `ease` stays on the card: one struggle signal for the word.
const PROD_UNLOCK_STABILITY_DAYS = 3;

function scheduleOf(card, dir) {
    return dir === 'prod' ? card.prod : card;
}

function isCardDue(card, now) {
    const at = now || Date.now();
    return !card.nextReview || new Date(card.nextReview).getTime() <= at;
}

function dueTime(schedule) {
    return schedule.nextReview ? new Date(schedule.nextReview).getTime() : 0;
}

// ---- Trouble words (leeches, docs/srs-spec.md phase 3) ----
// A word missed LEECH_THRESHOLD times in either direction leaves Review:
// more of the same schedule isn't helping. Decks lists it under "Trouble
// words" with help (an example sentence, a Learn round, a better
// translation), and "Back to review" restarts it with a fresh schedule.
// The review log keeps its history.
function isTroubleWord(card) {
    if (!card) return false;
    const prodLapses = card.prod ? (card.prod.lapses || 0) : 0;
    return Math.max(card.lapses || 0, prodLapses) >= SRS_CONFIG.LEECH_THRESHOLD;
}

function troubleWords(lemmas) {
    const scope = lemmas ? new Set(lemmas) : null;
    return srsDeck.filter(card => isTroubleWord(card) && (!scope || scope.has(cardLemma(card))));
}

function returnTroubleWord(lemma) {
    const card = srsDeck.find(c => cardLemma(c) === lemma);
    if (!card || !isTroubleWord(card)) return false;
    Object.assign(card, newCardSchedule(), { lapses: 0, leech: false });
    delete card.stability;
    delete card.difficulty;
    delete card.prod;
    saveDeck();
    return true;
}

// A better gloss for a word the learner keeps missing: the card's own
// translation is what Review shows.
function setCardTranslation(lemma, english) {
    const card = srsDeck.find(c => cardLemma(c) === lemma);
    const text = String(english || '').trim();
    if (!card || !text) return false;
    card.english = text;
    saveDeck();
    return true;
}

// Which direction of a word Review should serve now, or null. One per word
// at a time: when both are due the more overdue goes first, and rating it
// moves the other to tomorrow (buryOtherDirection()), so a session never
// asks "perro?" and then "dog?" with the answer still in view.
function reviewDirFor(card, now) {
    if (isTroubleWord(card)) return null;
    const at = now || Date.now();
    const recogDue = isCardDue(card, at);
    const prodDue = !!card.prod && isCardDue(card.prod, at);
    if (recogDue && prodDue) return dueTime(card.prod) < dueTime(card) ? 'prod' : 'recog';
    return recogDue ? 'recog' : (prodDue ? 'prod' : null);
}

// ---- The daily ceiling (docs/srs-spec.md phase 3; defaults agreed
// 2026-12-05) ----
// Review answers at most REVIEW_DAILY_CEILING due cards a day per course,
// the ones closest to being forgotten first; the rest roll over. A card
// answered once today (an "Again" coming back) doesn't take another slot.
// New words pause while more reviews are due than one day's ceiling.
const REVIEW_DAILY_CEILING = 150;

function localDateString(at) {
    const d = new Date(at || Date.now());
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function reviewItemKey(lemma, dir) {
    return lemma + '|' + (dir === 'prod' ? 'prod' : 'recog');
}

// Today's answered reviews in this course: { date, done: [key, …] }.
function loadReviewDay(at) {
    const today = localDateString(at);
    let day = null;
    try { day = JSON.parse(localStorage.getItem(Lang.key('reviewDay')) || 'null'); } catch (error) { day = null; }
    return (day && day.date === today && Array.isArray(day.done)) ? day : { date: today, done: [] };
}

function noteReviewDone(lemma, dir, at) {
    const day = loadReviewDay(at);
    const key = reviewItemKey(lemma, dir);
    if (day.done.indexOf(key) !== -1) return;
    day.done.push(key);
    try { localStorage.setItem(Lang.key('reviewDay'), JSON.stringify(day)); } catch (error) {}
}

function reviewsLeftToday(at) {
    return Math.max(0, REVIEW_DAILY_CEILING - loadReviewDay(at).done.length);
}

// Chance of recalling a direction of a card now (FSRS); 1 when it has no
// memory yet. Most-forgotten-first order sorts by this.
function recallChance(card, dir, at) {
    const s = scheduleOf(card, dir);
    if (!s || !(s.stability > 0) || !s.lastReviewed) return 1;
    const days = Math.max(0, ((at || Date.now()) - new Date(s.lastReviewed).getTime()) / DAY_MS);
    return fsrsLib().retrievability(srsWeights(), days, s.stability);
}

function isNewItem(item) {
    return item.dir === 'recog' && isNewCard(item.card);
}

function dueItems(cards, at) {
    return (cards || [])
        .map(card => {
            const dir = reviewDirFor(card, at);
            return dir ? { card: card, dir: dir } : null;
        })
        .filter(Boolean);
}

// Due reviews (not new words) across the course, one per word.
function backlogCount(at) {
    return dueItems(typeof srsDeck !== 'undefined' ? srsDeck : [], at || Date.now())
        .filter(item => !isNewItem(item)).length;
}

function newWordsPaused(at) {
    return backlogCount(at) > REVIEW_DAILY_CEILING;
}

// New words are limited when they are first reviewed, not when they are
// added (docs/srs-spec.md): every path may add words freely, and each day
// introduces at most NEW_WORDS_DAILY_CAP (engine/xp.js) of them, none while
// the backlog is over the ceiling. The rest wait their turn, oldest first.
// A word's first production review is not a new word.
function newCardsLeftToday() {
    if (newWordsPaused()) return 0;
    const cap = (typeof getDailyNewWordCap === 'function')
        ? getDailyNewWordCap()
        : (typeof NEW_WORDS_DAILY_CAP !== 'undefined' ? NEW_WORDS_DAILY_CAP : Infinity);
    if (!isFinite(cap) || typeof getDailyNewWords !== 'function'
        || typeof getTodayString !== 'function') return Infinity;
    return Math.max(0, cap - getDailyNewWords(getTodayString()));
}

// What a review should serve now: { card, dir } items. Due reviews first,
// closest to being forgotten first, up to what is left of today's ceiling;
// then today's remaining new words, oldest first.
function dueQueue(cards, now) {
    const at = now || Date.now();
    const items = dueItems(cards, at);
    const done = new Set(loadReviewDay(at).done);
    let reviewsLeft = reviewsLeftToday(at);
    const reviews = items.filter(item => !isNewItem(item))
        .map(item => ({ item: item, r: recallChance(item.card, item.dir, at) }))
        .sort((a, b) => (a.r - b.r) || (dueTime(scheduleOf(a.item.card, a.item.dir)) - dueTime(scheduleOf(b.item.card, b.item.dir))))
        .map(entry => entry.item)
        .filter(item => {
            if (done.has(reviewItemKey(cardLemma(item.card), item.dir))) return true;
            if (reviewsLeft > 0) { reviewsLeft--; return true; }
            return false;
        });
    let newLeft = newCardsLeftToday();
    const fresh = items.filter(isNewItem)
        .sort((a, b) => dueTime(a.card) - dueTime(b.card))
        .filter(() => {
            if (newLeft > 0) { newLeft--; return true; }
            return false;
        });
    return reviews.concat(fresh);
}

// What the ceiling holds back today, for the "come back tomorrow" note.
function reviewsHeldBack(at) {
    const when = at || Date.now();
    const done = new Set(loadReviewDay(when).done);
    const waiting = dueItems(typeof srsDeck !== 'undefined' ? srsDeck : [], when)
        .filter(item => !isNewItem(item) && !done.has(reviewItemKey(cardLemma(item.card), item.dir))).length;
    return Math.max(0, waiting - reviewsLeftToday(when));
}

// One quiet line when the ceiling is doing something, or ''.
function backlogNoteHtml() {
    const held = reviewsHeldBack();
    const paused = newWordsPaused();
    if (!held && !paused) return '';
    const parts = [];
    if (held) parts.push(`That's today's ${REVIEW_DAILY_CEILING} reviews. ${held} more ${held === 1 ? 'waits' : 'wait'} for tomorrow, the most forgotten first.`);
    if (paused) parts.push(`New words are paused until fewer than ${REVIEW_DAILY_CEILING} reviews are due.`);
    return `<p class="review-empty-text review-backlog-note">${parts.join(' ')}</p>`;
}

// The one "how many are waiting" count: Home, Decks, the streak goal and
// the recommendation engine all read it, so they agree with what Review
// actually serves.
function countDueToday() {
    return dueQueue(typeof srsDeck !== 'undefined' ? srsDeck : []).length;
}

// Start of the learner's next calendar day.
function startOfTomorrow(now) {
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

function newProdSchedule(dueAt) {
    return {
        reviews: 0, interval: 0, lapses: 0,
        lastReviewed: null,
        nextReview: new Date(dueAt).toISOString()
    };
}

// Once recognition is stable enough, production starts, due tomorrow.
function unlockProduction(card, now) {
    if (card.prod || !(card.stability >= PROD_UNLOCK_STABILITY_DAYS)) return;
    card.prod = newProdSchedule(startOfTomorrow(now));
}

// After one direction is rated, the other waits for tomorrow if it is due
// today (Anki's "bury siblings"). Its memory is untouched: FSRS counts
// elapsed time from its own lastReviewed.
function buryOtherDirection(card, dir, now) {
    const other = dir === 'prod' ? card : card.prod;
    if (!other) return;
    const tomorrow = startOfTomorrow(now);
    if (dueTime(other) < tomorrow) other.nextReview = new Date(tomorrow).toISOString();
}

// The direction cards were reviewed in before directions had schedules of
// their own: a per-device setting, production ('en-es') by default.
function legacyReviewedDirection() {
    try {
        return localStorage.getItem('app_reviewDirection') === 'es-en' ? 'recog' : 'prod';
    } catch (error) {
        return 'prod';
    }
}

function clampEase(ease) {
    return Math.min(SRS_CONFIG.MAX_EASE, Math.max(SRS_CONFIG.MIN_EASE, ease));
}

function daysBetween(from, to) {
    return (new Date(to) - new Date(from)) / DAY_MS;
}

// Cards saved before SM-2 have no `ease` or `interval`. Rebuild both from
// what the card does have so its review history isn't thrown away; then
// give a rated card its FSRS memory if it has none yet (the one-time
// SM-2 conversion, kept on the card so it syncs).
function normalizeCard(card) {
    if (typeof card.reviews !== 'number' || !(card.reviews >= 0)) card.reviews = 0;

    card.ease = (typeof card.ease === 'number' && isFinite(card.ease))
        ? clampEase(card.ease)
        : SRS_CONFIG.START_EASE;

    if (typeof card.interval !== 'number' || !isFinite(card.interval) || card.interval < 0) {
        card.interval = inferInterval(card);
    }

    if (typeof card.lapses !== 'number' || !(card.lapses >= 0)) card.lapses = 0;

    if (typeof card.stability !== 'number' && fsrsLib()) {
        const memory = memoryOf(card);
        if (memory) {
            card.stability = memory.stability;
            card.difficulty = memory.difficulty;
        }
    }

    // A card from before directions had schedules: its one schedule
    // stays recognition. Where it was reviewed English-first (the old
    // default), production had that history, so it gets a copy;
    // otherwise production starts when recognition is next due.
    if (!card.prod && !isNewCard(card) && card.stability >= PROD_UNLOCK_STABILITY_DAYS) {
        if (legacyReviewedDirection() === 'prod') {
            card.prod = {
                reviews: card.reviews, interval: card.interval, lapses: card.lapses,
                stability: card.stability, difficulty: card.difficulty,
                lastReviewed: card.lastReviewed, nextReview: card.nextReview
            };
        } else {
            card.prod = newProdSchedule(card.nextReview ? new Date(card.nextReview).getTime() : Date.now());
        }
    }
    if (card.prod) {
        if (typeof card.prod.reviews !== 'number' || !(card.prod.reviews >= 0)) card.prod.reviews = 0;
        if (typeof card.prod.lapses !== 'number' || !(card.prod.lapses >= 0)) card.prod.lapses = 0;
        if (typeof card.prod.interval !== 'number' || !(card.prod.interval >= 0)) card.prod.interval = 0;
    }
    card.leech = Math.max(card.lapses, card.prod ? card.prod.lapses : 0) >= SRS_CONFIG.LEECH_THRESHOLD;

    return card;
}

// The old scheduler wrote a fixed gap between lastReviewed and nextReview.
// That gap is the closest thing a legacy card has to an interval.
function inferInterval(card) {
    if (!card.reviews) return 0;
    if (card.lastReviewed && card.nextReview) {
        const days = Math.round(daysBetween(card.lastReviewed, card.nextReview));
        if (days >= 1) return Math.min(SRS_CONFIG.MAX_INTERVAL, days);
    }
    return 1;
}

// What a rating would do to a card, without touching it. Used both to apply
// the rating and to label the rating buttons. `weak` (a correct Match or
// Blast hit, creditPractice()) is graded as FSRS Hard: recognition, not
// recall. `dir` is 'recog' (default) or 'prod'.
function previewSchedule(card, rating, now, dir) {
    now = now || new Date();
    const s = (dir === 'prod' && card.prod) ? card.prod : card;
    const reviews = (typeof s.reviews === 'number' && s.reviews >= 0) ? s.reviews : 0;
    const currentEase = (typeof card.ease === 'number' && isFinite(card.ease))
        ? card.ease
        : SRS_CONFIG.START_EASE;
    const ease = clampEase(currentEase + (SRS_CONFIG.EASE_DELTA[rating] || 0));

    const w = srsWeights();
    const grade = rating === 'weak' ? fsrsLib().GRADE.hard : (fsrsLib().GRADE[rating] || fsrsLib().GRADE.good);
    const memory = memoryOf(s);
    const elapsed = (memory && s.lastReviewed) ? calendarDaysBetween(s.lastReviewed, now) : 0;
    const next = fsrsLib().nextState(w, memory, elapsed, grade);

    if (rating === 'again') {
        return { ease: ease, interval: 0, dueInMinutes: SRS_CONFIG.AGAIN_MINUTES, reviews: 0,
            stability: next.stability, difficulty: next.difficulty };
    }

    let interval = Math.min(SRS_CONFIG.MAX_INTERVAL,
        fsrsLib().nextInterval(w, next.stability, SRS_CONFIG.TARGET_RETENTION));
    interval = fuzzInterval(interval, card, s === card ? rating : 'prod|' + rating);

    return { ease: ease, interval: interval, dueInMinutes: interval * 24 * 60, reviews: reviews + 1,
        stability: next.stability, difficulty: next.difficulty };
}

function scheduleCard(card, rating, now, dir, weight) {
    now = now || new Date();
    normalizeCard(card);
    const prod = dir === 'prod' && !!card.prod;
    const s = prod ? card.prod : card;

    // A fractional weight on 'again' (e.g. Blast's 0.2 weak signal) nudges
    // stability, difficulty, and ease 20% toward a full lapse without wiping
    // reviews or collapsing a mature card to 1 minute on one clumsy speed tap.
    if (rating === 'again' && typeof weight === 'number' && weight > 0 && weight < 1) {
        const full = previewSchedule(card, 'again', now, prod ? 'prod' : 'recog');
        const mem = memoryOf(s);
        const prevS = mem ? mem.stability : full.stability;
        const prevD = mem ? mem.difficulty : full.difficulty;
        const curEase = (typeof card.ease === 'number' && isFinite(card.ease)) ? card.ease : SRS_CONFIG.START_EASE;
        const nextS = Math.max(0.1, prevS + weight * (full.stability - prevS));
        const nextD = prevD + weight * (full.difficulty - prevD);
        const w = srsWeights();
        const interval = Math.min(SRS_CONFIG.MAX_INTERVAL,
            Math.max(1, fsrsLib().nextInterval(w, nextS, SRS_CONFIG.TARGET_RETENTION)));
        const candidateDueMs = now.getTime() + interval * DAY_MS;
        const prevDueMs = s.nextReview ? new Date(s.nextReview).getTime() : candidateDueMs;

        card.ease = clampEase(curEase + weight * (SRS_CONFIG.EASE_DELTA.again || -0.2));
        s.stability = nextS;
        s.difficulty = nextD;
        s.interval = Math.min(s.interval || interval, interval);
        s.lastReviewed = now.toISOString();
        s.nextReview = new Date(Math.min(prevDueMs, candidateDueMs)).toISOString();

        const acc = (s.weakLapses || 0) + weight;
        if (acc >= 0.999) {
            s.lapses = (s.lapses || 0) + Math.floor(acc + 1e-6);
            s.weakLapses = Number((acc - Math.floor(acc + 1e-6)).toFixed(4));
        } else {
            s.weakLapses = Number(acc.toFixed(4));
        }
        card.leech = Math.max(card.lapses || 0, card.prod ? card.prod.lapses || 0 : 0) >= SRS_CONFIG.LEECH_THRESHOLD;
        return card;
    }

    const next = previewSchedule(card, rating, now, prod ? 'prod' : 'recog');

    card.ease = next.ease;
    s.interval = next.interval;
    s.reviews = next.reviews;
    s.stability = next.stability;
    s.difficulty = next.difficulty;
    s.lastReviewed = now.toISOString();
    s.nextReview = new Date(now.getTime() + next.dueInMinutes * 60 * 1000).toISOString();

    if (rating === 'again') s.lapses = (s.lapses || 0) + 1;
    if (!prod) unlockProduction(card, now);
    card.leech = Math.max(card.lapses || 0, card.prod ? card.prod.lapses || 0 : 0) >= SRS_CONFIG.LEECH_THRESHOLD;

    return card;
}

// Outcomes from the Deck study modes (Learn, Match, Blast), which never
// show rating buttons of their own. Each result is { lemma, rating }:
//   'again' — missed in Match/Blast. Always applied: a miss is real
//             evidence however recently the card was last reviewed.
//   'good'  — Learn's strict typed stage, right on the first try.
//   'hard'  — the same stage, wrong on the first try.
//   'weak'  — a correct Match/Blast hit: recognition, not recall.
// 'good', 'hard' and 'weak' only count when the card is due, so replaying a deck
// can't push its intervals out. A word with no card (never taken on, or
// already known) is left alone — practising a deck doesn't enrol it.
// Typed answers ('good', 'hard') are production once the word has a
// production schedule; recognising and missing are recognition.
function creditPractice(results, now) {
    now = now || new Date();
    let changed = false;
    (results || []).forEach(result => {
        const card = srsDeck.find(c => cardLemma(c) === result.lemma);
        if (!card || isTroubleWord(card)) return;
        normalizeCard(card);
        const dir = ((result.rating === 'good' || result.rating === 'hard') && card.prod) ? 'prod' : 'recog';
        const due = isCardDue(scheduleOf(card, dir), now.getTime());
        if (result.rating !== 'again' && !due) return;
        scheduleCard(card, result.rating, now, dir, result.weight);
        logRating(result.lemma, result.rating, now, 0, 1, dir);
        if (result.rating !== 'again') maybeGraduate(card);
        changed = true;
    });
    if (changed) saveDeck();
}

// Every rating that moves a schedule goes into the review log
// (engine/reviewLog.js); source 1 marks a Match/Learn/Blast credit.
function logRating(lemma, rating, now, ms, source, dir, first) {
    if (typeof ReviewLog === 'undefined') return;
    const grade = rating === 'weak' ? 2 : ({ again: 1, hard: 2, good: 3, easy: 4 })[rating];
    ReviewLog.record(lemma, grade, { at: now, ms: ms, source: source, dir: dir, first: first });
}

// ---- Progress (docs/srs-spec.md phase 3) ----
// A word's state comes from FSRS stability, not a review count: new (never
// rated), learning (under 3 days), young (3–21), mature (21+). A word is
// as far along as its weaker direction once production has been reviewed.
// "Mastered" in summaries means mature or known.
const STATE_YOUNG_DAYS = 3;
const STATE_MATURE_DAYS = 21;

function wordStability(card) {
    const recog = (typeof card.stability === 'number') ? card.stability : (card.interval || 0);
    const prod = card.prod;
    if (prod && prod.lastReviewed && typeof prod.stability === 'number') return Math.min(recog, prod.stability);
    return recog;
}

function wordState(card) {
    if (!card) return null;
    if (isNewCard(card)) return 'new';
    const s = wordStability(card);
    return s < STATE_YOUNG_DAYS ? 'learning' : s < STATE_MATURE_DAYS ? 'young' : 'mature';
}

// True retention from the review log: the share of reviews in the last
// `days` days that were remembered. Only Review ratings count, not a
// word's first rating and not a second rating of the same direction on
// the same day (relearning after a miss).
function retentionStats(days, now) {
    const at = now || Date.now();
    const since = at - (days || 30) * DAY_MS;
    const entries = (typeof ReviewLog !== 'undefined' ? ReviewLog.entries() : [])
        .filter(e => !e.source && !e.first)
        .sort((a, b) => a.at - b.at);
    const lastDay = new Map();
    let passed = 0, total = 0;
    entries.forEach(e => {
        const key = reviewItemKey(e.lemma, e.dir);
        const day = localDateString(e.at);
        if (lastDay.get(key) === day) return;
        lastDay.set(key, day);
        if (e.at < since) return;
        total++;
        if (e.grade > 1) passed++;
    });
    return { passed: passed, total: total, rate: total ? passed / total : null };
}

// Reviews falling due on each of the next `days` days (today includes
// anything overdue), each direction counted; trouble words and words not
// yet started are left out. Before the daily ceiling.
function reviewForecast(days, now) {
    const n = days || 7;
    const at = now || Date.now();
    const today = new Date(at);
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const counts = new Array(n).fill(0);
    const add = schedule => {
        const due = schedule.nextReview ? new Date(schedule.nextReview) : new Date(at);
        const dayStart = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
        const index = Math.max(0, Math.round((dayStart - start) / DAY_MS));
        if (index < n) counts[index]++;
    };
    (typeof srsDeck !== 'undefined' ? srsDeck : []).forEach(card => {
        if (isTroubleWord(card) || isNewCard(card)) return;
        add(card);
        if (card.prod) add(card.prod);
    });
    return counts;
}

function formatInterval(minutes) {
    if (minutes < 60) return Math.round(minutes) + 'm';
    if (minutes < 60 * 24) return Math.round(minutes / 60) + 'h';

    // Stay in days a good while: at the point where intervals get long, "50d"
    // and "65d" both collapsing to "2mo" would make Good and Easy look alike.
    const days = minutes / (60 * 24);
    if (days < 90) return Math.round(days) + 'd';
    if (days < 365) return trimZero((days / 30.4).toFixed(1)) + 'mo';
    return trimZero((days / 365).toFixed(1)) + 'y';
}

function trimZero(value) {
    return String(value).replace(/\.0$/, '');
}

// ============================================
// ADD TO SRS
// ============================================
let _srsClosePopupTimer = null;
function addToSRS() {
    if (!currentWord) return;
    // currentWord is already the lemma resolved by showWord(), so an
    // inflected "días" tapped in a story is saved to the deck as "día".
    const cleanWord = currentWord;
    const data = {
        en: currentWordTranslation || 'unknown',
        type: currentWordPos || 'unknown'
    };

    // Known and reviewing are mutually exclusive (see the file header
    // comment on knownWords above) — without this check, tapping an
    // already-known word in the Reader and hitting "Add to SRS Deck"
    // would push a second, independent card for the same lemma, since
    // this only ever checked srsDeck, never knownWords.
    if (srsDeck.find(w => cardLemma(w) === cleanWord) || isKnown(cleanWord)) {
        closePopup();
        return;
    }

    clearSrsLemmaReset(cleanWord);
    srsDeck.push(Object.assign({
        target: cleanWord,
        spanish: cleanWord,
        english: data.en,
        type: data.type,
        // Tapped while reading, rather than taken from a lesson or a deck.
        source: 'reading',
        added: new Date().toISOString()
    }, newCardSchedule()));
    
    // Save and confirm first: a failure in the bookkeeping below must never
    // leave the learner with a word that was neither saved nor acknowledged.
    saveDeck();
    const btn = document.getElementById('popup-add-btn');
    if (btn) {
        btn.textContent = '✓ Added to deck!';
        btn.disabled = true;
        btn.style.background = 'var(--primary)';
    }
    if (_srsClosePopupTimer) clearTimeout(_srsClosePopupTimer);
    _srsClosePopupTimer = setTimeout(closePopup, 600);

    try {
        updateReaderWordColors();
    } catch (error) {
        console.error('addToSRS bookkeeping failed:', error);
    }
}

function updateSRSCounter() {
    const counter = document.getElementById('srs-counter');
    if (counter) counter.textContent = srsDeck.length;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('srs-updated', { detail: { count: srsDeck.length } }));
    }
}

// ============================================
// SRS REVIEW SYSTEM
// ============================================
let currentReviewCard = null;
let sessionRelearningQueue = [];
let scopedSessionCards = null;

// A review session can be scoped to one deck. The scope is a set of lemmas
// rather than a copy of the cards, so rating a card still writes to the one
// card the whole app shares — a deck is a way of choosing what to study, not
// a second place to keep a schedule.
let reviewScope = null;      // Set of lemmas, or null for everything
let reviewScopeName = '';

// What this one session actually did — reset per session by
// startReviewSession(), read once by renderReviewSessionSummary() when the
// queue empties. xpBefore/rankBefore are snapshots taken at the start so
// the summary can say what THIS session earned/crossed, not the running
// total — the same "before" pattern engine/lessons.js's finishLesson()
// already uses for its own rank-up line.
let reviewSessionStats = null;
let reviewLimit = null;
// A practice round ("Practice the rest" after a deck's due cards) shows
// cards without scheduling them: reviewing early must not move a schedule,
// the same rule creditPractice() applies to Match, Learn and Blast.
let reviewPractice = false;
let reviewCardShownAt = 0;   // when the current card appeared, for the review log's answer time
let practiceOffer = null;  // { words, name } offered once the due cards run out, or null

// Which schedule the card on screen is being reviewed for: 'recog' shows
// the word and asks for the meaning, 'prod' shows the English and asks for
// the word (docs/srs-spec.md, phase 3). Set per card by showNextCard(); a
// session mixes both. Replaces the old global direction switch.
let currentReviewDir = 'recog';

// 'flip' is the original self-honesty flashcard (Show Answer). 'type' asks
// for the answer first — Check reveals whether it was right, then the same
// rating buttons as flip mode, so scheduling is identical either way;
// only how the answer gets revealed changes. Typed answers belong to
// production: a recognition card is always flipped (cardTypeMode()). A
// study preference, so a plain key rather than one scoped to a course.
const REVIEW_MODE_KEY = 'app_reviewMode';
let reviewMode = 'flip';
try {
    reviewMode = localStorage.getItem(REVIEW_MODE_KEY) === 'type' ? 'type' : 'flip';
} catch (error) {
    // Private browsing with storage disabled: the default is fine.
}

function updateModeToggle() {
    const btn = document.getElementById('dk-mode-toggle');
    const flipLabel = document.getElementById('dk-mode-flip');
    const typeLabel = document.getElementById('dk-mode-type');
    const noteEl = document.getElementById('dk-mode-note');
    const typeMode = reviewMode === 'type';

    if (btn) btn.setAttribute('aria-checked', String(typeMode));
    if (flipLabel) {
        flipLabel.classList.toggle('dk-direction-active', !typeMode);
        flipLabel.setAttribute('aria-pressed', String(!typeMode));
    }
    if (typeLabel) {
        typeLabel.classList.toggle('dk-direction-active', typeMode);
        typeLabel.setAttribute('aria-pressed', String(typeMode));
    }
    if (noteEl) {
        const showRecogNote = typeMode && !!currentReviewCard && currentReviewDir !== 'prod';
        if (showRecogNote) {
            const langName = (typeof Lang !== 'undefined' && Lang.name) ? Lang.name() : 'target language';
            noteEl.textContent = `Type applies to English → ${langName} cards — flip this card.`;
        } else {
            noteEl.textContent = '';
        }
        noteEl.classList.toggle('hidden', !showRecogNote);
    }
}

function setReviewMode(mode) {
    const next = mode === 'type' ? 'type' : 'flip';
    if (reviewMode === next) return;
    toggleReviewMode();
}

function toggleReviewMode() {
    reviewMode = reviewMode === 'flip' ? 'type' : 'flip';
    try {
        localStorage.setItem(REVIEW_MODE_KEY, reviewMode);
    } catch (error) {
        // Private browsing with storage disabled: the preference just won't
        // survive a reload.
    }
    updateModeToggle();
    // Drop the flipped-height hold (see revealAnswer()) — Type mode's card
    // is laid out differently.
    const cardEl = document.getElementById('review-card');
    if (cardEl) cardEl.style.minHeight = '';
    // Redraw the same card in the new mode rather than skipping to a fresh
    // one: flipping the switch mid-review shouldn't cost a card.
    if (currentReviewCard) renderCard();
}

// Type mode applies to production cards only.
function cardTypeMode() {
    return reviewMode === 'type' && currentReviewDir === 'prod';
}

function updateReviewBanner() {
    const backBtn = document.getElementById('review-back-btn');
    if (backBtn) backBtn.textContent = reviewScope ? '← Back to deck' : '← All decks';
    const banner = document.getElementById('review-scope');
    if (!banner) return;
    if (reviewLimit) {
        const current = (reviewSessionStats ? reviewSessionStats.total : 0) + 1;
        const scopePrefix = reviewScope ? reviewScopeName + ' · ' : '';
        banner.textContent = `${scopePrefix}Card ${Math.min(current, reviewLimit)} of ${reviewLimit}`;
        banner.style.display = 'block';
    } else if (reviewPractice) {
        banner.textContent = 'Practice (schedules unchanged): ' + reviewScopeName;
        banner.style.display = 'block';
    } else if (reviewScope) {
        banner.textContent = 'Reviewing: ' + reviewScopeName;
        banner.style.display = 'block';
    } else {
        banner.textContent = '';
        banner.style.display = 'none';
    }
}

function startReviewSession(lemmas, name, options) {
    sessionRelearningQueue = [];
    reviewScope = lemmas ? new Set(lemmas) : null;
    reviewScopeName = reviewScope ? (name || 'Deck') : '';
    reviewLimit = (options && typeof options.limit === 'number' && options.limit > 0) ? options.limit : null;
    reviewPractice = !!(options && options.practice);
    practiceOffer = (!reviewPractice && options && Array.isArray(options.practiceWords) && options.practiceWords.length)
        ? { words: options.practiceWords, name: name || 'Deck' } : null;

    if (options && Array.isArray(options.words) && options.words.length > 0) {
        scopedSessionCards = options.words.map(w => {
            const existing = srsDeck.find(c => cardLemma(c) === w.lemma);
            if (existing) {
                const card = Object.assign({}, existing);
                card._original = existing;
                card._seenInSession = false;
                // The direction that is due; a practice round of words not
                // due asks for the word once production has started.
                card._dir = reviewDirFor(existing) || (existing.prod ? 'prod' : 'recog');
                return card;
            }
            return {
                target: w.lemma,
                spanish: w.lemma,
                english: w.translation || 'unknown',
                type: w.pos || 'unknown',
                source: name || 'deck',
                isEphemeral: true,
                reviews: 0,
                _dir: 'recog',
                _seenInSession: false
            };
        });
    } else {
        scopedSessionCards = null;
    }

    reviewSessionStats = {
        total: 0, again: 0, hard: 0, good: 0, easy: 0,
        startedAt: Date.now(),
        missed: [], // {lemma, translation, pos} for each distinct card rated "again" this session
        xpBefore: (typeof xpData !== 'undefined') ? xpData.total : 0,
        rankBefore: (typeof getRank === 'function') ? getRank().rank : null,
        limit: reviewLimit
    };

    updateReviewBanner();

    const cardEl = document.getElementById('review-card');
    if (cardEl) cardEl.style.minHeight = '';

    const root = document.getElementById('review-session');
    if (root) root.classList.remove('hidden');
    if (typeof pushNavState === 'function') pushNavState('review-session');
    const browser = document.getElementById('decks-root');
    if (browser) browser.classList.add('hidden');

    showNextCard();
}

// The completion moment Decks review never had — Lessons and Workshop both
// end a session on a real summary; this one just closed back to the deck
// browser with nothing said about what was just done. Deliberately reuses
// the same building blocks engine/lessons.js's renderLessonSummary()
// established for the exact same moment elsewhere: accuracy from the
// rating breakdown ("again" is the only rating that means "didn't know
// it," so hard/good/easy all count as correct — the same idea SM-2 itself
// already treats them by), XP actually earned this session (before/after
// xpData.total, not derived from the rating counts, so it can't drift out
// of sync with whatever awardXP() actually does), a streak line, a
// rank-up line, and any Journey milestone this session happened to cross
// — the same functions, same wording, so a review session and a lesson
// announce the same kind of moment the same way.
function renderReviewSessionSummary() {
    const summaryEl = document.getElementById('review-summary');
    if (!summaryEl) return;

    const s = reviewSessionStats;
    const correct = s.hard + s.good + s.easy;
    const accuracy = Math.round((correct / s.total) * 100);
    const elapsed = (typeof formatLessonElapsed === 'function')
        ? formatLessonElapsed(Date.now() - s.startedAt) : null;
    const xpEarned = (typeof xpData !== 'undefined') ? Math.max(0, xpData.total - s.xpBefore) : 0;

    const rankAfter = (typeof getRank === 'function') ? getRank().rank : null;
    const rankedUp = s.rankBefore != null && rankAfter != null && rankAfter > s.rankBefore;
    const milestones = (typeof newlyReachedMilestones === 'function') ? newlyReachedMilestones() : [];

    const escFn = (typeof esc === 'function') ? esc : (v => String(v == null ? '' : v));

    const statsHtml = `
        <div class="review-summary-stats">
            <div class="review-summary-stat">
                <div class="jr-big">${s.total}</div>
                <div class="jr-of">${s.total === 1 ? 'card' : 'cards'}</div>
            </div>
            <div class="review-summary-stat">
                <div class="jr-big">${accuracy}%</div>
                <div class="jr-of">correct</div>
            </div>
            ${elapsed ? `
                <div class="review-summary-stat">
                    <div class="jr-big">${escFn(elapsed)}</div>
                    <div class="jr-of">time</div>
                </div>
            ` : ''}
            ${xpEarned ? `
                <div class="review-summary-stat">
                    <div class="jr-big">+${xpEarned}</div>
                    <div class="jr-of">XP</div>
                </div>
            ` : ''}
        </div>
    `;

    const streakText = (typeof getStreak === 'function')
        ? (getStreak() > 0 ? `${getStreak()}-day streak` : 'No streak yet')
        : '';

    // Inside a timed session the next step is the session's own "Next"
    // button — practising missed words would leave the session for
    // Workshop, and "Done" would drop the learner into Decks with the
    // session left hanging.
    const inTimedSession = typeof StudyPlan !== 'undefined' && StudyPlan.isActive();
    // Practising them opens the Vocabulary Driller, which is B1+.
    const vocabDrillerOpen = typeof Workshop === 'undefined' || !Workshop.isAvailable || Workshop.isAvailable('vocabulary');
    const missedCount = (inTimedSession || !vocabDrillerOpen) ? 0 : s.missed.length;

    const completeArt = (typeof Art !== 'undefined' && typeof Art.heroSvg === 'function')
        ? `<div class="review-summary-art" aria-hidden="true">${Art.heroSvg('complete')}</div>`
        : '';

    summaryEl.innerHTML = `
        ${completeArt}
        <p class="review-summary-eyebrow">Session complete</p>
        <h2 class="review-summary-title">Nice work.</h2>
        ${statsHtml}
        ${streakText ? `<p class="review-summary-streak">${escFn(streakText)}</p>` : ''}
        ${rankedUp ? (typeof renderRankUpCard === 'function' ? renderRankUpCard(rankAfter) : `<p class="review-summary-milestone">Rank up! You're now Rank ${rankAfter}.</p>`) : ''}
        ${milestones.map(m => `<p class="review-summary-milestone">Milestone: ${escFn(m.label)}</p>`).join('')}
        ${missedCount ? `
            <button type="button" class="dk-secondary" data-action="practice-missed">
                Practice ${missedCount} missed ${missedCount === 1 ? 'word' : 'words'}
            </button>
        ` : ''}
        ${reviewScope ? '' : backlogNoteHtml()}
        ${(practiceOffer && !inTimedSession) ? practiceOfferHtml() : ''}
        ${inTimedSession ? '' : '<button type="button" class="btn-primary review-summary-done" onclick="endReviewSession()">Done</button>'}
    `;
    summaryEl.style.display = 'block';
    wirePracticeOffer(summaryEl);

    const practiseBtn = summaryEl.querySelector('[data-action="practice-missed"]');
    if (practiseBtn) practiseBtn.addEventListener('click', () => practiceMissedFromReview(s.missed));

    if (typeof RecommendationEngine !== 'undefined') RecommendationEngine.mountNextAction(summaryEl);
    if (typeof Sync !== 'undefined' && Sync.scheduleAutoSave) Sync.scheduleAutoSave();

    if (s.graduated && typeof Guide !== 'undefined') {
        Guide.note('my-dictionary', summaryEl.querySelector('.review-summary-stats'),
            'Words you know well graduate out of review as known. Find them anytime in All my words.');
    }
}

// The words rated "again" this session, straight into a Vocabulary
// Driller session scoped to just them — closes the review session first
// (same as Done would) so leaving Workshop later doesn't drop back into a
// stale review screen, then switches tabs the same way Home's own
// cross-tab links (goTab() in engine/home.js) do.
// "Practice the rest": the deck's words that weren't due, as a round that
// leaves every schedule alone.
function practiceOfferHtml() {
    const n = practiceOffer.words.length;
    return `<button type="button" class="dk-secondary" data-action="practice-rest">Practice the rest (${n} ${n === 1 ? 'word' : 'words'})</button>
        <p class="review-empty-text">Practice doesn't change when words come back.</p>`;
}

function wirePracticeOffer(host) {
    const btn = host && host.querySelector('[data-action="practice-rest"]');
    if (!btn || !practiceOffer) return;
    const offer = practiceOffer;
    btn.addEventListener('click', () => {
        startReviewSession(offer.words.map(w => w.lemma), offer.name, { words: offer.words, practice: true });
    });
}

function practiceMissedFromReview(words) {
    endReviewSession();
    showTab('drills', document.querySelector('.nav button[data-tab="drills"]'));
    if (typeof Workshop !== 'undefined') Workshop.open('vocabulary', { words: words });
}

function endReviewSession() {
    sessionRelearningQueue = [];
    scopedSessionCards = null;
    reviewScope = null;
    reviewScopeName = '';
    reviewLimit = null;
    reviewPractice = false;
    practiceOffer = null;
    reviewSessionStats = null;
    // rateCard() bails immediately when this is null (see its own guard) --
    // resetting it here is what makes a swipe-gesture's delayed rateCard()
    // setTimeout (srs.js's finishGesture, ~200ms) a safe no-op if the
    // learner backs out of the session before that timeout fires, instead
    // of mutating srsDeck / re-populating hidden review DOM after teardown.
    currentReviewCard = null;
    cardPausedAt = null;
    cardPausedTotalMs = 0;
    const summaryEl = document.getElementById('review-summary');
    if (summaryEl) summaryEl.style.display = 'none';
    const root = document.getElementById('review-session');
    if (root) root.classList.add('hidden');
    const browser = document.getElementById('decks-root');
    if (browser) browser.classList.remove('hidden');
    if (typeof Decks !== 'undefined') Decks.render();
}

function inScope(card) {
    return !reviewScope || reviewScope.has(cardLemma(card));
}

// What the session can still serve, as { card, dir } entries.
function getDueCards() {
    if (scopedSessionCards) {
        return scopedSessionCards.filter(card => !card._seenInSession)
            .map(card => ({ card: card, dir: card._dir || 'recog' }));
    }
    return dueQueue(srsDeck.filter(inScope));
}

function getNewCards() {
    return getDueCards().filter(item => item.dir === 'recog' && isNewCard(item.card));
}

// Fisher-Yates on a copy — the deck itself keeps its order.
function shuffled(cards) {
    const out = cards.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

function updateReviewStats() {
    const due = document.getElementById('due-count');
    const fresh = document.getElementById('new-count');
    const total = document.getElementById('total-count');
    const remainingCount = getDueCards().length + sessionRelearningQueue.length;
    if (due) {
        due.textContent = reviewLimit
            ? Math.max(0, reviewLimit - (reviewSessionStats ? reviewSessionStats.total : 0))
            : remainingCount;
    }
    if (fresh) fresh.textContent = getNewCards().length;
    if (total) {
        total.textContent = reviewLimit
            ? reviewLimit
            : (scopedSessionCards ? scopedSessionCards.length : (reviewScope ? srsDeck.filter(inScope).length : srsDeck.length));
    }
}

function showNextCard() {
    const cardEl = document.getElementById('review-card');
    const emptyEl = document.getElementById('review-empty');
    const summaryEl = document.getElementById('review-summary');

    const dueCards = getDueCards();
    const hasPendingRelearn = sessionRelearningQueue.length > 0;

    // Check if distinct card limit has been reached
    const distinctSeen = scopedSessionCards
        ? scopedSessionCards.filter(c => c._seenInSession).length
        : (reviewSessionStats ? reviewSessionStats.total : 0);
    const limitReached = reviewLimit && distinctSeen >= reviewLimit;

    // If session has a limit, it only terminates once the required cards have been seen
    // AND all pending relearning ("Again") cards have been cleared
    if (limitReached && !hasPendingRelearn) {
        if (cardEl) cardEl.style.display = 'none';
        currentReviewCard = null;
    cardPausedAt = null;
    cardPausedTotalMs = 0;
        if (emptyEl) emptyEl.style.display = 'none';
        renderReviewSessionSummary();
        return;
    }

    let next = null;   // { card, dir }
    const now = Date.now();
    // 1. Relearning card whose 1-minute interval has arrived takes top priority
    const readyRelearnIdx = sessionRelearningQueue.findIndex(e => !e.at || e.at <= now);

    if (readyRelearnIdx !== -1) {
        next = sessionRelearningQueue[readyRelearnIdx];
    } else if (dueCards.length > 0 && !limitReached) {
        // 2. Next fresh card from due pool
        const pool = (reviewLimit && dueCards.length > reviewLimit) ? dueCards.slice(0, reviewLimit) : dueCards;
        next = shuffled(pool)[0];
    } else if (sessionRelearningQueue.length > 0) {
        // 3. No more fresh cards to show: serve pending relearning cards even before the 1m timer expires
        next = sessionRelearningQueue[0];
    }

    if (!next) {
        if (cardEl) cardEl.style.display = 'none';
        currentReviewCard = null;
    cardPausedAt = null;
    cardPausedTotalMs = 0;
        updateReviewStats();   // the header's Due/New counts, now that the session is over

        // A session that actually reviewed something gets the real summary;
        // opening Review with nothing due to begin with (reviewSessionStats
        // never left zero) keeps the plain "All caught up!" panel, which is
        // already the correct message for that case.
        if (reviewSessionStats && reviewSessionStats.total > 0) {
            if (emptyEl) emptyEl.style.display = 'none';
            renderReviewSessionSummary();
        } else {
            if (summaryEl) summaryEl.style.display = 'none';
            if (emptyEl) {
                emptyEl.style.display = 'block';
                let offerEl = document.getElementById('review-practice-offer');
                if (!offerEl) {
                    offerEl = document.createElement('div');
                    offerEl.id = 'review-practice-offer';
                    emptyEl.appendChild(offerEl);
                }
                offerEl.innerHTML = backlogNoteHtml() + (practiceOffer ? practiceOfferHtml() : '');
                wirePracticeOffer(offerEl);
            }
        }
        return;
    }

    updateReviewBanner();

    if (cardEl) cardEl.style.display = 'flex';
    if (emptyEl) emptyEl.style.display = 'none';
    if (summaryEl) summaryEl.style.display = 'none';

    currentReviewCard = next.card;
    currentReviewDir = next.dir === 'prod' ? 'prod' : 'recog';
    reviewCardShownAt = Date.now();
    normalizeCard(currentReviewCard);

    renderCard();
}

// What renderCard() is currently asking the learner to produce, in Type
// mode — the side of the card not shown. Set by renderCard(), read by
// checkTypedAnswer(); kept separate from currentReviewCard so a live
// dictionary lookup (translations can change/improve over time) doesn't
// have to be redone at check time.
let reviewExpectedSpanish = '';
let reviewExpectedEnglish = '';

// Type mode's objective grade for the current card, set by
// checkTypedAnswer() and consumed by continueTypedReview() -- null means
// "not graded yet" (still typing / card just rendered).
let typedAnswerCorrect = null;
let typedAssessedBucket = null;
let cardStartTime = 0;
let cardPausedAt = null;
let cardPausedTotalMs = 0;

function getTypedCardElapsedMs() {
    if (!cardStartTime) return 0;
    const now = cardPausedAt !== null ? cardPausedAt : Date.now();
    return Math.max(0, now - cardStartTime - cardPausedTotalMs);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
        if (!currentReviewCard || !cardTypeMode() || typedAnswerCorrect !== null) return;
        if (document.hidden) {
            if (cardPausedAt === null) cardPausedAt = Date.now();
        } else if (cardPausedAt !== null) {
            cardPausedTotalMs += Math.max(0, Date.now() - cardPausedAt);
            cardPausedAt = null;
        }
    });
}

// Draws currentReviewCard in the direction it is being reviewed for
// (currentReviewDir). Split out from showNextCard() so switching Flip/Type
// mid-review can redraw the same card instead of skipping to a new one.
function renderCard() {
    if (!currentReviewCard) return;

    // The card's own gloss (from its lesson, deck or Reader tap) wins; the
    // live dictionary lookup only fills in cards saved without one. The
    // dictionary keys on the exact string, so for a conjugated form it can
    // hold an unrelated homograph ("son" = "tone", "llamas" = a placename).
    // Shortened either way: a review card tests recall, it isn't the place
    // for the Reader popup's full dictionary gloss (see Lexicon.shortGloss).
    const targetWord = cardLemma(currentReviewCard);
    const hasOwnGloss = currentReviewCard.english && currentReviewCard.english !== 'unknown';
    const liveEntry = hasOwnGloss ? null : Lexicon.define(targetWord);
    const displayEnglish = Lexicon.shortGloss(liveEntry ? liveEntry.en : (currentReviewCard.english || '—'));
    const displayType = liveEntry ? liveEntry.type : (currentReviewCard.type || '');

    // el/la in front of a noun the same way Decks' own word lists already
    // show it (Lexicon.withArticle) — silently a no-op for anything that
    // isn't a noun with a known simple gender.
    const spanishDisplay = Lexicon.withArticle(targetWord);
    const englishFirst = currentReviewDir === 'prod';

    const spanishHtml = esc(spanishDisplay) + (typeof ParlourTTS !== 'undefined' ? ParlourTTS.button(targetWord, { type: 'vocabulary' }) : '');
    if (typeof ParlourTTS !== 'undefined' && ParlourTTS.preload && targetWord) {
        ParlourTTS.preload({ text: targetWord, type: 'vocabulary' });
        // The reveal reads it with its article (speakRevealedWord()).
        if (spanishDisplay !== targetWord) ParlourTTS.preload({ text: spanishDisplay, type: 'vocabulary' });
    }
    // A trouble word (isTroubleWord()) is out of Review, so this quiet
    // badge only shows in a practice round.
    const contextHtml = (displayType ? `(${esc(displayType)})` : '')
        + (isTroubleWord(scheduledCardFor(currentReviewCard)) ? ' <span class="srs-leech-badge" title="Missed 8 or more times">Trouble word</span>' : '');
    if (englishFirst) {
        document.getElementById('review-front').textContent = displayEnglish;
        document.getElementById('review-back').innerHTML = spanishHtml;
        document.getElementById('review-context').innerHTML = contextHtml;
    } else {
        document.getElementById('review-front').innerHTML = spanishHtml;
        document.getElementById('review-back').textContent = displayEnglish;
        document.getElementById('review-context').innerHTML = contextHtml;
    }
    // WCAG 3.1.2: the target word's side carries the course language so a
    // screen reader switches voice; the English side is marked English.
    if (typeof Lang !== 'undefined' && Lang.htmlLang) {
        const front = document.getElementById('review-front');
        const back = document.getElementById('review-back');
        if (front) front.setAttribute('lang', englishFirst ? 'en' : Lang.htmlLang());
        if (back) back.setAttribute('lang', englishFirst ? Lang.htmlLang() : 'en');
    }
    reviewExpectedSpanish = targetWord;
    reviewExpectedEnglish = displayEnglish;

    const typeMode = cardTypeMode();

    // Type mode keeps the answer's slot (invisible) so the input below it
    // doesn't drop when Check reveals the answer and jump back up on the
    // next card.
    const answerEl = document.getElementById('review-answer');
    answerEl.style.display = typeMode ? 'block' : 'none';
    answerEl.style.visibility = typeMode ? 'hidden' : '';
    document.getElementById('rating-buttons').style.display = 'none';
    const flipActions = document.getElementById('review-flip-actions');
    if (flipActions) flipActions.style.display = typeMode ? 'none' : 'flex';
    document.getElementById('show-answer-btn').style.display = typeMode ? 'none' : 'block';

    document.getElementById('review-type-input').classList.toggle('hidden', !typeMode);
    const diacriticsEl = document.getElementById('review-type-diacritics');
    if (diacriticsEl) {
        if (typeMode && typeof UI !== 'undefined' && UI.diacriticsBarHtml) {
            diacriticsEl.innerHTML = UI.diacriticsBarHtml('#review-type-field');
        } else {
            diacriticsEl.innerHTML = '';
        }
    }

    const hintEl = document.getElementById('review-type-hint');
    if (hintEl) {
        let hasSeenHint = false;
        try {
            hasSeenHint = !!localStorage.getItem('srs_type_mode_hint_seen');
        } catch (e) {}
        hintEl.classList.toggle('hidden', !typeMode || hasSeenHint);
        if (!hintEl._wiredDismiss) {
            hintEl._wiredDismiss = true;
            hintEl.addEventListener('click', () => {
                try { localStorage.setItem('srs_type_mode_hint_seen', '1'); } catch (e) {}
                hintEl.classList.add('hidden');
            });
        }
    }
    const field = document.getElementById('review-type-field');
    if (field) {
        field.value = '';
        field.classList.remove('correct', 'almost', 'wrong');
        if (!field._wiredEmptyClear && typeof field.addEventListener === 'function') {
            field._wiredEmptyClear = true;
            field.addEventListener('input', () => {
                if (typedAnswerCorrect !== null) return;
                const assess = document.getElementById('review-type-assessment');
                if (assess && assess.classList.contains('review-assess-empty')) {
                    assess.innerHTML = '';
                    assess.className = 'review-type-assessment hidden';
                }
            });
        }
        if (typeMode && (!window.matchMedia || !window.matchMedia('(max-width: 639px)').matches)) {
            field.focus({ preventScroll: true });
        }
    }
    // revealTypedResult() hides these while the previous card's answer is
    // shown; bring them back for the new card instead of leaving them gone.
    const micBtn = document.querySelector('#review-type-input .lsn-mic-addon');
    if (micBtn) micBtn.style.display = '';
    if (diacriticsEl) diacriticsEl.style.display = '';
    const checkBtn = document.getElementById('review-check-btn');
    if (checkBtn) checkBtn.style.display = '';
    const revealBtn = document.getElementById('review-type-reveal-btn');
    if (revealBtn) revealBtn.style.display = '';
    typedAnswerCorrect = null;
    typedAssessedBucket = null;
    cardStartTime = Date.now();
    cardPausedAt = (typeof document !== 'undefined' && document.hidden) ? cardStartTime : null;
    cardPausedTotalMs = 0;
    const assessEl = document.getElementById('review-type-assessment');
    if (assessEl) {
        assessEl.innerHTML = '';
        assessEl.className = 'review-type-assessment hidden';
    }
    const overrideEl = document.getElementById('review-type-override');
    if (overrideEl) {
        overrideEl.innerHTML = '';
        overrideEl.classList.add('hidden');
    }
    const continueBtn = document.getElementById('review-type-continue-btn');
    if (continueBtn) {
        continueBtn.classList.add('hidden');
        continueBtn.textContent = 'Continue';
    }

    updateRatingLabels();
    updateReviewStats();
    updateModeToggle();

    const cardEl = document.getElementById('review-card');
    if (cardEl) {
        cardEl.style.transform = '';
        cardEl.style.opacity = '';
        cardEl.style.transition = '';
        cardEl.style.borderColor = '';
        // The swipe cue (data-swipe) belongs to the card that was dragged, not to the next one.
        cardEl.dataset.swipe = '';
        initCardGestures();
    }
}

// The intervals are per-card now, so the buttons can't carry fixed labels.
function updateRatingLabels() {
    if (!currentReviewCard) return;
    const now = new Date();

    ['again', 'hard', 'good', 'easy'].forEach(rating => {
        const label = document.querySelector('.review-rate-' + rating + ' .review-rate-time');
        if (!label) return;
        label.textContent = formatInterval(previewSchedule(scheduledCardFor(currentReviewCard), rating, now, currentReviewDir).dueInMinutes);
    });
}

// Shared by both modes once the answer is settled — flip mode reaches this
// straight from a tap, type mode reaches it after grading what was typed.
function revealAnswer() {
    const answerEl = document.getElementById('review-answer');
    answerEl.style.display = 'block';
    answerEl.style.visibility = '';
    const flipActions = document.getElementById('review-flip-actions');
    if (flipActions) flipActions.style.display = 'none';
    document.getElementById('show-answer-btn').style.display = 'none';
    document.getElementById('review-type-input').classList.add('hidden');
    const ratingsEl = document.getElementById('rating-buttons');
    ratingsEl.style.display = 'flex';

    // On a phone the revealed answer pushes the rating row below the fold,
    // and hiding it again for the next card shrinks the page, so the browser
    // snapped the scroll back up — the learner had to scroll down on every
    // card. Holding the card at its flipped height keeps the page (and the
    // card) still between cards; .review-flip-actions sits at the card's
    // bottom, so Show Answer lands where the rating buttons just were.
    const cardEl = document.getElementById('review-card');
    if (cardEl) cardEl.style.minHeight = cardEl.offsetHeight + 'px';
    ratingsEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    speakRevealedWord();

    if (typeof Guide !== 'undefined') {
        Guide.note('review-first', ratingsEl, 'Words come back less often as you get them right.', { preferAbove: true });
    }
}

function showAnswer() {
    revealAnswer();
}

// Type mode keeps #review-answer laid out but invisible until Check (see
// renderCard()), so display alone doesn't say whether it's been revealed.
function isAnswerShown() {
    const answerEl = document.getElementById('review-answer');
    return answerEl.style.display === 'block' && answerEl.style.visibility !== 'hidden';
}

function initCardGestures() {
    const cardEl = document.getElementById('review-card');
    if (!cardEl || cardEl._gesturesBound) return;
    cardEl._gesturesBound = true;

    let startX = 0, startY = 0, currentX = 0, currentY = 0;
    let isTracking = false;
    let isDragging = false;

    cardEl.addEventListener('touchstart', (e) => {
        if (!currentReviewCard) return;
        if (e.target.closest('button') || e.target.closest('input')) return;
        const t = e.touches[0];
        startX = t.clientX;
        startY = t.clientY;
        currentX = startX;
        currentY = startY;
        isTracking = true;
        isDragging = false;
        cardEl.style.transition = 'none';
    }, { passive: true });

    cardEl.addEventListener('touchmove', (e) => {
        if (!isTracking) return;
        const t = e.touches[0];
        currentX = t.clientX;
        currentY = t.clientY;
        const dx = currentX - startX;
        const dy = currentY - startY;

        if (!isDragging && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
            isDragging = true;
        }

        if (isDragging) {
            const rotate = dx / 16;
            cardEl.style.transform = `translateX(${dx}px) rotate(${rotate}deg)`;

            // Only show brick "Again" / pine "Good" rating cues once the answer is visible;
            // dragging before reveal snaps back and flips without rating.
            cardEl.dataset.swipe = isAnswerShown() ? (dx < -30 ? 'again' : dx > 30 ? 'good' : '') : '';
        }
    }, { passive: true });

    const finishGesture = () => {
        if (!isTracking) return;
        const dx = currentX - startX;
        const dy = currentY - startY;
        const answerShown = isAnswerShown();

        if (isDragging) {
            const threshold = Math.min(90, window.innerWidth * 0.22);
            if (dx < -threshold && answerShown) {
                // Swipe Left -> "Again"
                cardEl.style.transition = 'transform 0.2s ease-out, opacity 0.2s ease-out';
                cardEl.style.transform = 'translateX(-120vw) rotate(-25deg)';
                cardEl.style.opacity = '0';
                setTimeout(() => {
                    rateCard('again');
                }, 200);
            } else if (dx > threshold && answerShown) {
                // Swipe Right -> "Good"
                cardEl.style.transition = 'transform 0.2s ease-out, opacity 0.2s ease-out';
                cardEl.style.transform = 'translateX(120vw) rotate(25deg)';
                cardEl.style.opacity = '0';
                setTimeout(() => {
                    rateCard('good');
                }, 200);
            } else if (Math.abs(dx) > threshold && !answerShown && !cardTypeMode()) {
                // Dragged past threshold when answer not shown -> reveal answer and snap back
                showAnswer();
                cardEl.style.transition = 'transform 0.2s ease, border-color 0.2s ease';
                cardEl.style.transform = 'translateX(0) rotate(0deg)';
                cardEl.dataset.swipe = '';
            } else {
                // Snap back
                cardEl.style.transition = 'transform 0.2s ease, border-color 0.2s ease';
                cardEl.style.transform = 'translateX(0) rotate(0deg)';
                cardEl.dataset.swipe = '';
            }
        } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
            // Tap on card body: flip/reveal answer if not already revealed
            if (!answerShown && !cardTypeMode()) {
                showAnswer();
            }
        }

        isTracking = false;
        isDragging = false;
    };

    cardEl.addEventListener('touchend', finishGesture);
    cardEl.addEventListener('touchcancel', finishGesture);
}

// Same normalisation lessons.js/GrammarRunner use elsewhere: case,
// whitespace and punctuation stripped, but accents checked directly
// (2026-08-27) - "dia" no longer matches "día", matching the standard the
// rest of the course now holds accents to for both languages. Also strips
// a trailing "…" — Lexicon.shortGloss() appends one when it caps a gloss
// to its first 3 synonyms (e.g. "to take, to grab, to catch…"), and
// without stripping it here a learner who types the complete, correct
// last-shown synonym ("to catch") was marked wrong because the stored
// expected answer still carried the ellipsis glued onto it.
function srsNormalise(text) {
    return String(text || '').toLowerCase()
        .replace(/["'«»“”„—–\-]/g, ' ')
        .replace(/[.,!?¡¿;:]/g, '')
        .replace(/…$/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .normalize('NFC');
}

// The English side is often a list of near-synonyms ("hello / hi", "to
// remove, to take away") rather than one fixed phrase — split on both
// separators and accept a match against any alternative.
function englishAlternatives(text) {
    return String(text || '').split(/[/,]/).map(srsNormalise).filter(Boolean);
}

// Enter does double duty in type mode: first press checks the typed
// answer, second press advances — this keeps the mobile keyboard open
// the whole time instead of it dismissing (Check) then needing a tap
// on a separate Continue button, which made the viewport jump. Wired to
// the wrapping <form>'s onsubmit (not the input's onkeydown) because iOS
// Safari doesn't reliably fire a keydown event for the virtual
// keyboard's Return/Go key, but every mobile browser submits a
// single-input form when that key is pressed.
function handleTypeFieldSubmit(event) {
    if (event && event.preventDefault) event.preventDefault();
    if (typedAnswerCorrect === null) {
        checkTypedAnswer();
    } else {
        continueTypedReview();
    }
    return false;
}

function checkTypedAnswer() {
    if (!currentReviewCard || typedAnswerCorrect !== null) return;
    const field = document.getElementById('review-type-field');
    if (!field) return;

    const rawTyped = (field.value || '').trim();
    if (!rawTyped) {
        const assessEl = document.getElementById('review-type-assessment');
        if (assessEl) {
            assessEl.innerHTML = '<span class="srs-bucket-desc">Type an answer first, or choose Show answer.</span>';
            assessEl.className = 'review-type-assessment review-assess-empty';
            assessEl.classList.remove('hidden');
        }
        if (typeof field.focus === 'function') field.focus({ preventScroll: true });
        return;
    }

    try {
        localStorage.setItem('srs_type_mode_hint_seen', '1');
    } catch (e) {}
    const hintEl = document.getElementById('review-type-hint');
    if (hintEl) hintEl.classList.add('hidden');

    const typed = srsNormalise(rawTyped);

    const elapsedMs = getTypedCardElapsedMs();
    const elapsedSec = Math.max(0.4, elapsedMs / 1000);

    const stripAccents = (str) => String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    let isExact = false;
    let isNearMiss = false;

    // Typed answers are production only (cardTypeMode()): the target word.
    const acceptableSpanish = new Set([srsNormalise(reviewExpectedSpanish)]);
    if (typeof Lexicon !== 'undefined' && typeof Lexicon.withArticle === 'function') {
        const withArt = Lexicon.withArticle(reviewExpectedSpanish);
        if (withArt) acceptableSpanish.add(srsNormalise(withArt));
    }
    const strippedTyped = typed.replace(/^(el|la|los|las|un|una|unos|unas|a|az)\s+/i, '');
    const strippedExpected = srsNormalise(reviewExpectedSpanish).replace(/^(el|la|los|las|un|una|unos|unas|a|az)\s+/i, '');
    isExact = acceptableSpanish.has(typed) || (strippedTyped.length > 0 && strippedTyped === strippedExpected);

    // A noun whose gender we know has to be typed with a matching
    // article — "perro" alone or "la perro" is wrong, not a near miss.
    const accepted = (typeof Lexicon !== 'undefined' && typeof Lexicon.acceptedArticles === 'function')
        ? Lexicon.acceptedArticles(strippedExpected) : null;
    let wrongArticle = false;
    if (accepted) {
        const typedArtMatch = typed.match(/^(\S+)\s+/);
        wrongArticle = !typedArtMatch || !accepted.includes(typedArtMatch[1].toLowerCase());
        if (wrongArticle) isExact = false;
    }

    if (!isExact && !wrongArticle) {
        const accentLessTyped = stripAccents(strippedTyped || typed);
        for (const acc of acceptableSpanish) {
            const strippedAcc = acc.replace(/^(el|la|los|las|un|una|unos|unas|a|az)\s+/i, '');
            if (stripAccents(strippedAcc) === accentLessTyped) {
                isNearMiss = true;
                break;
            }
        }
    }

    // Auto-assess into the four SM-2 buckets based on speed and accuracy:
    // 1. Exact match under 3.0s -> 'easy' (fluent, instantaneous recall)
    // 2. Exact match 3.0s to 7.5s -> 'good' (confident recall)
    // 3. Exact match over 7.5s OR near-miss (minor accent slip) -> 'hard' (hesitation or slight inaccuracy)
    // 4. Inaccurate / incorrect -> 'again' (relearning required)
    let bucket = 'again';
    if (isExact) {
        if (elapsedSec < 3.0) {
            bucket = 'easy';
        } else if (elapsedSec <= 7.5) {
            bucket = 'good';
        } else {
            bucket = 'hard';
        }
    } else if (isNearMiss) {
        bucket = 'hard';
    } else {
        bucket = 'again';
    }

    typedAssessedBucket = bucket;
    typedAnswerCorrect = (bucket !== 'again');

    field.classList.toggle('correct', bucket === 'easy' || bucket === 'good');
    field.classList.toggle('almost', bucket === 'hard');
    field.classList.toggle('wrong', bucket === 'again');
    // Deliberately left editable (not disabled, not readOnly): either one
    // can hold focus but a readOnly field never re-triggers the mobile
    // keyboard, which the Listen button needs (see the click listener
    // below) when it steals focus after the answer's been checked. Editing
    // the text here is harmless — typedAnswerCorrect already locked the
    // grade in.

    revealTypedResult(bucket, elapsedSec, isNearMiss, wrongArticle ? accepted : null);
}

function revealBlankTypedAnswer() {
    if (!currentReviewCard || typedAnswerCorrect !== null) return;
    try {
        localStorage.setItem('srs_type_mode_hint_seen', '1');
    } catch (e) {}
    const hintEl = document.getElementById('review-type-hint');
    if (hintEl) hintEl.classList.add('hidden');
    typedAssessedBucket = 'again';
    typedAnswerCorrect = false;
    revealTypedResult('again', 0, false, null, { revealedBlank: true });
}

function overrideTypedRating(rating) {
    if (!currentReviewCard || typedAnswerCorrect === null) return;
    typedAssessedBucket = rating;
    rateCard(rating);
}

// Type mode automatically evaluates accuracy and speed to place the card into
// one of the 4 buckets (Easy, Good, Hard, Again), shows instant feedback, and
// lets the learner override the suggested grade with one tap.
function revealTypedResult(bucket, elapsedSec, isNearMiss, expectedArticles, opts) {
    const answerEl = document.getElementById('review-answer');
    answerEl.style.display = 'block';
    answerEl.style.visibility = '';
    document.getElementById('rating-buttons').style.display = 'none';

    // Deliberately NOT hiding #review-type-input here: it holds the field
    // itself, and hiding an ancestor forces the browser to blur it, which
    // dismisses the mobile keyboard. Instead hide just the pieces that no
    // longer apply once the answer's checked, and leave the field in place
    // so focus — and the keyboard — survive through to the next card's Enter.
    const micBtn = document.querySelector('#review-type-input .lsn-mic-addon');
    if (micBtn) micBtn.style.display = 'none';
    const typeDiacriticsEl = document.getElementById('review-type-diacritics');
    if (typeDiacriticsEl) typeDiacriticsEl.style.display = 'none';
    const checkBtn = document.getElementById('review-check-btn');
    if (checkBtn) checkBtn.style.display = 'none';
    const revealBtn = document.getElementById('review-type-reveal-btn');
    if (revealBtn) revealBtn.style.display = 'none';

    const assessEl = document.getElementById('review-type-assessment');
    if (assessEl) {
        const speedText = elapsedSec ? `${elapsedSec.toFixed(1)}s` : '';
        let badgeHtml = '';
        if (bucket === 'easy') {
            badgeHtml = `<span class="srs-bucket-badge srs-bucket-easy">Easy · ${speedText}</span> <span class="srs-bucket-desc">Quick recall</span>`;
        } else if (bucket === 'good') {
            badgeHtml = `<span class="srs-bucket-badge srs-bucket-good">Good · ${speedText}</span> <span class="srs-bucket-desc">Accurate recall</span>`;
        } else if (bucket === 'hard') {
            const desc = isNearMiss ? 'Minor accent or typo' : (speedText ? `Recalled in ${speedText}` : 'Struggled recall');
            badgeHtml = `<span class="srs-bucket-badge srs-bucket-hard">Hard · ${desc}</span>`;
        } else {
            const articleHint = (opts && opts.revealedBlank)
                ? 'Answer shown'
                : (Array.isArray(expectedArticles) && expectedArticles.length
                    ? `Include the matching article (${expectedArticles.slice(0, 2).join(' / ')})`
                    : 'Needs practice');
            badgeHtml = `<span class="srs-bucket-badge srs-bucket-again">Again</span> <span class="srs-bucket-desc">${articleHint}</span>`;
        }
        assessEl.innerHTML = badgeHtml;
        assessEl.className = `review-type-assessment review-assess-${bucket}`;
        assessEl.classList.remove('hidden');
    }

    const overrideEl = document.getElementById('review-type-override');
    if (overrideEl && currentReviewCard) {
        const now = new Date();
        const scheduled = scheduledCardFor(currentReviewCard);
        const grades = [
            { key: 'again', label: 'Again' },
            { key: 'hard', label: 'Hard' },
            { key: 'good', label: 'Good' },
            { key: 'easy', label: 'Easy' }
        ];
        overrideEl.innerHTML = `
            <span class="review-override-label">Change rating:</span>
            <div class="review-override-row">
                ${grades.map((g, idx) => {
                    const intervalText = formatInterval(previewSchedule(scheduled, g.key, now, currentReviewDir).dueInMinutes);
                    const isCurrent = g.key === bucket;
                    return `<button type="button" class="review-rate review-rate-${g.key} review-override-btn${isCurrent ? ' is-assessed' : ''}" onclick="overrideTypedRating('${g.key}')" aria-pressed="${isCurrent}">
                        <span class="review-rate-label">${g.label}</span>
                        <span class="review-rate-time">${intervalText}</span>
                        <span class="review-rate-hint" aria-hidden="true">${idx + 1}</span>
                    </button>`;
                }).join('')}
            </div>
        `;
        overrideEl.classList.remove('hidden');
    }

    const continueBtn = document.getElementById('review-type-continue-btn');
    if (continueBtn) {
        continueBtn.textContent = 'Continue';
        continueBtn.classList.remove('hidden');
    }

    // Same hold as revealAnswer(): keep the card at its checked height so
    // the next card doesn't shrink the page and snap the scroll up.
    const cardEl = document.getElementById('review-card');
    if (cardEl) cardEl.style.minHeight = cardEl.offsetHeight + 'px';
    if (assessEl) assessEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    speakRevealedWord();
}

// Read the target-language word aloud the moment the answer shows — with
// its article, so the gender is heard too. Both reveals come from a tap or
// Enter, so mobile browsers allow the audio.
function speakRevealedWord() {
    if (!currentReviewCard || typeof ParlourTTS === 'undefined' || !ParlourTTS.speak) return;
    const cardWord = cardLemma(currentReviewCard);
    const word = (typeof Lexicon !== 'undefined' && Lexicon.withArticle)
        ? Lexicon.withArticle(cardWord) : cardWord;
    ParlourTTS.speak({ text: word, type: 'vocabulary' });
}

function continueTypedReview() {
    if (typedAssessedBucket === null && typedAnswerCorrect === null) return;
    const bucket = typedAssessedBucket || (typedAnswerCorrect ? 'good' : 'again');
    rateCard(bucket);
}

function enrolReviewedWord(sessionCard) {
    const lemma = cardLemma(sessionCard);
    const existing = srsDeck.find(c => cardLemma(c) === lemma);
    if (existing) return existing;
    clearSrsLemmaReset(lemma);
    const card = Object.assign({
        target: lemma,
        spanish: lemma,
        english: sessionCard.english || 'unknown',
        type: sessionCard.type || 'unknown',
        source: sessionCard.source || 'deck',
        added: new Date().toISOString()
    }, newCardSchedule());
    srsDeck.push(card);
    return card;
}

// The card whose schedule a session card stands for: a deck session works
// on copies (startReviewSession()), whose _original is the shared card.
function scheduledCardFor(sessionCard) {
    return (sessionCard && sessionCard._original) || sessionCard;
}

function rateCard(rating) {
    if (!currentReviewCard) return;
    if (typeof Guide !== 'undefined') {
        Guide.markSeen('review-first');
        Guide.clearNote();
    }

    const now = new Date();
    let targetCard = reviewPractice ? null
        : (currentReviewCard._original || (!currentReviewCard.isEphemeral ? currentReviewCard : null));

    // A deck word with no card yet (a custom or imported deck) gets its card
    // on its first rating in Review — that is when the learner takes it on
    // (docs/srs-spec.md). Never for a known word: known and reviewing stay
    // mutually exclusive.
    if (!targetCard && !reviewPractice && currentReviewCard.isEphemeral && !isKnown(cardLemma(currentReviewCard))) {
        targetCard = enrolReviewedWord(currentReviewCard);
        currentReviewCard._original = targetCard;
        currentReviewCard.isEphemeral = false;
    }
    const firstRating = !!(targetCard && isNewCard(targetCard));

    // Runs before scheduleCard, which is what makes "is this card new?"
    // answerable — rescheduling increments the review count. A practice
    // round is not a review, so it isn't counted or paid.
    if (!reviewPractice && typeof recordReview === 'function') {
        recordReview(currentReviewCard, rating);
    }

    const dir = (currentReviewDir === 'prod' && targetCard && targetCard.prod) ? 'prod' : 'recog';
    if (targetCard) {
        scheduleCard(targetCard, rating, now, dir);
        buryOtherDirection(targetCard, dir, now);
        if (firstRating && dir === 'recog') {
            if (typeof recordNewWord === 'function') recordNewWord();
        } else {
            noteReviewDone(cardLemma(targetCard), dir, now.getTime());
        }
        logRating(cardLemma(targetCard), rating, now, reviewCardShownAt ? now.getTime() - reviewCardShownAt : 0, 0, dir, firstRating && dir === 'recog');
        if (maybeGraduate(targetCard) && reviewSessionStats) {
            reviewSessionStats.graduated = (reviewSessionStats.graduated || 0) + 1;
        }
        saveDeck();
    }

    currentReviewCard._seenInSession = true;
    currentReviewCard.lastReviewed = now.toISOString();

    const cardWord = cardLemma(currentReviewCard);

    if (typeof Decks !== 'undefined' && Decks.recordDeckReview) {
        Decks.recordDeckReview(cardWord, now.getTime());
    }

    // One entry per word: the other direction waits for tomorrow.
    sessionRelearningQueue = sessionRelearningQueue.filter(e => cardLemma(e.card) !== cardWord);
    if (rating === 'again') {
        sessionRelearningQueue.push({
            card: currentReviewCard,
            dir: currentReviewDir,
            at: Date.now() + (SRS_CONFIG.AGAIN_MINUTES * 60 * 1000)
        });
    }

    if (reviewSessionStats) {
        reviewSessionStats.total++;
        if (typeof reviewSessionStats[rating] === 'number') reviewSessionStats[rating]++;
        if (rating === 'again' && !reviewSessionStats.missed.some(w => cardLemma(w) === cardWord)) {
            reviewSessionStats.missed.push({
                lemma: cardWord,
                translation: currentReviewCard.english,
                pos: currentReviewCard.type
            });
        }
    }

    updateReaderWordColors();
    showNextCard();
}

// Tapping the word's Listen button (ParlourTTS.button(), rendered inside
// #review-card) steals focus from #review-type-field, which on mobile also
// dismisses the keyboard — stranding the learner with no Continue button
// (hidden on phones, see components.css) and no keyboard to press Enter
// on. Refocusing here, synchronously inside the click handler, is still
// within the user gesture that started it, so iOS reopens the keyboard.
if (typeof document !== 'undefined') {
    document.addEventListener('click', (event) => {
        if (!cardTypeMode()) return;
        const speakBtn = event.target.closest && event.target.closest('.speak-btn');
        if (!speakBtn) return;
        const card = document.getElementById('review-card');
        if (!card || !card.contains(speakBtn)) return;
        const field = document.getElementById('review-type-field');
        if (field) field.focus({ preventScroll: true });
    });
}

// Desktop keyboard flow for review session
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
window.addEventListener('keydown', (e) => {
    const session = document.getElementById('review-session');
    if (!session || session.classList.contains('hidden') || session.style.display === 'none') return;
    if (!currentReviewCard) return;

    // Don't intercept when user is typing in an input or textarea
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    const answerShown = isAnswerShown();

    if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!answerShown) {
            showAnswer();
        } else if (cardTypeMode()) {
            continueTypedReview();
        } else {
            rateCard('good');
        }
    } else if (answerShown) {
        const apply = cardTypeMode() ? overrideTypedRating : rateCard;
        if (e.key === '1') { e.preventDefault(); apply('again'); }
        else if (e.key === '2') { e.preventDefault(); apply('hard'); }
        else if (e.key === '3') { e.preventDefault(); apply('good'); }
        else if (e.key === '4') { e.preventDefault(); apply('easy'); }
    }
});
}

if (typeof document !== 'undefined') {
    document.addEventListener('language-changed', () => {
        loadDeck();
        loadKnownWords();
        sessionRelearningQueue = [];
        currentReviewCard = null;
    cardPausedAt = null;
    cardPausedTotalMs = 0;
        typedAnswerCorrect = null;
        const sessionEl = document.getElementById('review-session');
        if (sessionEl && !sessionEl.classList.contains('hidden')) {
            endReviewSession();
        }
        if (typeof updateReaderWordColors === 'function') {
            updateReaderWordColors();
        }
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        loadDeck,
        saveDeck,
        loadKnownWords,
        saveKnownWords,
        clearDeck,
        loadSrsResetLog,
        recordSrsReset,
        recordSrsLemmaReset,
        clearSrsLemmaReset,
        srsNormalise,
        englishAlternatives,
        startReviewSession,
        endReviewSession,
        setReviewMode,
        toggleReviewMode,
        checkTypedAnswer,
        revealBlankTypedAnswer,
        overrideTypedRating,
        continueTypedReview,
        getTypedCardElapsedMs,
        rateCard,
        isNewCard,
        previewSchedule,
        scheduleCard,
        normalizeCard,
        maybeGraduate,
        isCardDue,
        reviewDirFor,
        wordState,
        wordStability,
        retentionStats,
        reviewForecast,
        recallChance,
        reviewsLeftToday,
        reviewsHeldBack,
        newWordsPaused,
        isTroubleWord,
        troubleWords,
        returnTroubleWord,
        setCardTranslation,
        dueQueue,
        countDueToday,
        newCardsLeftToday,
        isPracticeSession: () => reviewPractice,
        getCurrentReviewCard: () => currentReviewCard,
        getCurrentReviewDir: () => currentReviewDir,
        getDeck: () => srsDeck,
        setDeck: (d) => { srsDeck = d; },
        getKnownWords: () => knownWords,
        setKnownWords: (k) => { knownWords = k; }
    };
}