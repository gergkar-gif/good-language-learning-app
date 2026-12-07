// ============================================
// RECOMMENDATION ENGINE — one recommendation, shown on Home
// ============================================
// Step 3 of the Learner model & personalized path roadmap initiative, built
// on step 1 (engine/learnerPath.js, position) and step 2
// (engine/learnerModel.js, four-state grammar/vocab competence).
//
// `primary` is the same three candidates engine/home.js already computed
// separately (a post-unit practice nudge, a per-lesson mini-game offer, or
// the plain "keep going" continue card), now centralized behind one call
// with the SAME precedence Home always used — formalized, not re-ranked.
// Re-ranking Home's hierarchy with LearnerModel evidence is explicitly a
// later, separate roadmap step (step 4, "Simplify Home experience
// hierarchy," which the roadmap itself lists as blocked by this one) — not
// this step's job. The post-unit practice nudge is scenario-only (a
// matching conversation roleplay) — a plain grammar recap of the unit used
// to force this same forced-primary slot too, but that gave grammar an
// outsized precedence no other driller got; it now competes as an ordinary
// _miniGameNudge() candidate like everything else (2026-09-23).
//
// There is no secondary tier (removed 2026-09-28, along with Workshop's
// "Recommended for you" card): Home shows exactly one recommendation, so
// every signal that matters — weak skills/words/drillers, the lesson just
// finished, the elective track — competes for that one slot instead.
//
// Also owns the shared "what's next" action every driller's results screen
// mounts (mountNextAction()) — the roadmap's other named gap: every
// driller's results screen used to be a closed loop with no forward action.

const RecommendationEngine = (function () {
    'use strict';

    function esc(value) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(value) : String(value == null ? '' : value);
    }

    // Curated skill names live in content/<lang>/indexes/grammar-titles.json
    // (e.g. "cambio-radical-reflexivos" -> "stem-changing reflexive verbs"),
    // written lowercase-first so they sit mid-sentence in practice
    // suggestions ("You made a few mistakes with … lately."). A skill
    // missing from the file falls back to its id with spaces, which reads
    // better mid-sentence than title case. Keyed by the resolved path (not a single flat
    // variable) so switching course language at runtime — no reload —
    // can't keep serving whichever language's map happened to load first;
    // humanizeSkill() re-resolves the current path on every call, cheap
    // since it's just a string join, not a fetch.
    const _grammarTitlesCache = {};
    const _scenariosCache = {};

    async function _loadScenariosForLang() {
        if (typeof Content === 'undefined' || typeof Lang === 'undefined') return [];
        const path = Lang.content('conversation-scenarios.json');
        if (!_scenariosCache[path]) {
            const data = await Content.json(path).catch(() => null);
            if (!data) return [];
            _scenariosCache[path] = data.scenarios || [];
        }
        return _scenariosCache[path];
    }

    function _getTaughtWords() {
        let tw = (typeof TaughtWords !== 'undefined') ? TaughtWords : null;
        if (!tw && typeof require !== 'undefined') {
            try { tw = require('./taughtWords.js'); } catch (e) {}
        }
        return tw;
    }

    // A scenario or exchange word counts as known (ROADMAP 154, user
    // 2026-12-04) when it is in knownWords, or its SRS card has review
    // history and isn't weak, or, with no SRS history, the lesson that
    // introduces it is known (complete with 70%+ first-try accuracy). A
    // finished lesson alone, or any SRS review however it went, no longer
    // makes a word known.
    const WEAK_EASE_CEILING = 2.0; // same as LearnerModel's

    function _isLemmaKnown(lemma, tw) {
        if (!lemma) return false;
        const norm = lemma.trim().toLowerCase();
        const targetOf = w => (typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(w) : (w.spanish || w.lemma || w.target);

        // 1. knownWords (graduated or declared known)
        if (typeof isKnown === 'function' && isKnown(norm)) return true;
        if (typeof knownWords !== 'undefined' && Array.isArray(knownWords)) {
            if (knownWords.some(w => {
                const target = targetOf(w);
                return target && target.toLowerCase() === norm;
            })) {
                return true;
            }
        }

        // 2. SRS evidence decides when there is any
        if (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) {
            const card = srsDeck.find(w => {
                const target = targetOf(w);
                return target && target.toLowerCase() === norm;
            });
            if (card && (card.reviews > 0 || card.lapses > 0)) {
                return typeof card.ease === 'number' && card.ease >= WEAK_EASE_CEILING;
            }
        }

        // 3. No SRS history: the introducing lesson must be known
        if (tw && typeof tw.isLessonKnownFor === 'function') return tw.isLessonKnownFor(norm);
        return false;
    }

    async function scenarioReadiness(scenario) {
        const tw = _getTaughtWords();
        if (tw && typeof tw.load === 'function') {
            await tw.load();
        }
        return scenarioReadinessSync(scenario);
    }

    function scenarioReadinessSync(scenario) {
        if (!scenario) {
            return { readyCount: 0, totalCount: 0, percentage: 100, isReady: true, missing: [], readyLemmas: [] };
        }

        const tw = _getTaughtWords();

        let lemmas = [];
        if (Array.isArray(scenario.requiredLemmas) && scenario.requiredLemmas.length > 0) {
            lemmas = scenario.requiredLemmas.map(w => (typeof w === 'string' ? w.trim().toLowerCase() : '')).filter(Boolean);
        } else if (Array.isArray(scenario.turns)) {
            const extracted = new Set();
            for (const t of scenario.turns) {
                const kw = (t.validationCriteria && t.validationCriteria.targetKeywords) || [];
                for (const k of kw) {
                    if (typeof k === 'string') {
                        const clean = k.trim().toLowerCase();
                        if (clean.length > 2 && !clean.includes(' ')) {
                            extracted.add(clean);
                        }
                    }
                }
            }
            lemmas = Array.from(extracted);
        }

        lemmas = Array.from(new Set(lemmas));

        const hasLearnerData = (tw && typeof tw.isReached === 'function') ||
            (typeof srsDeck !== 'undefined') ||
            (typeof knownWords !== 'undefined') ||
            (typeof LearnerModel !== 'undefined' && typeof LearnerModel.wordState === 'function');

        if (!hasLearnerData || lemmas.length === 0) {
            return {
                readyCount: lemmas.length,
                totalCount: lemmas.length,
                percentage: 100,
                isReady: true,
                missing: [],
                readyLemmas: lemmas.slice()
            };
        }

        const readyLemmas = [];
        const missing = [];

        for (const lem of lemmas) {
            if (_isLemmaKnown(lem, tw)) {
                readyLemmas.push(lem);
            } else {
                missing.push(lem);
            }
        }

        const percentage = lemmas.length > 0 ? Math.round((readyLemmas.length / lemmas.length) * 100) : 100;
        const isReady = percentage >= 80;

        return {
            readyCount: readyLemmas.length,
            totalCount: lemmas.length,
            percentage,
            isReady,
            missing,
            readyLemmas
        };
    }

    async function _scenarioForUnit(unitId) {
        if (!unitId) return null;
        try {
            const scenarios = await _loadScenariosForLang();
            return scenarios.find(s => (s.unitIds || []).includes(unitId)) || null;
        } catch (e) {
            return null;
        }
    }

    // Written Exchanges (Workshop's Writing Studio) — same shape and same
    // unitIds-matching idea as the oral scenarios above, so a unit that
    // teaches written-register content (texting a friend, a work email) can
    // earn the same forced-primary "put it into practice" slot an oral
    // scenario does, rather than being reachable only by opening Workshop
    // manually.
    const _exchangesCache = {};

    async function _loadExchangesForLang() {
        if (typeof Content === 'undefined' || typeof Lang === 'undefined') return [];
        const path = Lang.content('writing-exchanges.json');
        if (!_exchangesCache[path]) {
            const data = await Content.json(path).catch(() => null);
            if (!data) return [];
            _exchangesCache[path] = data.scenarios || [];
        }
        return _exchangesCache[path];
    }

    async function _exchangeForUnit(unitId) {
        if (!unitId) return null;
        try {
            const exchanges = await _loadExchangesForLang();
            return exchanges.find(x => (x.unitIds || []).includes(unitId)) || null;
        } catch (e) {
            return null;
        }
    }

    async function _ensureGrammarTitles() {
        if (typeof Content === 'undefined' || typeof Lang === 'undefined') return {};
        const path = Lang.content('indexes/grammar-titles.json');
        if (!_grammarTitlesCache[path]) {
            const data = await Content.json(path).catch(() => null);
            if (!data) return {};
            _grammarTitlesCache[path] = data;
        }
        return _grammarTitlesCache[path];
    }

    // The Vocabulary Driller (engine/workshop.js) is gated to B1+ — its
    // context-inference exercises don't work with a beginner's vocabulary.
    // Mirrored here so this engine never recommends a driller its own
    // picker would refuse to show.
    function _vocabularyAvailable() {
        if (typeof LearnerPath === 'undefined' || !LearnerPath.currentLevel || typeof LEVEL_ORDER === 'undefined') return false;
        return LEVEL_ORDER.indexOf(LearnerPath.currentLevel()) >= LEVEL_ORDER.indexOf('B1');
    }

    // Where a word-review practice card lands —
    // mirrors engine/studyPlanRunner.js's own dispatch for its 'match'/
    // 'review' plan items: goTab('review') + Decks.reviewDeck() for a plain
    // review, or DeckMatch.render() straight into the deck browser's own
    // container for a match (same container Decks itself swaps content
    // into for its own match mode — see engine/decks.js's studyMode
    // branch), with onExit handing the container back to Decks.render().
    function _openSrs(candidate) {
        const isMatch = candidate.action === 'match' && typeof DeckMatch !== 'undefined';
        if (typeof showTab === 'function') {
            // skipReviewReset: we immediately mount DeckMatch or start
            // Decks.reviewDeck() below — without this, showTab's own
            // un-awaited Decks.render() can resolve afterwards and overwrite
            // the session with the plain deck list.
            showTab('review', document.querySelector('.nav button[data-tab="review"]'), { skipReviewReset: true });
        }
        if (isMatch) {
            const host = document.getElementById('decks-root');
            if (host) {
                DeckMatch.render(host, {
                    words: candidate.words,
                    deckId: 'weakest-words',
                    srsCredit: true,
                    exitLabel: 'Back to Decks',
                    onExit: () => { if (typeof Decks !== 'undefined') Decks.render(); }
                });
            }
        } else if (typeof Decks !== 'undefined' && Decks.reviewDeck) {
            Decks.reviewDeck('all', { limit: candidate.words.length });
        }
    }

    function humanizeSkill(id) {
        const key = String(id || '');
        const path = (typeof Lang !== 'undefined') ? Lang.content('indexes/grammar-titles.json') : null;
        const titles = path ? _grammarTitlesCache[path] : null;
        if (titles && titles[key]) return titles[key];
        return key.replace(/[-_]+/g, ' ');
    }

    // ----------------------------------------
    // DISMISSAL STATE (moved from engine/home.js)
    // ----------------------------------------
    // A unit's practice nudge, once resolved (practised or skipped), never
    // comes back for that unit. Persisted per course via Lang.key(), same
    // as before this moved.
    function dismissedUnitsKey() {
        return Lang.key('unitPracticeDismissed');
    }

    function dismissedUnits() {
        try {
            return JSON.parse(localStorage.getItem(dismissedUnitsKey()) || '[]');
        } catch (error) {
            return [];
        }
    }

    function dismissUnit(unitId) {
        const list = dismissedUnits();
        if (!list.includes(unitId)) {
            list.push(unitId);
            try { localStorage.setItem(dismissedUnitsKey(), JSON.stringify(list)); }
            catch (error) { /* private browsing with storage disabled — the nudge just won't stay dismissed */ }
        }
    }

    // A mini-game offer, once resolved (played or skipped), never comes
    // back for that lesson.
    function miniGameDismissedKey() {
        return Lang.key('miniGameDismissed');
    }

    function miniGameDismissed(lessonId) {
        try {
            const seen = JSON.parse(localStorage.getItem(miniGameDismissedKey()) || '{}');
            return !!seen[lessonId];
        } catch (error) {
            return false;
        }
    }

    function dismissMiniGame(lessonId) {
        try {
            const seen = JSON.parse(localStorage.getItem(miniGameDismissedKey()) || '{}');
            seen[lessonId] = true;
            localStorage.setItem(miniGameDismissedKey(), JSON.stringify(seen));
        } catch (error) {
            // Private browsing with storage disabled — same tradeoff other
            // dismissal state already accepts.
        }
    }

    // ----------------------------------------
    // GRAMMAR + VOCABULARY CANDIDATE (absorbed from engine/recommend.js)
    // ----------------------------------------
    // Weak — LearnerModel's ranked signal. Recent — no weak signal exists
    // yet for grammar, so fall back to whatever grammar concept the most
    // recently completed lesson's unit leaned on most. Vocabulary has no
    // "recent" fallback here; a caller that also knows which lesson just
    // finished can fall back to that lesson's own new words itself.
    async function _grammarVocabCandidate() {
        const topSkill = (await LearnerModel.weakSkills(1))[0];
        let skill = topSkill ? topSkill.skillId : null;
        let skillReason = skill ? 'weak' : null;
        let unit = null, levelKey = null;

        if (!skill) {
            const lessonId = LearnerPath.lastCompletedLessonId();
            const found = lessonId ? LearnerPath.unitFor(lessonId) : null;
            if (found) {
                skill = await Recommend.unitSkillFor(found.unit);
                if (skill) {
                    skillReason = 'recent';
                    unit = found.unit;
                    levelKey = found.levelKey;
                }
            }
        }

        const words = _vocabularyAvailable()
            ? LearnerModel.weakWords().map(w => ({ lemma: w.lemma, translation: w.translation, pos: w.pos }))
            : [];
        const wordsReason = words.length ? 'weak' : null;

        if (!skill && !words.length) return null;
        return { skill, skillReason, words, wordsReason, unit, levelKey };
    }

    // ----------------------------------------
    // PRIMARY CANDIDATES (moved from engine/home.js, same bodies)
    // ----------------------------------------

    // Home's post-unit practice beat: the last lesson completed was the
    // last lesson in its unit, that unit hasn't already been resolved, and
    // a matching conversation scenario exists to point at. Only a scenario
    // earns this forced-primary slot — it's a genuinely different,
    // communicative capstone a learner wouldn't otherwise be steered
    // toward. A plain grammar recap of the unit used to fall back to here
    // too, but that gave grammar special precedence no other driller got;
    // it now just competes as an ordinary _miniGameNudge() candidate
    // (Candidate 1, "Targeted Grammar") via its own "recent" fallback.
    async function _practiceNudge() {
        const lessonId = LearnerPath.lastCompletedLessonId();
        if (!lessonId) return null;

        const found = LearnerPath.unitFor(lessonId);
        if (!found) return null;

        const { levelKey, unit } = found;
        const lessons = unit.lessons || [];
        const last = lessons[lessons.length - 1];
        if (!last || last.id !== lessonId) return null; // not the unit's last lesson

        if (dismissedUnits().includes(unit.id)) return null;

        // `type` distinguishes oral vs written here — deliberately not
        // `kind`, which the caller below sets to the outer 'unit-nudge' via
        // Object.assign(); reusing `kind` on this returned object would
        // silently win that merge and the card would never render (see the
        // 2026-09-23 fix that gave this its own key).
        // Scenarios and exchanges are recommended only when the completed unit
        // is the capstone unit of the scenario and the learner is vocabulary-ready
        // (>= 80% of required lemmas known/reached).
        const scenario = await _scenarioForUnit(unit.id);
        if (scenario) {
            const uids = scenario.unitIds || [];
            const isCapstone = uids.length === 0 || uids[uids.length - 1] === unit.id;
            const readiness = await scenarioReadiness(scenario);
            if (isCapstone && readiness.isReady) {
                return { levelKey, unit, scenario, type: 'scenario', readiness };
            }
        }

        const exchange = await _exchangeForUnit(unit.id);
        if (exchange) {
            const uids = exchange.unitIds || [];
            const isCapstone = uids.length === 0 || uids[uids.length - 1] === unit.id;
            const readiness = await scenarioReadiness(exchange);
            if (isCapstone && readiness.isReady) {
                return { levelKey, unit, exchange, type: 'exchange', readiness };
            }
        }

        return null;
    }

    // Home's per-lesson counterpart: a short practice session offered in
    // Continue's place after a lesson — but only when there's a real,
    // recent weakness to point at. With nothing weak this returns null and
    // Continue leads: a card that always stands in the way just teaches
    // people to tap "Not now" without reading it. Every candidate below
    // must make its blurb true.
    //
    // "Recent" is TROUBLE_RECENT_OPENS app opens for grammar (see
    // LearnerModel.troubleSkills()) and RECENT_DAYS for the signals that
    // carry dates (drill sessions, speaking attempts).
    const RECENT_DAYS = 14;
    const MIN_MISSED_WORDS = 3;

    function _isRecent(iso) {
        const t = iso ? Date.parse(iso) : NaN;
        return isFinite(t) && Date.now() - t <= RECENT_DAYS * 24 * 60 * 60 * 1000;
    }

    // Words the learner has actually got wrong: below the starting ease
    // (only 'again'/'hard' move it down), or looked up in the Reader on
    // several days (`ease: null`). weakWords() on its own returns the
    // lowest-ease cards even when none was ever missed.
    //
    // A card only counts while it's due: a correct match credits only due
    // cards and never raises ease (creditPractice() in engine/srs.js), so
    // without this the same lowest-ease ten came back after every lesson,
    // played or not. Due, a played card is rescheduled and drops out, and
    // the next-weakest due words take its place.
    function _missedWords() {
        if (typeof LearnerModel === 'undefined' || !LearnerModel.weakWords) return [];
        const start = (typeof SRS_CONFIG !== 'undefined') ? SRS_CONFIG.START_EASE : 2.5;
        const now = Date.now();
        const targetOf = c => (typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(c) : (c.spanish || c.lemma || c.target);
        const cardFor = lemma => {
            if (typeof srsDeck === 'undefined' || !Array.isArray(srsDeck)) return null;
            const norm = String(lemma || '').trim().toLowerCase();
            return srsDeck.find(c => {
                const t = targetOf(c);
                return t && t.trim().toLowerCase() === norm;
            }) || null;
        };
        return LearnerModel.weakWords(100)
            .filter(w => w.ease == null || w.ease < start)
            .filter(w => {
                const card = cardFor(w.lemma);
                return !card || !card.nextReview || Date.parse(card.nextReview) <= now;
            })
            .slice(0, 10);
    }

    const TENSE_LABELS = {
        'indicativo.presente': 'the present tense',
        'indicativo.preterito': 'the preterite tense',
        'indicativo.imperfecto': 'the imperfect tense',
        'indicativo.futuro': 'the future tense',
        'indicativo.condicional': 'the conditional tense',
        'subjuntivo.presente': 'the present subjunctive',
        'subjuntivo.imperfecto': 'the imperfect subjunctive',
        'pres.indef': 'present indefinite conjugation',
        'pres.def': 'definite conjugation',
        'past.indef': 'past indefinite conjugation',
        'past.def': 'definite past conjugation'
    };

    function _verbDrillerId() {
        const code = (typeof Lang !== 'undefined' && Lang.code) ? Lang.code() : 'es';
        return code === 'hu' ? 'hu-verb' : 'verbs';
    }

    function _verbDrillOptions(tense, encounteredTenses, encounteredVerbs) {
        if (_verbDrillerId() === 'hu-verb') {
            const opts = { autoStart: true, count: 5, knownOnly: true };
            if (tense) opts.tense = tense;
            return opts;
        }
        const opts = { mode: 'speed', autoStart: true, duration: 60, knownOnly: true };
        if (tense) opts.tense = tense;
        if (Array.isArray(encounteredTenses) && encounteredTenses.length) opts.tenses = encounteredTenses;
        if (Array.isArray(encounteredVerbs) && encounteredVerbs.length) opts.verbs = encounteredVerbs;
        return opts;
    }

    // What each weak driller's card says and opens with. Speaking has its
    // own candidate below.
    const DRILLER_OFFERS = {
        verbs: { title: 'Verb conjugation', buttonLabel: 'Conjugation practice, timed', topic: 'verb conjugation', invite: 'Practice it here:', priority: 90, options: (level, ctx) => _verbDrillOptions(ctx && ctx.tense, ctx && ctx.encounteredTenses, ctx && ctx.encounteredVerbs) },
        'hu-verb': { title: 'Verb conjugation', buttonLabel: 'Conjugation practice', topic: 'verb conjugation', invite: 'Practice it here:', priority: 90, options: (level, ctx) => _verbDrillOptions(ctx && ctx.tense, ctx && ctx.encounteredTenses, ctx && ctx.encounteredVerbs) },
        'hu-suffix': { title: 'Suffixes', buttonLabel: 'Suffix practice', topic: 'suffixes', invite: 'Practice them here:', priority: 90, options: () => ({ autoStart: true, count: 5 }) },
        'hu-prefix': { title: 'Verbal prefixes', buttonLabel: 'Prefix practice', topic: 'verbal prefixes', invite: 'Practice them here:', priority: 90, options: () => ({ autoStart: true, count: 5 }) },
        'hu-morphology': { title: 'Word structure', buttonLabel: 'Word structure practice', topic: 'word structure', invite: 'Practice it here:', priority: 90, options: () => ({ autoStart: true, count: 5 }) },
        translation: { title: 'Sentence translation', buttonLabel: 'Sentence translation', topic: 'sentence translation', invite: 'Practice it here:', priority: 88, options: level => ({ autoStart: true, count: 5, level, direction: 'alternate' }) },
        listening: { title: 'Listening', buttonLabel: 'Listening practice', topic: 'listening', invite: 'Practice it here:', priority: 88, options: level => ({ autoStart: true, count: 5, level }) }
    };

    // The drillers that draw on the sentence index (translation-index.json),
    // which spans a whole level, not the learner's position (ROADMAP 154).
    // An offer needs MIN_READY_PAIRS sentences (5 per session, plus
    // listening's decoys); fewer and it's dropped. Listening draws on
    // lessons reached ("seen"); speaking and translation on lessons known
    // (70%+ first-try accuracy, LearnerPath.isLessonKnown).
    const SENTENCE_DRILLERS = ['translation', 'listening'];
    const KNOWN_DRILLERS = ['speaking', 'translation'];
    const MIN_READY_PAIRS = 8;

    async function _hasReadyPairs(level, skill, known) {
        if (typeof LearnerPath === 'undefined' || !LearnerPath.readyPairs) return true;
        return (await LearnerPath.readyPairs(level, skill, !!known)).length >= MIN_READY_PAIRS;
    }

    const SEC_PER_REVIEW = 20;
    const SEC_PER_GRAMMAR_Q = 30;
    const SEC_PER_VOCAB_WORD = 25;
    const SEC_PER_LISTENING_Q = 35;
    const SEC_PER_SPEAKING_Q = 35;
    const SEC_PER_TRANSLATION_Q = 30;
    const SEC_PER_MORPH_Q = 15;
    const SEC_PER_MATCH_PAIR = 8;
    const BLOCK_MINUTES = 1.5;
    const REVIEW_BLOCK_WORDS = 10;
    const VERB_SPEED_SECONDS = 60;
    const DEFAULT_LESSON_MINUTES = 10;

    function _chunks(list, size) {
        const out = [];
        for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
        return out;
    }

    function _perBlock(secPerItem) {
        return Math.max(1, Math.round(BLOCK_MINUTES * 60 / secPerItem));
    }

    // ----------------------------------------
    // OUTCOMES + COOL-DOWN
    // ----------------------------------------
    // What happened to each card Home showed: 'shown' (once per card per
    // app open), then 'taken' or 'skipped', with the app open and time.
    // A skipped practice offer stays away for SKIP_COOLDOWN_OPENS opens, so
    // "Not now" isn't met by the same card after the next lesson; a taken
    // one isn't offered again in the same sitting. outcomeStats() rolls
    // the log up per card type for the ?recstats view (engine/home.js).
    // Backed up by engine/sync.js with the rest of the course's progress.
    const SKIP_COOLDOWN_OPENS = 5;
    const OUTCOMES_KEPT = 300;

    function _outcomesKey() {
        return Lang.key('recommendationOutcomes');
    }

    function _outcomes() {
        try { return JSON.parse(localStorage.getItem(_outcomesKey()) || '[]'); }
        catch (error) { return []; }
    }

    // `type:detail`, e.g. 'grammar:ser-estar', 'srs:', 'elective:latam'.
    function _offerKey(offer) {
        if (!offer) return '';
        if (offer.kind === 'unit-nudge') return 'unit-nudge:' + (offer.type || '');
        if (offer.kind === 'elective') return 'elective:' + (offer.unit ? offer.unit.track : '');
        if (offer.kind === 'welcome-back') return 'welcome-back:';
        if (offer.kind === 'reading') return 'reading:' + (offer.storyId || '');
        if (offer.kind === 'speaking-cando') return 'speaking-cando:' + (offer.text || '');
        if (offer.kind === 'srs') return 'srs:';
        if (offer.kind === 'match') return 'match:';
        return offer.drillerId + ':' + (offer.skill || offer.tense || '');
    }

    function _noteOutcome(offer, outcome) {
        const list = _outcomes();
        list.push({ key: _offerKey(offer), outcome, open: _currentOpen(), at: new Date().toISOString() });
        try { localStorage.setItem(_outcomesKey(), JSON.stringify(list.slice(-OUTCOMES_KEPT))); }
        catch (error) { /* storage disabled — the cool-down just won't hold */ }
    }

    function _currentOpen() {
        return (typeof AppOpens !== 'undefined') ? AppOpens.current() : 0;
    }

    // Called by Home each time it renders a card other than Continue.
    function noteShown(primary) {
        if (!primary || primary.kind === 'continue') return;
        const key = _offerKey(primary);
        const open = _currentOpen();
        if (_outcomes().some(o => o.key === key && o.outcome === 'shown' && o.open === open)) return;
        _noteOutcome(primary, 'shown');
    }

    // { type: { shown, taken, skipped } } over the whole log, where type is
    // the part of the key before ':' ('grammar', 'srs', 'elective', …).
    function outcomeStats() {
        const stats = {};
        _outcomes().forEach(o => {
            const type = String(o.key).split(':')[0];
            const row = stats[type] || (stats[type] = { shown: 0, taken: 0, skipped: 0 });
            if (o.outcome in row) row[o.outcome]++;
        });
        return stats;
    }

    // A taken offer also stays away for TAKEN_COOLDOWN_HOURS: an "open" is
    // a page load, and a phone reloads the page often enough that "not in
    // the same open" alone let one card come back after every lesson.
    const TAKEN_COOLDOWN_HOURS = 4;

    function _coolingDown(offer, outcomes, open) {
        const key = _offerKey(offer);
        const now = Date.now();
        return outcomes.some(o => o.key === key && (
            (o.outcome === 'skipped' && open - o.open < SKIP_COOLDOWN_OPENS) ||
            (o.outcome === 'taken' && (o.open === open ||
                now - Date.parse(o.at) < TAKEN_COOLDOWN_HOURS * 60 * 60 * 1000))));
    }

    // Vocabulary themes share `teaches` with grammar (see each course's
    // indexes/skill-registry.json, `kind`), and their titles in
    // grammar-titles.json read "reading" — so a weak vocabulary slug is
    // named by the unit whose exercises carry it instead: "words from
    // 'Greetings'". Same for any skill still titled "reading" (no grammar
    // in it): "the exercises from 'Greetings'", never "mistakes with
    // reading".
    const _registryCache = {};
    const _skillUnitCache = {};

    // Lightweight ROADMAP #154 down-ranking: if a learner repeatedly skips a
    // given offer type (>= 3 skips and < 25% take rate), lower its priority so
    // other weak candidates surface ahead of it once cooldown expires.
    const SKIP_DOWNRANK_MIN_SKIPS = 3;
    const SKIP_DOWNRANK_MAX_TAKE_RATE = 0.25;
    const SKIP_DOWNRANK_PENALTY = 15;

    function _effectivePriority(candidate, stats) {
        const type = String(_offerKey(candidate)).split(':')[0];
        const row = stats && stats[type];
        if (!row || row.skipped < SKIP_DOWNRANK_MIN_SKIPS) return candidate.priority;
        const decisions = row.taken + row.skipped;
        if (decisions > 0 && (row.taken / decisions) < SKIP_DOWNRANK_MAX_TAKE_RATE) {
            return candidate.priority - SKIP_DOWNRANK_PENALTY;
        }
        return candidate.priority;
    }

    async function _skillKind(skillId) {
        const path = Lang.content('indexes/skill-registry.json');
        if (!_registryCache[path]) {
            const data = await Content.json(path).catch(() => null);
            if (!data) return 'grammar';
            _registryCache[path] = data.skills || {};
        }
        const entry = _registryCache[path][skillId];
        return (entry && entry.kind) || 'grammar';
    }

    async function _unitTitleForSkill(skillId) {
        const path = Lang.content('indexes/grammar-index.json');
        if (!_skillUnitCache[path]) {
            const index = await Content.json(path).catch(() => null);
            if (!index) return null;
            const unitByRef = {};
            const data = window._curriculumData;
            Object.values((data && data.levels) || {}).forEach(level => (level.units || []).forEach(unit =>
                (unit.lessons || []).forEach(lesson => { unitByRef[Recommend.exerciseRefFor(lesson.id)] = unit; })));
            _skillUnitCache[path] = { index, unitByRef };
        }
        const { index, unitByRef } = _skillUnitCache[path];
        const counts = new Map();
        ((index && index.bySkill && index.bySkill[skillId]) || []).forEach(entry => {
            const unit = unitByRef[entry.ref];
            if (unit) counts.set(unit, (counts.get(unit) || 0) + 1);
        });
        let best = null;
        counts.forEach((n, unit) => { if (!best || n > counts.get(best)) best = unit; });
        return best ? best.title : null;
    }

    const MIN_ENCOUNTERED_VERBS = 3;

    async function getCandidates(opts = {}) {
        const level = (opts.level || (typeof LearnerPath !== 'undefined' && LearnerPath.currentLevel ? LearnerPath.currentLevel() : 'A1')).toLowerCase();
        const lessonId = opts.lessonId !== undefined ? opts.lessonId : (typeof LearnerPath !== 'undefined' && LearnerPath.lastCompletedLessonId ? LearnerPath.lastCompletedLessonId() : null);
        const weakOnly = !!opts.weakOnly;
        const includeAll = !!opts.includeAll;
        const candidates = [];

        const tw = _getTaughtWords();
        if (tw && typeof tw.load === 'function') await tw.load();
        const encounteredTenses = (typeof LearnerModel !== 'undefined' && LearnerModel.encounteredTenses) ? await LearnerModel.encounteredTenses() : [];
        const encounteredVerbs = (typeof LearnerModel !== 'undefined' && LearnerModel.encounteredVerbs) ? await LearnerModel.encounteredVerbs() : [];
        const verbDriller = _verbDrillerId();
        const weakBlurb = topic => `You made a few mistakes with ${topic} lately.`;

        // 1. Grammar & Verb trouble skills
        const trouble = (typeof LearnerModel !== 'undefined' && LearnerModel.troubleSkills) ? await LearnerModel.troubleSkills(3) : [];
        for (let i = 0; i < trouble.length; i++) {
            const t = trouble[i];
            const isVocab = (await _skillKind(t.skillId)) === 'vocabulary';
            let topic = humanizeSkill(t.skillId);
            if (isVocab || topic === 'reading') {
                const unitTitle = await _unitTitleForSkill(t.skillId);
                topic = isVocab
                    ? (unitTitle ? `words from “${unitTitle}”` : 'some recent words')
                    : (unitTitle ? `the exercises from “${unitTitle}”` : 'some recent exercises');
            }
            const mappedTense = (!isVocab && !t.levelTest && LearnerModel.tenseForSkill)
                ? await LearnerModel.tenseForSkill(t.skillId)
                : null;
            if (mappedTense) {
                let taken = false;
                candidates.push({
                    key: verbDriller + ':' + mappedTense,
                    drillerId: verbDriller,
                    kind: verbDriller === 'verbs' ? 'verbs' : 'driller',
                    skill: t.skillId,
                    tense: mappedTense,
                    title: 'Verb conjugation',
                    buttonLabel: verbDriller === 'verbs' ? 'Conjugation practice, timed' : 'Conjugation practice',
                    blurb: weakBlurb(topic),
                    invite: 'Practice with the verbs you know:',
                    reason: 'weak',
                    priority: 100 - i,
                    urgency: (80 + (t.levelTest ? 5 : 0)) - i,
                    estMinutes: BLOCK_MINUTES,
                    options: _verbDrillOptions(mappedTense, encounteredTenses, encounteredVerbs),
                    take: () => {
                        if (taken) return null;
                        taken = true;
                        if (verbDriller === 'verbs') {
                            return Object.assign(
                                { kind: 'verbs', seconds: VERB_SPEED_SECONDS, estMinutes: BLOCK_MINUTES, knownOnly: true, tense: mappedTense },
                                encounteredTenses.length ? { tenses: encounteredTenses } : {},
                                encounteredVerbs.length ? { verbs: encounteredVerbs } : {}
                            );
                        }
                        const count = _perBlock(SEC_PER_MORPH_Q);
                        return { kind: 'driller', drillerId: verbDriller, title: 'Verb conjugation', count, estMinutes: count * SEC_PER_MORPH_Q / 60, knownOnly: true, tense: mappedTense };
                    }
                });
            } else {
                let taken = false;
                const gCount = _perBlock(SEC_PER_GRAMMAR_Q);
                candidates.push({
                    key: 'grammar:' + t.skillId,
                    drillerId: 'grammar',
                    kind: 'grammar',
                    skill: t.skillId,
                    title: isVocab ? 'Vocabulary' : 'Grammar',
                    buttonLabel: isVocab ? 'Word practice' : 'Grammar practice',
                    blurb: t.levelTest
                        ? `Your ${t.levelTest} test showed a few mistakes with ${topic}.`
                        : weakBlurb(topic),
                    invite: isVocab ? 'Practice them here:' : 'Practice it here:',
                    reason: 'weak',
                    priority: 100 - i,
                    urgency: (80 + (t.levelTest ? 5 : 0)) - i,
                    estMinutes: gCount * SEC_PER_GRAMMAR_Q / 60,
                    options: { skill: t.skillId, count: 5, autoStart: true },
                    take: () => {
                        if (taken) return null;
                        taken = true;
                        return { kind: 'grammar', skill: t.skillId, count: gCount, estMinutes: gCount * SEC_PER_GRAMMAR_Q / 60 };
                    }
                });
            }
        }

        // 2. Direct conjugation misses
        const weakConj = (typeof LearnerModel !== 'undefined' && LearnerModel.weakConjugations ? LearnerModel.weakConjugations(3) : []).filter(c => c.recentMiss);
        if (weakConj.length && !candidates.some(c => c.drillerId === verbDriller && c.tense === weakConj[0].tensePath)) {
            const topConj = weakConj[0];
            const tenseTopic = TENSE_LABELS[topConj.tensePath] || 'verb conjugation';
            let taken = false;
            candidates.push({
                key: verbDriller + ':' + topConj.tensePath,
                drillerId: verbDriller,
                kind: verbDriller === 'verbs' ? 'verbs' : 'driller',
                skill: topConj.tensePath,
                tense: topConj.tensePath,
                title: 'Verb conjugation',
                buttonLabel: verbDriller === 'verbs' ? 'Conjugation practice, timed' : 'Conjugation practice',
                blurb: weakBlurb(tenseTopic),
                invite: 'Practice with the verbs you know:',
                reason: 'weak',
                priority: 96,
                urgency: 78,
                estMinutes: BLOCK_MINUTES,
                options: _verbDrillOptions(topConj.tensePath, encounteredTenses, encounteredVerbs),
                take: () => {
                    if (taken) return null;
                    taken = true;
                    if (verbDriller === 'verbs') {
                        return Object.assign(
                            { kind: 'verbs', seconds: VERB_SPEED_SECONDS, estMinutes: BLOCK_MINUTES, knownOnly: true, tense: topConj.tensePath },
                            encounteredTenses.length ? { tenses: encounteredTenses } : {},
                            encounteredVerbs.length ? { verbs: encounteredVerbs } : {}
                        );
                    }
                    const count = _perBlock(SEC_PER_MORPH_Q);
                    return { kind: 'driller', drillerId: verbDriller, title: 'Verb conjugation', count, estMinutes: count * SEC_PER_MORPH_Q / 60, knownOnly: true, tense: topConj.tensePath };
                }
            });
        }

        // 3. Missed words
        const words = _missedWords();
        if (words.length >= MIN_MISSED_WORDS) {
            if (_vocabularyAvailable()) {
                const drilled = new Set(opts.drilledWords || []);
                const wordBlocks = _chunks(words.filter(w => !drilled.has(w.lemma)), _perBlock(SEC_PER_VOCAB_WORD));
                candidates.push({
                    key: 'vocabulary',
                    drillerId: 'vocabulary',
                    kind: 'vocabulary',
                    title: 'Vocabulary',
                    buttonLabel: 'Vocabulary practice',
                    blurb: weakBlurb('some recent words'),
                    invite: 'Practice them here:',
                    reason: 'weak',
                    priority: 95,
                    urgency: 75,
                    estMinutes: Math.min(6, words.length) * SEC_PER_VOCAB_WORD / 60,
                    options: { words: words.slice(0, 6).map(w => ({ lemma: w.lemma, translation: w.translation, pos: w.pos })), autoStart: true },
                    take: () => {
                        const block = wordBlocks.shift();
                        return block ? { kind: 'vocabulary', words: block, estMinutes: block.length * SEC_PER_VOCAB_WORD / 60 } : null;
                    }
                });
            } else {
                const action = (words.length >= 4 && typeof DeckMatch !== 'undefined') ? 'match' : 'review';
                const timeLimit = Math.min(120, words.length * SEC_PER_MATCH_PAIR);
                let taken = false;
                candidates.push({
                    key: 'srs',
                    drillerId: 'srs',
                    kind: 'srs',
                    title: 'Word review',
                    buttonLabel: action === 'match' ? 'Word matching' : 'Word review',
                    blurb: 'These are the words you find hardest in review.',
                    invite: 'Practice them here:',
                    reason: 'weak',
                    priority: 93,
                    urgency: 75,
                    estMinutes: action === 'match' ? timeLimit / 60 : Math.min(10, words.length) * SEC_PER_REVIEW / 60,
                    options: { kind: 'srs', words, action },
                    take: () => {
                        if (taken) return null;
                        taken = true;
                        if (action === 'match') {
                            return { kind: 'match', words: words.slice(0, 12), count: Math.min(12, words.length), timeLimit, estMinutes: timeLimit / 60 };
                        }
                        return { kind: 'review', count: Math.min(words.length, REVIEW_BLOCK_WORDS), estMinutes: Math.min(words.length, REVIEW_BLOCK_WORDS) * SEC_PER_REVIEW / 60 };
                    }
                });
            }
        }

        // 4. Speaking
        const canSpeak = (typeof SpeechInput !== 'undefined' && SpeechInput.isSupported())
            || (typeof ParlourTTS !== 'undefined' && ParlourTTS.available());
        const weakDrillers = (typeof LearnerModel !== 'undefined' && LearnerModel.weakDrillers ? LearnerModel.weakDrillers() : []).filter(d => _isRecent(d.lastDate));
        if (canSpeak) {
            let prod = (typeof LearnerModel !== 'undefined' && LearnerModel.weakProductionSkills)
                ? (await LearnerModel.weakProductionSkills(3, 'oral')).find(p => _isRecent(p.lastSeen)) : null;
            if (prod && !(await _hasReadyPairs(level, prod.skillId, true))) prod = null;
            if ((prod || weakDrillers.some(d => d.drillerId === 'speaking')) && await _hasReadyPairs(level, null, true)) {
                let taken = false;
                const spkCount = _perBlock(SEC_PER_SPEAKING_Q);
                candidates.push({
                    key: 'speaking' + (prod ? ':' + prod.skillId : ''),
                    drillerId: 'speaking',
                    kind: 'speaking',
                    skill: prod ? prod.skillId : null,
                    title: 'Speaking',
                    buttonLabel: 'Speaking practice',
                    blurb: prod
                        ? `You made a few mistakes with ${humanizeSkill(prod.skillId)} when speaking lately.`
                        : 'You made a few mistakes when speaking lately.',
                    invite: 'Practice it here:',
                    reason: 'weak',
                    priority: 92,
                    urgency: prod ? 70 : 60,
                    estMinutes: spkCount * SEC_PER_SPEAKING_Q / 60,
                    options: { autoStart: true, count: 5, level, skill: prod ? prod.skillId : undefined },
                    take: () => {
                        if (taken) return null;
                        taken = true;
                        return Object.assign({ kind: 'speaking', count: spkCount, level, estMinutes: spkCount * SEC_PER_SPEAKING_Q / 60 }, prod ? { skill: prod.skillId } : {});
                    }
                });
            }
        }

        // 5. Other weak drillers
        const fallbackTense = (weakConj[0] && weakConj[0].tensePath) || encounteredTenses[encounteredTenses.length - 1] || null;
        for (const d of weakDrillers) {
            if (candidates.some(c => c.drillerId === d.drillerId)) continue;
            const offer = DRILLER_OFFERS[d.drillerId];
            if (!offer) continue;
            if (SENTENCE_DRILLERS.includes(d.drillerId) && !(await _hasReadyPairs(level, null, KNOWN_DRILLERS.includes(d.drillerId)))) continue;
            let taken = false;
            let makeItem = null;
            let estMin = BLOCK_MINUTES;
            if (d.drillerId === 'listening') {
                const count = _perBlock(SEC_PER_LISTENING_Q);
                estMin = count * SEC_PER_LISTENING_Q / 60;
                makeItem = () => ({ kind: 'listening', count, level, estMinutes: estMin });
            } else if (d.drillerId === 'translation') {
                const count = _perBlock(SEC_PER_TRANSLATION_Q);
                estMin = count * SEC_PER_TRANSLATION_Q / 60;
                makeItem = () => ({ kind: 'translation', count, level, estMinutes: estMin });
            } else if (d.drillerId.indexOf('hu-') === 0) {
                const count = _perBlock(SEC_PER_MORPH_Q);
                estMin = count * SEC_PER_MORPH_Q / 60;
                makeItem = () => ({ kind: 'driller', drillerId: d.drillerId, title: offer.title, count, estMinutes: estMin });
            } else if (d.drillerId === 'verbs') {
                makeItem = () => Object.assign(
                    { kind: 'verbs', seconds: VERB_SPEED_SECONDS, estMinutes: BLOCK_MINUTES, knownOnly: true },
                    fallbackTense ? { tense: fallbackTense } : {},
                    encounteredTenses.length ? { tenses: encounteredTenses } : {},
                    encounteredVerbs.length ? { verbs: encounteredVerbs } : {}
                );
            }
            candidates.push({
                key: 'driller:' + d.drillerId,
                drillerId: d.drillerId,
                kind: d.drillerId === 'verbs' ? 'verbs' : (d.drillerId === 'listening' ? 'listening' : (d.drillerId === 'translation' ? 'translation' : 'driller')),
                title: offer.title,
                buttonLabel: offer.buttonLabel,
                blurb: weakBlurb(offer.topic),
                invite: offer.invite,
                reason: 'weak',
                priority: offer.priority,
                urgency: 60 + Math.min(10, Math.round((60 - (d.avgAccuracy || 0)) / 6)),
                estMinutes: estMin,
                options: offer.options(level, { tense: fallbackTense, encounteredTenses, encounteredVerbs }),
                take: () => {
                    if (taken) return null;
                    taken = true;
                    return makeItem ? makeItem() : null;
                }
            });
        }

        // 6. Curriculum-driven Verb Practice
        const foundUnit = (typeof LearnerPath !== 'undefined' && LearnerPath.unitFor) ? LearnerPath.unitFor(lessonId) : null;
        if (foundUnit && foundUnit.unit && !dismissedUnits().includes(foundUnit.unit.id)) {
            const uLessons = foundUnit.unit.lessons || [];
            const lastInUnit = uLessons[uLessons.length - 1];
            if (lastInUnit && lastInUnit.id === lessonId && encounteredVerbs.length >= MIN_ENCOUNTERED_VERBS && typeof Recommend !== 'undefined' && Recommend.unitSkillFor) {
                const unitSkill = await Recommend.unitSkillFor(foundUnit.unit);
                const unitTense = (unitSkill && LearnerModel.tenseForSkill) ? await LearnerModel.tenseForSkill(unitSkill) : null;
                if (unitTense && !candidates.some(c => c.drillerId === verbDriller)) {
                    const tenseLabel = TENSE_LABELS[unitTense] || humanizeSkill(unitSkill);
                    let taken = false;
                    candidates.push({
                        key: verbDriller + ':' + unitTense,
                        drillerId: verbDriller,
                        kind: verbDriller === 'verbs' ? 'verbs' : 'driller',
                        skill: unitSkill,
                        tense: unitTense,
                        title: 'Verb conjugation',
                        buttonLabel: verbDriller === 'verbs' ? 'Conjugation practice, timed' : 'Conjugation practice',
                        blurb: `You have learned ${tenseLabel} and ${encounteredVerbs.length} verbs in your lessons so far.`,
                        invite: 'Practice the verbs you know:',
                        reason: 'encountered',
                        priority: 85,
                        urgency: 70,
                        estMinutes: BLOCK_MINUTES,
                        options: _verbDrillOptions(unitTense, encounteredTenses, encounteredVerbs),
                        take: () => {
                            if (taken) return null;
                            taken = true;
                            if (verbDriller === 'verbs') {
                                return Object.assign(
                                    { kind: 'verbs', seconds: VERB_SPEED_SECONDS, estMinutes: BLOCK_MINUTES, knownOnly: true, tense: unitTense },
                                    encounteredTenses.length ? { tenses: encounteredTenses } : {},
                                    encounteredVerbs.length ? { verbs: encounteredVerbs } : {}
                                );
                            }
                            const count = _perBlock(SEC_PER_MORPH_Q);
                            return { kind: 'driller', drillerId: verbDriller, title: 'Verb conjugation', count, estMinutes: count * SEC_PER_MORPH_Q / 60, knownOnly: true, tense: unitTense };
                        }
                    });
                }
            }
        }

        if (weakOnly) return candidates;

        // 7. Developing grammar skills
        if (includeAll && typeof LearnerModel !== 'undefined' && LearnerModel.weakSkills) {
            const allSkills = await LearnerModel.weakSkills();
            const developing = allSkills.filter(s => s.state === 'developing');
            for (let rank = 0; rank < developing.length; rank++) {
                const s = developing[rank];
                if (candidates.some(c => c.skill === s.skillId)) continue;
                let taken = false;
                const gCount = _perBlock(SEC_PER_GRAMMAR_Q);
                candidates.push({
                    key: 'grammar:' + s.skillId,
                    drillerId: 'grammar',
                    kind: 'grammar',
                    skill: s.skillId,
                    title: 'Grammar',
                    buttonLabel: 'Grammar practice',
                    blurb: `Keep practicing ${humanizeSkill(s.skillId)}.`,
                    invite: 'Practice it here:',
                    reason: 'developing',
                    priority: 50 - rank,
                    urgency: 50 - rank,
                    estMinutes: gCount * SEC_PER_GRAMMAR_Q / 60,
                    options: { skill: s.skillId, count: 5, autoStart: true },
                    take: () => {
                        if (taken) return null;
                        taken = true;
                        return { kind: 'grammar', skill: s.skillId, count: gCount, estMinutes: gCount * SEC_PER_GRAMMAR_Q / 60 };
                    }
                });
            }
            if (!allSkills.length && !trouble.length) {
                const gv = await _grammarVocabCandidate();
                if (gv && gv.skill && !candidates.some(c => c.skill === gv.skill)) {
                    let taken = false;
                    const gCount = _perBlock(SEC_PER_GRAMMAR_Q);
                    candidates.push({
                        key: 'grammar:' + gv.skill,
                        drillerId: 'grammar',
                        kind: 'grammar',
                        skill: gv.skill,
                        title: 'Grammar',
                        buttonLabel: 'Grammar practice',
                        blurb: `Practice ${humanizeSkill(gv.skill)}.`,
                        invite: 'Practice it here:',
                        reason: 'filler',
                        priority: 25,
                        urgency: 10,
                        estMinutes: gCount * SEC_PER_GRAMMAR_Q / 60,
                        options: { skill: gv.skill, count: 5, autoStart: true },
                        take: () => {
                            if (taken) return null;
                            taken = true;
                            return { kind: 'grammar', skill: gv.skill, count: gCount, estMinutes: gCount * SEC_PER_GRAMMAR_Q / 60 };
                        }
                    });
                }
            }
        }

        // 8. Due reviews (SRS cards due)
        const due = (typeof getDueCards === 'function') ? getDueCards() : [];
        if (due.length && !candidates.some(c => c.kind === 'review' || c.kind === 'srs')) {
            let left = due.length;
            candidates.push({
                key: 'review',
                drillerId: 'srs',
                kind: 'review',
                title: 'Word review',
                buttonLabel: 'Review due words',
                blurb: `${due.length} ${due.length === 1 ? 'word is' : 'words are'} due for review.`,
                invite: 'Review them now:',
                reason: 'review',
                priority: 89,
                urgency: 90 + Math.min(10, Math.floor(due.length / 5)),
                estMinutes: Math.min(left, REVIEW_BLOCK_WORDS) * SEC_PER_REVIEW / 60,
                options: { action: 'review' },
                take: () => {
                    if (left <= 0) return null;
                    const count = Math.min(left, REVIEW_BLOCK_WORDS);
                    left -= count;
                    return { kind: 'review', count, estMinutes: count * SEC_PER_REVIEW / 60 };
                }
            });
        }

        // 9. Available drillers as filler (listening, translation, hu-morphology, verbs)
        if (includeAll && typeof LearnerModel !== 'undefined' && LearnerModel.availableDrillers) {
            const avail = LearnerModel.availableDrillers();
            const sentenceOk = await _hasReadyPairs(level);
            const knownOk = await _hasReadyPairs(level, null, true);
            for (const d of avail) {
                if (candidates.some(c => c.drillerId === d.drillerId)) continue;
                let taken = false;
                let makeItem = null;
                let estMin = BLOCK_MINUTES;
                if (d.drillerId === 'listening') {
                    if (!canSpeak && (typeof ParlourTTS === 'undefined' || !ParlourTTS.available())) continue;
                    if (!sentenceOk) continue;
                    const count = _perBlock(SEC_PER_LISTENING_Q);
                    estMin = count * SEC_PER_LISTENING_Q / 60;
                    makeItem = () => ({ kind: 'listening', count, level, estMinutes: estMin });
                } else if (d.drillerId === 'speaking') {
                    if (!canSpeak || !knownOk) continue;
                    const count = _perBlock(SEC_PER_SPEAKING_Q);
                    estMin = count * SEC_PER_SPEAKING_Q / 60;
                    makeItem = () => ({ kind: 'speaking', count, level, estMinutes: estMin });
                } else if (d.drillerId === 'translation') {
                    if (!knownOk) continue;
                    const count = _perBlock(SEC_PER_TRANSLATION_Q);
                    estMin = count * SEC_PER_TRANSLATION_Q / 60;
                    makeItem = () => ({ kind: 'translation', count, level, estMinutes: estMin });
                } else if (d.drillerId === 'verbs') {
                    makeItem = () => Object.assign(
                        { kind: 'verbs', seconds: VERB_SPEED_SECONDS, estMinutes: BLOCK_MINUTES, knownOnly: true },
                        fallbackTense ? { tense: fallbackTense } : {},
                        encounteredTenses.length ? { tenses: encounteredTenses } : {},
                        encounteredVerbs.length ? { verbs: encounteredVerbs } : {}
                    );
                } else if (d.drillerId.indexOf('hu-') === 0) {
                    const count = _perBlock(SEC_PER_MORPH_Q);
                    estMin = count * SEC_PER_MORPH_Q / 60;
                    makeItem = () => ({ kind: 'driller', drillerId: d.drillerId, title: d.title, count, estMinutes: estMin });
                }
                if (makeItem) {
                    candidates.push({
                        key: 'driller:' + d.drillerId,
                        drillerId: d.drillerId,
                        kind: d.drillerId === 'verbs' ? 'verbs' : (d.drillerId === 'listening' ? 'listening' : (d.drillerId === 'speaking' ? 'speaking' : (d.drillerId === 'translation' ? 'translation' : 'driller'))),
                        title: d.title || d.drillerId,
                        buttonLabel: d.title || d.drillerId,
                        blurb: `Practice ${d.title || d.drillerId}.`,
                        invite: 'Practice here:',
                        reason: 'filler',
                        priority: 20,
                        urgency: 10,
                        estMinutes: estMin,
                        options: { autoStart: true, count: 5, level },
                        take: () => {
                            if (taken) return null;
                            taken = true;
                            return makeItem();
                        }
                    });
                }
            }
        }

        // 10. Match Game
        if ((includeAll || !weakOnly) && typeof DeckMatch !== 'undefined') {
            const weak = (typeof LearnerModel !== 'undefined' && LearnerModel.weakWords) ? LearnerModel.weakWords(20) : [];
            let pool = weak.length >= 4 ? weak.slice(0, 12) : [];
            if (pool.length < 4 && typeof srsDeck !== 'undefined' && srsDeck.length >= 4) {
                pool = srsDeck.slice(0, 12).map(c => ({ lemma: c.spanish || c.lemma, translation: c.english || c.translation }));
            }
            if (pool.length >= 4 && !candidates.some(c => c.kind === 'match')) {
                const pairs = Math.min(pool.length, Math.max(4, Math.round(BLOCK_MINUTES * 60 / SEC_PER_MATCH_PAIR)));
                const timeLimit = Math.min(120, pairs * SEC_PER_MATCH_PAIR);
                let taken = false;
                candidates.push({
                    key: 'match',
                    drillerId: 'match',
                    kind: 'match',
                    title: 'Word matching',
                    buttonLabel: 'Play match game',
                    blurb: 'Fast-paced word matching with the words you know.',
                    invite: 'Match pairs here:',
                    reason: 'filler',
                    priority: 20,
                    urgency: 10,
                    estMinutes: timeLimit / 60,
                    words: pool.slice(0, pairs),
                    timeLimit,
                    options: { words: pool.slice(0, pairs), timeLimit },
                    take: () => {
                        if (taken) return null;
                        taken = true;
                        return { kind: 'match', words: pool.slice(0, pairs), count: pairs, timeLimit, estMinutes: timeLimit / 60 };
                    }
                });
            }
        }

        // 11. Library Reading
        if ((includeAll || !weakOnly) && typeof Reader !== 'undefined' && Reader.ensureStories && Reader.getRecommendations) {
            try {
                await Reader.ensureStories();
                const rec = Reader.getRecommendations();
                const story = rec && rec.comfortable && rec.comfortable.story;
                if (story && !candidates.some(c => c.kind === 'reading')) {
                    const est = story.estimatedMinutes || 5;
                    let taken = false;
                    candidates.push({
                        key: 'reading:' + story.id,
                        drillerId: 'reading',
                        kind: 'reading',
                        storyId: story.id,
                        title: story.title,
                        buttonLabel: `Read: ${story.title}`,
                        blurb: `Read "${story.title}" in the Library.`,
                        invite: 'Start reading:',
                        reason: 'filler',
                        priority: 15,
                        urgency: 10,
                        estMinutes: est,
                        options: { storyId: story.id },
                        take: () => {
                            if (taken) return null;
                            taken = true;
                            return { kind: 'reading', storyId: story.id, title: story.title, estMinutes: est };
                        }
                    });
                }
            } catch (e) { /* ignore reading errors */ }
        }

        // 12. Next lesson / Level test
        if (opts.includeLesson) {
            const step = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
            const doneLessons = opts.doneLessons || new Set();
            if (step && step.kind === 'lesson' && !doneLessons.has(step.lesson.id)) {
                const est = step.lesson.estimatedMinutes || DEFAULT_LESSON_MINUTES;
                let taken = false;
                candidates.push({
                    key: 'lesson',
                    drillerId: 'continue',
                    kind: 'lesson',
                    title: step.lesson.title,
                    buttonLabel: `Lesson: ${step.lesson.title}`,
                    blurb: 'Continue your course progression.',
                    invite: 'Start lesson:',
                    reason: 'continue',
                    priority: 30,
                    urgency: 30,
                    estMinutes: est,
                    take: () => {
                        if (taken) return null;
                        taken = true;
                        return { kind: 'lesson', lessonId: step.lesson.id, title: step.lesson.title, estMinutes: est };
                    }
                });
            }
        }

        return candidates;
    }

    async function _miniGameNudge() {
        const lessonId = LearnerPath.lastCompletedLessonId();
        if (!lessonId || miniGameDismissed(lessonId) || typeof LearnerModel === 'undefined') return null;

        const level = (LearnerPath.currentLevel ? LearnerPath.currentLevel() : 'A1').toLowerCase();
        const candidates = await getCandidates({ level, lessonId, weakOnly: true });

        const outcomes = _outcomes();
        const stats = outcomeStats();
        const open = _currentOpen();
        const pick = candidates
            .filter(c => !_coolingDown(c, outcomes, open))
            .sort((a, b) => _effectivePriority(b, stats) - _effectivePriority(a, stats))[0];
        if (!pick) return null;

        return {
            lessonId,
            challengeTitle: pick.title,
            drillerId: pick.drillerId,
            skill: pick.skill || null,
            tense: pick.tense || null,
            buttonLabel: pick.buttonLabel,
            blurb: pick.blurb,
            invite: pick.invite,
            reason: pick.reason || 'weak',
            options: pick.options
        };
    }

    // ----------------------------------------
    // ELECTIVE-TRACK CANDIDATE
    // ----------------------------------------
    // A dual-track level's non-core track (B1 Spain's CCSE citizenship-exam
    // units, B1 Latin America's history units) is real content but not core
    // grammar progression, so engine/learnerPath.js's courseWalk() no
    // longer walks it and the level test no longer waits on it. It still
    // deserves surfacing, just occasionally, as Home's one card, after any
    // practice offer for the lesson just finished and before the plain
    // continue card: once ELECTIVE_CADENCE core lessons of this level have
    // been completed since the offer was last started or skipped (counted
    // from the level's start the first time), so elective lessons
    // themselves don't move the rhythm. "Not now" also skips that unit via
    // the same dismissedUnits() store the practice nudge uses, so the next
    // offer moves on to the following unit.
    const ELECTIVE_CADENCE = 5;

    function _electiveKey() {
        return Lang.key('electiveResolvedAt');
    }

    function _coreDoneIn(entry, progress) {
        return (entry.units || []).filter(u => !u.track || u.track === 'core')
            .flatMap(u => u.lessons || []).filter(l => progress[l.id]).length;
    }

    function _electiveResolvedAt(level) {
        try { return (JSON.parse(localStorage.getItem(_electiveKey()) || '{}'))[level] || 0; }
        catch (error) { return 0; }
    }

    function _resolveElective(primary) {
        const entry = window._curriculumData.levels[primary.levelKey];
        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        try {
            const all = JSON.parse(localStorage.getItem(_electiveKey()) || '{}');
            all[primary.levelKey] = _coreDoneIn(entry, progress);
            localStorage.setItem(_electiveKey(), JSON.stringify(all));
        } catch (error) { /* storage disabled — the offer just comes back sooner */ }
    }

    function _electiveCandidate() {
        if (typeof LearnerPath === 'undefined' || !LearnerPath.currentLevel) return null;

        const data = window._curriculumData;
        const level = LearnerPath.currentLevel();
        const entry = data && data.levels && data.levels[level];
        if (!entry || !entry.tracks) return null;

        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        if (_coreDoneIn(entry, progress) - _electiveResolvedAt(level) < ELECTIVE_CADENCE) return null;
        const dismissed = dismissedUnits();
        const electiveUnits = (entry.units || []).filter(u => u.track && u.track !== 'core' && !dismissed.includes(u.id));

        for (const unit of electiveUnits) {
            const lesson = (unit.lessons || []).find(l => !progress[l.id]);
            if (!lesson) continue;
            const track = entry.tracks.find(t => t.id === unit.track);
            return { kind: 'elective', levelKey: level, unit, lesson, trackTitle: (track && track.title) || unit.track, trackDescription: track && track.description };
        }
        return null;
    }

    // ----------------------------------------
    // WELCOME BACK
    // ----------------------------------------
    // Back after a real break (AppOpens.returned(), engine/init.js: 3+
    // days since the previous open) with RETURN_MIN_DUE or more words due:
    // a review first makes the next lesson easier than walking into it
    // cold. Offered for RETURN_CARD_HOURS after the return, until taken or
    // skipped. Due grammar isn't counted — it comes back on its own in the
    // next lesson's recycle block.
    const RETURN_CARD_HOURS = 12;
    const RETURN_MIN_DUE = 5;

    function _dueWordCount() {
        if (typeof srsDeck === 'undefined' || !Array.isArray(srsDeck)) return 0;
        if (typeof countDueToday === 'function') return countDueToday();
        const now = Date.now();
        return srsDeck.filter(card => !card.nextReview || Date.parse(card.nextReview) <= now).length;
    }

    function _welcomeBack() {
        const back = (typeof AppOpens !== 'undefined' && AppOpens.returned) ? AppOpens.returned() : null;
        const at = back ? Date.parse(back.at) : NaN;
        if (!isFinite(at) || Date.now() - at > RETURN_CARD_HOURS * 60 * 60 * 1000) return null;
        if (_outcomes().some(o => o.key === 'welcome-back:' && o.outcome !== 'shown' && Date.parse(o.at) >= at)) return null;
        const due = _dueWordCount();
        if (due < RETURN_MIN_DUE) return null;
        return { kind: 'welcome-back', days: back.days, due };
    }

    // ----------------------------------------
    // THE ENGINE
    // ----------------------------------------

    async function recommend() {
        // Warmed up here so it's ready by the time any caller downstream
        // computes a label via humanizeSkill() -- every real
        // recommendation is produced through this function first.
        await _ensureGrammarTitles();

        const back = _welcomeBack();
        if (back) return { primary: back };

        const nudge = await _practiceNudge();
        if (nudge) return { primary: Object.assign({ kind: 'unit-nudge' }, nudge) };

        const mini = await _miniGameNudge();
        if (mini) return { primary: Object.assign({ kind: 'mini-game' }, mini) };

        const elective = _electiveCandidate();
        if (elective) return { primary: elective };

        const step = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
        return { primary: { kind: 'continue', step } };
    }

    // ----------------------------------------
    // PIECE C: SHARED "WHAT'S NEXT" RESULTS-SCREEN ACTION
    // ----------------------------------------

    function _nextActionInfo(primary) {
        let title, sub, cta;
        if (primary.kind === 'continue') {
            if (!primary.step) return null; // course finished
            if (primary.step.kind === 'test') {
                title = `${primary.step.level} level test`;
                cta = `Take ${primary.step.level} test`;
                sub = 'Course checkpoint · 80% to move on';
            } else {
                title = primary.step.lesson.title;
                cta = `Next: ${primary.step.lesson.title}`;
                sub = 'Continue your course';
            }
        } else if (primary.kind === 'unit-nudge') {
            if (primary.type === 'exchange') {
                title = `Written Exchange: ${primary.exchange.title}`;
                cta = `Start exchange: ${primary.exchange.title}`;
                sub = `Put "${primary.unit.title || 'that unit'}" into a written conversation`;
            } else {
                title = `Oral Roleplay: ${primary.scenario.title}`;
                cta = `Start roleplay: ${primary.scenario.title}`;
                sub = `Put "${primary.unit.title || 'that unit'}" into conversation`;
            }
        } else if (primary.kind === 'welcome-back') {
            title = 'Review due words';
            cta = `Review ${primary.due} words`;
            sub = 'Due while you were away';
        } else if (primary.kind === 'elective') {
            title = `${primary.trackTitle}: ${primary.unit.title}`;
            cta = `Start: ${primary.lesson.title}`;
            sub = `${primary.trackTitle} · optional track`;
        } else if (primary.kind === 'mini-game') {
            title = primary.challengeTitle || (primary.skill ? `Grammar: ${humanizeSkill(primary.skill)}` : 'Practice');
            cta = primary.buttonLabel || title;
            sub = primary.blurb || "Reinforce what you just learned";
        } else if (primary.kind === 'reading') {
            title = primary.title ? `Read: ${primary.title}` : 'Library reading';
            cta = `Read: ${primary.title || 'story'}`;
            sub = 'Practice reading comprehension in the Library';
        } else if (primary.kind === 'speaking-cando') {
            title = 'Speaking prompt';
            cta = `Speak: ${primary.text || 'prompt'}`;
            sub = 'Quick spoken response';
        } else if (primary.kind === 'match') {
            title = 'Word matching';
            cta = 'Play match game';
            sub = 'Speed word association';
        } else if (primary.kind === 'srs') {
            title = 'Word review';
            cta = `Review ${primary.due || (primary.options && primary.options.words ? primary.options.words.length : 'due')} words`;
            sub = 'Spaced repetition review';
        } else {
            return null;
        }

        return { title, cta, sub };
    }

    function _nextActionHtml(primary) {
        const info = _nextActionInfo(primary);
        if (!info) return '';

        return `
            <div class="wk-next-action">
                <span class="wk-next-eyebrow">What's next?</span>
                <button type="button" class="vbtn vbtn-primary wk-next-primary-btn" data-next-action="1">${esc(info.cta)} →</button>
                <span class="wk-next-sub">${esc(info.sub)}</span>
            </div>
        `;
    }

    // A Workshop driller renders into #drills-root, which only exists inside
    // the #drills tab. This card is mounted on all sorts of results screens
    // (lesson-complete, a driller's own results, Home) that aren't
    // necessarily that tab -- without switching first, Workshop.open()
    // still runs and updates Workshop's internal state, but paints into a
    // hidden container while the learner keeps looking at whatever screen
    // they clicked from, which reads as the button doing nothing at all.
    function _openWorkshopDriller(drillerId, options) {
        if (typeof showTab === 'function') {
            showTab('drills', document.querySelector('.nav button[data-tab="drills"]'));
        }
        if (typeof Workshop !== 'undefined') Workshop.open(drillerId, options);
    }

    function _routeTo(primary) {
        if (typeof Workshop !== 'undefined') Workshop.close();
        if (primary.kind === 'continue') {
            if (!primary.step) return;
            if (primary.step.kind === 'test') {
                if (typeof LevelTest !== 'undefined') LevelTest.open(primary.step.level);
            } else if (typeof startLesson === 'function') {
                startLesson(primary.step.lesson.id);
            }
        } else if (primary.kind === 'welcome-back') {
            _noteOutcome(primary, 'taken');
            if (typeof showTab === 'function') showTab('review', document.querySelector('.nav button[data-tab="review"]'), { skipReviewReset: true });
            if (typeof Decks !== 'undefined' && Decks.reviewDeck) Decks.reviewDeck('all');
        } else if (primary.kind === 'unit-nudge') {
            dismissUnit(primary.unit.id);
            _noteOutcome(primary, 'taken');
            if (primary.type === 'exchange') {
                _openWorkshopDriller('writing', { scenarioId: primary.exchange.id, returnTab: 'home' });
            } else {
                _openWorkshopDriller('speaking', { scenarioId: primary.scenario.id, returnTab: 'home' });
            }
        } else if (primary.kind === 'elective') {
            _resolveElective(primary);
            _noteOutcome(primary, 'taken');
            if (typeof startLesson === 'function') startLesson(primary.lesson.id);
        } else if (primary.kind === 'mini-game') {
            dismissMiniGame(primary.lessonId);
            _noteOutcome(primary, 'taken');
            if (primary.drillerId === 'srs') {
                _openSrs(primary.options);
            } else {
                _openWorkshopDriller(primary.drillerId, primary.options);
            }
        } else if (primary.kind === 'reading') {
            _noteOutcome(primary, 'taken');
            if (typeof showTab === 'function') showTab('reader', document.querySelector('.nav button[data-tab="reader"]'));
            if (typeof Reader !== 'undefined' && typeof Reader.loadStory === 'function' && primary.storyId) {
                Reader.loadStory(primary.storyId);
            }
        } else if (primary.kind === 'speaking-cando') {
            _noteOutcome(primary, 'taken');
            _openWorkshopDriller('speaking', { targetCompetency: primary.text, level: primary.level, maxSeconds: primary.seconds || 40, autoStart: true });
        } else if (primary.kind === 'match') {
            _noteOutcome(primary, 'taken');
            if (typeof DeckMatch !== 'undefined' && DeckMatch.start) DeckMatch.start(primary.words, primary.timeLimit);
            else _openSrs({ action: 'match', words: primary.words });
        } else if (primary.kind === 'srs') {
            _noteOutcome(primary, 'taken');
            _openSrs(primary.options || { action: 'review' });
        }
    }

    // Home's "Not now", for whichever card is showing.
    function skip(primary) {
        if (!primary || primary.kind === 'continue') return;
        if (primary.kind === 'mini-game') dismissMiniGame(primary.lessonId);
        if (primary.kind === 'unit-nudge' || primary.kind === 'elective') dismissUnit(primary.unit.id);
        if (primary.kind === 'elective') _resolveElective(primary);
        if (primary.kind === 'reading' || primary.kind === 'match' || primary.kind === 'srs' || primary.kind === 'speaking-cando') {
            _noteOutcome(primary, 'skipped');
            return;
        }
        _noteOutcome(primary, 'skipped');
    }

    // Mounted on results screens. When a results actions container (.vspeed-results-actions)
    // is present, the Next Activity is mounted at the TOP as the primary forward action,
    // and "Practice Again" is demoted to secondary.
    async function mountNextAction(container, options) {
        if (!container) return;

        // Step 5 (Time-Based Sessions): while a StudyPlan is in progress,
        // every driller/lesson/review results screen's "what's next" should
        // point back into the plan's own queue, not a fresh, unrelated
        // generic recommendation.
        if (typeof StudyPlan !== 'undefined' && StudyPlan.isActive()) {
            if (typeof StudyPlanRunner !== 'undefined') StudyPlanRunner.mountNextAction(container);
            return;
        }

        const opts = options || {};
        let rec;
        try {
            rec = await recommend();
        } catch (error) {
            return;
        }
        if (!rec || !rec.primary) return;

        // Don't send the learner straight back into the driller they just
        // finished — point them on along the course instead, or to the next
        // candidate if another weakness needs attention.
        if (rec.primary.kind === 'mini-game' && rec.primary.drillerId === opts.excludeDrillerId) {
            const level = (typeof LearnerPath !== 'undefined' && LearnerPath.currentLevel)
                ? LearnerPath.currentLevel().toLowerCase() : 'a1';
            const candidates = await getCandidates({ level, excludeDrillerId: opts.excludeDrillerId });
            const outcomes = _outcomes();
            const stats = outcomeStats();
            const open = _currentOpen();
            const nextCandidate = candidates
                .filter(c => c.drillerId !== opts.excludeDrillerId && !_coolingDown(c, outcomes, open) && c.priority >= 80)
                .sort((a, b) => _effectivePriority(b, stats) - _effectivePriority(a, stats))[0];

            if (nextCandidate) {
                rec = {
                    primary: {
                        kind: 'mini-game',
                        lessonId: (typeof LearnerPath !== 'undefined' && LearnerPath.lastCompletedLessonId) ? LearnerPath.lastCompletedLessonId() : null,
                        challengeTitle: nextCandidate.title,
                        drillerId: nextCandidate.drillerId,
                        skill: nextCandidate.skill || null,
                        tense: nextCandidate.tense || null,
                        buttonLabel: nextCandidate.buttonLabel,
                        blurb: nextCandidate.blurb,
                        invite: nextCandidate.invite,
                        reason: nextCandidate.reason || 'weak',
                        options: nextCandidate.options
                    }
                };
            } else {
                const step = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
                rec = { primary: { kind: 'continue', step } };
            }
        }

        const info = _nextActionInfo(rec.primary);
        if (!info) return;

        const actionsEl = container.querySelector('.vspeed-results-actions') || container.querySelector('.sp-results-actions') || container.querySelector('.dkm-done-actions');
        if (actionsEl) {
            const playAgainBtn = actionsEl.querySelector('[data-action="play-again"]') || actionsEl.querySelector('[data-action="practice-again"]') || actionsEl.querySelector('[data-match-restart]');
            if (playAgainBtn) {
                playAgainBtn.classList.remove('vbtn-primary', 'sp-start-btn', 'btn-primary');
                playAgainBtn.classList.add('vbtn-secondary', 'dk-secondary');
            }

            const slot = document.createElement('div');
            slot.className = 'wk-next-action-slot';
            slot.innerHTML = `
                <button type="button" class="vbtn vbtn-primary wk-next-primary-btn" data-next-action="1">${esc(info.cta)} →</button>
                <span class="wk-next-sub">${esc(info.sub)}</span>
            `;
            actionsEl.insertAdjacentElement('afterbegin', slot);

            const btn = slot.querySelector('[data-next-action]');
            if (btn) btn.addEventListener('click', () => _routeTo(rec.primary));
            return;
        }

        const html = _nextActionHtml(rec.primary);
        if (!html) return;

        container.insertAdjacentHTML('beforeend', html);
        const btn = container.querySelector('[data-next-action]');
        if (btn) btn.addEventListener('click', () => _routeTo(rec.primary));
    }

    return {
        recommend,
        open: _routeTo,
        skip,
        noteShown,
        outcomeStats,
        mountNextAction,
        dismissUnit,
        dismissMiniGame,
        getCandidates,
        grammarVocabCandidate: _grammarVocabCandidate,
        hasReadyPairs: _hasReadyPairs,
        humanizeSkill,
        ensureGrammarTitles: _ensureGrammarTitles,
        scenarioReadiness,
        scenarioReadinessSync,
        _scenarioForUnit,
        _practiceNudge,
        _miniGameNudge
    };
})();

if (typeof window !== 'undefined') {
    window.RecommendationEngine = RecommendationEngine;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = RecommendationEngine;
}
