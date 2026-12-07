// ============================================
// LEARNER PATH — "where is the learner?"
// ============================================
// Step 1 of the Learner model & personalized path roadmap initiative (see
// ROADMAP.md). One reliable source of truth for current level/unit/lesson
// position, the next curriculum step, and a last-activity timestamp — kept
// separate from curriculum position, since touching the app isn't the same
// as finishing something in it.
//
// engine/progress.js remains the low-level completion-record store
// (getProgress/markLessonComplete/isLessonComplete) — this module sits one
// layer above it and owns position computation, which used to be scattered
// across engine/recommend.js (unitFor, lastCompletedLessonId) and
// engine/home.js (nextStep and its private helpers). Consolidating fixes a
// real bug along the way: engine/curriculum.js's unit/lesson-path screens
// used to compute "current" with a simpler, independent algorithm (first
// incomplete item in curriculum order) that could disagree with Home's
// Continue card (which follows the learner forward from their last
// completed lesson) whenever someone skipped ahead or tested out of a
// level. Both now read from nextStep() here.

const LearnerPath = (function () {
    'use strict';

    // ----------------------------------------
    // COMPLETION (thin delegate — progress.js stays the store)
    // ----------------------------------------

    function isComplete(lessonId) {
        return (typeof isLessonComplete === 'function') ? isLessonComplete(lessonId) : false;
    }

    // ----------------------------------------
    // POSITION PRIMITIVES (moved verbatim from engine/recommend.js)
    // ----------------------------------------

    // Which unit (and level) a lesson id belongs to, or null if the
    // curriculum isn't loaded or the id isn't in it.
    function unitFor(lessonId) {
        const data = window._curriculumData;
        if (!data || !data.levels || !lessonId) return null;

        for (const levelKey of Object.keys(data.levels)) {
            const units = data.levels[levelKey].units || [];
            const unit = units.find(u => (u.lessons || []).some(l => l.id === lessonId));
            if (unit) return { levelKey, unit };
        }
        return null;
    }

    // The lesson most recently marked complete, by timestamp.
    function lastCompletedLessonId() {
        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        let bestId = null, bestTime = -1;
        Object.keys(progress).forEach(id => {
            const t = Date.parse((progress[id] || {}).completedAt || '') || 0;
            if (t > bestTime) { bestTime = t; bestId = id; }
        });
        return bestId;
    }

    // Total lessons completed across the whole course. Several callers
    // (engine/recommendationEngine.js's mini-game candidates) gate on this
    // to avoid offering a driller before the learner has enough history for
    // it to make sense.
    function completedCount() {
        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        return Object.keys(progress).length;
    }

    // Every lesson exercise file the learner has reached: all lessons (any
    // track) in course order up to the furthest one completed, plus every
    // lesson of a level whose test was passed. Skills are tagged across
    // levels (an A1 unit-3 skill also tags B2 exercises), so anything that
    // drills or ranks a skill reads this to stay within where the learner
    // actually is. null when the curriculum isn't loaded — callers then
    // don't gate at all.
    function _reachedLessons() {
        const data = window._curriculumData;
        if (!data || !data.levels) return null;
        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        const order = (typeof LEVEL_ORDER !== 'undefined') ? LEVEL_ORDER : ['A1'];

        const coreLessons = [];
        const completedElectives = [];
        let reachedUpTo = -1;
        order.forEach(level => {
            const entry = data.levels[level];
            ((entry && entry.units) || []).forEach(u => {
                if (_isCoreUnit(u)) {
                    (u.lessons || []).forEach(l => coreLessons.push(l));
                } else {
                    (u.lessons || []).forEach(l => {
                        if (progress[l.id]) completedElectives.push(l);
                    });
                }
            });
            const test = (typeof LevelTest !== 'undefined') ? LevelTest.resultFor(level) : null;
            if (test && test.passed) reachedUpTo = coreLessons.length - 1;
        });
        coreLessons.forEach((l, i) => { if (progress[l.id] && i > reachedUpTo) reachedUpTo = i; });
        return coreLessons.slice(0, reachedUpTo + 1).concat(completedElectives);
    }

    // Same lesson-id -> exercises-file split as Recommend.exerciseRefFor().
    function _exerciseRef(lessonId) {
        const parts = lessonId.replace(/^lesson\./, '').split('.');
        return `exercises/${parts[0]}/${parts[0]}-${parts.slice(1).join('-')}-ex.json`;
    }

    function reachedExerciseRefs() {
        const lessons = _reachedLessons();
        return lessons ? new Set(lessons.map(l => _exerciseRef(l.id))) : null;
    }

    // "Known", not just "seen" (ROADMAP 154, thresholds set by the user
    // 2026-12-04): a lesson is known once it is complete with a first-try
    // accuracy of KNOWN_ACCURACY or more on its latest attempt. Completions
    // with no stored accuracy (finished before accuracy was recorded, or
    // marked complete by a passed level test or placement) count as known.
    const KNOWN_ACCURACY = 70;
    function isLessonKnown(lessonId) {
        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        const entry = progress[lessonId];
        if (!entry) return false;
        return typeof entry.accuracy !== 'number' || entry.accuracy >= KNOWN_ACCURACY;
    }

    // The exercises files of reached lessons that are also known. A file
    // shared by several lessons is known only if all of them are. null when
    // the curriculum isn't loaded, like reachedExerciseRefs().
    function knownExerciseRefs() {
        const lessons = _reachedLessons();
        if (!lessons) return null;
        const byRef = new Map();
        lessons.forEach(l => {
            const ref = _exerciseRef(l.id);
            byRef.set(ref, (byRef.has(ref) ? byRef.get(ref) : true) && isLessonKnown(l.id));
        });
        return new Set([...byRef].filter(([, ok]) => ok).map(([ref]) => ref));
    }

    // The practice sentences from lessons the learner has reached. `ref` is
    // a sentence's lesson exercises file, written by
    // scripts/build_translation_index.py; backfill sentences have none and
    // so never count as reached. This is "seen": listening draws on it.
    // filterKnown() is the stricter pool speaking and translation draw on.
    // Unfiltered when the curriculum isn't loaded.
    function filterReached(pairs) {
        const reached = reachedExerciseRefs();
        return reached ? pairs.filter(p => p.ref && reached.has(p.ref)) : pairs;
    }

    function filterKnown(pairs) {
        const known = knownExerciseRefs();
        return known ? pairs.filter(p => p.ref && known.has(p.ref)) : pairs;
    }

    // The sentences an engine- or plan-launched driller may draw on for a
    // level (and skill): reached, core track, no falling back to the whole
    // pool when the filter comes up empty. Callers drop the offer if too few.
    // `known` = true narrows to known lessons (speaking, translation).
    const _pairCache = {};
    async function readyPairs(level, skill, known) {
        if (typeof Content === 'undefined' || typeof Lang === 'undefined') return [];
        const path = Lang.content('indexes/translation-index.json');
        if (!_pairCache[path]) {
            _pairCache[path] = Content.json(path).then(d => d.pairs || []).catch(() => {
                delete _pairCache[path];
                return [];
            });
        }
        const target = level && level !== 'all' ? String(level).toUpperCase() : null;
        const pairs = await _pairCache[path];
        return (known ? filterKnown(pairs) : filterReached(pairs)).filter(p =>
            (!target || (p.level && p.level.toUpperCase() === target)) &&
            (!skill || (p.skillIds && p.skillIds.includes(skill))) &&
            (!p.track || p.track === 'core'));
    }

    // ----------------------------------------
    // NEXT STEP (moved verbatim from engine/home.js)
    // ----------------------------------------

    // A level's own "core" track — the grammar-progression units every
    // learner is expected to walk in order. A level with no tracks at all
    // (most of them) is entirely core. The other track(s) a dual-track
    // level defines (B1 Spain's CCSE citizenship-exam units, B1 Latin
    // America's history units) are real content but not core grammar
    // progression — they're elective, surfaced separately by
    // RecommendationEngine's elective-track nudge rather than sitting in
    // the mandatory forward walk or gating the level test.
    function _isCoreUnit(unit) {
        return !unit.track || unit.track === 'core';
    }

    // The whole course, flattened into one ordered walk — every core-track
    // lesson, and a level-test placeholder right after each level's last
    // core lesson, in the same level→unit→lesson order the app has always
    // used. nextStep() below walks this twice: once forward from wherever
    // the learner actually left off, once from the very start as a
    // fallback.
    function courseWalk() {
        const data = window._curriculumData;
        if (!data || !data.levels) return [];
        const order = (typeof LEVEL_ORDER !== 'undefined') ? LEVEL_ORDER : ['A1'];

        const steps = [];
        order.forEach(level => {
            const entry = data.levels[level];
            const units = ((entry && entry.units) || []).filter(_isCoreUnit);
            const lessons = units.flatMap(u => u.lessons || []);
            if (!lessons.length) return;

            lessons.forEach(lesson => {
                // The unit's own title is more useful here than the level's —
                // "Greetings & Introductions" says more than "Fundamentals".
                const unit = units.find(u => (u.lessons || []).some(l => l.id === lesson.id));
                steps.push({ kind: 'lesson', level, title: (unit && unit.title) || entry.title || '', lesson });
            });
            steps.push({ kind: 'test', level, title: entry.title || '' });
        });
        return steps;
    }

    function stepIsDone(step, progress) {
        if (step.kind === 'lesson') return !!progress[step.lesson.id];
        const result = (typeof LevelTest !== 'undefined') ? LevelTest.resultFor(step.level) : null;
        return !!(result && result.passed);
    }

    function levelStats(level, progress) {
        const data = window._curriculumData;
        const entry = data && data.levels && data.levels[level];
        const lessons = ((entry && entry.units) || []).filter(_isCoreUnit).flatMap(u => u.lessons || []);
        return { done: lessons.filter(l => progress[l.id]).length, total: lessons.length };
    }

    function stepToResult(step, progress) {
        const stats = levelStats(step.level, progress);
        if (step.kind === 'test') {
            const result = (typeof LevelTest !== 'undefined') ? LevelTest.resultFor(step.level) : null;
            return { kind: 'test', level: step.level, title: step.title, result, done: stats.done, total: stats.total };
        }
        return { kind: 'lesson', level: step.level, title: step.title, lesson: step.lesson, done: stats.done, total: stats.total };
    }

    // The next thing to continue with. Follows the learner rather than the
    // course's own order: it continues forward from wherever their most
    // recently completed lesson actually sits, so clearing Unit 10 out of
    // order recommends Unit 11 next, not a snap back to Unit 1 just because
    // it's still the earliest unfinished thing overall. Only falls back to
    // sweeping from the very start of the course — the old, order-only
    // behaviour — once there's genuinely nothing left ahead, which is what
    // keeps a real gap left behind (an earlier unit never finished) from
    // being lost track of forever rather than just not being the default.
    //
    // This is the ONE canonical "current position" algorithm — every screen
    // that needs to mark something "current" (Home's Continue card,
    // curriculum.js's unit-path and lesson-path screens) should read from
    // here rather than keeping its own, simpler notion of "current".
    function nextStep() {
        const data = window._curriculumData;
        if (!data || !data.levels) return null;

        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        const steps = courseWalk();
        if (!steps.length) return null;

        const coreIds = new Set(steps.filter(s => s.kind === 'lesson').map(s => s.lesson.id));
        let lastId = null, bestTime = -1;
        Object.keys(progress).forEach(id => {
            if (!coreIds.has(id)) return;
            const t = Date.parse((progress[id] || {}).completedAt || '') || 0;
            if (t > bestTime) { bestTime = t; lastId = id; }
        });
        const lastIndex = lastId ? steps.findIndex(s => s.kind === 'lesson' && s.lesson.id === lastId) : -1;

        if (lastIndex !== -1) {
            for (let i = lastIndex + 1; i < steps.length; i++) {
                const step = steps[i];
                if (stepIsDone(step, progress)) continue;

                // A level test only belongs here once the whole level is
                // actually done — reaching it mid-forward-scan while an
                // earlier lesson in the SAME level is still incomplete
                // (behind the scan's start point, so never visited above)
                // means there's a real gap to go back to first. Stop
                // scanning forward and fall through to the sweep below,
                // which will find that gap rather than offering the test
                // prematurely.
                if (step.kind === 'test') {
                    const stats = levelStats(step.level, progress);
                    if (stats.done < stats.total) break;
                }

                return stepToResult(step, progress);
            }
        }

        for (let i = 0; i < steps.length; i++) {
            if (!stepIsDone(steps[i], progress)) return stepToResult(steps[i], progress);
        }

        return null;    // every lesson finished and every test passed
    }

    // The CEFR level the learner is currently working in — the level of
    // whatever nextStep() says is next. Falls forward to the course's
    // highest level once nextStep() returns null (every lesson and test
    // done), rather than snapping back to the first level.
    function currentLevel() {
        const step = nextStep();
        if (step && step.level) return step.level;
        const order = (typeof LEVEL_ORDER !== 'undefined') ? LEVEL_ORDER : ['A1'];
        return order[order.length - 1];
    }

    // ----------------------------------------
    // LAST ACTIVITY (new)
    // ----------------------------------------

    // Scoped per course, same reasoning as progress.js's progressKey() — a
    // learner studying both Spanish and Hungarian has two meaningfully
    // different "last touched" answers, unlike XP/streak (engine/xp.js),
    // which is deliberately global across courses.
    const lastActivityKey = () => Lang.key('lastActivity');

    // Called on real engagement (a lesson actually opening with content),
    // not on tab navigation or app open — see the call site in
    // engine/lessons.js's startLesson() for why that's the right spot.
    function touchActivity() {
        try {
            localStorage.setItem(lastActivityKey(), new Date().toISOString());
        } catch (error) {
            // Private browsing with storage disabled — activity just won't
            // be remembered this session, same tolerance as other
            // localStorage writes elsewhere in the app.
        }
    }

    function lastActivityAt() {
        try {
            const raw = localStorage.getItem(lastActivityKey());
            if (!raw) return null;
            const t = Date.parse(raw);
            return Number.isNaN(t) ? null : raw;
        } catch (error) {
            return null;
        }
    }

    return {
        isComplete,
        unitFor,
        lastCompletedLessonId,
        completedCount,
        reachedExerciseRefs,
        filterReached,
        isLessonKnown,
        knownExerciseRefs,
        filterKnown,
        readyPairs,
        KNOWN_ACCURACY,
        nextStep,
        currentLevel,
        touchActivity,
        lastActivityAt
    };
})();
