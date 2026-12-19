// ============================================
// LESSON ENGINE
// ============================================
// Lessons are loaded dynamically from content/<lang>/lessons/*.json
// Two lesson formats are supported during the migration:
//   1. legacy  -> lesson.steps[] with embedded `html`
//   2. structured -> lesson.sections[] referencing content files
// The renderer builds all HTML. Content files stay data-only.
// ============================================

let lessons = {};
let currentLesson = null;
let currentStepIndex = 0;

// End-of-lesson remediation: exercises missed on their first try within a
// lesson are re-served, one at a time, after the last regular step — the
// "let's make sure that sticks" pass. missedSteps is the queue still to
// come; originalStepCount is where the regular lesson ends and the redo
// pass begins, so the progress bar can tell the two apart. See
// finalizeMissedTracking() and nextLessonStep().
let missedSteps = [];
let originalStepCount = 0;

// Which step INDICES have already been graded once this lesson sitting —
// keyed by position in currentLesson.steps, not by stepState (a fresh
// object every render, so it can't remember anything across a re-render
// on its own). The Back button re-renders an earlier step fully
// interactive, on purpose (a learner should be able to look at it again),
// but re-answering it must not count as a second graded interaction:
// without this, solveStep()/failStep() would double lessonStats, and for
// a recycle-block step, double-update its SM-2 schedule for one real
// review. A remediation redo is exempt from this by construction — it's
// pushed onto a NEW index at the end of currentLesson.steps (see
// nextLessonStep()), never the index it originally failed at, so it's
// correctly treated as a fresh, gradable attempt.
let gradedStepIndices = new Set();

// Speaking/challenge steps already sent back for their one end-of-lesson
// retry, so a second miss on the retry doesn't queue them again.
let requeuedMicSteps = new Set();

// Feeds the end-of-lesson summary screen. lessonStartTime is a wall-clock
// timestamp so the elapsed time survives a tab switch mid-lesson the same
// way progress does. lessonStats counts every graded interaction across the
// lesson (including the remediation redo pass — those are additional
// attempts at mastery, not a do-over that should be forgotten): total is
// every step that reached solveStep()/failStep(), correctFirstTry is how
// many of those never failed on the way there. See solveStep()/failStep().
let lessonStartTime = null;
let lessonStats = { total: 0, correctFirstTry: 0 };
let lastLessonChecklist = null;

// The tab the lesson was opened from, so closing it goes back there.
let lessonReturnTab = 'learn';

// per-step interaction state, reset on every renderStep()
let stepState = {};

// Cache keyed by path, holding the in-flight/settled promise itself rather
// than only the resolved value — recycle.js now requests many of these
// concurrently via Promise.all, and several sections across different
// lessons can share the same exercise-group file. Caching the promise
// synchronously (before any await) means every concurrent caller for the
const contentCache = {};

if (typeof document !== 'undefined') {
    document.addEventListener('language-changed', () => {
        for (const key of Object.keys(contentCache)) {
            delete contentCache[key];
        }
    });
}

async function fetchContent(path) {
    const fullPath = Lang.content(path);
    // One retry before giving up: a transient fetch blip (flaky mobile
    // connection, a cold service worker) on the FIRST reference to a file
    // used to permanently drop that section's steps for the rest of the
    // lesson, while a later section referencing the same file would fetch
    // again (nothing had been cached) and quietly succeed — the lesson
    // would render with fewer total steps than it has, with no sign why.
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const response = await fetch(fullPath);
            if (!response.ok) throw new Error('Content not found: ' + fullPath);
            return await response.json();
        } catch (error) {
            if (attempt === 0) continue;
            console.warn('Content missing, using placeholder:', path);
        }
    }
    // Return a safe placeholder so the lesson doesn't crash (_missing tells
    // loadContent() not to permanently cache an offline/transient failure).
    return { title: 'Coming soon', sections: [], words: [], lines: [], exercises: [], cards: [], _missing: true };
}

function loadContent(path) {
    if (!(path in contentCache)) {
        contentCache[path] = fetchContent(path).then(res => {
            if (!res || res._missing) delete contentCache[path];
            return res;
        }, err => {
            delete contentCache[path];
            throw err;
        });
    }
    return contentCache[path];
}

async function loadLesson(lessonId) {
    const parts = lessonId.replace(/^lesson\./, '').split('.');

    const level = parts[0];                        // a1
    const rest = parts.slice(1).join('-');          // 01, 03a, or 01-01 / 01-consolidation

    const path = Lang.content(`lessons/${level}/${level}-${rest}.json`);

    try {
        const response = await fetch(path);
        if (!response.ok) {
            console.error('Lesson not found:', path);
            return null;
        }
        return await response.json();
    } catch (error) {
        console.error('Failed to load lesson:', path, error);
        return null;
    }
}

// ============================================
// SECTION EXPANSION
// ============================================
// Turns `sections` (refs to content files) into a flat list of steps.
// Legacy lessons that already ship `steps` are returned untouched.
// Every word the lesson teaches, in section order, de-duplicated by lemma.
async function collectLessonVocabulary(lesson) {
    const words = [];
    const seen = Object.create(null); // no Object.prototype keys to collide with a real lemma

    for (const section of lesson.sections || []) {
        if (section.type !== 'vocabulary') continue;
        if (section.ref) {
            const vocab = await loadContent(section.ref);
            for (const word of vocab.words || []) {
                if (!word || !word.lemma || seen[word.lemma]) continue;
                seen[word.lemma] = true;
                words.push({
                    lemma: word.lemma,
                    translation: word.translation || '',
                    pos: word.pos || 'unknown'
                });
            }
        } else if (Array.isArray(section.items)) {
            for (const item of section.items) {
                const parts = String(item).split(/\s*[—–-]\s*/);
                const lemma = (parts[0] || '').trim();
                const trans = (parts[1] || '').trim();
                if (lemma && !seen[lemma]) {
                    seen[lemma] = true;
                    words.push({
                        lemma: lemma,
                        translation: trans,
                        pos: 'unknown'
                    });
                }
            }
        }
    }

    return words;
}

async function buildSteps(lesson) {
    if (Array.isArray(lesson.steps) && lesson.steps.length) return lesson.steps;
    if (!Array.isArray(lesson.sections)) return [];

    const steps = [];
    const speakingCandidates = [];
    const seenSpeaking = new Set();

    function addSpeakingCandidate(spanish, english, priority = 1, skillIds = null) {
        if (!spanish || !english) return;
        const cleanEs = String(spanish).replace(/\([^)]*\)/g, '').trim();
        const cleanEn = String(english).replace(/\([^)]*\)/g, '').trim();
        if (cleanEs.length < 2 || seenSpeaking.has(cleanEs.toLowerCase())) return;
        seenSpeaking.add(cleanEs.toLowerCase());
        speakingCandidates.push({ spanish: cleanEs, english: cleanEn, priority, skillIds });
    }

    function injectSpeakingSteps() {
        if (steps.some(s => s.type === 'speaking') || !speakingCandidates.length) return;
        speakingCandidates.sort((a, b) => b.priority - a.priority);
        const cand1 = speakingCandidates[0];
        const cand2 = speakingCandidates[1] || speakingCandidates[0];
        const langName = typeof Lang !== 'undefined' ? Lang.name() : 'Spanish';

        steps.push({
            type: 'speaking',
            title: 'Speaking Practice 1/2',
            mode: 'read-repeat',
            sentence: cand1.spanish,
            spanish: cand1.spanish,
            english: cand1.english,
            skillIds: cand1.skillIds,
            prompt: `Listen and repeat this out loud in ${langName}:`
        });

        steps.push({
            type: 'speaking',
            title: 'Speaking Practice 2/2',
            mode: 'prompt-speak',
            sentence: cand2.spanish,
            spanish: cand2.spanish,
            english: cand2.english,
            skillIds: cand2.skillIds,
            prompt: `Translate and say this out loud in ${langName}:`
        });
    }

    async function injectCommunicativeChallenge() {
        if (steps.some(s => s.type === 'challenge')) return;
        if (!checklistStep || !checklistStep.items || !checklistStep.items.length) return;

        const primaryCanDo = checklistStep.items[0];
        const level = (lesson && lesson.level) || 'A1';
        const tier = (level === 'A1') ? 'tier1' : (level === 'A2') ? 'tier2' : 'tier3';
        const langName = typeof Lang !== 'undefined' ? Lang.name() : 'Spanish';

        // Check if curated challenges dictionary has a match
        let curated = null;
        try {
            const challengeData = await loadContent('curriculum/challenges.json');
            if (challengeData && challengeData.challenges) {
                // Exact lesson stem only: a prefix or title-word match put one
                // lesson's challenge into unrelated lessons ("b1-story" into any
                // title containing "story").
                const stem = (lesson.id || '').replace(/^lesson\./, '').split('.').join('-');
                curated = challengeData.challenges[stem] || null;
            }
        } catch (e) {}

        let challengeStep = null;
        if (curated) {
            challengeStep = {
                type: 'challenge',
                title: curated.title || 'Communicative Challenge',
                scenario: curated.scenario || '',
                prompt: curated.prompt || '',
                cues: curated.cues || [],
                target: curated.target || '',
                english: curated.english || '',
                canDo: curated.canDo || primaryCanDo,
                level: curated.level || level,
                tier: curated.tier || tier,
                modality: curated.modality || 'oral'
            };
        } else {
            // Dynamic generation based on CEFR level and Can-Do item
            const formatted = (typeof CanDoPrompt !== 'undefined')
                ? CanDoPrompt.formatPrompt(primaryCanDo, {
                    language: langName,
                    langCode: (typeof Lang !== 'undefined' ? Lang.code() : 'es'),
                    level: level,
                    modality: 'oral'
                })
                : null;

            if (tier === 'tier1') {
                const cand = (speakingCandidates && speakingCandidates[0]) || null;
                challengeStep = {
                    type: 'challenge',
                    title: `Communicative Challenge: ${formatted ? formatted.title : 'Put It Into Practice'}`,
                    scenario: (formatted && formatted.scenario) || `Put your ${langName} into action for this lesson's core goal.`,
                    prompt: (formatted && formatted.prompt) || primaryCanDo.replace(/^I can\s+/i, 'Say this in ' + langName + ': ').replace(/\.$/, ''),
                    cues: cand ? [] : ((formatted && formatted.cues) || ['Express this clearly out loud']),
                    target: cand ? (cand.spanish || cand.target || '') : '',
                    english: cand ? (cand.english || '') : '',
                    canDo: primaryCanDo,
                    level: level,
                    tier: 'tier1',
                    modality: 'oral'
                };
            } else if (tier === 'tier2') {
                challengeStep = {
                    type: 'challenge',
                    title: `Communicative Challenge: ${formatted ? formatted.title : 'Put It Into Practice'}`,
                    scenario: (formatted && formatted.scenario) || `You are in a practical everyday situation in ${langName}.`,
                    prompt: (formatted && formatted.prompt) || primaryCanDo.replace(/^I can\s+/i, 'In ' + langName + ', perform this task: '),
                    cues: (formatted && formatted.cues && formatted.cues.length) ? formatted.cues : [
                        'State your idea or request clearly',
                        `Use what you learned in this lesson`
                    ],
                    canDo: primaryCanDo,
                    level: level,
                    tier: 'tier2',
                    modality: 'oral'
                };
            } else {
                challengeStep = {
                    type: 'challenge',
                    title: `Communicative Challenge: ${formatted ? formatted.title : 'In-Depth Production'}`,
                    scenario: (formatted && formatted.scenario) || `Express your ideas, narrate, and evaluate in connected ${langName}.`,
                    prompt: (formatted && formatted.prompt) || primaryCanDo.replace(/^I can\s+/i, 'Discuss and explain: '),
                    cues: (formatted && formatted.cues && formatted.cues.length) ? formatted.cues : [
                        'Set the context or introduce the topic',
                        'Describe the details or analyze the situation',
                        'Share your conclusion, reaction, or recommendation'
                    ],
                    canDo: primaryCanDo,
                    level: level,
                    tier: 'tier3',
                    modality: 'oral'
                };
            }
        }

        if (challengeStep) {
            steps.push(challengeStep);
        }
    }

    let checklistStep = null;

    // Parallel pre-fetch of all section references to collapse serial waterfalls
    const sectionRefs = (lesson.sections || [])
        .filter(s => s && s.ref)
        .map(s => s.ref);
    if (sectionRefs.length) {
        await Promise.all(sectionRefs.map(ref => loadContent(ref)));
    }

    for (const section of lesson.sections) {
        try {
            if (section.type === 'goal') {
                steps.push({
                    type: 'goal',
                    title: section.title || 'Lesson Goals',
                    items: section.items || []
                });
            }

            // A one-off welcome screen, not a grammar concept — kept as its
            // own section type rather than reusing `grammar` so it never
            // shows up as a topic in that unit's Grammar Guide.
            else if (section.type === 'intro') {
                steps.push({
                    type: 'intro',
                    title: section.title || 'Welcome',
                    body: section.body || []
                });
            }

            else if (section.type === 'recycle') {
                const pool = (typeof Recycle !== 'undefined') ? await Recycle.collectPool(lesson) : [];
                const picks = (typeof Recycle !== 'undefined') ? Recycle.pick(pool, section.count || 3) : [];
                picks.forEach((exercise, i) => {
                    steps.push(Object.assign({}, exercise, {
                        title: (section.title || 'Quick Review')
                            + (picks.length > 1 ? ' ' + (i + 1) + '/' + picks.length : ''),
                        isRecycle: true
                    }));
                });
            }

            else if (section.type === 'grammar') {
                // One screen per grammar concept. The file's parts (text,
                // table, examples, tip) render together — splitting them into
                // a screen each produced a run of near-empty pages that all
                // carried the same heading.
                const grammar = await loadContent(section.ref);
                const parts = grammar.sections || [];
                parts.forEach(part => {
                    if (part.type === 'examples' && Array.isArray(part.items)) {
                        part.items.forEach(it => {
                            const targetText = it.spanish || it.hungarian || it.target || '';
                            if (targetText && (it.english || it.translation)) addSpeakingCandidate(targetText, it.english || it.translation, 3);
                        });
                    }
                    // Table rows are not candidates: their columns are forms of
                    // the target language (a/á, én/vagyok), not a sentence and
                    // its English, so they made "repeat *hat*: hát" steps.
                });
                steps.push({
                    type: 'grammar',
                    title: section.title || grammar.title,
                    parts: parts
                });
            }

            else if (section.type === 'vocabulary') {
                let words = [];
                let vocabTitle = 'Vocabulary';
                if (section.ref) {
                    const vocab = await loadContent(section.ref);
                    words = vocab.words || [];
                    vocabTitle = vocab.title || vocabTitle;
                } else if (Array.isArray(section.items)) {
                    words = section.items.map(item => {
                        const parts = String(item).split(/\s*[—–-]\s*/);
                        return {
                            lemma: (parts[0] || '').trim(),
                            translation: (parts[1] || '').trim(),
                            pos: 'unknown'
                        };
                    });
                }
                words.forEach(w => {
                    if (w.lemma && w.translation) addSpeakingCandidate(w.lemma, w.translation, 1);
                });
                steps.push({
                    type: 'vocabulary',
                    title: section.title || vocabTitle,
                    words: words
                });
            }

            else if (section.type === 'story') {
                const story = await loadContent(section.ref);
                const voices = (typeof Reader !== 'undefined' && typeof Reader.assignCharacterVoices === 'function')
                    ? Reader.assignCharacterVoices(story)
                    : {};
                steps.push({
                    type: 'story',
                    storyId: story.id || section.ref,
                    title: section.title || story.title,
                    // Story files use `paragraphs` (same schema the Library
                    // reader consumes), not a separate bilingual `lines` shape.
                    lines: story.paragraphs || [],
                    characterVoices: voices,
                    characterGenders: (voices && voices._genders) || {}
                });
            }

            else if (section.type === 'exercise-group') {
                const file = await loadContent(section.ref || (section.content && section.content.ref));
                const all = file.exercises || [];
                const ids = section.exerciseRefs || [];
                ids.forEach((id, i) => {
                    const exercise = all.find(e => e.id === id);
                    if (!exercise) {
                        console.warn('Exercise not found:', id);
                        return;
                    }
                    const fill = exercise.answer || (Array.isArray(exercise.answers) && exercise.answers[0]) || '';
                    if (exercise.sentence && fill && (exercise.english || exercise.translation)) {
                        // The same completed sentence the answer audio speaks:
                        // English lead-ins ("Complete: …") and glosses dropped.
                        let clean = typeof ExerciseAudio !== 'undefined'
                            ? ExerciseAudio.fillBlank(exercise.sentence, fill, Lang.code())
                            : exercise.sentence.replace(/_{2,}/g, fill);
                        if (clean) clean = clean.charAt(0).toUpperCase() + clean.slice(1);
                        // A dialogue line ("Anna: Jó reggelt! Te: ____!") would have the
                        // learner read the speaker names aloud; it isn't one sentence.
                        if (clean && /(^|\s)[A-ZÁÉÍÓÖŐÚÜŰÑ][A-Za-záéíóöőúüűñ]*:\s/.test(clean)) clean = '';
                        if (clean) addSpeakingCandidate(clean, exercise.english || exercise.translation, 2, exercise.teaches);
                    } else if ((exercise.spanish || exercise.hungarian || exercise.target) && (exercise.english || exercise.translation)) {
                        addSpeakingCandidate(exercise.spanish || exercise.hungarian || exercise.target, exercise.english || exercise.translation, 2, exercise.teaches);
                    }
                    steps.push(Object.assign({}, exercise, {
                        title: !section.title ? 'Exercise'
                            : ids.length > 1 ? section.title + ' ' + (i + 1) + '/' + ids.length
                            : section.title
                    }));
                });
            }

            else if (section.type === 'srs') {
                // Before Add to Review, inject the 2 dedicated speaking steps!
                injectSpeakingSteps();

                // Cards are the lesson's own vocabulary — there is no second
                // word list to keep in sync, and the learner picks which of
                // them are worth reviewing.
                steps.push({
                    type: 'srs',
                    title: section.title || 'Add to Review',
                    cards: await collectLessonVocabulary(lesson)
                });
            }

            else if (section.type === 'challenge') {
                steps.push({
                    type: 'challenge',
                    title: section.title || 'Communicative Challenge',
                    scenario: section.scenario || '',
                    prompt: section.prompt || '',
                    cues: section.cues || [],
                    target: section.target || '',
                    english: section.english || '',
                    canDo: section.canDo || section.canDoRef || '',
                    level: lesson.level || 'A1',
                    tier: section.tier || null,
                    modality: section.modality || 'oral'
                });
            }

            else if (section.type === 'checklist') {
                checklistStep = {
                    type: 'checklist',
                    title: section.title || 'Can you do this?',
                    items: section.items || []
                };
            }

            else {
                console.warn('Unknown section type:', section.type);
            }
        } catch (error) {
            console.error('Failed to expand section', section, error);
        }
    }

    // Safety fallback: ensure speaking steps are injected even if lesson has no SRS
    injectSpeakingSteps();

    // Inject progressive communicative challenge linked to CEFR Can-Do
    await injectCommunicativeChallenge();

    // "I can do this" / checklist should ALWAYS be the last screen of the lesson, right before results.
    if (checklistStep) {
        steps.push(checklistStep);
    }

    return steps;
}

async function startLesson(lessonId) {
    if (typeof UI !== 'undefined') UI.showLoading('Loading lesson…', { immediate: true });

    try {
        const lesson = await loadLesson(lessonId);
        if (!lesson) {
            const msg = (typeof navigator !== 'undefined' && navigator.onLine === false)
                ? 'You appear to be offline — this lesson is not cached yet.'
                : 'Lesson coming soon!';
            if (typeof UI !== 'undefined' && UI.toast) UI.toast(msg, 'info');
            else alert(msg);
            return;
        }

        lesson.steps = await buildSteps(lesson);

        if (!lesson.steps.length) {
            if (typeof UI !== 'undefined' && UI.toast) UI.toast('This lesson has no content yet.', 'info');
            else alert('This lesson has no content yet.');
            return;
        }

        currentLesson = lesson;
        if (typeof LearnerPath !== 'undefined') LearnerPath.touchActivity();
        currentStepIndex = 0;
        originalStepCount = lesson.steps.length;
        missedSteps = [];
        lessonStartTime = Date.now();
        lessonStats = { total: 0, correctFirstTry: 0 };
        gradedStepIndices = new Set();
        requeuedMicSteps = new Set();

        // A lesson can be opened from the level list or from Home's continue
        // card, and closing it should put the learner back where they were rather
        // than always on the level list.
        const from = document.querySelector('.tab:not(.hidden)');
        lessonReturnTab = (from && from.id !== 'lesson-screen') ? from.id : 'learn';

        // Entering the lesson screen bypasses showTab() (it isn't a nav
        // tab), so its own teardownTab()-on-leave never fires for whatever
        // tab was open a moment ago. Without this, a Workshop driller left
        // mid-session (Timed mode's setInterval, a Speaking recording, an
        // in-progress review swipe) just keeps running in the background
        // for the lesson's whole duration instead of being stopped — the
        // exact class of bug teardownTab()'s own header comment describes,
        // just reached through a different door. Guarded to a real,
        // different tab so re-entering a lesson from the lesson screen
        // itself (the remediation/redo path) can't teardown itself.
        if (from && from.id !== 'lesson-screen' && typeof teardownTab === 'function') {
            teardownTab(from.id);
        }

        document.querySelectorAll('.tab').forEach(tab => tab.classList.add('hidden'));
        document.getElementById('lesson-screen').classList.remove('hidden');
        document.body.classList.add('in-lesson');

        // Push browser history state so browser Back button returns cleanly instead of leaving the app
        if (typeof pushNavState === 'function') {
            pushNavState('lesson');
        } else if (typeof history !== 'undefined' && history.pushState) {
            history.pushState({ parlourNav: 'lesson', lessonId }, '');
        }

        document.getElementById('lesson-title').textContent = currentLesson.title;
        const subtitle = document.getElementById('lesson-subtitle');
        const levelMark = (typeof levelIcon === 'function') ? levelIcon(currentLesson.level, 'level-icon--sm') : '';
        subtitle.innerHTML = levelMark + '<span>' + UI.escape(currentLesson.level) + '</span>';

        // Reopening a finished lesson is when the unit's Grammar Guide
        // becomes worth pointing out (see curriculum.js).
        if (typeof Guide !== 'undefined' && typeof isLessonComplete === 'function' && isLessonComplete(lessonId)) {
            Guide.markSeen('lesson-reopened');
        }

        const resume = loadLessonResume(lessonId);
        if (resume) renderLessonResumePrompt(resume);
        else renderStep();
    } catch (err) {
        console.error('Failed to start lesson:', lessonId, err);
        if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not load lesson. Please try again.', 'error');
        else alert('Could not load lesson. Please try again.');
    } finally {
        if (typeof UI !== 'undefined') UI.hideLoading();
        if (typeof document !== 'undefined') {
            document.querySelectorAll('#learn-content .is-loading').forEach(el => el.classList.remove('is-loading'));
        }
    }
}

// A lesson left halfway (phone locked, tab switched, nav used) can be
// picked up where it stopped. One slot per course: the built step list is
// saved along with the position, because buildSteps() recycles and shuffles
// and wouldn't rebuild the same lesson twice. Saved on every step render,
// cleared when the lesson finishes. Stale after two weeks.
const LESSON_RESUME_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function lessonResumeKey() {
    return Lang.key('lessonInProgress');
}

function saveLessonResume() {
    // Nothing to resume at step 1 — and saving there would overwrite a
    // different lesson's slot just because this one was opened for a look.
    if (!currentLesson || currentStepIndex === 0) return;
    try {
        localStorage.setItem(lessonResumeKey(), JSON.stringify({
            lessonId: currentLesson.id,
            steps: currentLesson.steps,
            currentStepIndex,
            originalStepCount,
            missedSteps,
            lessonStats,
            gradedStepIndices: [...gradedStepIndices],
            elapsedMs: lessonStartTime ? Date.now() - lessonStartTime : 0,
            savedAt: Date.now()
        }));
    } catch (e) { /* quota or private mode — resuming is a convenience */ }
}

function loadLessonResume(lessonId) {
    try {
        const saved = JSON.parse(localStorage.getItem(lessonResumeKey()) || 'null');
        if (!saved || saved.lessonId !== lessonId || !Array.isArray(saved.steps)) return null;
        if (!(saved.currentStepIndex > 0) || saved.currentStepIndex >= saved.steps.length) return null;
        if (Date.now() - saved.savedAt > LESSON_RESUME_MAX_AGE_MS) return null;
        return saved;
    } catch (e) {
        return null;
    }
}

function clearLessonResume() {
    try { localStorage.removeItem(lessonResumeKey()); } catch (e) {}
}

function renderLessonResumePrompt(saved) {
    const footer = document.querySelector('#lesson-screen .lesson-footer');
    if (footer) footer.style.display = 'none';
    const container = document.getElementById('lesson-content');
    container.innerHTML = `
        <h3 class="lsn-title">Pick up where you left off?</h3>
        <p>You stopped at step ${Math.min(saved.currentStepIndex, saved.originalStepCount - 1) + 1} of ${saved.originalStepCount}.</p>
        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:16px;">
            <button type="button" class="btn-primary" data-lesson-resume="continue">Continue</button>
            <button type="button" class="btn-secondary" data-lesson-resume="restart">Start over</button>
        </div>`;
    container.querySelectorAll('[data-lesson-resume]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (footer) footer.style.display = '';
            if (btn.getAttribute('data-lesson-resume') === 'continue') {
                currentLesson.steps = saved.steps;
                currentStepIndex = saved.currentStepIndex;
                originalStepCount = saved.originalStepCount;
                missedSteps = saved.missedSteps || [];
                lessonStats = saved.lessonStats || { total: 0, correctFirstTry: 0 };
                gradedStepIndices = new Set(saved.gradedStepIndices || []);
                lessonStartTime = Date.now() - (saved.elapsedMs || 0);
            } else {
                clearLessonResume();
            }
            renderStep();
        });
    });
}

let _lessonCompletedThisRun = false;

// Pure state reset — no DOM/tab navigation — so it's safe to call from
// anywhere a lesson is being abandoned, including from showTab() when the
// learner leaves via the main nav instead of the lesson's own close button.
// closeLesson() below calls this too, then handles the navigation part.
function teardownLesson() {
    _lessonCompletedThisRun = false;
    if (typeof Guide !== 'undefined') Guide.clearNote();
    document.body.classList.remove('in-lesson');
    currentLesson = null;
    currentStepIndex = 0;
    missedSteps = [];
    originalStepCount = 0;
    gradedStepIndices = new Set();
    requeuedMicSteps = new Set();
    lessonStartTime = null;
    lessonStats = { total: 0, correctFirstTry: 0 };
    lastLessonChecklist = null;
    if (typeof _lessonUserAudioPlayer !== 'undefined' && _lessonUserAudioPlayer) {
        try { _lessonUserAudioPlayer.pause(); } catch (e) {}
        _lessonUserAudioPlayer = null;
    }
    if (typeof DeckMatch !== 'undefined' && typeof DeckMatch.stop === 'function') {
        DeckMatch.stop();
    }
    if (typeof SpeechInput !== 'undefined') {
        if (typeof SpeechInput.cancelListening === 'function') SpeechInput.cancelListening();
        else SpeechInput.stopListening();
        SpeechInput.releaseStream();
    }
    if (typeof ParlourTTS !== 'undefined') {
        ParlourTTS.stop();
    }
    _inlineVoiceActive = false;
    _pendingInlineCheck = false;
    _lessonSpeakingRecording = false;
    const lessonFooter = document.querySelector('#lesson-screen .lesson-footer');
    if (lessonFooter) lessonFooter.style.display = '';
    stepState = {};
}

function closeLesson(options) {
    const completedThisRun = _lessonCompletedThisRun;
    teardownLesson();
    document.getElementById('lesson-screen').classList.add('hidden');

    // If closed via on-screen button (not popstate event) and history state was pushed, pop it
    const fromPop = options && options.fromPopstate;
    if (!fromPop && typeof popNavState === 'function') {
        popNavState('lesson');
    }

    // Through showTab rather than by hand, so the section is re-rendered on
    // the way in: a lesson just finished is the moment its level list and
    // Home are both out of date.
    showTab(lessonReturnTab, document.querySelector('.nav button[data-tab="' + lessonReturnTab + '"]'));

    if (completedThisRun && typeof Sync !== 'undefined' && typeof Sync.maybeShowFirstVisitPrompt === 'function') {
        Sync.maybeShowFirstVisitPrompt();
    }
}

// ============================================
// HELPERS
// ============================================
function esc(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Same escaping as esc(), plus *word* / **word** markdown emphasis rendered
// as italics — the convention content authors use to call out a Spanish
// word inside otherwise-English prose (e.g. "this means *adiós*"). Doubles
// are unwound first so **x** doesn't get read as two single-asterisk pairs.
// Screen text is light markdown: *x* and **x** both show as italics. A bold run may hold
// italic terms (**Rule: *si bien* + indicative**: 205 screen sections across the courses):
// the whole run is italic and its inner asterisks go, rather than pairing up wrongly and
// leaving stray "*" on screen. Backticks are dropped (165 HU C1 screens showed them
// literally) and ~~x~~ is struck through (user, 2026-11-24).
function escMd(value) {
    return esc(value)
        .replace(/`([^`]+)`/g, '$1')
        .replace(/~~([^~]+)~~/g, '<s>$1</s>')
        .replace(/\*\*(.+?)\*\*/g, (m, inner) => '<em>' + inner.replace(/\*([^*]+)\*/g, '$1') + '</em>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

// Some choice options end in an English gloss: "Viajaría más. [I would
// travel more.]". On the button it gives the answer away (the right
// option's English is fluent, the wrong ones' is broken), so the button
// shows only the target language and the right option's gloss appears
// with the feedback once the answer is settled.
function splitOptionGloss(option) {
    const m = String(option).match(/^(.*\S)\s*\[([^\]]*[A-Za-z][^\]]*)\]\s*$/);
    return m ? { text: m[1], gloss: m[2] } : { text: option, gloss: '' };
}

// Bolds `word` where it appears literally in `sentence` — used by the
// substitution exercise to show what changed. Deliberately a plain
// substring match, not a guess: the caller passes the word's ACTUAL
// inflected form as it appears in that exact sentence (content authors
// write both together), so this never has to reconcile a bare lemma
// against an inflected surface form itself. No match (wrong word passed,
// or the field is missing) just renders the plain escaped sentence.
function highlightWord(sentence, word) {
    const text = String(sentence || '');
    if (!word) return esc(text);
    const idx = text.indexOf(word);
    if (idx === -1) return esc(text);
    return esc(text.slice(0, idx)) + '<strong>' + esc(text.slice(idx, idx + word.length)) + '</strong>'
        + esc(text.slice(idx + word.length));
}

// A listen button for a piece of target language. Returns '' only when neither cloud
// nor device speech can run, so every caller can add it without a guard.
function say(text, options) {
    return (typeof ParlourTTS !== 'undefined') ? ParlourTTS.button(text, options) : '';
}

// A real recording beats TTS whenever content supplies one for this exact
// cell value — see table()'s audioMap. Falls back to the normal TTS button
// when there's no recording for this specific text.
function sayOrPlay(text, audioUrl) {
    if (audioUrl && typeof Speech !== 'undefined') return Speech.audioButton(audioUrl, text);
    return say(text);
}

function shuffled(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

// Options are shuffled here rather than in the content files. Every
// multiple-choice item in the course stores its correct answer first, which
// keeps a file reviewable at a glance — and, shipped in that order, made the
// answer the top button every single time. Shuffling at render keeps the
// convention and takes away the tell. The index moves with the option, so
// stepState.correct always refers to what is on screen.
//
// `correct` is normally a single index, but a handful of items (e.g. a
// dialogue reply where more than one option is a genuinely natural answer)
// have more than one right option — those pass an array instead, and it is
// remapped through the shuffle the same way.
function shuffledOptions(options, correct) {
    const order = shuffled((options || []).map((text, i) => ({ text, i })));
    const remap = i => order.findIndex(option => option.i === i);
    return {
        options: order.map(option => option.text),
        correct: Array.isArray(correct) ? correct.map(remap) : remap(correct),
        origIndices: order.map(option => option.i)
    };
}

// Accents are checked directly for every language, Spanish included as of
// 2026-08-27. Spanish used to drop them before comparing (leniency for a
// learner without a Spanish keyboard), but that leniency was hiding real
// content bugs rather than typing friction: a2-14-01's own grammar tip
// teaches "qué/dónde/cuándo/cómo carry an accent because they're asking,
// not relating" while the old lenient check accepted "que/donde/cuando/como"
// as equally correct for the same blank, silently disproving the lesson it
// sat right next to. A corpus-wide check of every interrogative/relative
// minimal pair (qué/que, cómo/como, dónde/donde, cuándo/cuando, cuál/cual,
// quién/quien) across every fill-blank and sentence-builder answer in A1,
// A2, and B1 found the content itself already gets this right everywhere -
// it was only the grading that was lenient. Hungarian was never lenient
// here: accents there are often the entire distinction between different
// words or grammatical forms (kor / kor-with-acute / kor-with-umlaut are
// three unrelated words), so this makes Spanish consistent with the
// standard the course already held Hungarian to.
function normalise(text) {
    const value = String(text || '')
        .toLowerCase()
        .replace(/["'«»“”„—–\-]/g, ' ')
        .replace(/[.,!?¡¿;:]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    // Normalise Unicode representation (NFC) so a precomposed accented
    // letter typed on one keyboard/IME matches a decomposed one from
    // another - this is normalisation of representation, not leniency;
    // the accent itself is never stripped.
    return value.normalize('NFC');
}

function baseChar(c) {
    return String(c || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Computes a granular character-level diff between the user's attempt and
// the acceptable answer(s). Accents are separated from typos so learners
// missing an accent get an actionable, pinpoint hint.
function generateAnswerDiff(userRaw, acceptableList) {
    const user = String(userRaw || '').trim();
    if (!user) return null;

    const list = Array.isArray(acceptableList) ? acceptableList : [acceptableList];
    if (!list.length) return null;

    // Find the closest candidate in acceptable list based on LCS length
    let bestCandidate = list[0];
    let bestLcs = -1;
    let bestDp = null;

    for (const cand of list) {
        const expected = String(cand || '').trim();
        const m = user.length;
        const n = expected.length;
        const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                if (baseChar(user[i - 1]) === baseChar(expected[j - 1])) {
                    dp[i][j] = dp[i - 1][j - 1] + 1;
                } else {
                    dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
                }
            }
        }
        if (dp[m][n] > bestLcs) {
            bestLcs = dp[m][n];
            bestCandidate = expected;
            bestDp = dp;
        }
    }

    const expected = bestCandidate;
    const m = user.length;
    const n = expected.length;
    const dp = bestDp;

    const lcsLen = dp[m][n];
    const maxLen = Math.max(m, n);
    // Don't show diff for completely dissimilar or trivial strings
    if (lcsLen < 2 && maxLen > 3) return null;
    if (lcsLen / maxLen < 0.35) return null;

    let i = m, j = n;
    const ops = [];
    let onlyAccents = true;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && baseChar(user[i - 1]) === baseChar(expected[j - 1])) {
            if (user[i - 1] === expected[j - 1]) {
                ops.unshift({ t: 'eq', text: user[i - 1] });
            } else {
                ops.unshift({ t: 'accent', text: user[i - 1], exp: expected[j - 1] });
            }
            i--; j--;
        } else if (i > 0 && (j === 0 || dp[i - 1][j] >= dp[i][j - 1])) {
            ops.unshift({ t: 'del', text: user[i - 1] });
            onlyAccents = false;
            i--;
        } else {
            ops.unshift({ t: 'ins', text: expected[j - 1] });
            onlyAccents = false;
            j--;
        }
    }

    // Merge consecutive insertions and deletions
    const merged = [];
    for (const op of ops) {
        const last = merged[merged.length - 1];
        if (last && last.t === op.t && op.t !== 'accent') {
            last.text += op.text;
        } else {
            merged.push({ ...op });
        }
    }

    let html = '';
    const accentList = [];
    for (const op of merged) {
        if (op.t === 'eq') {
            html += esc(op.text);
        } else if (op.t === 'accent') {
            accentList.push(`${op.text} → ${op.exp}`);
            html += `<span class="lsn-diff-accent">${esc(op.text)}<span class="lsn-diff-accent-hint">${esc(op.exp)}</span></span>`;
        } else if (op.t === 'del') {
            html += `<del class="lsn-diff-del">${esc(op.text)}</del>`;
        } else if (op.t === 'ins') {
            html += `<ins class="lsn-diff-ins">${esc(op.text)}</ins>`;
        }
    }

    return {
        onlyAccents,
        accentList,
        html,
        expected
    };
}

function feedbackHtml() {
    return '<p id="step-feedback" class="lsn-feedback" role="status" aria-live="polite"></p><div id="step-listen" class="lsn-listen-again"></div><div id="step-diff" class="lsn-diff" style="display:none;"></div><p id="step-translation" class="lsn-en"></p>';
}

// ============================================
// SPOKEN ANSWERS (ROADMAP 122)
// ============================================
// A learner should hear the right target-language form, not only see it.
// Each exercise renderer puts what to say in stepState.spoken (worked out by
// engine/exercise-audio.js). Once the step is settled -- solved, or revealed
// after the last try, never before, so audio can't give the answer away --
// it plays once and a replay button stays. The voice can be muted from the
// lesson header; that's separate from the sound-effects toggle, which is
// off by default while the voice is on.
const EXERCISE_VOICE_KEY = 'parlour_exercise_voice_muted';

function exerciseVoiceMuted() {
    try { return localStorage.getItem(EXERCISE_VOICE_KEY) === '1'; } catch (e) { return false; }
}

function setExerciseVoiceMuted(value) {
    try { localStorage.setItem(EXERCISE_VOICE_KEY, value ? '1' : '0'); } catch (e) {}
    if (value && typeof ParlourTTS !== 'undefined') ParlourTTS.stop();
}

function listeningSnoozed() {
    return typeof ParlourTTS !== 'undefined' && typeof ParlourTTS.isCantListenNow === 'function' && ParlourTTS.isCantListenNow();
}

function speakExercise(text, options) {
    if (!text || exerciseVoiceMuted() || listeningSnoozed() || typeof ParlourTTS === 'undefined') return;
    const opts = options || {};
    ParlourTTS.speak(Object.assign({ text, type: 'vocabulary' }, opts));
}

function speakSettled() {
    const text = stepState.spoken;
    if (!text) return;
    const isDialogue = Boolean(stepState.choiceIsDialogue);
    const gender = stepState.spokenGender;
    const slot = document.getElementById('step-listen');
    if (slot) slot.innerHTML = say(text, {
        label: 'Hear the answer again',
        type: isDialogue ? 'dialogue' : undefined,
        gender: isDialogue ? gender : undefined
    });
    // Let the "correct" chime finish first when sound effects are on.
    const soundOn = typeof Sound !== 'undefined' && !Sound.muted();
    const step = currentStepIndex;
    setTimeout(() => {
        if (currentStepIndex === step && stepState.spoken === text) {
            speakExercise(text, isDialogue ? { type: 'dialogue', gender } : undefined);
        }
    }, soundOn ? 350 : 0);
}

// What a choice exercise says for option i, once it's the settled answer.
function choiceSpoken(i) {
    const text = (stepState.choiceTexts || [])[i];
    if (!text || typeof ExerciseAudio === 'undefined') return '';
    return stepState.choiceIsDialogue
        ? ExerciseAudio.stripAsides(text)
        : ExerciseAudio.forChoice(stepState.question, text, Lang.code());
}

// Shown once the answer is settled (solved or revealed after 3 tries), so a
// learner who just solved a Spanish sentence sees what it means in English.
// Only exercises whose content carries a translation (stepState.translation)
// have anything to show here — sentence-builder shows its own via
// revealBuildEnglish() instead, since that one sits above the sentence, not
// in the shared feedback area.
function showTranslation() {
    const el = document.getElementById('step-translation');
    if (el && stepState.translation) el.textContent = stepState.translation;
}

// Green for correct, matching .lsn-option.correct and every other
// correctness indicator in the app — a 2026-08-19 pass made this consistent
// on purpose after finding the app had drifted into a navy/green split with
// no functional reason (tap-based exercises were already green; typed
// inputs, sentence-builder, and this text were still navy). This
// intentionally supersedes the older "navy for correct, green is only for
// SRS mastery" rule from visual identity v2 (see base.css's --success
// comment) — green is the general correctness colour now, app-wide.
function setFeedback(ok, message) {
    const el = document.getElementById('step-feedback');
    if (!el) return;
    // The mark is drawn in CSS (is-ok / is-bad), so the glyph prefix is dropped.
    el.textContent = String(message).replace(/^[✓✗]\s*/, '');
    el.classList.toggle('is-ok', !!ok);
    el.classList.toggle('is-bad', !ok);
    el.style.color = ok ? 'var(--success)' : 'var(--danger)';
}

// ============================================
// STEP GATING
// ============================================
// Exercise steps hold the footer button locked until they are answered.
// Three wrong attempts reveal the answer and release the gate, so a learner
// can never be stuck on one item.
const MAX_ATTEMPTS = 3;

function gateStep() {
    stepState.gated = true;
    stepState.solved = false;
    stepState.attempts = 0;
}

// One button at the bottom of every lesson screen: it reads "Check" and
// calls the step's checkFn while the step is gated and unsolved, then flips
// to "Continue →" (or "Finish Lesson" on the last step) the moment the
// step is solved — whether by a correct answer or by burning every attempt.
// Steps with nothing to check (info screens, matching, srs) never set a
// checkFn, so this always shows Continue for them, gated only on `solved`.
function updateFooterButton() {
    const btn = document.getElementById('lesson-next-btn');
    if (!btn) return;

    if (stepState.gated && !stepState.solved && stepState.checkFn) {
        const fnName = stepState.checkFn;
        btn.textContent = 'Check';
        btn.onclick = () => { const fn = window[fnName]; if (fn) fn(); };
        btn.disabled = !!stepState.checkDisabled;
        btn.classList.toggle('is-locked', !!stepState.checkDisabled);
        return;
    }

    // "Last step" only means "finishing" once the remediation queue is
    // empty too — nextLessonStep() is what actually pulls the next missed
    // step in when there is one, so the button always just says Continue
    // until there is truly nothing left to do.
    const atEnd = currentStepIndex >= currentLesson.steps.length - 1;
    const finishing = atEnd && !missedSteps.length;
    const locked = !!stepState.gated && !stepState.solved;
    btn.textContent = finishing ? 'Finish Lesson ✓' : 'Continue →';
    btn.onclick = nextLessonStep;
    btn.disabled = locked;
    btn.classList.toggle('is-locked', locked);
}

function solveStep(message) {
    stepState.solved = true;
    setFeedback(true, message);
    const diffEl = document.getElementById('step-diff');
    if (diffEl) { diffEl.innerHTML = ''; diffEl.style.display = 'none'; }
    const hintArea = document.getElementById('lsn-hint-area');
    const hintBtn = document.getElementById('lsn-hint-btn');
    if (hintBtn) hintBtn.style.display = 'none';
    if (hintArea) hintArea.style.display = 'none';
    showTranslation();
    updateFooterButton();
    if (typeof Sound !== 'undefined') Sound.correct();
    speakSettled();

    // A revisit via the Back button re-renders this same step index fully
    // interactive (see gradedStepIndices' own comment) — the learner still
    // gets to see it marked right/wrong again, but it must not count a
    // second time toward lesson stats or a recycle item's SM-2 schedule.
    if (gradedStepIndices.has(currentStepIndex)) return;
    gradedStepIndices.add(currentStepIndex);

    noteRecycleResult(true);
    queueForRemediationIfMissed();
    lessonStats.total++;
    if (!stepState.wasMissed && !stepState.usedHint) lessonStats.correctFirstTry++;
    noteListeningOutcome(!stepState.wasMissed && !stepState.usedHint);
}

// Records a wrong attempt. Returns true once the learner is out of tries,
// which is the caller's cue to reveal the answer.
function failStep(message) {
    stepState.attempts = (stepState.attempts || 0) + 1;
    const left = MAX_ATTEMPTS - stepState.attempts;
    if (typeof Sound !== 'undefined') Sound.wrong();

    // The first wrong attempt is what "missed on the first try" means —
    // later attempts on the same try-count just narrate how many are left.
    if (stepState.attempts === 1) stepState.wasMissed = true;

    if (left > 0) {
        setFeedback(false, message + ' — ' + left + (left === 1 ? ' try left' : ' tries left'));
        return false;
    }

    stepState.solved = true;
    const hintArea = document.getElementById('lsn-hint-area');
    const hintBtn = document.getElementById('lsn-hint-btn');
    if (hintBtn) hintBtn.style.display = 'none';
    if (hintArea) hintArea.style.display = 'none';

    // Exhausting every attempt already reveals the answer — that's the
    // existing "never stuck on one item" escape valve. Queuing a gaveUp step
    // for remediation too would turn a step the learner is genuinely stuck
    // on into a loop with no exit, so this path does not queue it again.
    stepState.gaveUp = true;
    showTranslation();
    updateFooterButton();
    speakSettled();

    // Same revisit guard as solveStep() — see gradedStepIndices' own
    // comment on why a Back-button redo mustn't double-count.
    if (gradedStepIndices.has(currentStepIndex)) return true;
    gradedStepIndices.add(currentStepIndex);

    noteRecycleResult(false);
    queueForRemediationIfMissed();
    lessonStats.total++;
    noteListeningOutcome(false);
    return true;
}

// A step that took a wrong attempt before landing on the right answer goes
// back on the queue to be re-served once, after the last regular step —
// unless it's a recycle-block item, which already has its own SM-2 schedule
// outside this lesson and shouldn't be graded twice for one sitting.
function queueForRemediationIfMissed() {
    if (!stepState.wasMissed) return;
    if (!stepState.sourceStep || stepState.sourceStep.isRecycle) return;

    // Speaking steps come back exactly once, even when the learner ran out of
    // tries: speech is slow to get right, so a second miss isn't a loop to
    // trap them in. Every attempt is already saved by recordProduction() in
    // lessonCheckSpeaking(), so the learner model returns to it later.
    if (_stepRequiresMic(stepState.sourceStep)) {
        if (requeuedMicSteps.has(stepState.sourceStep)) return;
        requeuedMicSteps.add(stepState.sourceStep);
    } else if (stepState.gaveUp) {
        return;
    }
    missedSteps.push(stepState.sourceStep);

    // Only said here, where it's true: a step revealed after three tries
    // is not queued again (see failStep()).
    if (typeof Guide !== 'undefined') {
        Guide.note('lesson-missed', document.getElementById('step-feedback'),
            'Anything you miss comes back at the end.', { inLesson: true });
    }
}

// A step that tests listening (category 'listening': listening-choice and
// dictation) adds its first-try result to the learner's listening log, which
// decides whether the end-of-lesson screen mentions the Listening Driller.
function noteListeningOutcome(correctFirstTry) {
    const step = currentLesson && currentLesson.steps[currentStepIndex];
    if (!step || typeof LearnerModel === 'undefined' || !LearnerModel.recordListeningOutcome) return;
    if (step.category !== 'listening' && step.type !== 'listening-choice' && step.type !== 'dictation') return;
    LearnerModel.recordListeningOutcome(correctFirstTry);
}

// Every teaches-tagged exercise's outcome feeds its own SM-2 schedule, not
// just recycle-block repeats — a skill's first-ever encounter is evidence
// too, and used to be silently discarded unless that exact exercise later
// got redrawn into some future lesson's recycle pool. Solved clean is
// "good", solved with hints is "hard", solved only after burning every attempt is "again",
// same distinction the vocabulary deck's rating buttons make.
function noteRecycleResult(success) {
    if (stepState.recycleNoted) return;
    const step = currentLesson.steps[currentStepIndex];
    if (!step || !step.id || !step.teaches || !step.teaches.length) return;
    stepState.recycleNoted = true;
    if (typeof Recycle !== 'undefined') {
        const rating = (!success) ? 'again' : (stepState.usedHint ? 'hard' : 'good');
        Recycle.record(step.id, rating);
    }
}

function revealHtml(inner) {
    return '<div class="lsn-reveal">' + inner + '</div>';
}

// The remediation queue can grow currentLesson.steps past its original
// length, so the bar tracks against originalStepCount instead — otherwise
// a lesson with 3 missed steps would show "23 of 23" and reset to 100% on
// every redo instead of counting down the redo pass itself.
function lessonProgressHtml() {
    if (currentStepIndex >= originalStepCount) {
        const position = currentStepIndex - originalStepCount + 1;
        const total = position + missedSteps.length;
        return `
            <div class="lsn-progress">
                <div class="lsn-progress-bar" style="width:100%"></div>
            </div>
            <div class="lsn-progress-label">Quick review — ${position} of ${total}</div>
        `;
    }

    const total = originalStepCount;
    const pct = Math.round(((currentStepIndex + 1) / total) * 100);
    return `
        <div class="lsn-progress">
            <div class="lsn-progress-bar" style="width:${pct}%"></div>
        </div>
        <div class="lsn-progress-label">Step ${currentStepIndex + 1} of ${total}</div>
    `;
}

// ============================================
// COMPONENT RENDERERS (JSON -> HTML)
// ============================================
const stepRenderers = {

    goal(step) {
        return `
            <ul class="lsn-goal">
                ${(step.items || []).map(item => `<li>${esc(item)}</li>`).join('')}
            </ul>
        `;
    },

    intro(step) {
        return (step.body || []).map(p => `<p class="lsn-text">${escMd(p)}</p>`).join('');
    },

    // A whole grammar concept on one screen. Only presentational parts are
    // rendered — an exercise belongs in an exercise-group, not in here.
    // Wrapped in .lsn-grammar so styles/components.css can italicize target-
    // language text (the examples/table target-language column, plus any
    // *word* markup in text/tip prose — see escMd()) without touching the
    // shared .lsn-es class every other lesson step also uses; grammar
    // screens are the one place a Hungarian/Spanish word needs to visually
    // stand apart from the English explaining it.
    grammar(step) {
        const allowed = ['text', 'table', 'examples', 'tip', 'external-link'];
        const body = (step.parts || [])
            .filter(part => allowed.indexOf(part.type) !== -1)
            .map(part => {
                const heading = part.title && part.title !== step.title
                    ? `<h4 class="lsn-subtitle">${escMd(part.title)}</h4>`
                    : '';
                return heading + stepRenderers[part.type](part);
            })
            .join('');
        return `<div class="lsn-grammar">${body}</div>`;
    },

    text(step) {
        return `<p class="lsn-text">${escMd(step.content)}</p>`;
    },

    tip(step) {
        return `<div class="lsn-tip"><strong>Tip</strong><p>${escMd(step.content)}</p></div>`;
    },

    // A table serves two different shapes of content: a sentence/translation
    // reference (row 0 Spanish, row 1 English — only row 0 needs audio) and a
    // conjugation paradigm (row 0 a bare pronoun, row 1 the conjugated
    // Spanish form — the form is the whole point, and used to have no listen
    // button at all). Detecting a pronoun in row 0 tells the two apart
    // without a schema change. A third shape — row 0 a bare letter/digraph,
    // row 1 the actual word demonstrating it — needs row 1 audible too, but
    // "is this a letter" isn't reliably detectable from the string alone, so
    // content opts in explicitly with `"bothAudible": true` on the section
    // rather than guessing. `audioMap` (optional) maps an exact cell string
    // to a real recording's URL — content that can source one (so far just
    // Hungarian's letter-sound tables) gets a human voice instead of TTS,
    // cell by cell, with TTS as the fallback for any cell not in the map.
    // `audioOnly: true` drops that fallback: a cell plays its recording or
    // has no button. Sound tables need it — TTS given a bare letter returns
    // silence (a, e, gy, sz…) or the letter's name ("es" for s), never the
    // sound being taught.
    table(step) {
        const PRONOUN_PART = '(yo|tú|tu|usted|ud\\.?|él|el|ella|nosotros|nosotras|nosotros/as|vosotros|vosotras|vosotros/as|ustedes|uds\\.?|ellos|ellas|én|te|ő|ön|mi|ti|ők|önök|a\\s+mí|a\\s+ti|a\\s+él|a\\s+ella|a\\s+usted)';
        const PRONOUN_RE = new RegExp(`^${PRONOUN_PART}(\\s*[/,]\\s*${PRONOUN_PART})*$`, 'i');
        const EN_LABEL_RE = /\b(the|to|i|you|he|she|we|they|my|your|what|where|when|is|are|please|thank|good|hello|how|do|have|rest|drink|want|subject|subjects|infinitive|subjunctive|indicative|location|existence|singular|plural|formal|informal|masculine|feminine|affirmative|negative|adjective|adjectives|example|meaning|pattern|rule|past|present|future|trigger|wish|emotion|doubt|comparison|contrast)\b/i;
        const TARGET_CHAR_RE = /[áéíóúüñ¿¡őű]/i;
        const audioMap = step.audioMap || {};
        // Strip trailing parenthetical English glosses (e.g. "Necesito descansar. (I need to rest.)") before TTS.
        const speakText = text => text.replace(/\s*\([^)]*\)\s*$/, '').trim() || text;
        const cellAudio = text => {
            if (!text) return '';
            if (step.audioOnly) {
                return (audioMap[text] && typeof Speech !== 'undefined') ? Speech.audioButton(audioMap[text], text) : '';
            }
            return sayOrPlay(speakText(text), audioMap[text]);
        };
        return `
            <table class="lsn-table">
                ${(step.rows || []).map(row => {
                    const col0 = row[0] || '';
                    const col1 = row[1] || '';
                    const cleanCol0 = col0.replace(/[*_()]/g, '').trim();
                    const isConjugation = step.bothAudible || PRONOUN_RE.test(cleanCol0);
                    const col1NoParens = col1.replace(/\([^)]*\)/g, '');
                    const col1LooksEnglish = EN_LABEL_RE.test(col1NoParens) && !TARGET_CHAR_RE.test(col1NoParens);
                    const col0IsLabel = !isConjugation && !TARGET_CHAR_RE.test(col0) && !col1LooksEnglish
                        && (EN_LABEL_RE.test(col0) || /^\d+$/.test(col0.trim()) || TARGET_CHAR_RE.test(col1));

                    let audio0 = '', audio1 = '';
                    if (step.audioCol === 'none') {
                        // Explicit opt-out
                    } else if (step.audioCol === 1) {
                        audio1 = cellAudio(col1);
                    } else if (step.audioCol === 0) {
                        audio0 = cellAudio(col0);
                    } else if (step.audioCol === 'both' || isConjugation) {
                        // Bare 1-2 letter cells without a recording return silence or letter names from TTS (#241).
                        const isBareLetter = step.bothAudible && !audioMap[col0] && /^\p{L}{1,2}$/u.test(cleanCol0);
                        if (!isBareLetter) audio0 = cellAudio(col0);
                        audio1 = cellAudio(col1);
                    } else if (col0IsLabel) {
                        audio1 = cellAudio(col1);
                    } else {
                        audio0 = cellAudio(col0);
                    }

                    return `
                    <tr>
                        <td><strong>${esc(col0)}</strong>${audio0}</td>
                        <td>${esc(col1)}${audio1}</td>
                    </tr>
                `;
                }).join('')}
            </table>
        `;
    },

    examples(step) {
        const target = window.Reader && window.Reader.makeClickable
            ? text => Reader.makeClickable(text)
            : escMd;
        return (step.items || []).map(item => `
            <div class="lsn-example">
                <div class="lsn-es">${target(item.spanish)}${say(item.spanish)}</div>
                <div class="lsn-en">${escMd(item.english)}</div>
            </div>
        `).join('');
    },

    // Closes a grammar explanation with a sentence rather than a bare link,
    // so the reference reads as part of the teaching.
    'external-link'(step) {
        const site = esc(step.site || 'Lingolia');
        const link = `<a href="${esc(step.url)}" target="_blank" rel="noopener noreferrer">${site}</a>`;
        return `<p class="lsn-reference">Read more about ${esc(step.topic || step.title || 'this')} on ${link}.</p>`;
    },

    // step.addToDeck (Word Bank only, not the in-lesson step — a lesson
    // already has its own end-of-lesson Review/Know-it flow for adding
    // words, see finishLesson()) adds a small per-row button wired via
    // data attributes + delegated click, not an inline onclick, since a
    // translation can contain a quote character ("don't") that would
    // break a naively-interpolated JS string literal.
    vocabulary(step) {
        return `
            <div class="lsn-vocab">
                ${(step.words || []).map(word => `
                    <div class="lsn-vocab-row">
                        <div>
                            <div class="lsn-es">${esc(word.lemma)}${say(word.lemma)}</div>
                            <div class="lsn-pos">${esc(word.pos)}</div>
                        </div>
                        <div class="lsn-vocab-row-end">
                            <div class="lsn-en">${esc(word.translation)}</div>
                            ${step.addToDeck ? `
                                <button type="button" class="lsn-vocab-add" data-add-to-deck
                                    data-lemma="${esc(word.lemma)}" data-translation="${esc(word.translation)}" data-pos="${esc(word.pos)}"
                                    aria-label="Add ${esc(word.lemma)} to a deck">+</button>
                            ` : ''}
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    },

    dialogue(step) {
        return `
            <div class="lsn-dialogue">
                ${(step.lines || []).map(line => {
                    const speaker = line.speaker || '';
                    const gender = (speaker && typeof Reader !== 'undefined' && typeof Reader.inferCharacterGender === 'function')
                        ? Reader.inferCharacterGender(speaker, {}, { male: 0, female: 0 })
                        : undefined;
                    const text = line.es || line.text || '';
                    return `
                    <div class="lsn-line">
                        <div class="lsn-speaker">${esc(speaker)}</div>
                        <div>
                            <div class="lsn-es">${esc(text)}${say(text, { type: 'dialogue', gender })}</div>
                            ${line.en ? `<div class="lsn-en">${esc(line.en)}</div>` : ''}
                        </div>
                    </div>
                `;}).join('')}
            </div>
        `;
    },

    story(step) {
        // Same tap-a-word-to-translate interaction as the Library reader —
        // story files usually carry target-language text only, but a line's
        // own `lang`, when present, overrides the course language (see
        // Reader.renderStory's matching comment): Hungarian's A1 unit
        // stories deliberately narrate in English while dialogue stays in
        // Hungarian, and tapping/hearing that English narration as if it
        // were Hungarian would be actively wrong, not just unhelpful.
        const isTargetLanguage = line => !line.lang || line.lang === Lang.code();
        const clickable = text => (typeof Reader !== 'undefined') ? Reader.makeClickable(text) : esc(text);
        const body = line => isTargetLanguage(line) ? clickable(line.text) : esc(line.text);
        const voices = step.characterVoices || ((typeof Reader !== 'undefined' && typeof Reader.assignCharacterVoices === 'function')
            ? Reader.assignCharacterVoices({ characters: step.characters || [], paragraphs: step.lines || [] })
            : {});
        const genders = step.characterGenders || (voices && voices._genders) || {};
        const speech = line => {
            if (!isTargetLanguage(line)) return '';
            const spk = line.speaker;
            const isNarrator = !spk || spk === 'Narrator';
            const charVoice = isNarrator ? undefined : voices[spk];
            const charGender = isNarrator ? undefined : genders[spk];
            return say(line.text, {
                type: isNarrator ? 'story' : 'dialogue',
                character: charVoice,
                gender: charGender
            });
        };
        return `
            <p class="lsn-hint">It's okay if you don't understand every word — this is here to get you used to
                natural ${esc(Lang.name())}, not another test sentence. Read for the general idea; a few questions follow.</p>
            <div class="lsn-story" id="story-body">
                ${(step.lines || []).map(line => line.type === 'dialogue' ? `
                    <div class="lsn-line">
                        <div class="lsn-speaker">${esc(line.speaker)}</div>
                        <div class="lsn-es">${body(line)}${speech(line)}</div>
                    </div>
                ` : `
                    <p class="lsn-narration">${body(line)}${speech(line)}</p>
                `).join('')}
            </div>
        `;
    },

    'multiple-choice'(step) {
        gateStep();
        const pick = shuffledOptions(step.options, step.correct);
        stepState.correct = pick.correct;
        stepState.origIndices = pick.origIndices;
        stepState.checkFn = 'lessonCheckChoice';
        const parts = pick.options.map(splitOptionGloss);
        if (!Array.isArray(pick.correct)) stepState.translation = parts[pick.correct].gloss;
        stepState.choiceTexts = parts.map(p => p.text);
        stepState.question = step.question || '';
        stepState.spoken = choiceSpoken(Array.isArray(pick.correct) ? pick.correct[0] : pick.correct);
        const isMulti = Array.isArray(step.correct) && step.correct.length > 1;
        const multiHint = isMulti && !/more than one|multiple|either|any of|which two/i.test(step.question || '')
            ? `<p class="lsn-multi-hint">(More than one answer is acceptable — pick any)</p>`
            : '';
        return `
            <p class="lsn-question">${escMd(step.question)}</p>
            ${multiHint}
            <div class="lsn-options">
                ${parts.map((option, i) => `
                    <button type="button" class="lsn-option" onclick="lessonSelectOption(this, ${i})"><span class="lsn-key-hint">${i + 1}</span><span class="lsn-option-text">${escMd(option.text)}</span></button>
                `).join('')}
            </div>
            ${feedbackHtml()}
        `;
    },

    'dialogue-complete'(step) {
        gateStep();
        const pick = shuffledOptions(step.options, step.correct);
        stepState.correct = pick.correct;
        stepState.origIndices = pick.origIndices;
        stepState.checkFn = 'lessonCheckChoice';
        const parts = pick.options.map(splitOptionGloss);
        if (!Array.isArray(pick.correct)) stepState.translation = parts[pick.correct].gloss;
        stepState.choiceTexts = parts.map(p => p.text);
        stepState.choiceIsDialogue = true;
        const missingLine = (step.prompt || []).find(l => /_{2,}/.test(l.text || ''));
        const missingSpeaker = missingLine ? missingLine.speaker : '';
        const missingGender = (missingSpeaker && typeof Reader !== 'undefined' && typeof Reader.inferCharacterGender === 'function')
            ? Reader.inferCharacterGender(missingSpeaker, {}, { male: 0, female: 0 })
            : undefined;
        stepState.spokenGender = missingGender;
        stepState.spoken = choiceSpoken(Array.isArray(pick.correct) ? pick.correct[0] : pick.correct);
        const isMulti = Array.isArray(step.correct) && step.correct.length > 1;
        return `
            <div class="lsn-dialogue">
                ${(step.prompt || []).map(line => {
                    const gender = (line.speaker && typeof Reader !== 'undefined' && typeof Reader.inferCharacterGender === 'function')
                        ? Reader.inferCharacterGender(line.speaker, {}, { male: 0, female: 0 })
                        : undefined;
                    return `
                    <div class="lsn-line">
                        <div class="lsn-speaker">${esc(line.speaker)}</div>
                        <div class="lsn-es">${escMd(line.text)}${/_{2,}/.test(line.text) ? '' : say(line.text, { type: 'dialogue', gender })}</div>
                    </div>
                `;}).join('')}
            </div>
            <p class="lsn-question">Choose the missing line:${step.hint ? ` <span class="lsn-blank-hint">(${esc(step.hint)})</span>` : ''}${isMulti ? ' <span class="lsn-multi-hint">(more than one answer is acceptable — pick any)</span>' : ''}</p>
            <div class="lsn-options">
                ${parts.map((option, i) => `
                    <button type="button" class="lsn-option" onclick="lessonSelectOption(this, ${i})"><span class="lsn-key-hint">${i + 1}</span><span class="lsn-option-text">${escMd(option.text)}</span></button>
                `).join('')}
            </div>
            ${feedbackHtml()}
        `;
    },

    // Audio in place of visible Spanish — hearing it is the exercise, so
    // unlike the small inline `say()` icon this is the primary control.
    'listening-choice'(step) {
        gateStep();
        const pick = shuffledOptions(step.options, step.correct);
        stepState.correct = pick.correct;
        stepState.origIndices = pick.origIndices;
        stepState.audio = step.sentence;
        stepState.checkFn = 'lessonCheckChoice';
        const isSnoozed = listeningSnoozed();
        return `
            <p class="lsn-question">Listen and choose what it means.</p>
            ${isSnoozed ? `
                <div class="sp-snoozed-banner" style="background:var(--surface); border:1px dashed var(--border); padding:10px 14px; margin-bottom:14px; display:flex; align-items:center; justify-content:space-between; gap:10px;">
                    <span style="font-size:0.88rem; color:var(--text-muted, #687787);">Listening exercises are currently snoozed.</span>
                    <button type="button" class="btn-secondary" onclick="lessonResumeListening()" style="padding:4px 10px; font-size:0.82rem;">Turn on</button>
                </div>
            ` : ''}
            <div class="lsn-listen">
                <button type="button" class="lsn-play" onclick="lessonPlayAudio(1.0)" aria-label="Play audio">${Art.icon('listening')} Play</button>
                <button type="button" class="lsn-play lsn-play-slow" onclick="lessonPlayAudio(0.75)" aria-label="Play slow speed">${Art.icon('listening')} Slow</button>
                ${(typeof ParlourTTS === 'undefined' || !ParlourTTS.available())
                    ? `<p class="lsn-hint">No audio available right now — you can still answer after 3 tries.</p>` : ''}
            </div>
            <div class="lsn-options">
                ${pick.options.map((option, i) => `
                    <button type="button" class="lsn-option" onclick="lessonSelectOption(this, ${i})"><span class="lsn-key-hint">${i + 1}</span><span class="lsn-option-text">${escMd(option)}</span></button>
                `).join('')}
            </div>
            ${feedbackHtml()}
            <div style="text-align: center; margin-top: 12px;">
                <button type="button" class="sp-cant-speak-btn" onclick="lessonSkipListening()">Can't listen right now</button>
            </div>
        `;
    },

    // Same audio control as listening-choice; checked exactly like fill-blank
    // (lessonCheckBlank), since the whole sentence is the answer.
    dictation(step) {
        gateStep();
        stepState.answer = step.sentence;
        stepState.audio = step.sentence;
        stepState.translation = step.english || step.translation || '';
        stepState.sentence = step.sentence || '';
        stepState.spoken = typeof ExerciseAudio !== 'undefined' ? ExerciseAudio.fillBlank(step.sentence, stepState.answer, Lang.code()) : '';
        stepState.checkFn = 'lessonCheckBlank';
        stepState.hintLevel = 0;
        stepState.usedHint = false;
        const isSnoozed = listeningSnoozed();
        return `
            <p class="lsn-question">Listen and type or speak what you hear.</p>
            ${isSnoozed ? `
                <div class="sp-snoozed-banner" style="background:var(--surface); border:1px dashed var(--border); padding:10px 14px; margin-bottom:14px; display:flex; align-items:center; justify-content:space-between; gap:10px;">
                    <span style="font-size:0.88rem; color:var(--text-muted, #687787);">Listening exercises are currently snoozed.</span>
                    <button type="button" class="btn-secondary" onclick="lessonResumeListening()" style="padding:4px 10px; font-size:0.82rem;">Turn on</button>
                </div>
            ` : ''}
            <div class="lsn-listen">
                <button type="button" class="lsn-play" onclick="lessonPlayAudio(1.0)" aria-label="Play audio">${Art.icon('listening')} Play</button>
                <button type="button" class="lsn-play lsn-play-slow" onclick="lessonPlayAudio(0.75)" aria-label="Play slow speed">${Art.icon('listening')} Slow</button>
                ${(typeof ParlourTTS === 'undefined' || !ParlourTTS.available())
                    ? `<p class="lsn-hint">No audio available right now — you can still answer after 3 tries.</p>` : ''}
            </div>
            <div class="lsn-input-with-mic">
                <input id="blank-input" class="lsn-input" type="text" aria-label="Type or speak what you hear" placeholder="Type or speak what you hear" autocomplete="off" autocapitalize="off" spellcheck="false">
                <button type="button" class="lsn-mic-addon" onclick="lessonInlineVoiceInput('#blank-input', this)" aria-label="Speak to type" title="Speak to type">
                    ${typeof Art !== 'undefined' ? Art.icon('mic') : ''}
                </button>
            </div>
            ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('#blank-input') : ''}
            <div class="lsn-hint-action">
                <button type="button" class="lsn-hint-btn" id="lsn-hint-btn" onclick="lessonRequestHint()">Need a hint?</button>
            </div>
            <div id="lsn-hint-area" class="lsn-hint-area" style="display:none;"></div>
            ${feedbackHtml()}
            <div style="text-align: center; margin-top: 12px;">
                <button type="button" class="sp-cant-speak-btn" onclick="lessonSkipListening()">Can't listen right now</button>
            </div>
        `;
    },

    matching(step) {
        gateStep();
        const pairs = step.pairs || [];
        stepState.pairs = pairs;
        stepState.matched = 0;
        stepState.pick = null;
        return `
            <p class="lsn-question">Tap a ${esc(Lang.name())} word, then its translation.</p>
            <div class="lsn-match">
                <div class="lsn-match-col">
                    ${shuffled(pairs.map((p, i) => ({ text: p[0], i }))).map(item => `
                        <button type="button" class="lsn-option" data-side="left" data-index="${item.i}"
                            onclick="lessonMatch(this)">${esc(item.text)}</button>
                    `).join('')}
                </div>
                <div class="lsn-match-col">
                    ${shuffled(pairs.map((p, i) => ({ text: p[1], i }))).map(item => `
                        <button type="button" class="lsn-option" data-side="right" data-index="${item.i}"
                            onclick="lessonMatch(this)">${esc(item.text)}</button>
                    `).join('')}
                </div>
            </div>
            ${feedbackHtml()}
        `;
    },

    'fill-blank'(step) {
        gateStep();
        stepState.answer = step.answer || (step.answers && step.answers[0]) || '';
        stepState.acceptable = step.answers || [step.answer];
        stepState.translation = step.english || step.translation || '';
        stepState.sentence = step.sentence || '';
        stepState.spoken = typeof ExerciseAudio !== 'undefined' ? ExerciseAudio.fillBlank(step.sentence, stepState.answer, Lang.code()) : '';
        stepState.checkFn = 'lessonCheckBlank';
        stepState.hintLevel = 0;
        stepState.usedHint = false;
        // With no translation to fall back on, a single-letter answer has no
        // hint that wouldn't just be the answer — don't offer one.
        const canHint = !!stepState.translation || !hintStartRevealsAnswer(stepState.answer);
        return `
            <p class="lsn-question">${escMd(step.sentence).replace(/_{2,}/, '<span class="lsn-blank">?</span>'
                + (step.hint ? ` <span class="lsn-blank-hint">(${esc(step.hint)})</span>` : ''))}</p>
            <div class="lsn-input-with-mic">
                <input id="blank-input" class="lsn-input" type="text" aria-label="Type or speak the missing word" placeholder="Type or speak the missing word" autocomplete="off" autocapitalize="off" spellcheck="false">
                <button type="button" class="lsn-mic-addon" onclick="lessonInlineVoiceInput('#blank-input', this)" aria-label="Speak to type" title="Speak to type">
                    ${typeof Art !== 'undefined' ? Art.icon('mic') : ''}
                </button>
            </div>
            ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('#blank-input') : ''}
            ${canHint ? `
                <div class="lsn-hint-action">
                    <button type="button" class="lsn-hint-btn" id="lsn-hint-btn" onclick="lessonRequestHint()">Need a hint?</button>
                </div>
                <div id="lsn-hint-area" class="lsn-hint-area" style="display:none;"></div>
            ` : ''}
            ${feedbackHtml()}
        `;
    },

    'sentence-builder'(step) {
        gateStep();
        // A few sentences have two clauses joined by "y"/"pero" with no
        // grammatical reason to prefer one order over the other (e.g. "dos
        // manzanas y una botella de agua" vs. the clauses swapped) — content
        // can list every acceptable tile order in `solutions` instead of one
        // fixed `solution`. stepState.solution stays the single canonical
        // one shown on reveal; stepState.solutions is the full accepted set.
        stepState.solutions = step.solutions || [step.solution || []];
        stepState.solution = stepState.solutions[0];
        stepState.english = step.english || '';
        stepState.spoken = stepState.solution.join(' ');
        stepState.checkFn = 'lessonCheckBuild';
        stepState.usedHint = false;

        // Tiles are stored with their file index and shuffled once. The index
        // is what the two rows exchange, not the text — a sentence with the
        // same word twice ("la casa de la madre") has two distinct tiles, and
        // matching on text would take back whichever came first.
        stepState.tiles = shuffled((step.tiles || []).map((text, i) => ({ text, i })));
        stepState.built = [];

        // The English is feedback, not a prompt (see revealBuildEnglish's own
        // comment) — showing it up front while tiles are still on the table
        // turns ordering into translating. But past a certain length, tile
        // order alone gets genuinely hard to hold in your head, so an opt-in
        // "Need a hint?" is offered above that threshold — it stays a
        // deliberate ask, not something shown by default.
        const canHint = stepState.tiles.length > 8 && !!stepState.english;

        return `
            <p class="lsn-question">Build the sentence.</p>
            <div id="build-target" class="lsn-target">${buildTargetHtml()}</div>
            <div id="build-bank" class="lsn-options lsn-tiles">${buildBankHtml()}</div>
            ${canHint ? `
                <div class="lsn-hint-action">
                    <button type="button" class="lsn-hint-btn" id="lsn-hint-btn" onclick="lessonRequestBuildHint()">Need a hint?</button>
                </div>
                <div id="lsn-hint-area" class="lsn-hint-area" style="display:none;"></div>
            ` : ''}
            ${feedbackHtml()}
        `;
    },

    'sentence-order'(step) {
        gateStep();
        stepState.solution = step.solution || [];
        stepState.sentences = step.sentences || [];
        stepState.spoken = stepState.solution.map(i => stepState.sentences[i]).join(' ');
        stepState.order = [];
        stepState.checkFn = 'lessonCheckOrder';
        return `
            <p class="lsn-question">Tap the sentences in the right order.</p>
            <div class="lsn-options">
                ${shuffled((step.sentences || []).map((text, i) => ({ text, i }))).map(item => `
                    <button type="button" class="lsn-option" data-index="${item.i}"
                        onclick="lessonPickOrder(this)">${esc(item.text)}</button>
                `).join('')}
            </div>
            ${feedbackHtml()}
        `;
    },

    'structured-writing'(step) {
        // Free writing can't be marked right or wrong, so instead of grading
        // it we show a model answer once every line is written and let the
        // learner compare. Continue unlocks on that comparison.
        gateStep();
        stepState.isComposition = !step.template || !step.template.length;
        stepState.lines = (step.template || []).map(line =>
            typeof line === 'string' ? { prompt: line, answer: '' } : line);
        stepState.minWords = step.minWords || ((currentLesson && currentLesson.level && (currentLesson.level.startsWith('B') || currentLesson.level.startsWith('C'))) ? 15 : 6);
        stepState.checkFn = 'lessonRevealWriting';
        stepState.checkDisabled = true;

        const langName = typeof Lang !== 'undefined' ? Lang.name() : 'Spanish';

        if (stepState.isComposition) {
            // Tier 3 / Open multi-sentence composition prompt
            const cues = step.cues || step.points || [];
            const prompt = step.prompt || step.instruction || 'Write a short text in ' + langName + '.';
            const scenario = step.scenario || step.situation || '';
            const modelAnswer = step.model || step.answer || '';

            return `
                <p class="lsn-question">Write in ${esc(langName)}.</p>
                <div class="sp-lesson-card" style="padding:14px; border:1px solid var(--border); border-radius:var(--radius-sm); margin-bottom:12px; background:var(--surface);">
                    ${scenario ? `<p style="font-size:0.92rem; color:var(--text-muted); margin:0 0 6px 0; font-style:italic;">${esc(scenario)}</p>` : ''}
                    <p style="font-size:1.15rem; font-weight:700; color:var(--text-heading); margin:0 0 8px 0;">${esc(prompt)}</p>
                    ${cues.length ? `
                        <div style="background:var(--wash); border:1px solid var(--border-light); border-radius:var(--radius-sm); padding:8px 12px; margin-top:8px;">
                            <span style="font-size:0.75rem; text-transform:uppercase; letter-spacing:0.05em; font-weight:700; color:var(--text-muted);">Points to include:</span>
                            <ul style="margin:4px 0 0 0; padding-left:18px; font-size:0.9rem; color:var(--text);">
                                ${cues.map(c => `<li>${esc(c)}</li>`).join('')}
                            </ul>
                        </div>
                    ` : ''}
                </div>
                <div class="lsn-composition-wrap" style="margin-bottom:10px;">
                    <textarea class="lsn-input" data-write-composition="1" aria-label="Write your response in ${esc(langName)}" style="width:100%; min-height:90px; font-size:1rem; padding:10px; border-radius:var(--radius-sm);" placeholder="Write your response in ${esc(langName)}..." oninput="lessonCheckWriting()"></textarea>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
                        <span id="lsn-comp-wordcount" style="font-size:0.8rem; color:var(--text-muted);">0/${stepState.minWords} words</span>
                        ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('[data-write-composition]') : ''}
                    </div>
                </div>
                ${modelAnswer ? `
                    <div class="lsn-model hidden" data-model="comp" style="margin-top:12px; padding:12px; border-radius:var(--radius-sm); background:var(--wash); border:1px solid var(--border-light);">
                        <span class="lsn-model-label" style="display:block; margin-bottom:4px; font-weight:700;">Example Model Text</span>
                        <span class="lsn-es" style="font-size:0.95rem; line-height:1.4;">${esc(modelAnswer)}${say(modelAnswer)}</span>
                    </div>
                ` : ''}
                <div class="lsn-writing-feedback hidden" id="lsn-writing-feedback">
                    ${(typeof navigator === 'undefined' || navigator.onLine) ? `
                        <button type="button" class="dk-secondary" onclick="lessonGetWritingFeedback()">Get coach feedback</button>
                    ` : ''}
                    <div id="lsn-writing-feedback-result"></div>
                </div>
                ${feedbackHtml()}
            `;
        }

        return `
            <p class="lsn-question">Complete each line in ${esc(langName)}.</p>
            ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.lsn-input') : ''}
            ${stepState.lines.map((line, i) => `
                <div class="lsn-write-row">
                    <div class="lsn-en">${esc(line.prompt)}</div>
                    <input class="lsn-input" type="text" aria-label="${esc(line.prompt || 'Your sentence')}" placeholder="Your sentence"
                        data-write="${i}" oninput="lessonCheckWriting()" autocomplete="off" autocapitalize="off" spellcheck="false">
                    ${line.answer ? `
                        <div class="lsn-model" data-model="${i}">
                            <span class="lsn-model-label">One way to say it</span>
                            <span class="lsn-es">${esc(line.answer)}${say(line.answer)}</span>
                        </div>
                    ` : ''}
                </div>
            `).join('')}
            <p class="lsn-hint">There is more than one right answer. Write every line, then compare yours with the examples.</p>
            <div class="lsn-writing-feedback hidden" id="lsn-writing-feedback">
                ${(typeof navigator === 'undefined' || navigator.onLine) ? `
                    <button type="button" class="dk-secondary" onclick="lessonGetWritingFeedback()">Get coach feedback</button>
                ` : ''}
                <div id="lsn-writing-feedback-result"></div>
            </div>
            ${feedbackHtml()}
        `;
    },

    // A "swap one word into the sentence" pattern drill (Hungarian's case
    // suffixes mean the swapped-in word is rarely just dropped in bare —
    // "kenyeret" -> "tejet", not "tej" — so content supplies each option's
    // ALREADY-inflected form and full resulting sentence rather than this
    // renderer trying to inflect anything itself; see the "why" comment on
    // highlightWord() below for the same reasoning applied to display).
    // No right/wrong to grade, same as structured-writing — tapping each
    // option reveals what the sentence becomes; Continue unlocks once every
    // option has been seen.
    substitution(step) {
        gateStep();
        stepState.options = step.options || [];
        stepState.viewed = new Set();
        return `
            <p class="lsn-question">See how the sentence changes.</p>
            <p class="lsn-sub-base">${highlightWord(step.base_sentence, step.base_word)}</p>
            ${step.base_gloss ? `<p class="lsn-hint">${esc(step.base_gloss)}</p>` : ''}
            ${stepState.options.map((opt, i) => `
                <div class="lsn-write-row">
                    <button type="button" class="lsn-option" data-sub-index="${i}" onclick="lessonRevealSub(${i})">
                        ${esc(opt.word)}${opt.gloss ? ' <span class="lsn-hint">(' + esc(opt.gloss) + ')</span>' : ''}
                    </button>
                    <div class="lsn-model" id="sub-result-${i}">
                        <span class="lsn-model-label">Becomes</span>
                        <span class="lsn-es"></span>
                    </div>
                </div>
            `).join('')}
            ${feedbackHtml()}
        `;
    },

    speaking(step) {
        gateStep();
        stepState.target = (typeof Lang !== 'undefined' && Lang.targetText)
            ? Lang.targetText(step)
            : (step.target || step.sentence || step.spanish || step.hungarian || '');
        stepState.english = step.english || step.translation || '';
        stepState.mode = step.mode || 'read-repeat';
        stepState.checkFn = 'lessonCheckSpeaking';
        // Disabled until a recording produces a transcript, otherwise the
        // Check button is tappable (checkDisabled is falsy by default) the
        // instant the step renders, before the learner has spoken at all.
        stepState.checkDisabled = true;

        const isSnoozed = typeof SpeechInput !== 'undefined' && SpeechInput.isCantSpeakNow();
        if (isSnoozed) {
            // renderStep() calls updateFooterButton() right after this
            // renderer returns, so setting the flag here is enough.
            stepState.checkDisabled = false;
        }

        const isPromptSpeak = stepState.mode === 'prompt-speak';
        const target = stepState.target;
        const english = stepState.english;
        const safeTarget = esc(target).replace(/'/g, "\\'");
        const langName = typeof Lang !== 'undefined' ? Lang.name() : 'Spanish';
        let questionPrompt = step.prompt || (isPromptSpeak ? `Translate and say this out loud in ${langName}:` : `Listen and repeat this out loud in ${langName}:`);
        if (typeof Lang !== 'undefined' && !Lang.code().startsWith('es')) {
            questionPrompt = questionPrompt.replace(/in Spanish/gi, `in ${langName}`);
        }

        return `
            <p class="lsn-question">${esc(questionPrompt)}</p>
            ${isSnoozed ? `
                <div class="sp-snoozed-banner" style="background:var(--surface); border:1px dashed var(--border); padding:10px 14px; margin-bottom:14px; display:flex; align-items:center; justify-content:space-between; gap:10px;">
                    <span style="font-size:0.88rem; color:var(--text-muted, #687787);">Speaking practice is currently snoozed.</span>
                    <button type="button" class="btn-secondary" onclick="lessonResumeSpeaking()" style="padding:4px 10px; font-size:0.82rem;">Turn on</button>
                </div>
            ` : ''}
            <div class="sp-lesson-card">
                ${isPromptSpeak ? `
                    <p class="sp-en-prompt" style="font-size:1.3rem; font-weight:700; margin:0 0 6px 0;">${esc(english)}</p>
                    <p class="sp-instruction">Say the translation in ${esc(langName)}</p>
                    <div id="sp-prompt-target-reveal" class="hidden" style="margin-top:14px; padding-top:12px; border-top:1px solid var(--border);">
                        <div class="sp-target-lead">
                            <p class="sp-es-text">${esc(target)}</p>
                            <button type="button" class="sp-listen-btn" onclick="ParlourTTS.speak({text: '${safeTarget}', type: 'pronunciation'})" aria-label="Listen">
                                ${typeof Art !== 'undefined' ? Art.icon('listening') : ''} Listen
                            </button>
                        </div>
                    </div>
                ` : `
                    <div class="sp-target-lead">
                        <p class="sp-es-text">${esc(target)}</p>
                        <button type="button" class="sp-listen-btn" onclick="ParlourTTS.speak({text: '${safeTarget}', type: 'pronunciation'})" aria-label="Listen">
                            ${typeof Art !== 'undefined' ? Art.icon('listening') : ''} Listen
                        </button>
                    </div>
                    ${english ? `<p class="sp-en-sub">${esc(english)}</p>` : ''}
                `}
            </div>
            <div class="sp-mic-section">
                <button type="button" class="sp-mic-btn" id="lesson-mic-btn" onclick="lessonToggleSpeaking(this)" aria-label="Record speech">
                    <span class="sp-mic-icon-wrap">${typeof Art !== 'undefined' ? Art.icon('speaking') : ''}</span>
                    <span class="sp-mic-stop-cue hidden" id="lesson-mic-stop-cue">Tap to finish</span>
                </button>
                <span class="sp-mic-status" id="lesson-mic-status">Tap to speak</span>
                <div class="sp-voice-wave" id="lesson-voice-wave" aria-hidden="true">
                    <span class="sp-wave-bar"></span>
                    <span class="sp-wave-bar"></span>
                    <span class="sp-wave-bar"></span>
                    <span class="sp-wave-bar"></span>
                    <span class="sp-wave-bar"></span>
                </div>
                <button type="button" class="sp-done-speaking-btn hidden" id="lesson-done-speaking-btn" onclick="lessonToggleSpeaking(document.getElementById('lesson-mic-btn'))">
                    Finish speaking & grade ✓
                </button>
                <div class="sp-live-transcript hidden" id="lesson-live-transcript" aria-live="polite"></div>
            </div>
            <div class="sp-reveal hidden" id="lesson-sp-reveal"></div>
            <div class="sp-self-eval hidden" id="lesson-sp-self-eval" style="margin-top:12px; text-align:center;">
                <p style="font-size:0.9rem; margin-bottom:8px; color:var(--text-muted, #555);">How did your pronunciation sound?</p>
                <div style="display:flex; justify-content:center; gap:8px;">
                    <button type="button" class="btn" style="font-size:0.85rem; padding:6px 14px;" onclick="lessonSelfEvalGood()">✓ Sounded Good</button>
                    <button type="button" class="btn ghost" style="font-size:0.85rem; padding:6px 14px;" onclick="lessonSelfEvalRetry()">✗ Try Again</button>
                </div>
            </div>
            ${feedbackHtml()}
            <div style="text-align: center; margin-top: 12px;">
                <button type="button" class="sp-cant-speak-btn" onclick="lessonSkipSpeaking()">Can't speak right now</button>
            </div>
        `;
    },

    // Every word the lesson taught, each sorted into review or known — never
    // silently. Defaulting an unresolved choice to "known" would let one fast
    // click through a lesson quietly mark words the learner hasn't actually
    // learned, so every fresh word starts on "Review" and only moves to
    // "Know it" on a deliberate tap. Words already settled one way or the
    // other (already reviewing, or already in My Dictionary) show as a
    // plain fact instead of a choice — there's nothing left to decide.
    srs(step) {
        stepState.cards = step.cards || [];
        const inDeck = lemma => typeof srsDeck !== 'undefined'
            && srsDeck.some(card => card.spanish === lemma);
        const known = lemma => typeof isKnown === 'function' && isKnown(lemma);

        stepState.srsChoices = {};
        stepState.cards.forEach((card, i) => {
            if (!inDeck(card.lemma) && !known(card.lemma)) stepState.srsChoices[i] = 'review';
        });

        return `
            <p class="lsn-question">For each word: keep reviewing it, or mark it as one you already know.</p>
            <div class="lsn-vocab">
                ${stepState.cards.map((card, i) => {
                    const settled = inDeck(card.lemma) ? 'already reviewing'
                        : known(card.lemma) ? 'already known' : null;
                    return `
                    <div class="lsn-vocab-row lsn-srs-row">
                        <div>
                            <div class="lsn-es">${esc(card.lemma)}</div>
                            <div class="lsn-pos">${esc(card.pos)}</div>
                        </div>
                        <div class="lsn-en">${esc(card.translation)}</div>
                        ${settled ? `<span class="lsn-srs-badge">${settled}</span>` : `
                            <div class="lsn-srs-toggle" role="group" aria-label="Review choice for ${esc(card.lemma)}">
                                <button type="button" class="lsn-srs-opt is-selected"
                                    data-srs-choice="${i}" data-srs-value="review"
                                    onclick="lessonSetSrsChoice(${i}, 'review')">Review</button>
                                <button type="button" class="lsn-srs-opt"
                                    data-srs-choice="${i}" data-srs-value="known"
                                    onclick="lessonSetSrsChoice(${i}, 'known')">Know it</button>
                            </div>
                        `}
                    </div>
                `;
                }).join('')}
            </div>
            ${feedbackHtml()}
        `;
    },

    challenge(step) {
        gateStep();
        stepState.target = (typeof Lang !== 'undefined' && Lang.targetText)
            ? Lang.targetText(step)
            : (step.target || step.sentence || step.spanish || step.hungarian || '');
        stepState.prompt = step.prompt || '';
        stepState.scenario = step.scenario || '';
        stepState.cues = step.cues || [];
        stepState.english = step.english || '';
        stepState.tier = step.tier || ((step.level === 'A1') ? 'tier1' : (step.level === 'A2') ? 'tier2' : 'tier3');
        stepState.canDo = step.canDo || '';
        stepState.checkFn = 'lessonCheckChallenge';
        stepState.checkDisabled = true;

        const isSnoozed = typeof SpeechInput !== 'undefined' && SpeechInput.isCantSpeakNow();
        if (isSnoozed) {
            stepState.checkDisabled = false;
        }

        const tierBadge = stepState.tier === 'tier1' ? 'Tier 1 • Guided Practice' : stepState.tier === 'tier2' ? 'Tier 2 • Situational Task' : 'Tier 3 • Extended Production';
        const level = step.level || 'A1';
        const langName = typeof Lang !== 'undefined' ? Lang.name() : 'Spanish';

        const isSentenceMode = stepState.tier === 'tier1' && !!stepState.english;

        return `
            <div class="sp-challenge-header" style="margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
                <span class="cando-badge cando-badge-verified" style="font-size:0.75rem; padding:4px 8px; border-radius:var(--radius-sm); font-weight:700;">CEFR ${esc(level)} • ${esc(tierBadge)}</span>
                ${(!isSentenceMode && stepState.canDo) ? `<span style="font-size:0.82rem; color:var(--text-muted); font-style:italic;">Target: "${esc(stepState.canDo)}"</span>` : ''}
            </div>

            ${isSnoozed ? `
                <div class="sp-snoozed-banner" style="background:var(--surface); border:1px dashed var(--border); border-radius:var(--radius-sm); padding:10px 14px; margin-bottom:14px; display:flex; align-items:center; justify-content:space-between; gap:10px;">
                    <span style="font-size:0.88rem; color:var(--text-muted, #687787);">Speaking practice is currently snoozed. You can type your answer below.</span>
                    <button type="button" class="btn-secondary" onclick="lessonResumeSpeaking()" style="padding:4px 10px; font-size:0.82rem;">Turn mic on</button>
                </div>
            ` : ''}

            <div class="sp-lesson-card" style="padding:16px; border:1px solid var(--border); border-radius:var(--radius-sm); background:var(--surface);">
                ${stepState.scenario ? `<p style="font-size:0.95rem; color:var(--text-muted); margin:0 0 8px 0; font-style:italic;">${esc(stepState.scenario)}</p>` : ''}

                ${isSentenceMode ? `
                    <span style="font-size:0.78rem; text-transform:uppercase; letter-spacing:0.05em; font-weight:700; color:var(--text-muted);">Say this in ${esc(langName)}:</span>
                    <p style="font-size:1.2rem; font-weight:700; color:var(--text-heading); margin:4px 0 0 0; line-height:1.35;">${esc(stepState.english)}</p>
                ` : `
                    <p style="font-size:1.2rem; font-weight:700; color:var(--text-heading); margin:0 0 10px 0; line-height:1.35;">${esc(stepState.prompt)}</p>
                `}

                ${stepState.cues && stepState.cues.length ? `
                    <div style="background:var(--wash); border:1px solid var(--border-light); border-radius:var(--radius-sm); padding:10px 14px; margin-top:10px;">
                        <span style="font-size:0.78rem; text-transform:uppercase; letter-spacing:0.05em; font-weight:700; color:var(--text);">${isSentenceMode ? 'Hint:' : 'Points to include:'}</span>
                        <ul style="margin:6px 0 0 0; padding-left:20px; font-size:0.92rem; color:var(--text);">
                            ${stepState.cues.map(c => `<li style="margin-bottom:4px;">${esc(c)}</li>`).join('')}
                        </ul>
                    </div>
                ` : ''}
            </div>

            <div class="sp-mic-section" style="margin-top:16px;">
                <button type="button" class="sp-mic-btn" id="lesson-mic-btn" onclick="lessonToggleSpeaking(this)" aria-label="Record speech">
                    <span class="sp-mic-icon-wrap">${typeof Art !== 'undefined' ? Art.icon('speaking') : ''}</span>
                    <span class="sp-mic-stop-cue hidden" id="lesson-mic-stop-cue">Tap to finish</span>
                </button>
                <span class="sp-mic-status" id="lesson-mic-status">Tap to speak</span>
                <div class="sp-voice-wave" id="lesson-voice-wave" aria-hidden="true">
                    <span class="sp-wave-bar"></span>
                    <span class="sp-wave-bar"></span>
                    <span class="sp-wave-bar"></span>
                    <span class="sp-wave-bar"></span>
                    <span class="sp-wave-bar"></span>
                </div>
                <button type="button" class="sp-done-speaking-btn hidden" id="lesson-done-speaking-btn" onclick="lessonToggleSpeaking(document.getElementById('lesson-mic-btn'))">
                    Finish speaking & grade ✓
                </button>
                <div class="sp-live-transcript hidden" id="lesson-live-transcript" aria-live="polite"></div>
            </div>

            <div class="sp-challenge-alt-input" style="margin-top:12px;">
                <details style="font-size:0.85rem; color:var(--text-muted);">
                    <summary style="cursor:pointer; user-select:none;">Or type your response</summary>
                    <div style="margin-top:8px;">
                        <textarea id="lesson-challenge-input" class="lsn-input" aria-label="Type your response in ${esc(langName)}" style="width:100%; min-height:60px; font-size:0.95rem; padding:8px; border-radius:var(--radius-sm);" placeholder="Type your response in ${esc(langName)}..." oninput="stepState.checkDisabled = !this.value.trim() && !stepState.transcript; updateFooterButton();"></textarea>
                    </div>
                </details>
            </div>

            <div class="sp-reveal hidden" id="lesson-challenge-reveal" style="margin-top:14px;"></div>
            <div class="sp-self-eval hidden" id="lesson-challenge-self-eval" style="margin-top:12px; text-align:center;">
                <p style="font-size:0.9rem; margin-bottom:8px; color:var(--text-muted, #555);">How did your response sound?</p>
                <div style="display:flex; justify-content:center; gap:8px;">
                    <button type="button" class="btn" style="font-size:0.85rem; padding:6px 14px;" onclick="lessonSelfEvalGood()">✓ Spoke It Out Loud</button>
                    <button type="button" class="btn ghost" style="font-size:0.85rem; padding:6px 14px;" onclick="lessonSelfEvalRetry()">✗ Try Again</button>
                </div>
            </div>
            ${feedbackHtml()}
            <div style="text-align: center; margin-top: 12px;">
                <button type="button" class="sp-cant-speak-btn" onclick="lessonSkipSpeaking()">Can't speak right now</button>
            </div>
        `;
    },

    checklist(step) {
        const store = (typeof LearnerModel !== 'undefined' && typeof LearnerModel.allCompetencies === 'function')
            ? LearnerModel.allCompetencies() : {};
        return `
            <div class="lsn-checklist">
                ${(step.items || []).map((item, i) => {
                    const rec = store[item];
                    const isVerified = rec && (rec.state === 'verified');
                    return `
                        <label class="lsn-check-item" style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
                            <span style="display:flex; align-items:center; gap:8px;">
                                <input type="checkbox" data-check="${i}" ${isVerified || (rec && rec.checked) ? 'checked' : ''}>
                                <span>${esc(item)}</span>
                            </span>
                            ${isVerified ? `
                                <span class="cando-badge cando-badge-verified" style="font-size:0.75rem; white-space:nowrap; display:inline-flex; align-items:center; gap:4px;">
                                    ✓ Verified
                                </span>
                            ` : ''}
                        </label>
                    `;
                }).join('')}
            </div>
        `;
    }
};

// ============================================
// STEP RENDERING
// ============================================
// Enter submits whatever's on screen, so a keyboard user never has to reach
// for the footer button. #lesson-content itself survives every step's
// re-render (only its innerHTML changes), so this is wired once rather than
// per step. Two targets matter: a text input's Enter would otherwise do
// nothing, and an answer button's Enter would otherwise just re-fire its own
// select — both get redirected to the footer button instead, whatever it
// currently does (Check or Continue). Everything else (Reset, checkboxes)
// already does the right thing on Enter natively, so this leaves those alone.
function _wireLessonEnterToCheck() {
    if (window._lessonKeyboardWired) return;
    window._lessonKeyboardWired = true;

    window.addEventListener('keydown', e => {
        const lessonScreen = document.getElementById('lesson-screen');
        if (!lessonScreen || lessonScreen.classList.contains('hidden')) return;

        const target = e.target;
        const isTextInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

        // 1. Enter key: triggers footer button (Check or Continue).
        // Inside <textarea>, plain Enter inserts a newline; Ctrl/Cmd+Enter submits.
        const isTextarea = target && target.tagName === 'TEXTAREA';
        if (e.key === 'Enter' && (!isTextarea || e.ctrlKey || e.metaKey)) {
            const btn = document.getElementById('lesson-next-btn');
            if (btn && !btn.disabled) {
                e.preventDefault();
                btn.click();
            }
            return;
        }

        // Never intercept keyboard shortcuts when the user is actively typing in a text field
        if (isTextInput) return;

        // 2. Hotkeys '1' - '4' (and Numpad 1 - 4): select multiple choice / dialogue options
        let digit = null;
        if (e.key >= '1' && e.key <= '4') {
            digit = parseInt(e.key, 10);
        } else if (e.code && e.code.startsWith('Numpad') && e.code.length === 7) {
            const val = parseInt(e.code.replace('Numpad', ''), 10);
            if (val >= 1 && val <= 4) digit = val;
        }

        if (digit !== null) {
            const container = document.getElementById('lesson-content');
            if (container) {
                const options = container.querySelectorAll('.lsn-options .lsn-option:not([disabled])');
                if (options && options.length >= digit) {
                    e.preventDefault();
                    options[digit - 1].click();
                    return;
                }
            }
        }

        // 3. Audio replay hotkey: 'p' or 'r'
        if (e.key === 'p' || e.key === 'P' || e.key === 'r' || e.key === 'R') {
            const container = document.getElementById('lesson-content');
            const playBtn = container ? container.querySelector('.lsn-play') : null;
            if (playBtn) {
                e.preventDefault();
                playBtn.click();
                return;
            }
        }
    });
}

function renderStep() {
    if (_inlineVoiceActive || _lessonSpeakingRecording || (typeof SpeechInput !== 'undefined' && typeof SpeechInput.isListening === 'function' && SpeechInput.isListening())) {
        _inlineVoiceActive = false;
        _pendingInlineCheck = false;
        _lessonSpeakingRecording = false;
        if (typeof SpeechInput !== 'undefined') {
            if (typeof SpeechInput.cancelListening === 'function') SpeechInput.cancelListening();
            else SpeechInput.stopListening();
        }
    }

    const step = currentLesson.steps[currentStepIndex];
    const container = document.getElementById('lesson-content');
    if (typeof Guide !== 'undefined') Guide.clearNote();

    saveLessonResume();
    _wireLessonEnterToCheck();
    stepState = { sourceStep: step };

    const isLeech = step.isRecycle && step.id && typeof Recycle !== 'undefined' && Recycle.isLeech(step.id);

    let html = lessonProgressHtml();
    html += `<h3 class="lsn-title">${esc(step.title || '')}${isLeech ? ' <span class="srs-leech-badge" title="Rated wrong 8+ times">Leech</span>' : ''}</h3>`;

    // Legacy lessons (embedded HTML)
    if (step.html) {
        html += step.html;
    }
    // Structured JSON lessons
    else if (stepRenderers[step.type]) {
        html += stepRenderers[step.type](step);
    }
    else {
        html += `<p style="color:red;">Unknown step type: ${esc(step.type)}</p>`;
    }

    container.innerHTML = html;
    markTargetLanguage(container, step);
    const scrollParent = container.closest('.content') || document.querySelector('.content');
    if (scrollParent) scrollParent.scrollTop = 0;
    else window.scrollTo(0, 0);

    if (typeof updateReaderWordColors === 'function') updateReaderWordColors();

    const backBtn = document.getElementById('lesson-back-btn');
    if (backBtn) backBtn.disabled = currentStepIndex === 0;

    updateFooterButton();

    // Fetch the answer's audio now, so it plays the moment the step settles.
    if (stepState.spoken && !exerciseVoiceMuted() && !listeningSnoozed() && typeof ParlourTTS !== 'undefined') {
        ParlourTTS.preload({
            text: stepState.spoken,
            type: stepState.choiceIsDialogue ? 'dialogue' : undefined,
            gender: stepState.choiceIsDialogue ? stepState.spokenGender : undefined
        });
    }

    // Auto-focus active text inputs on desktop without triggering scroll jumps
    const autoInput = container.querySelector('input.lsn-input:not([disabled]), textarea.lsn-input:not([disabled])');
    if (autoInput) {
        try { autoInput.focus({ preventScroll: true }); } catch (e) {}
    }

    lessonGuideNotes(container);
}

// WCAG 3.1.2 (language of parts): the page is English, so every piece of
// target-language text needs a lang attribute or a screen reader reads it in
// an English voice. Done once after a step renders, from the class names the
// renderers already use (.lsn-es is the target-text class for every course,
// not only Spanish). Containers whose contents are re-rendered on taps
// (#build-target, #build-bank, the matching column) carry the attribute
// themselves so new children inherit it. English nested inside a marked
// container gets lang="en". Checked by scripts/a11y_audit.js --lang.
function markTargetLanguage(container, step) {
    if (!container || typeof Lang === 'undefined' || typeof Lang.htmlLang !== 'function') return;
    const tag = Lang.htmlLang();
    const mark = el => { if (el && !el.hasAttribute('lang')) el.setAttribute('lang', tag); };
    const markEn = el => { if (el && !el.hasAttribute('lang')) el.setAttribute('lang', 'en'); };
    const all = sel => Array.from(container.querySelectorAll(sel));

    // English inside containers that are marked below: mark it first so the
    // target marking (which skips elements that already have lang) leaves it.
    all('.lsn-blank-hint, .lsn-option .lsn-hint, .lsn-model-label, .lsn-key-hint').forEach(markEn);

    // Always target-language.
    all('.lsn-es, .sp-es-text, .word, .lsn-sub-base, #build-target, #build-bank, .lsn-match-col:first-child, input.lsn-input, textarea.lsn-input').forEach(mark);

    // Italics in English prose are target-language terms by the authoring
    // convention (docs/unit-agent-rules.md: "the Spanish term in italics").
    // (closest() would always find <html lang="en">, so stop at the container.)
    all('em').forEach(em => {
        const marked = em.closest('[lang], .lsn-en, .sp-en-sub, .sp-en-prompt');
        if (!marked || !container.contains(marked)) mark(em);
    });

    const type = step && step.type;
    const optionTexts = type === 'sentence-order' ? all('.lsn-options > .lsn-option')
        : type === 'substitution' ? all('.lsn-write-row > .lsn-option[data-sub-index]')
        : all('.lsn-option-text');
    let optionsAreTarget = type === 'dialogue-complete' || type === 'sentence-order' || type === 'substitution';
    if (!optionsAreTarget && type === 'multiple-choice' && stepState.spoken) {
        // An option list is in the target language when the correct option is
        // what the step speaks afterwards (stepState.spoken: the answer, or the
        // sentence with the blank filled). "What does X mean?" speaks X, whose
        // options are English. Options are shuffled, so the correct one is
        // read from the rendered list (stepState.correct indexes it).
        const correct = Array.isArray(stepState.correct) ? stepState.correct[0] : stepState.correct;
        const el = optionTexts[correct];
        const answer = el ? el.textContent.trim().toLowerCase() : '';
        const spoken = String(stepState.spoken).toLowerCase();
        if (answer.length >= 2) {
            const escRe = answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            optionsAreTarget = new RegExp('(^|[^\\p{L}])' + escRe + '($|[^\\p{L}])', 'u').test(spoken);
        }
    }
    if (optionsAreTarget) optionTexts.forEach(mark);

    // The question is the target sentence itself in a gap-fill, and in a
    // multiple choice whose blank the target options fill — unless the prompt
    // carries an English instruction frame (e.g. "Choose the right form: ___").
    const question = container.querySelector('.lsn-question');
    if (question) {
        const qText = (question.textContent || '').trim();
        const isEnglishFrame = /^(choose|select|complete|which|fill|what|how|pick|identify|translate|finish|match)\b/i.test(qText);
        if (type === 'fill-blank' || (optionsAreTarget && type === 'multiple-choice' && /_{2,}/.test(qText) && !isEnglishFrame)) {
            mark(question);
        }
    }
}

// The first-lesson basics, each shown once. Only on steps that aren't
// asking anything (a story, a dialogue, new words), so a note never sits
// over a question in progress. Guide.note() shows at most one at a time.
function lessonGuideNotes(container) {
    if (typeof Guide === 'undefined' || stepState.checkFn || stepState.gated) return;
    const word = container.querySelector('.lsn-story .word');
    if (word) {
        Guide.note('lesson-tap-word', word.closest('.lsn-line, .lsn-narration') || word,
            'Tap any word to see what it means.', { inLesson: true });
    }
    Guide.note('lesson-listen', container.querySelector('.speak-btn'),
        'Tap to hear it read aloud.', { inLesson: true });
}

function nextLessonStep() {
    if (stepState.gated && !stepState.solved) return;

    if (typeof ParlourTTS !== 'undefined') {
        ParlourTTS.stop();
    }
    _inlineVoiceActive = false;
    _pendingInlineCheck = false;
    _lessonSpeakingRecording = false;
    if (typeof SpeechInput !== 'undefined') {
        if (typeof SpeechInput.cancelListening === 'function') SpeechInput.cancelListening();
        else SpeechInput.stopListening();
    }

    // The srs step used to need its own "Save" tap before Continue did
    // anything useful — easy to miss, since Continue itself was already
    // enabled, so a learner could leave the choices on screen unsaved.
    // Saving here means Continue always commits them.
    if (stepState.sourceStep && stepState.sourceStep.type === 'srs') {
        lessonSaveSrsChoices();
    }
    if (stepState.sourceStep && stepState.sourceStep.type === 'checklist') {
        // Saving the self-check must never stop the lesson from finishing.
        try { lessonSaveChecklistChoices(); }
        catch (error) { console.error('Saving checklist failed:', error); }
    }

    currentStepIndex++;

    // "Can't speak / listen right now" snooze mic/audio exercises — honor them
    // by stepping past every matching step ahead, not just the one tapped away from.
    const cantSpeak = typeof SpeechInput !== 'undefined' && SpeechInput.isCantSpeakNow();
    const cantListen = listeningSnoozed();
    if (cantSpeak || cantListen) {
        const shouldSkip = s => (cantSpeak && _stepRequiresMic(s)) || (cantListen && _stepRequiresAudio(s));
        while (currentStepIndex < currentLesson.steps.length && shouldSkip(currentLesson.steps[currentStepIndex])) {
            currentStepIndex++;
        }
        missedSteps = missedSteps.filter(s => !shouldSkip(s));
    }

    // "I can do this" / checklist should ALWAYS be the last screen before results.
    // If the next step is the checklist, but we still have missed exercises to remediate,
    // remediate the missed exercises first before presenting the self-evaluation checklist!
    if (currentStepIndex < currentLesson.steps.length) {
        const nextStep = currentLesson.steps[currentStepIndex];
        if (nextStep && nextStep.type === 'checklist' && missedSteps.length > 0) {
            currentLesson.steps.splice(currentStepIndex, 0, missedSteps.shift());
        }
        renderStep();
        return;
    }

    // Reached the end of the regular steps — work through anything missed
    // on its first try before actually finishing, one at a time.
    if (missedSteps.length) {
        currentLesson.steps.push(missedSteps.shift());
        renderStep();
        return;
    }

    finishLesson();
}

function _stepRequiresMic(step) {
    return !!step && (step.type === 'speaking' || step.type === 'challenge');
}

function _stepRequiresAudio(step) {
    return !!step && (step.type === 'listening-choice' || step.type === 'dictation');
}

// Re-renders the previous step from scratch, same as arriving at it fresh —
// there is no saved answer to restore, so a re-visited exercise is ungraded
// again rather than showing its old solved state. Simple and consistent
// with renderStep() itself, which already treats every step as stateless.
function prevLessonStep() {
    if (currentStepIndex <= 0) return;
    if (typeof ParlourTTS !== 'undefined') {
        ParlourTTS.stop();
    }
    _inlineVoiceActive = false;
    _pendingInlineCheck = false;
    _lessonSpeakingRecording = false;
    if (typeof SpeechInput !== 'undefined') {
        if (typeof SpeechInput.cancelListening === 'function') SpeechInput.cancelListening();
        else SpeechInput.stopListening();
    }
    currentStepIndex--;
    renderStep();
}

// Every stage below is awaited or called from a button click with nothing
// to catch a throw, so one failing stage (a progress/XP write, the curriculum
// re-render markLessonComplete() triggers, a summary lookup) used to leave
// "Finish Lesson" doing nothing at all. Each stage is now isolated, and a
// failed summary falls back to a plain completion screen.
let _finishingLesson = false;

async function finishLesson() {
    // A second tap while the summary is still being built would otherwise
    // run the whole completion again (and count as a redo).
    if (_finishingLesson) return;
    _finishingLesson = true;
    // The summary awaits several lookups, which can take a moment on a slow
    // connection — show that something is happening instead of a dead button.
    const loadingBtn = document.getElementById('lesson-next-btn');
    if (loadingBtn) {
        loadingBtn.innerHTML = '<span class="lsn-btn-spinner"></span>Finishing…';
        loadingBtn.disabled = true;
    }
    const loadingContent = document.getElementById('lesson-content');
    if (loadingContent) {
        loadingContent.innerHTML = '<div class="lsn-finishing" role="status"><div class="lsn-spinner"></div><p>Wrapping up your lesson…</p></div>';
    }
    try {
        if (typeof ParlourTTS !== 'undefined') {
            ParlourTTS.stop();
        }
        clearLessonResume();
        const lessonId = currentLesson.id;
        // Fixed reward: a long lesson isn't worth more than a short one, and
        // scaling by step count rewarded lesson length rather than learning.
        let firstTime = true;
        const firstTryAcc = lessonStats.total > 0
            ? Math.round((lessonStats.correctFirstTry / lessonStats.total) * 100)
            : null;
        try {
            if (typeof markLessonComplete === 'function') firstTime = markLessonComplete(lessonId, firstTryAcc);
            _lessonCompletedThisRun = true;
        } catch (error) {
            console.error('Marking lesson complete failed:', error);
        }

        // Captured before recordLessonCompleted() awards this lesson's XP, so
        // the summary can tell whether finishing THIS lesson is what pushed
        // the rank over a threshold — recordLessonCompleted() already updates
        // the shared xpData by the time renderLessonSummary() reads it.
        const courseCode = (typeof Lang !== 'undefined' && typeof Lang.code === 'function') ? Lang.code() : null;
        let rankBefore = null;
        try { rankBefore = (typeof getRank === 'function') ? getRank(courseCode).rank : null; }
        catch (error) { rankBefore = null; }

        // Stories inside lessons count as daily reading: learners who read the
        // unit story during their lesson have satisfied both Learn and Read.
        const storyStep = (currentLesson.steps || []).find(s => s.type === 'story');
        if (storyStep) {
            try {
                let firstStoryTime = false;
                const storyId = storyStep.storyId;
                if (storyId) {
                    if (typeof markStoryRead === 'function') {
                        firstStoryTime = markStoryRead(storyId);
                    } else if (typeof Reader !== 'undefined' && typeof Reader.markStoryRead === 'function') {
                        firstStoryTime = Reader.markStoryRead(storyId);
                    }
                }
                if (typeof recordStoryCompleted === 'function') {
                    recordStoryCompleted(firstStoryTime);
                }
            } catch (error) {
                console.error('Recording lesson story reading failed:', error);
            }
        }

        let xpResult = null;
        try {
            if (typeof recordLessonCompleted === 'function') xpResult = recordLessonCompleted(firstTime, firstTryAcc);
        } catch (error) {
            console.error('Recording lesson XP failed:', error);
        }

        try {
            await renderLessonSummary(firstTime, rankBefore, xpResult);
        } catch (error) {
            console.error('Lesson summary failed:', error);
            renderLessonSummaryFallback();
        }
    } finally {
        _finishingLesson = false;
    }
}

// Minimal "you finished" screen for when the full summary can't be built, so
// the learner always gets a way out rather than a dead button.
function renderLessonSummaryFallback() {
    const container = document.getElementById('lesson-content');
    if (!container) return;
    container.innerHTML = `
        <div class="lsn-summary">
            <p class="lsn-summary-eyebrow">Lesson complete</p>
            <h2 class="lsn-summary-title">Congratulations!</h2>
        </div>
    `;
    const backBtn = document.getElementById('lesson-back-btn');
    if (backBtn) backBtn.disabled = true;
    const nextBtn = document.getElementById('lesson-next-btn');
    if (nextBtn) {
        nextBtn.textContent = 'Done ✓';
        nextBtn.disabled = false;
        nextBtn.classList.remove('is-locked');
        nextBtn.onclick = closeLesson;
    }
}

// Which of My Journey's milestones this exact completion just crossed —
// checked once, right after progress/XP are already updated for this
// lesson, so Journey.collect() reflects it. A milestone only ever shows up
// here once: a small seen-set (same Lang.key() pattern used elsewhere)
// remembers which have already been shown, so re-completing a lesson or
// simply visiting Journey later never re-announces the same one.
function milestonesSeenKey() {
    return Lang.key('milestonesSeen');
}

function newlyReachedMilestones() {
    if (typeof Journey === 'undefined') return [];

    const d = Journey.collect();
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem(milestonesSeenKey()) || '[]'); }
    catch (error) { seen = []; }

    const reached = Journey.MILESTONES.filter(m => m.test(d) && !seen.includes(m.id));
    if (reached.length) {
        try {
            localStorage.setItem(milestonesSeenKey(), JSON.stringify(seen.concat(reached.map(m => m.id))));
        } catch (error) {
            // Private browsing with storage disabled — the milestone still
            // shows this once, it just risks showing again next time.
        }
    }
    return reached;
}

// "Unit 1 · Lesson 1.5" — the same within-unit numbering the unit's own
// lesson list uses (see lessonRowsHtml() in curriculum.js: unitLabel +
// "." + position), so a lesson reads as the same step in both places
// rather than acquiring a second numbering scheme just for this screen.
// Returns null if the curriculum index isn't loaded or the lesson isn't
// in it (e.g. the level test) — the summary screen just omits the line.
function lessonNumberLabel() {
    if (!currentLesson || !currentLesson.id) return null;

    const data = window._curriculumData;
    const level = data && data.levels && data.levels[currentLesson.level];
    if (!level) return null;

    const unit = (level.units || []).find(u =>
        (u.lessons || []).some(l => l.id === currentLesson.id));
    if (!unit) return null;

    const position = unit.lessons.findIndex(l => l.id === currentLesson.id) + 1;
    return `Unit ${unit.label} · Lesson ${unit.label}.${position}`;
}

// The general form of lessonNumberLabel() above — works for any lesson id,
// not just the one currently open — for the Tier 2 cross-links (Reader's
// word-tap popup, Decks' word-list rows) pointing a word back to the
// lesson word-lesson-index.json says taught it. Searches every level since
// the caller only has a lesson id, not which level it's in; returns null
// (not a guess) when the curriculum index isn't loaded yet or the id
// isn't in it.
function lessonLabelFor(lessonId) {
    const data = window._curriculumData;
    if (!data || !data.levels || !lessonId) return null;

    for (const levelKey of Object.keys(data.levels)) {
        const units = (data.levels[levelKey].units || []);
        const unit = units.find(u => (u.lessons || []).some(l => l.id === lessonId));
        if (!unit) continue;

        const position = unit.lessons.findIndex(l => l.id === lessonId) + 1;
        const lesson = unit.lessons[position - 1];
        return {
            lessonId,
            label: `Unit ${unit.label} · Lesson ${unit.label}.${position}`,
            title: lesson.title || ''
        };
    }
    return null;
}

// "4 min" rather than "4m 12s" — a learner checking how long a lesson took
// wants a rough sense of it, not a stopwatch reading. Anything under a
// minute still says "1 min" rather than "0 min", since "you took no time"
// reads as broken, not as a compliment.
function formatLessonElapsed(ms) {
    const totalMinutes = Math.max(1, Math.round(ms / 60000));
    if (totalMinutes < 60) return `${totalMinutes} min`;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

// The words this lesson taught, ready to hand straight to Decks — same
// shape openBulkAddPicker() already expects (lemma/translation/pos), same
// source the Word Bank's own per-word add button reads from, just
// collected as a whole lesson instead of a whole unit.
function summaryWordsHtml(words) {
    if (!words.length) return '';
    return `
        <div class="lsn-summary-words">
            <p class="lsn-summary-words-label">${words.length} new ${words.length === 1 ? 'word' : 'words'}</p>
        </div>
    `;
}

function summaryMilestonesHtml(milestones) {
    if (!milestones.length) return '';
    return milestones.map(m => `<p class="lsn-summary-milestone">Milestone: ${esc(m.label)}</p>`).join('');
}

function summaryStreakLine() {
    if (typeof getStreak !== 'function') return '';
    const streak = getStreak();
    const text = streak > 0 ? `${streak}-day streak` : 'No streak yet';
    return `<p class="lsn-summary-streak">${esc(text)}</p>`;
}

function summaryGoalsHtml(checklistResults) {
    const list = checklistResults || (
        currentLesson && currentLesson.id && typeof LearnerModel !== 'undefined'
            ? LearnerModel.competenciesForLesson(currentLesson.id)
            : []
    );
    if (!list || !list.length) return '';

    const unverified = list.filter(item => !item.checked || item.state !== 'verified');
    const total = list.length;

    if (unverified.length === 0) {
        return `
            <div class="lsn-summary-goals lsn-summary-goals-achieved">
                <p class="lsn-summary-goals-badge">
                    <span class="lsn-goal-check-icon"><svg class="sp-verified-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg></span> All ${total} lesson ${total === 1 ? 'goal' : 'goals'} achieved
                </p>
            </div>
        `;
    }

    return '';
}

// Single clean celebration/stats recap screen at the end of a lesson.
// "Continue" closes the lesson and returns to Home (or the active Study
// Plan), where RecommendationEngine presents the single recommended next step.
async function renderLessonSummary(firstTime, rankBefore, xpResult) {
    const container = document.getElementById('lesson-content');
    if (!container) return;

    // Captured once, up front: currentLesson is a mutable global that
    // teardownLesson() nulls synchronously (e.g. the learner tapping close
    // during the awaits below). Every reference in this function reads
    // `lesson`, not the global, so a teardown mid-render can no longer
    // throw on a null property read partway through.
    const lesson = currentLesson;
    if (!lesson) return;

    if (typeof Sound !== 'undefined') Sound.complete();

    const elapsed = lessonStartTime ? formatLessonElapsed(Date.now() - lessonStartTime) : null;
    const accuracy = lessonStats.total > 0
        ? Math.round((lessonStats.correctFirstTry / lessonStats.total) * 100)
        : null;
    const numberLabel = lessonNumberLabel();
    const baseAwarded = xpResult && typeof xpResult.amount === 'number'
        ? xpResult.amount
        : (firstTime && typeof GRAMMAR_XP === 'number' ? GRAMMAR_XP : 0);
    const bonusAwarded = (xpResult && xpResult.bonusAwarded) ? xpResult.bonusAwarded : 0;
    const xpEarned = baseAwarded + bonusAwarded > 0 ? (baseAwarded + bonusAwarded) : null;

    const words = await collectLessonVocabulary(lesson);
    const milestones = firstTime ? newlyReachedMilestones() : [];
    const courseCode = (typeof Lang !== 'undefined' && typeof Lang.code === 'function') ? Lang.code() : null;
    const rankAfter = (typeof getRank === 'function') ? getRank(courseCode).rank : null;
    const rankedUp = rankBefore != null && rankAfter != null && rankAfter > rankBefore;

    const statsHtml = (accuracy === null && !elapsed && !xpEarned) ? '' : `
        <div class="lsn-summary-stats">
            ${accuracy === null ? '' : `
                <div class="lsn-summary-stat">
                    <div class="jr-big">${accuracy}%</div>
                    <div class="jr-of">accuracy</div>
                </div>
            `}
            ${elapsed ? `
                <div class="lsn-summary-stat">
                    <div class="jr-big">${esc(elapsed)}</div>
                    <div class="jr-of">time</div>
                </div>
            ` : ''}
            ${xpEarned ? `
                <div class="lsn-summary-stat">
                    <div class="jr-big">+${xpEarned}</div>
                    <div class="jr-of">XP</div>
                </div>
            ` : ''}
        </div>
    `;

    container.innerHTML = `
        <div class="lsn-summary">
            <p class="lsn-summary-eyebrow">Lesson complete</p>
            <h2 class="lsn-summary-title">Congratulations!</h2>
            ${numberLabel ? `<p class="lsn-summary-lesson">${esc(numberLabel)} — ${esc(lesson.title || '')}</p>` : ''}
            ${Art.heroSvg ? Art.heroSvg('complete', 'lsn-summary-art') : Art.svg('summit', 'lsn-summary-art')}
            ${statsHtml}
            ${summaryStreakLine()}
            ${rankedUp ? (typeof renderRankUpCard === 'function' ? renderRankUpCard(rankAfter) : `<p class="lsn-summary-milestone">Rank up! You're now Rank ${rankAfter}.</p>`) : ''}
            ${summaryMilestonesHtml(milestones)}
            ${summaryGoalsHtml(lastLessonChecklist)}
            ${summaryWordsHtml(words)}
        </div>
    `;
    const summaryScrollParent = container.closest('.content') || document.querySelector('.content');
    if (summaryScrollParent) summaryScrollParent.scrollTop = 0;
    else window.scrollTo(0, 0);

    const addWordsBtn = container.querySelector('[data-add-lesson-words]');
    if (addWordsBtn) {
        addWordsBtn.addEventListener('click', () => {
            if (typeof Decks !== 'undefined') Decks.openBulkAddPicker(words);
        });
    }

    const backBtn = document.getElementById('lesson-back-btn');
    if (backBtn) backBtn.disabled = true;

    const nextBtn = document.getElementById('lesson-next-btn');
    if (nextBtn) {
        nextBtn.textContent = 'Continue →';
        nextBtn.disabled = false;
        nextBtn.classList.remove('is-locked');
        nextBtn.onclick = () => {
            if (lessonReturnTab !== 'study-plan-screen') lessonReturnTab = 'home';
            closeLesson();
        };
    }
}

// ============================================
// INTERACTION HANDLERS
// ============================================
// Picking an option only marks it selected — grading happens on Check,
// same as every other exercise type (fill-blank, sentence-builder, etc.).
// This used to grade instantly on click, which let a learner lock in an
// answer before ever meaning to commit to it.
function lessonSelectOption(btn, index) {
    if (stepState.solved) return;
    btn.parentElement.querySelectorAll('.lsn-option').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    stepState.picked = index;
}

function lessonCheckChoice() {
    if (stepState.solved) return;
    if (stepState.picked === undefined || stepState.picked === null) {
        setFeedback(false, 'Pick an answer first.');
        return;
    }

    const group = document.querySelectorAll('#lesson-content .lsn-option');
    const btn = group[stepState.picked];
    const isRight = Array.isArray(stepState.correct)
        ? stepState.correct.includes(stepState.picked)
        : stepState.picked === stepState.correct;

    if (isRight) {
        // Blur so the focus ring (still showing from the click that picked
        // this option) doesn't linger over the green correct state.
        if (btn) { btn.classList.add('correct'); btn.blur(); }
        stepState.spoken = choiceSpoken(stepState.picked);
        solveStep('✓ Correct!');
        return;
    }

    if (btn) btn.classList.add('wrong');
    const srcStep = stepState.sourceStep;
    if (srcStep && srcStep.distractor_skills && stepState.origIndices && typeof LearnerModel !== 'undefined' && typeof LearnerModel.recordDistractorError === 'function') {
        const origIdx = stepState.origIndices[stepState.picked];
        const distractorSlug = origIdx !== undefined ? srcStep.distractor_skills[String(origIdx)] : null;
        if (distractorSlug) {
            const taught = Array.isArray(srcStep.teaches) ? srcStep.teaches[0] : srcStep.teaches;
            if (taught) LearnerModel.recordDistractorError(taught, distractorSlug);
        }
    }
    if (failStep('✗ Not quite.')) {
        const correctIndexes = Array.isArray(stepState.correct) ? stepState.correct : [stepState.correct];
        correctIndexes.forEach(i => { if (group[i]) group[i].classList.add('correct'); });
        setFeedback(false, 'The answer is highlighted — continue when you are ready.');
    }
}

function lessonMatch(btn) {
    if (btn.classList.contains('correct') || stepState.solved) return;
    // The left column is the target language; hearing a word you tapped
    // doesn't give its pair away.
    if (btn.dataset.side === 'left') speakExercise(btn.textContent);

    if (!stepState.pick) {
        document.querySelectorAll('.lsn-option.selected').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        stepState.pick = btn;
        return;
    }

    if (stepState.pick === btn) {
        btn.classList.remove('selected');
        stepState.pick = null;
        return;
    }

    if (stepState.pick.dataset.side === btn.dataset.side) {
        stepState.pick.classList.remove('selected');
        btn.classList.add('selected');
        stepState.pick = btn;
        return;
    }

    const first = stepState.pick;
    first.classList.remove('selected');
    stepState.pick = null;

    if (first.dataset.index === btn.dataset.index) {
        first.classList.add('correct');
        btn.classList.add('correct');
        stepState.matched++;
        if (stepState.matched === stepState.pairs.length) {
            solveStep('✓ All matched!');
        } else {
            setFeedback(true, '✓ Match! ' + stepState.matched + '/' + stepState.pairs.length);
        }
        return;
    }

    btn.classList.add('wrong');
    setTimeout(() => btn.classList.remove('wrong'), 700);

    if (failStep('✗ Not a match.')) {
        revealMatches();
    }
}

function revealMatches() {
    const grid = document.querySelector('.lsn-match');
    if (grid) {
        grid.insertAdjacentHTML('afterend', revealHtml(
            (stepState.pairs || []).map(pair =>
                `<div><strong>${esc(pair[0])}</strong> — ${esc(pair[1])}</div>`
            ).join('')
        ));
        grid.style.display = 'none';
    }
    stepState.pick = null;
    setFeedback(false, 'Here are the pairs — continue when you are ready.');
}

// A "starts with" hint reveals the whole answer when the blank is a single
// letter (Hungarian case/possessive suffixes like "-t" or "-k" are common) —
// that's not a hint, it's the answer, so callers skip that tier for these.
function hintStartRevealsAnswer(answer) {
    const raw = String(answer || '').trim();
    if (/\s/.test(raw)) return false;
    return raw.replace(/[^\p{L}\p{N}]/gu, '').length <= 1;
}

// Single-tier: the opt-in hint for a long sentence-builder is just the
// English translation, shown once — there's no partial-reveal tier the way
// fill-blank has, since ordering is what's being tested, not word recall.
function lessonRequestBuildHint() {
    if (stepState.solved) return;
    const btn = document.getElementById('lsn-hint-btn');
    const area = document.getElementById('lsn-hint-area');
    if (!btn || !area || !stepState.english) return;

    stepState.usedHint = true;
    area.style.display = 'block';
    area.innerHTML = `
        <div class="lsn-hint-box">
            <span class="lsn-hint-label">English:</span>
            <span>"${esc(stepState.english)}"</span>
        </div>
    `;
    btn.textContent = 'Hint shown';
    btn.disabled = true;
}

function lessonRequestHint() {
    if (stepState.solved) return;
    const btn = document.getElementById('lsn-hint-btn');
    const area = document.getElementById('lsn-hint-area');
    if (!btn || !area) return;

    stepState.usedHint = true;
    stepState.hintLevel = (stepState.hintLevel || 0) + 1;

    const raw = String(stepState.answer || '').trim();
    const hasMultipleWords = /\s+/.test(raw);
    const skipStartHint = hintStartRevealsAnswer(raw);
    let startHintHtml = '';

    if (!skipStartHint) {
        if (hasMultipleWords) {
            const firstWord = raw.split(/\s+/)[0].replace(/[.,!?;:¡¿"«»]/g, '');
            startHintHtml = `Starts with <strong>"${esc(firstWord)}..."</strong>`;
        } else {
            const match = raw.match(/[\p{L}\p{N}]/u);
            const firstChar = match ? match[0] : raw.charAt(0);
            startHintHtml = `Starts with <strong>"${esc(firstChar)}"</strong>`;
        }
    }

    if (stepState.hintLevel === 1 && startHintHtml) {
        area.style.display = 'block';
        area.innerHTML = `
            <div class="lsn-hint-box">
                <span class="lsn-hint-label">Hint:</span>
                <span>${startHintHtml}</span>
            </div>
        `;

        if (stepState.translation) {
            btn.textContent = 'Next hint';
        } else {
            btn.textContent = 'All hints shown';
            btn.disabled = true;
        }
        return;
    }

    // Either the "starts with" tier was skipped (single-letter answer) or
    // hintLevel is already 2 — both land on the full hint box.
    area.style.display = 'block';
    area.innerHTML = `
        <div class="lsn-hint-box">
            ${startHintHtml ? `
                <div style="margin-bottom: 4px;">
                    <span class="lsn-hint-label">Hint:</span>
                    <span>${startHintHtml}</span>
                </div>
            ` : ''}
            ${stepState.translation ? `
                <div>
                    <span class="lsn-hint-label">English:</span>
                    <span>"${esc(stepState.translation)}"</span>
                </div>
            ` : ''}
        </div>
    `;

    btn.textContent = 'All hints shown';
    btn.disabled = true;
}

function lessonCheckBlank() {
    const input = document.getElementById('blank-input');
    if (!input || stepState.solved) return;

    if (!input.value.trim()) {
        if (_inlineVoiceActive || (typeof SpeechInput !== 'undefined' && typeof SpeechInput.isListening === 'function' && SpeechInput.isListening())) {
            _pendingInlineCheck = true;
            _inlineVoiceActive = false;
            const micBtn = document.querySelector('.lsn-mic-addon.is-recording');
            if (micBtn) micBtn.classList.remove('is-recording');
            input.placeholder = 'Transcribing speech…';
            setFeedback(true, 'Transcribing speech…');
            if (typeof SpeechInput !== 'undefined') SpeechInput.stopListening();
            return;
        }
        setFeedback(false, 'Type or speak an answer first.');
        return;
    }

    // Most blanks have exactly one right answer, but some genuinely accept
    // several (e.g. any of the story's characters completing "Soy ___.") —
    // stepState.acceptable carries the full list, stepState.answer stays the
    // one shown on reveal.
    const acceptable = stepState.acceptable || [stepState.answer];
    const matched = acceptable.find(a => normalise(input.value) === normalise(a));
    const ok = matched !== undefined;
    // Say the sentence with the answer the learner actually gave, when it's
    // one of several accepted ones.
    if (ok && typeof ExerciseAudio !== 'undefined') {
        stepState.spoken = ExerciseAudio.fillBlank(stepState.sentence, matched, Lang.code()) || stepState.spoken;
    }
    input.classList.toggle('correct', ok);
    input.classList.toggle('wrong', !ok);

    const diffContainer = document.getElementById('step-diff');

    if (ok) {
        if (diffContainer) { diffContainer.innerHTML = ''; diffContainer.style.display = 'none'; }
        solveStep('✓ Correct!');
        return;
    }

    const diff = generateAnswerDiff(input.value, acceptable);

    let failMsg = '✗ Try again.';
    if (diff && diff.onlyAccents && diff.accentList.length) {
        failMsg = `✗ Watch your accents (${diff.accentList.join(', ')}).`;
    }

    if (failStep(failMsg)) {
        if (diffContainer) { diffContainer.innerHTML = ''; diffContainer.style.display = 'none'; }
        input.value = stepState.answer;
        input.classList.remove('wrong');
        input.classList.add('correct');
        setFeedback(false, 'The answer was "' + stepState.answer + '" — continue when you are ready.');
        // The typed answer is target-language when its box is (WCAG 3.1.2).
        const inputLang = input.getAttribute('lang');
        if (inputLang && inputLang !== 'en' && typeof Lang !== 'undefined' && Lang.markQuotedAnswer) {
            Lang.markQuotedAnswer(document.getElementById('step-feedback'));
        }
    } else {
        if (diffContainer && diff) {
            const label = diff.onlyAccents ? 'Accents:' : 'Check:';
            diffContainer.innerHTML = `<span class="lsn-diff-label">${label}</span> <span class="lsn-diff-content">${diff.html}</span>`;
            diffContainer.style.display = 'flex';
        } else if (diffContainer) {
            diffContainer.innerHTML = '';
            diffContainer.style.display = 'none';
        }
    }
}

function lessonPlayAudio(speed) {
    if (_inlineVoiceActive) {
        _inlineVoiceActive = false;
        _pendingInlineCheck = false;
        if (typeof SpeechInput !== 'undefined') {
            if (typeof SpeechInput.cancelListening === 'function') SpeechInput.cancelListening();
            else SpeechInput.stopListening();
        }
        const micBtn = document.querySelector('.lsn-mic-addon.is-recording');
        if (micBtn) micBtn.classList.remove('is-recording');
    }
    if (_lessonSpeakingRecording) {
        _lessonSpeakingRecording = false;
        if (typeof SpeechInput !== 'undefined') {
            if (typeof SpeechInput.cancelListening === 'function') SpeechInput.cancelListening();
            else SpeechInput.stopListening();
        }
        const micBtn = document.getElementById('lesson-mic-btn');
        if (micBtn) micBtn.classList.remove('sp-recording');
        const cueEl = document.getElementById('lesson-mic-stop-cue');
        const waveEl = document.getElementById('lesson-voice-wave');
        const doneBtn = document.getElementById('lesson-done-speaking-btn');
        const bars = waveEl ? waveEl.querySelectorAll('.sp-wave-bar') : null;
        if (cueEl) cueEl.classList.add('hidden');
        if (doneBtn) doneBtn.classList.add('hidden');
        if (waveEl) waveEl.classList.remove('is-active', 'is-hearing');
        if (bars) bars.forEach(b => { b.style.transform = 'scaleY(0.2)'; });
        const statusEl = document.getElementById('lesson-mic-status');
        if (statusEl) statusEl.textContent = 'Tap to speak';
    }
    const rate = (typeof speed === 'number') ? speed : 1.0;
    if (typeof ParlourTTS !== 'undefined') ParlourTTS.speak({ text: stepState.audio, type: 'listening', speed: rate });
}

// ---- Sentence builder ----
// Tiles live in two rows and move freely between them: tap one in the bank to
// put it in the sentence, tap one in the sentence to take it back. A misplaced
// word costs one tap, not a reset of everything built so far.

function tileText(index) {
    const tile = (stepState.tiles || []).find(t => t.i === index);
    return tile ? tile.text : '';
}

// Used tiles stay in place, greyed, rather than being removed: taking a word
// out of the sentence would otherwise reflow the whole bank under the finger
// that is reaching for the next one.
function buildBankHtml() {
    return (stepState.tiles || []).map(tile => {
        const used = stepState.built.includes(tile.i);
        return `<button type="button" class="lsn-tile${used ? ' used' : ''}"${used ? ' disabled' : ''}
            onclick="lessonAddTile(${tile.i})">${esc(tile.text)}</button>`;
    }).join('');
}

function buildTargetHtml() {
    if (!stepState.built.length) {
        return '<span class="lsn-target-empty" lang="en">Tap the words below.</span>';
    }
    return stepState.built.map((tileIndex, position) => `
        <button type="button" class="lsn-tile" onclick="lessonRemoveTile(${position})">${esc(tileText(tileIndex))}</button>
    `).join('');
}

function redrawBuild() {
    UI.html('build-target', buildTargetHtml());
    UI.html('build-bank', buildBankHtml());
    setFeedback(true, '');
}

function lessonAddTile(tileIndex) {
    if (stepState.solved || stepState.built.includes(tileIndex)) return;
    stepState.built.push(tileIndex);
    redrawBuild();
}

function lessonRemoveTile(position) {
    if (stepState.solved) return;
    stepState.built.splice(position, 1);
    redrawBuild();
}

// The English is feedback, not a prompt. On screen while the tiles are still
// on the table it turns building a sentence into translating one, so it
// appears only once the sentence is settled — right or wrong.
function revealBuildEnglish() {
    if (!stepState.english || document.getElementById('build-english')) return;
    const target = document.getElementById('build-target');
    if (target) {
        target.insertAdjacentHTML('afterend',
            `<p id="build-english" class="lsn-build-en">${esc(stepState.english)}</p>`);
    }
}

function lessonCheckBuild() {
    if (stepState.solved) return;
    if (!stepState.built.length) {
        setFeedback(false, 'Tap words to build the sentence first.');
        return;
    }

    const built = normalise(stepState.built.map(tileText).join(' '));
    const matchedSol = (stepState.solutions || [stepState.solution])
        .find(solution => built === normalise(solution.join(' ')));

    if (matchedSol) {
        UI.html('build-target',
            `<span class="lsn-built is-correct">${esc(matchedSol.join(' '))}</span>`);
        UI.html('build-bank', '');
        revealBuildEnglish();
        solveStep('✓ Correct!');
        return;
    }

    if (failStep('✗ Not right yet — tap a word in the sentence to take it back.')) {
        UI.html('build-target',
            `<span class="lsn-built is-correct">${esc(stepState.solution.join(' '))}</span>`);
        UI.html('build-bank', '');
        revealBuildEnglish();
        setFeedback(false, 'The sentence is shown above — continue when you are ready.');
    }
}

function lessonPickOrder(btn) {
    if (stepState.solved) return;
    const idx = Number(btn.dataset.index);
    if (btn.classList.contains('used')) {
        btn.classList.remove('used');
        btn.textContent = btn.textContent.replace(/^\d+\.\s/, '');
        stepState.order = stepState.order.filter(v => v !== idx);
        // Renumber remaining picked buttons to match the updated order.
        const allBtns = Array.from(document.querySelectorAll('#lesson-content .lsn-option[data-index]'));
        stepState.order.forEach((orderIdx, pos) => {
            const b = allBtns.find(el => Number(el.dataset.index) === orderIdx);
            if (b) b.textContent = (pos + 1) + '. ' + b.textContent.replace(/^\d+\.\s/, '');
        });
        return;
    }
    btn.classList.add('used');
    stepState.order.push(idx);
    btn.textContent = stepState.order.length + '. ' + btn.textContent;
}

function lessonCheckOrder() {
    if (stepState.solved) return;
    if (stepState.order.length < stepState.solution.length) {
        setFeedback(false, 'Tap all the sentences in order first.');
        return;
    }

    const ok = stepState.order.length === stepState.solution.length
        && stepState.order.every((v, i) => v === stepState.solution[i]);

    if (ok) {
        solveStep('✓ Correct order!');
        return;
    }

    if (failStep('✗ Not the right order.')) {
        revealOrder();
        return;
    }

    document.querySelectorAll('.lsn-option.used').forEach(b => {
        b.classList.remove('used');
        b.textContent = b.textContent.replace(/^\d+\.\s/, '');
    });
    stepState.order = [];
}

function revealOrder() {
    const list = document.querySelector('.lsn-options');
    if (list) {
        list.insertAdjacentHTML('afterend', revealHtml(
            (stepState.solution || []).map((index, i) =>
                `<div>${i + 1}. ${esc(stepState.sentences[index])}</div>`
            ).join('')
        ));
        list.style.display = 'none';
    }
    setFeedback(false, 'Here is the right order — continue when you are ready.');
}

// Enables the footer Check button once every line has something in it. The
// step is not solved yet — the learner still has to look at the model
// answers.
function lessonCheckWriting() {
    if (stepState.revealed) return;

    if (stepState.isComposition) {
        const textarea = document.querySelector('[data-write-composition]');
        const text = textarea ? textarea.value.trim() : '';
        const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
        const minWords = stepState.minWords || 6;
        const wordCountEl = document.getElementById('lsn-comp-wordcount');
        if (wordCountEl) {
            wordCountEl.textContent = `${words}/${minWords} words`;
            wordCountEl.style.color = words >= minWords ? 'var(--accent, #2b6cb0)' : 'var(--text-muted)';
        }

        const filled = words >= minWords;
        stepState.checkDisabled = !filled;
        updateFooterButton();
        setFeedback(true, filled ? 'Ready — check your composition against the example.' : '');
        return;
    }

    const inputs = Array.prototype.slice.call(document.querySelectorAll('[data-write]'));
    const filled = inputs.length > 0 && inputs.every(input => input.value.trim().length > 0);

    stepState.checkDisabled = !filled;
    updateFooterButton();

    setFeedback(true, filled ? 'Ready — check your answers against the examples.' : '');
}

function lessonRevealWriting() {
    if (stepState.revealed) return;
    stepState.revealed = true;

    document.querySelectorAll('[data-model]').forEach(el => el.classList.remove('hidden'));
    document.querySelectorAll('[data-model]').forEach(el => el.classList.add('is-shown'));

    const feedbackWrap = document.getElementById('lsn-writing-feedback');
    if (feedbackWrap) feedbackWrap.classList.remove('hidden');

    // This step is self-compared, never objectively graded, so there's no
    // real right/wrong here -- but a completed attempt is still evidence
    // the learner used this skill, same as every other teaches-tagged
    // exercise's completion already feeds noteRecycleResult()'s SM-2
    // schedule. This is the same fact reaching LearnerModel too, which
    // that Recycle-only path never did.
    const step = stepState.sourceStep;
    if (step && step.teaches && step.teaches.length && typeof LearnerModel !== 'undefined' && typeof LearnerModel.recordProduction === 'function') {
        LearnerModel.recordProduction(step.teaches, true, 100, 'written');
    }

    // Inputs stay editable so the learner can correct their own sentence.
    solveStep(stepState.isComposition ? 'Compare your writing with the example, then continue.' : 'Compare your sentences with the examples, then continue.');
}

// On-demand only (never automatic): a 1-line prompt embedded in every
// lesson can't afford to make the core lesson flow wait on a network/LLM
// round-trip, so this is opt-in via the "Get feedback" button, which the
// step's own renderer already hides when the learner is offline. Grades
// the learner's own typed sentences against the step's own prompts,
// through the same GraderEngine pipeline every other writing/speaking
// production already uses.
async function lessonGetWritingFeedback() {
    const resultEl = document.getElementById('lsn-writing-feedback-result');
    const btn = document.querySelector('#lsn-writing-feedback button');
    if (!resultEl || typeof GraderEngine === 'undefined') return;

    let learnerText = '';
    const compTextarea = document.querySelector('[data-write-composition]');
    if (compTextarea) {
        learnerText = compTextarea.value.trim();
    } else {
        const inputs = Array.prototype.slice.call(document.querySelectorAll('[data-write]'));
        learnerText = inputs.map(inp => inp.value.trim()).filter(Boolean).join(' ');
    }
    if (!learnerText) return;

    if (btn) btn.disabled = true;
    resultEl.textContent = 'Getting feedback…';

    const prompts = (stepState.lines && stepState.lines.length)
        ? stepState.lines.map(l => l.prompt).join(' / ')
        : (stepState.sourceStep && (stepState.sourceStep.prompt || stepState.sourceStep.title)) || 'Writing practice';
    const engine = new GraderEngine();

    const reqLesson = currentLesson;
    const reqStep = currentStepIndex;
    let result;
    try {
        result = await engine.grade(learnerText, {
            cefrLevel: (currentLesson && currentLesson.level) || 'A1',
            taskType: (stepState.lines && stepState.lines.length) ? 'structured_writing' : 'written_production',
            taskInstructions: `Writing task: ${prompts}`,
            targetSkills: (stepState.sourceStep && stepState.sourceStep.teaches) || [],
            modality: 'written',
            taskCompletionPrimary: true
        });
    } catch (e) {
        if (currentLesson !== reqLesson || currentStepIndex !== reqStep) return;
        if (btn) btn.disabled = false;
        resultEl.textContent = 'Could not get feedback right now. Try again.';
        return;
    }
    if (currentLesson !== reqLesson || currentStepIndex !== reqStep) return;

    const score = result.overallScore || 0;
    const tip = _graderOneLineTip(result);
    resultEl.innerHTML = `
        <div class="sp-challenge-feedback-card" style="background:var(--surface); border:1px solid var(--border); border-radius:var(--radius-sm); padding:12px 16px; margin:10px 0;">
            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
                <span style="font-weight:700; font-size:0.9rem; color:var(--text-heading);">Writing Coach</span>
                <span class="cando-badge ${score >= 60 ? 'cando-badge-verified' : 'cando-badge-gap'}" style="font-size:0.8rem; border-radius:var(--radius-sm);">${score}%</span>
            </div>
            ${tip ? `<p style="margin:0; font-size:0.95rem; color:var(--text); line-height:1.4;">${esc(tip)}</p>` : ''}
        </div>
    `;
    if (btn) btn.remove();
}

// One-sentence coaching tip pulled from the grader's own qualitative
// feedback — the same data Writing/Speaking Studio already renders in full
// (errors[].explanation, feedback.strengths/priorities), condensed to the
// single line these in-lesson checkpoints have room for. Priorities are
// written to be specific and actionable ("use X instead of Y"), so they
// read better as the one tip than a raw error quote or a bare strength.
function _graderOneLineTip(result) {
    const rawPriorities = (result.feedback && result.feedback.priorities) || [];
    const errors = result.errors || [];
    const strengths = (result.feedback && result.feedback.strengths) || [];
    const score = typeof result.overallScore === 'number' ? result.overallScore : 0;

    const SPURIOUS_COMPLEXITY_RE = /\b(complex|complexity|longer\s+sentence|connectors?|subordinat|varying\s+sentence\s+structure|expand.*sentence)\b/i;
    const isHighOrNoError = score >= 75 || errors.length === 0;
    const priorities = rawPriorities.filter(p => !(isHighOrNoError && SPURIOUS_COMPLEXITY_RE.test(p)));

    if (priorities.length) return priorities[0];
    if (errors.length && errors[0].explanation) return errors[0].explanation;
    if (strengths.length) return strengths[0];
    return '';
}

// Offline stand-in for _graderOneLineTip when GraderEngine is unreachable
// (no network / AI unavailable). Derived from the actual response — word
// count against the tier's minimum, whether the prompt's cues were
// addressed, lexical repetition — rather than a fixed sentence, so the
// learner still gets a tip grounded in what they actually wrote.
function _localChallengeTip(userText, minWords, cues) {
    const words = (userText || '').trim().split(/\s+/).filter(Boolean);
    const wordCount = words.length;

    if (wordCount < minWords) {
        return `Try to add a bit more detail — aim for at least ${minWords} words (you wrote ${wordCount}).`;
    }

    if (Array.isArray(cues) && cues.length) {
        const normalized = (userText || '').toLowerCase();
        const missedCues = cues.filter(c => !normalized.includes(String(c).toLowerCase()));
        if (missedCues.length) {
            return `Try working in: ${missedCues.slice(0, 2).join(', ')}.`;
        }
    }

    const uniqueWords = new Set(words.map(w => w.toLowerCase()));
    const ttr = wordCount > 0 ? uniqueWords.size / wordCount : 1;
    if (ttr < 0.6) {
        return 'Nice length — now try varying your word choice instead of repeating the same words.';
    }

    return 'Solid, well-formed response for this level.';
}

// Reveals one substitution option's resulting sentence; Continue unlocks
// once every option has been viewed (no right/wrong here, same reasoning
// as lessonRevealWriting() above — this is exposure to a pattern, not a
// graded question).
function lessonRevealSub(i) {
    if (stepState.solved) return;
    const opt = (stepState.options || [])[i];
    if (!opt || stepState.viewed.has(i)) return;

    stepState.viewed.add(i);
    const result = document.getElementById('sub-result-' + i);
    if (result) {
        result.querySelector('.lsn-es').innerHTML = highlightWord(opt.sentence, opt.inflected || opt.word);
        result.classList.add('is-shown');
    }
    speakExercise(opt.sentence);
    const btn = document.querySelector('[data-sub-index="' + i + '"]');
    if (btn) btn.classList.add('used');

    if (stepState.viewed.size >= stepState.options.length) {
        solveStep('✓ Same pattern, different word.');
    } else {
        setFeedback(true, stepState.viewed.size + '/' + stepState.options.length + ' seen');
    }
}

function lessonSetSrsChoice(index, value) {
    stepState.srsChoices[index] = value;
    document.querySelectorAll('[data-srs-choice="' + index + '"]').forEach(btn => {
        btn.classList.toggle('is-selected', btn.dataset.srsValue === value);
    });
}

// Where a card came from, in the form the Decks tab uses for its ids — so a
// word added during a lesson is recognisably part of that lesson's *unit*
// deck (decks.json groups by unit, not by individual lesson; see
// build_decks() in build-manifest.py). Falls back to the old per-lesson
// stem if the curriculum data needed to find the unit isn't loaded, so a
// card still gets a sensible-looking source either way.
function lessonDeckId() {
    if (!currentLesson || !currentLesson.id) return 'lesson';

    const data = window._curriculumData;
    const level = data && data.levels && data.levels[currentLesson.level];
    if (level) {
        const unit = (level.units || []).find(u =>
            (u.lessons || []).some(l => l.id === currentLesson.id));
        if (unit) return 'lesson:' + unit.id;
    }

    return 'lesson:' + currentLesson.id.replace(/^lesson\./, '').split('.').join('-');
}

function lessonSaveChecklistChoices() {
    const container = document.getElementById('lesson-content');
    if (!container || !stepState.sourceStep) return;
    const inputs = container.querySelectorAll('.lsn-check-item input[type="checkbox"]');
    const items = (stepState.sourceStep.items || []).map((text, i) => {
        const input = inputs[i];
        return {
            text: text,
            checked: input ? !!input.checked : false
        };
    });

    const acc = lessonStats.total > 0
        ? Math.round((lessonStats.correctFirstTry / lessonStats.total) * 100)
        : 100;

    const recorded = items.map(item => ({
        text: item.text,
        checked: item.checked,
        exerciseAccuracy: acc
    }));

    lastLessonChecklist = recorded;

    if (currentLesson && currentLesson.id && typeof LearnerModel !== 'undefined' && typeof LearnerModel.recordCompetencies === 'function') {
        LearnerModel.recordCompetencies(currentLesson.id, recorded);
        // The summary's goals list reads each item's `state`, which only
        // recordCompetencies() assigns — without the stored records every
        // goal showed as still to lock down, even at 100%.
        if (typeof LearnerModel.getCompetency === 'function') {
            lastLessonChecklist = recorded.map(item => LearnerModel.getCompetency(item.text) || item);
        }
    }
}

function lessonSaveSrsChoices() {
    if (!stepState.cards) return;
    const source = lessonDeckId();

    Object.keys(stepState.srsChoices || {}).forEach(key => {
        const card = stepState.cards[Number(key)];
        if (!card) return;

        if (stepState.srsChoices[key] === 'known') {
            if (typeof addKnownWord === 'function') addKnownWord(card.lemma, card.translation, card.pos, source);
            return;
        }

        if (srsDeck.find(w => w.spanish === card.lemma)) return;
        if (typeof clearSrsLemmaReset === 'function') clearSrsLemmaReset(card.lemma);
        srsDeck.push(Object.assign({
            spanish: card.lemma,
            english: card.translation || 'unknown',
            type: card.pos || 'unknown',
            source: source,
            added: new Date().toISOString()
        }, newCardSchedule()));
    });

    saveDeck();
    if (typeof updateReaderWordColors === 'function') updateReaderWordColors();
}

let _lessonSpeakingRecording = false;

function lessonToggleSpeaking(btn) {
    if (stepState.solved) return;

    if (typeof ParlourTTS !== 'undefined' && typeof ParlourTTS.stop === 'function') {
        ParlourTTS.stop();
    }

    const isCurrentlyListening = _lessonSpeakingRecording || (typeof SpeechInput !== 'undefined' && typeof SpeechInput.isListening === 'function' && SpeechInput.isListening());

    if (isCurrentlyListening) {
        _lessonSpeakingRecording = false;
        if (typeof Sound !== 'undefined') Sound.speaking();
        if (typeof SpeechInput !== 'undefined') SpeechInput.stopListening();
        const statusEl = document.getElementById('lesson-mic-status');
        const cueEl = document.getElementById('lesson-mic-stop-cue');
        const waveEl = document.getElementById('lesson-voice-wave');
        const doneBtn = document.getElementById('lesson-done-speaking-btn');
        const bars = waveEl ? waveEl.querySelectorAll('.sp-wave-bar') : null;

        if (statusEl) statusEl.textContent = 'Analyzing speech…';
        if (cueEl) cueEl.classList.add('hidden');
        if (doneBtn) doneBtn.classList.add('hidden');
        if (waveEl) waveEl.classList.remove('is-active', 'is-hearing');
        if (bars) bars.forEach(b => { b.style.transform = 'scaleY(0.2)'; });
        if (btn) btn.classList.remove('sp-recording');
        return;
    }

    _lessonSpeakingRecording = true;
    if (typeof Sound !== 'undefined') Sound.speaking();
    if (btn) btn.classList.add('sp-recording');
    const statusEl = document.getElementById('lesson-mic-status');
    const cueEl = document.getElementById('lesson-mic-stop-cue');
    const waveEl = document.getElementById('lesson-voice-wave');
    const doneBtn = document.getElementById('lesson-done-speaking-btn');

    if (cueEl) cueEl.classList.remove('hidden');
    if (waveEl) waveEl.classList.add('is-active');
    if (doneBtn) doneBtn.classList.remove('hidden');
    if (statusEl) statusEl.textContent = 'Listening… speak your response';
    const liveEl = document.getElementById('lesson-live-transcript');
    if (liveEl) {
        liveEl.textContent = '';
        liveEl.classList.add('hidden');
    }

    let _lastCapturedLesson = '';

    if (typeof SpeechInput !== 'undefined') {
        SpeechInput.startListening({
            target: stepState.target || '',
            preferRecording: true,
            onInterim: interim => {
                _lastCapturedLesson = interim;
                // Defer displaying transcribed text until learner finishes speaking
            },
            onStatusChange: status => {
                if (statusEl && status === 'analyzing') {
                    statusEl.textContent = 'Analyzing speech…';
                }
            },
            onAudioLevel: (level, meta) => {
                const currentWave = document.getElementById('lesson-voice-wave');
                const currentStatus = document.getElementById('lesson-mic-status');
                const bars = currentWave ? currentWave.querySelectorAll('.sp-wave-bar') : null;
                if (meta && meta.isHearingVoice) {
                    if (currentWave) currentWave.classList.add('is-hearing');
                    if (currentStatus && _lessonSpeakingRecording) {
                        currentStatus.textContent = 'Hearing voice · Tap mic when done';
                    }
                } else {
                    if (currentWave) currentWave.classList.remove('is-hearing');
                    if (currentStatus && _lessonSpeakingRecording) {
                        currentStatus.textContent = meta && meta.hasSpoken
                            ? 'Tap mic or button below to grade'
                            : 'Listening… speak your response';
                    }
                }
                if (bars && bars.length > 0) {
                    const now = Date.now() / 140;
                    const factors = [0.75, 1.15, 1.55, 1.2, 0.8];
                    bars.forEach((bar, idx) => {
                        const waveOffset = Math.sin(now + idx * 0.9) * 0.07;
                        const h = Math.min(1.0, Math.max(0.15, (level * factors[idx % factors.length]) + waveOffset));
                        bar.style.transform = `scaleY(${h.toFixed(3)})`;
                    });
                }
            },
            onFinal: transcript => {
                if (_lessonSpeakingRecording && typeof Sound !== 'undefined') Sound.speaking();
                _lessonSpeakingRecording = false;
                if (btn) btn.classList.remove('sp-recording');
                const cue = document.getElementById('lesson-mic-stop-cue');
                const wave = document.getElementById('lesson-voice-wave');
                const finishBtn = document.getElementById('lesson-done-speaking-btn');
                const bars = wave ? wave.querySelectorAll('.sp-wave-bar') : null;
                if (cue) cue.classList.add('hidden');
                if (finishBtn) finishBtn.classList.add('hidden');
                if (wave) wave.classList.remove('is-active', 'is-hearing');
                if (bars) bars.forEach(b => { b.style.transform = 'scaleY(0.2)'; });
                if (statusEl) statusEl.textContent = 'Tap to speak';

                const text = (transcript || _lastCapturedLesson || '').trim();
                if (!text) {
                    setFeedback(false, 'No voice heard. Did you speak into the microphone?');
                    return;
                }
                if (liveEl) {
                    liveEl.textContent = text;
                    liveEl.classList.remove('hidden');
                }
                stepState.transcript = text;
                stepState.checkDisabled = false;
                updateFooterButton();
                if (stepState.checkFn === 'lessonCheckChallenge') {
                    lessonCheckChallenge();
                } else {
                    lessonCheckSpeaking();
                }
            },
            onAudioReady: url => {
                stepState.userAudioUrl = url;
                _updateLessonCompareAudio();
            },
            onError: err => {
                if (_lessonSpeakingRecording && typeof Sound !== 'undefined') Sound.speaking();
                _lessonSpeakingRecording = false;
                if (btn) btn.classList.remove('sp-recording');
                const cue = document.getElementById('lesson-mic-stop-cue');
                const wave = document.getElementById('lesson-voice-wave');
                const finishBtn = document.getElementById('lesson-done-speaking-btn');
                const bars = wave ? wave.querySelectorAll('.sp-wave-bar') : null;
                if (cue) cue.classList.add('hidden');
                if (finishBtn) finishBtn.classList.add('hidden');
                if (wave) wave.classList.remove('is-active', 'is-hearing');
                if (bars) bars.forEach(b => { b.style.transform = 'scaleY(0.2)'; });
                if (statusEl) statusEl.textContent = 'Tap to speak';

                // Defensive guard: if user already spoke and transcript was captured,
                // evaluate the captured speech rather than showing a spurious "No voice heard" error.
                const currentText = (stepState.transcript || _lastCapturedLesson || (liveEl && liveEl.textContent && liveEl.textContent !== '...' ? liveEl.textContent.trim() : '')).trim();
                if (currentText) {
                    if (liveEl) {
                        liveEl.textContent = currentText;
                        liveEl.classList.remove('hidden');
                    }
                    stepState.transcript = currentText;
                    stepState.checkDisabled = false;
                    updateFooterButton();
                    if (stepState.checkFn === 'lessonCheckChallenge') {
                        lessonCheckChallenge();
                    } else {
                        lessonCheckSpeaking();
                    }
                    return;
                }

                if (err === 'permission-denied' || err === 'service-not-allowed' || err === 'insecure-context' || err === 'device-busy') {
                    let errMsg = 'Microphone access is unavailable. You can self-evaluate below:';
                    if (err === 'insecure-context') {
                        errMsg = 'Microphone requires HTTPS on iOS. You can self-evaluate below:';
                    } else if (err === 'device-busy') {
                        errMsg = 'Microphone is currently in use by another app. You can self-evaluate below:';
                    } else if (err === 'service-not-allowed') {
                        errMsg = 'iOS Speech Recognition was restricted. You can self-evaluate below:';
                    } else {
                        errMsg = 'Microphone was denied or restricted. You can self-evaluate below:';
                    }
                    setFeedback(false, errMsg);
                    _offerLessonSpeakingSelfEval();
                    const cantBtn = document.querySelector('.sp-cant-speak-btn');
                    if (cantBtn) {
                        try { cantBtn.focus({ preventScroll: true }); } catch (e) {}
                    }
                } else if (err === 'no-speech') {
                    setFeedback(false, 'No voice heard. Did you speak into the microphone?');
                    _offerLessonSpeakingSelfEval();
                } else {
                    setFeedback(false, 'Could not hear clearly. Try again or self-evaluate below:');
                    _offerLessonSpeakingSelfEval();
                }
                if (stepState.transcript) {
                    stepState.checkDisabled = false;
                    updateFooterButton();
                }
            }
        });
    }
}

function _offerLessonSpeakingSelfEval() {
    const evalEl = document.getElementById('lesson-sp-self-eval') || document.getElementById('lesson-challenge-self-eval');
    if (evalEl) evalEl.classList.remove('hidden');
}

function lessonSelfEvalGood() {
    if (stepState.solved) return;
    const target = stepState.target || '';
    stepState.transcript = target;
    setFeedback(true, 'Pronunciation self-evaluated as correct! ✓');
    solveStep(target);
    stepState.checkDisabled = false;
    updateFooterButton();
}

function lessonSelfEvalRetry() {
    const evalEl = document.getElementById('lesson-sp-self-eval') || document.getElementById('lesson-challenge-self-eval');
    if (evalEl) evalEl.classList.add('hidden');
    const statusEl = document.getElementById('lesson-mic-status');
    if (statusEl) statusEl.textContent = 'Tap to speak';
    setFeedback(null, '');
}

let _lessonUserAudioPlayer = null;

function _updateLessonCompareAudio() {
    const btn = document.getElementById('lesson-btn-user-audio');
    if (btn && stepState.userAudioUrl) {
        btn.classList.remove('hidden');
    }
}

function lessonPlayModelAudio() {
    if (_lessonUserAudioPlayer) {
        try { _lessonUserAudioPlayer.pause(); } catch (e) {}
        _lessonUserAudioPlayer = null;
        const btn = document.getElementById('lesson-btn-user-audio');
        const label = document.getElementById('lesson-user-audio-label');
        if (btn) btn.classList.remove('is-playing');
        if (label) label.textContent = 'Your Voice';
    }

    const target = stepState.target || '';
    if (target && typeof ParlourTTS !== 'undefined') {
        ParlourTTS.speak({ text: target, type: 'pronunciation' });
    }
}

function lessonPlayUserAudio() {
    const url = stepState.userAudioUrl || (typeof SpeechInput !== 'undefined' ? SpeechInput.getRecordedAudioUrl() : null);
    if (!url) return;

    if (typeof ParlourTTS !== 'undefined' && typeof ParlourTTS.stop === 'function') {
        ParlourTTS.stop();
    }
    if (typeof Speech !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
        window.speechSynthesis.cancel();
    }
    if (_lessonUserAudioPlayer) {
        try { _lessonUserAudioPlayer.pause(); } catch (e) {}
        _lessonUserAudioPlayer = null;
    }

    const btn = document.getElementById('lesson-btn-user-audio');
    const label = document.getElementById('lesson-user-audio-label');

    try {
        _lessonUserAudioPlayer = new Audio(url);
        if (btn) btn.classList.add('is-playing');
        if (label) label.textContent = 'Playing...';

        _lessonUserAudioPlayer.onended = () => {
            if (btn) btn.classList.remove('is-playing');
            if (label) label.textContent = 'Your Voice';
            _lessonUserAudioPlayer = null;
        };

        _lessonUserAudioPlayer.onerror = () => {
            if (btn) btn.classList.remove('is-playing');
            if (label) label.textContent = 'Your Voice';
            _lessonUserAudioPlayer = null;
        };

        _lessonUserAudioPlayer.play().catch(e => {
            console.warn('Lesson audio playback error:', e);
            if (btn) btn.classList.remove('is-playing');
            if (label) label.textContent = 'Your Voice';
        });
    } catch (e) {
        console.warn('Lesson audio init error:', e);
    }
}

// Single-sentence speaking exercises (both read-repeat shadowing and
// prompt-speak translation) use the fast, local SpeechInput.evaluate()
// engine from the workshop drill runner — giving immediate word-by-word
// feedback and audio comparison without heavy CEFR dimension overhead.
// (Multi-sentence open tasks can invoke _lessonCheckSpeakingCEFR).
function lessonCheckSpeaking() {
    if (stepState.solved) return;

    const target = stepState.target || '';
    const transcript = stepState.transcript || '';

    let evalResult = { isCorrect: true, accuracy: 100, words: [] };
    if (typeof SpeechInput !== 'undefined') {
        evalResult = SpeechInput.evaluate(target, transcript);
    }

    const targetRevealEl = document.getElementById('sp-prompt-target-reveal');
    if (targetRevealEl) {
        targetRevealEl.classList.remove('hidden');
    }

    const revealEl = document.getElementById('lesson-sp-reveal');
    if (revealEl) {
        revealEl.classList.remove('hidden');
        const userAudioUrl = stepState.userAudioUrl || (typeof SpeechInput !== 'undefined' ? SpeechInput.getRecordedAudioUrl() : null);
        const listenIcon = (typeof Art !== 'undefined') ? Art.icon('listening') : '';
        const micIcon = (typeof Art !== 'undefined') ? Art.icon('mic') : '';

        revealEl.innerHTML = `
            ${evalResult.words && evalResult.words.length ? `
                <div class="sp-word-breakdown">
                    ${evalResult.words.map(w => `
                        <span class="sp-word-pill ${w.status === 'matched' ? 'sp-word-matched' : 'sp-word-missed'}">
                            ${esc(w.word)}
                        </span>
                    `).join('')}
                </div>
            ` : ''}
            <div class="sp-compare-bar">
                <button type="button" class="sp-audio-compare-btn sp-btn-model" onclick="lessonPlayModelAudio()" aria-label="Listen to model voice">
                    ${listenIcon}
                    <span>Model Voice</span>
                </button>
                <button type="button" class="sp-audio-compare-btn sp-btn-user ${userAudioUrl ? '' : 'hidden'}" id="lesson-btn-user-audio" onclick="lessonPlayUserAudio()" aria-label="Listen to your recording">
                    ${micIcon}
                    <span id="lesson-user-audio-label">Your Voice</span>
                </button>
            </div>
        `;
    }

    if (typeof LearnerModel !== 'undefined' && typeof LearnerModel.recordProduction === 'function') {
        const skills = (stepState.sourceStep && stepState.sourceStep.skillIds) || null;
        if (skills && skills.length) {
            LearnerModel.recordProduction(skills, evalResult.isCorrect, evalResult.accuracy, 'oral');
        } else if (currentLesson && currentLesson.id && typeof Recommend !== 'undefined' && typeof Recommend.lessonSkillFor === 'function') {
            Recommend.lessonSkillFor(currentLesson.id).then(skill => {
                if (skill) LearnerModel.recordProduction([skill], evalResult.isCorrect, evalResult.accuracy, 'oral');
            }).catch(() => {});
        }
    }

    const isPrompt = stepState.mode === 'prompt-speak';
    if (evalResult.isCorrect) {
        solveStep(`✓ ${isPrompt ? 'Translated & spoken clearly!' : 'Spoken clearly!'} (${evalResult.accuracy}%)`);
    } else {
        if (failStep(`✗ Accuracy ${evalResult.accuracy}%. Try again or continue.`)) {
            setFeedback(false, `Keep practicing: listen to the model above.`);
        }
    }
}

// Progressive CEFR Communicative Challenge Evaluator:
// - Tier 1 (A1): Fast local word matching against target sentence (SpeechInput.evaluate)
// - Tier 2 (A2): Situational multi-cue transaction evaluation
// - Tier 3 (B1/B2): AI formative grading with a 1-sentence coaching feedback (strengths/priorities)
// Automatically verifies the Can-Do competency in LearnerModel upon passing (>= 60%).
async function lessonCheckChallenge() {
    if (stepState.solved) return;

    const transcript = (stepState.transcript || '').trim();
    const typedInput = document.getElementById('lesson-challenge-input');
    const typed = (typedInput ? typedInput.value : '').trim();
    const userText = transcript || typed;

    if (!userText) {
        setFeedback(false, 'Please speak or type your response first.');
        return;
    }

    const modality = transcript ? 'oral' : 'written';
    const tier = stepState.tier || 'tier1';
    const canDo = stepState.canDo || '';
    const level = (currentLesson && currentLesson.level) || 'A1';
    const lang = typeof Lang !== 'undefined' ? Lang.code() : 'es';
    const langName = typeof Lang !== 'undefined' ? Lang.name() : 'Spanish';

    stepState.checkDisabled = true;
    updateFooterButton();
    setFeedback(true, 'Evaluating your response…');

    const revealEl = document.getElementById('lesson-challenge-reveal');
    const userAudioUrl = stepState.userAudioUrl || (typeof SpeechInput !== 'undefined' ? SpeechInput.getRecordedAudioUrl() : null);
    const listenIcon = (typeof Art !== 'undefined') ? Art.icon('listening') : '';
    const micIcon = (typeof Art !== 'undefined') ? Art.icon('mic') : '';

    if (tier === 'tier1') {
        // Tier 1: Local word/speech evaluation
        const target = stepState.target || '';
        let evalResult = { isCorrect: true, accuracy: 100, words: [] };
        if (target && typeof SpeechInput !== 'undefined') {
            evalResult = SpeechInput.evaluate(target, userText);
        } else {
            const words = userText.split(/\s+/).filter(Boolean);
            const ok = words.length >= 2;
            evalResult = { isCorrect: ok, accuracy: ok ? 85 : 50, words: [] };
        }

        if (revealEl) {
            revealEl.classList.remove('hidden');
            revealEl.innerHTML = `
                ${evalResult.words && evalResult.words.length ? `
                    <div class="sp-word-breakdown">
                        ${evalResult.words.map(w => `
                            <span class="sp-word-pill ${w.status === 'matched' ? 'sp-word-matched' : 'sp-word-missed'}">
                                ${esc(w.word)}
                            </span>
                        `).join('')}
                    </div>
                ` : ''}
                ${target ? `
                    <div style="margin-top:10px; padding:10px 14px; background:var(--wash); border:1px solid var(--border-light); border-radius:var(--radius-sm);">
                        <span style="font-size:0.75rem; text-transform:uppercase; color:var(--text-muted); font-weight:700;">Model Answer:</span>
                        <p style="margin:4px 0 0 0; font-size:1.05rem; font-weight:600; color:var(--text-heading);">${esc(target)}</p>
                    </div>
                ` : ''}
                <div class="sp-compare-bar" style="margin-top:10px;">
                    ${target ? `
                        <button type="button" class="sp-audio-compare-btn sp-btn-model" onclick="lessonPlayModelAudio()" aria-label="Listen to model voice">
                            ${listenIcon}
                            <span>Model Voice</span>
                        </button>
                    ` : ''}
                    <button type="button" class="sp-audio-compare-btn sp-btn-user ${userAudioUrl ? '' : 'hidden'}" id="lesson-btn-user-audio" onclick="lessonPlayUserAudio()" aria-label="Listen to your recording">
                        ${micIcon}
                        <span id="lesson-user-audio-label">Your Voice</span>
                    </button>
                </div>
            `;
        }

        const skills = (stepState.sourceStep && stepState.sourceStep.skillIds) || null;
        if (typeof LearnerModel !== 'undefined' && typeof LearnerModel.recordProduction === 'function') {
            if (skills && skills.length) {
                LearnerModel.recordProduction(skills, evalResult.isCorrect, evalResult.accuracy, modality);
            }
        }

        if (evalResult.isCorrect) {
            if (canDo && typeof LearnerModel !== 'undefined' && typeof LearnerModel.verifyCompetency === 'function') {
                LearnerModel.verifyCompetency(canDo, evalResult.accuracy, 'lesson-challenge', modality);
            }
            const youCanStatement = canDo
                ? canDo.replace(/^I can\s+/i, 'You can ').replace(/\bmyself\b/gi, 'yourself').replace(/\bmy\b/gi, 'your')
                : '';
            solveStep(youCanStatement
                ? `✓ Well done! With this, you've completed a CEFR ${level} requirement: "${youCanStatement}" (${evalResult.accuracy}%)`
                : `✓ Challenge complete! CEFR goal verified (${evalResult.accuracy}%)`);
        } else {
            if (failStep(`✗ Accuracy ${evalResult.accuracy}%. Try again or continue.`)) {
                setFeedback(false, 'Keep practicing to master this goal.');
            }
        }
    } else {
        // Tier 2 (A2) & Tier 3 (B1/B2): Communicative evaluation with 1-sentence coaching feedback
        let score = 75;
        let tip = '';

        const reqLesson = currentLesson;
        const reqStep = currentStepIndex;
        const minWords = tier === 'tier2' ? 6 : 12;

        if (typeof GraderEngine !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine)) {
            try {
                const engine = new GraderEngine();
                const result = await engine.grade(userText, {
                    cefrLevel: level,
                    taskType: tier === 'tier2' ? 'structured_transaction' : 'oral_production',
                    taskInstructions: stepState.prompt + (stepState.cues && stepState.cues.length ? ` Points: ${stepState.cues.join(', ')}` : ''),
                    language: lang,
                    modality: modality,
                    title: 'Lesson Communicative Challenge'
                });
                if (currentLesson !== reqLesson || currentStepIndex !== reqStep) return;
                score = result.overallScore || 75;
                tip = _graderOneLineTip(result);
            } catch (e) {
                if (currentLesson !== reqLesson || currentStepIndex !== reqStep) return;
                console.warn('GraderEngine challenge error:', e);
                const words = userText.split(/\s+/).filter(Boolean).length;
                score = words >= 5 ? 80 : 55;
                tip = _localChallengeTip(userText, minWords, stepState.cues);
            }
        } else {
            // Local fallback
            const words = userText.split(/\s+/).filter(Boolean).length;
            score = words >= minWords ? 85 : Math.round((words / minWords) * 80);
            tip = _localChallengeTip(userText, minWords, stepState.cues);
        }

        if (revealEl) {
            revealEl.classList.remove('hidden');
            revealEl.innerHTML = `
                <div class="sp-challenge-feedback-card" style="background:var(--surface); border:1px solid var(--border); border-radius:var(--radius-sm); padding:12px 16px; margin:10px 0;">
                    <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
                        <span style="font-weight:700; font-size:0.9rem; color:var(--text-heading);">Coach Feedback</span>
                        <span class="cando-badge ${score >= 60 ? 'cando-badge-verified' : 'cando-badge-gap'}" style="font-size:0.8rem; border-radius:var(--radius-sm);">${score}%</span>
                    </div>
                    ${tip ? `<p style="margin:0; font-size:0.95rem; color:var(--text); line-height:1.4;">${esc(tip)}</p>` : ''}
                </div>
                ${userAudioUrl ? `
                    <div class="sp-compare-bar" style="margin-top:8px;">
                        <button type="button" class="sp-audio-compare-btn sp-btn-user" id="lesson-btn-user-audio" onclick="lessonPlayUserAudio()" aria-label="Listen to your recording">
                            ${micIcon}
                            <span id="lesson-user-audio-label">Your Voice</span>
                        </button>
                    </div>
                ` : ''}
            `;
        }

        const isPass = score >= 60;
        const skills = (stepState.sourceStep && stepState.sourceStep.skillIds) || null;
        if (typeof LearnerModel !== 'undefined' && typeof LearnerModel.recordProduction === 'function') {
            if (skills && skills.length) {
                LearnerModel.recordProduction(skills, isPass, score, modality);
            }
        }

        if (isPass) {
            if (canDo && typeof LearnerModel !== 'undefined' && typeof LearnerModel.verifyCompetency === 'function') {
                LearnerModel.verifyCompetency(canDo, score, 'lesson-challenge', modality);
            }
            solveStep(`✓ ${tier === 'tier2' ? 'Transaction complete!' : 'Challenge passed!'} CEFR goal verified (${score}%)`);
        } else {
            if (failStep(`Score ${score}%. Try again or continue.`)) {
                setFeedback(false, 'Review the cues above and try again.');
            }
        }
    }
}
window.lessonCheckChallenge = lessonCheckChallenge;

const CEFR_DIMENSION_LABELS = { grammar: 'Grammar', vocabulary: 'Vocabulary', coherence: 'Coherence', complexity: 'Complexity', naturalness: 'Naturalness' };

async function _lessonCheckSpeakingCEFR() {
    const target = stepState.target || '';
    const transcript = stepState.transcript || '';

    const targetRevealEl = document.getElementById('sp-prompt-target-reveal');
    if (targetRevealEl) targetRevealEl.classList.remove('hidden');

    // Grading is a network/LLM round-trip; lock the button so a slow
    // response can't be double-submitted. It's freed again the normal way,
    // by the next recording's onFinal (same as the word-match path above).
    stepState.checkDisabled = true;
    updateFooterButton();
    setFeedback(true, 'Grading your response…');

    const lang = typeof Lang !== 'undefined' ? Lang.code() : 'es';
    const langName = typeof Lang !== 'undefined' ? Lang.name() : 'Spanish';
    const skills = (stepState.sourceStep && stepState.sourceStep.skillIds) || null;
    const engine = new GraderEngine();

    const reqLesson = currentLesson;
    const reqStep = currentStepIndex;
    let result;
    try {
        result = await engine.grade(transcript, {
            cefrLevel: (currentLesson && currentLesson.level) || 'A2',
            taskType: 'oral_production',
            taskInstructions: `Say in ${langName}: "${stepState.english || target}"`,
            targetSkills: skills || [],
            language: lang,
            modality: 'oral',
            title: 'Lesson speaking practice'
        });
    } catch (e) {
        if (currentLesson !== reqLesson || currentStepIndex !== reqStep) return;
        // GraderEngine.grade() already falls back gracefully on network
        // failure; this only guards against something else going wrong.
        stepState.checkDisabled = false;
        updateFooterButton();
        setFeedback(false, 'Could not grade right now. Try again.');
        return;
    }
    if (currentLesson !== reqLesson || currentStepIndex !== reqStep) return;

    const revealEl = document.getElementById('lesson-sp-reveal');
    if (revealEl) {
        revealEl.classList.remove('hidden');
        const userAudioUrl = stepState.userAudioUrl || (typeof SpeechInput !== 'undefined' ? SpeechInput.getRecordedAudioUrl() : null);
        const listenIcon = (typeof Art !== 'undefined') ? Art.icon('listening') : '';
        const micIcon = (typeof Art !== 'undefined') ? Art.icon('mic') : '';
        const dims = result.dimensions || {};
        const tip = _graderOneLineTip(result);

        revealEl.innerHTML = `
            <div class="sp-word-breakdown">
                ${Object.keys(dims).map(key => `
                    <span class="sp-word-pill ${dims[key] >= 0.6 ? 'sp-word-matched' : 'sp-word-missed'}">
                        ${esc(CEFR_DIMENSION_LABELS[key] || key)}: ${Math.round((dims[key] || 0) * 100)}%
                    </span>
                `).join('')}
            </div>
            ${tip ? `<p class="lsn-hint">${esc(tip)}</p>` : ''}
            <div class="sp-compare-bar">
                <button type="button" class="sp-audio-compare-btn sp-btn-model" onclick="lessonPlayModelAudio()" aria-label="Listen to model voice">
                    ${listenIcon}
                    <span>Model Voice</span>
                </button>
                <button type="button" class="sp-audio-compare-btn sp-btn-user ${userAudioUrl ? '' : 'hidden'}" id="lesson-btn-user-audio" onclick="lessonPlayUserAudio()" aria-label="Listen to your recording">
                    ${micIcon}
                    <span id="lesson-user-audio-label">Your Voice</span>
                </button>
            </div>
        `;
    }

    const score = result.overallScore || 0;
    const isPass = score >= 60;

    if (typeof LearnerModel !== 'undefined' && typeof LearnerModel.recordProduction === 'function') {
        if (skills && skills.length) {
            LearnerModel.recordProduction(skills, isPass, score, 'oral');
        } else if (currentLesson && currentLesson.id && typeof Recommend !== 'undefined' && typeof Recommend.lessonSkillFor === 'function') {
            Recommend.lessonSkillFor(currentLesson.id).then(skill => {
                if (skill) LearnerModel.recordProduction([skill], isPass, score, 'oral');
            }).catch(() => {});
        }
    }

    if (isPass) {
        solveStep(`✓ Nice! CEFR score ${score}%`);
    } else {
        if (failStep(`CEFR score ${score}%. Try again or continue.`)) {
            setFeedback(false, `Keep practicing: listen to the model above.`);
        }
    }
}

function lessonResumeSpeaking() {
    if (typeof SpeechInput !== 'undefined') {
        SpeechInput.resumeSpeaking();
    }
    renderStep(currentStepIndex);
}

function lessonSkipSpeaking() {
    if (stepState.solved) return;
    if (typeof SpeechInput !== 'undefined') {
        SpeechInput.setCantSpeakNow(10);
    }
    if (typeof showToast === 'function') {
        showToast('Understood — speaking exercises disabled for 10 minutes', 'info');
    } else if (typeof UI !== 'undefined' && UI.toast) {
        UI.toast('Understood — speaking exercises disabled for 10 minutes', 'info');
    }
    setFeedback(true, 'Speaking snoozed for 10 minutes.');
    // Mark solved directly without solveStep() so skipping doesn't play the
    // correct chime or inflate lessonStats.correctFirstTry.
    stepState.solved = true;
    nextLessonStep();
}

function lessonResumeListening() {
    if (typeof ParlourTTS !== 'undefined' && typeof ParlourTTS.resumeListening === 'function') {
        ParlourTTS.resumeListening();
    }
    renderStep(currentStepIndex);
}

function lessonSkipListening() {
    if (stepState.solved) return;
    if (typeof ParlourTTS !== 'undefined') {
        if (typeof ParlourTTS.setCantListenNow === 'function') ParlourTTS.setCantListenNow(10);
        else if (typeof ParlourTTS.stop === 'function') ParlourTTS.stop();
    }
    if (typeof showToast === 'function') {
        showToast('Understood — listening exercises disabled for 10 minutes', 'info');
    } else if (typeof UI !== 'undefined' && UI.toast) {
        UI.toast('Understood — listening exercises disabled for 10 minutes', 'info');
    }
    setFeedback(true, 'Listening snoozed for 10 minutes.');
    // Mark solved directly without solveStep() so skipping doesn't play the
    // correct chime or inflate lessonStats.correctFirstTry.
    stepState.solved = true;
    nextLessonStep();
}

let _inlineVoiceActive = false;
let _pendingInlineCheck = false;

function lessonInlineVoiceInput(selector, btn) {
    if (typeof SpeechInput === 'undefined' || (!SpeechInput.isRecognitionSupported() && !SpeechInput.isRecordingSupported())) {
        if (typeof showToast === 'function') showToast('Voice recognition is not supported in this browser.', 'warning');
        else if (typeof UI !== 'undefined' && UI.toast) UI.toast('Voice recognition is not supported in this browser.', 'warning');
        else alert('Voice recognition is not supported in this browser.');
        return;
    }

    if (typeof ParlourTTS !== 'undefined' && typeof ParlourTTS.stop === 'function') {
        ParlourTTS.stop();
    }

    const input = document.querySelector(selector);
    if (!input) return;

    const isCurrentlyListening = _inlineVoiceActive || (typeof SpeechInput.isListening === 'function' && SpeechInput.isListening());
    if (isCurrentlyListening) {
        _inlineVoiceActive = false;
        if (input.dataset.origPlaceholder === undefined) {
            input.dataset.origPlaceholder = input.placeholder || '';
        }
        input.placeholder = 'Transcribing speech…';
        SpeechInput.stopListening();
        return;
    }

    _inlineVoiceActive = true;
    _pendingInlineCheck = false;
    if (btn) btn.classList.add('is-recording');
    if (input.dataset.origPlaceholder === undefined) {
        input.dataset.origPlaceholder = input.placeholder || '';
    }
    input.placeholder = 'Listening… speak now (tap mic when done)';

    let target = null;
    let speechLang = undefined;
    if (selector === '#review-type-field') {
        const isEnglishTarget = (typeof reviewDirection !== 'undefined' && String(reviewDirection).endsWith('-en'));
        speechLang = isEnglishTarget ? 'en-US' : (typeof Lang !== 'undefined' && typeof Lang.sttLocale === 'function' ? Lang.sttLocale() : 'es-ES');
        target = isEnglishTarget
            ? (typeof reviewExpectedEnglish !== 'undefined' ? reviewExpectedEnglish : null)
            : (typeof reviewExpectedSpanish !== 'undefined' ? reviewExpectedSpanish : null);
    } else if (typeof stepState !== 'undefined') {
        target = (stepState.acceptable || (stepState.answer ? [stepState.answer] : null));
    }

    const restoreInputUi = () => {
        _inlineVoiceActive = false;
        if (btn) btn.classList.remove('is-recording');
        if (input && input.dataset.origPlaceholder !== undefined) {
            input.placeholder = input.dataset.origPlaceholder;
        }
    };

    let _lastCapturedInline = '';
    SpeechInput.startListening({
        lang: speechLang,
        target: target,
        preferRecording: true,
        onStatusChange: status => {
            if (!input) return;
            if (status === 'hearing') {
                input.placeholder = 'Hearing voice…';
            } else if (status === 'processing' || status === 'analyzing') {
                input.placeholder = 'Transcribing speech…';
            } else if (status === 'listening') {
                input.placeholder = 'Listening… speak now (tap mic when done)';
            }
        },
        onAudioLevel: () => {},
        onInterim: interim => {
            _lastCapturedInline = interim;
        },
        onFinal: transcript => {
            const shouldCheck = _pendingInlineCheck;
            _pendingInlineCheck = false;
            restoreInputUi();
            const text = transcript || _lastCapturedInline;
            if (text) {
                input.value = text;
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
            try { input.focus(); } catch (e) {}
            if (shouldCheck && text && selector === '#blank-input' && typeof lessonCheckBlank === 'function') {
                lessonCheckBlank();
            }
        },
        onError: err => {
            const shouldCheck = _pendingInlineCheck;
            _pendingInlineCheck = false;
            restoreInputUi();
            const text = _lastCapturedInline;
            if (text && !input.value) {
                input.value = text;
                input.dispatchEvent(new Event('input', { bubbles: true }));
                if (shouldCheck && selector === '#blank-input' && typeof lessonCheckBlank === 'function') {
                    lessonCheckBlank();
                }
            }
        }
    });
}

// Legacy quiz handler — kept for old HTML lessons. Green for correct, same
// as everywhere else (see setFeedback() above).
function checkLessonAnswer(btn, isCorrect) {
    const allBtns = btn.parentElement.querySelectorAll('button');
    allBtns.forEach(b => {
        b.style.borderColor = 'var(--border)';
        b.style.background = 'none';
    });

    if (isCorrect) {
        btn.style.borderColor = 'var(--success)';
        btn.style.background = 'none';
        document.getElementById('quiz-feedback').textContent = '✓ Correct!';
        document.getElementById('quiz-feedback').style.color = 'var(--success)';
    } else {
        btn.style.borderColor = 'var(--danger)';
        btn.style.background = 'none';
        document.getElementById('quiz-feedback').textContent = '✗ Not quite. Try again!';
        document.getElementById('quiz-feedback').style.color = 'var(--accent-dark)';
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        normalise,
        baseChar,
        generateAnswerDiff,
        contentCache,
        finishLesson,
        setCurrentLesson: (l) => { currentLesson = l; },
        getCurrentLesson: () => currentLesson
    };
}
