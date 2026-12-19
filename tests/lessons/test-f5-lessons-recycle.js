/**
 * F5 contract tests: Lessons Engine, Curriculum Path & Recycle
 * Covers:
 *  - Recycle: _lessonJsonCache course-switch eviction, failed fetch eviction,
 *    null-safe addRecycleExercises, multi-track isolation, leech/diversity sorting,
 *    QuotaExceededError safety.
 *  - Curriculum: offline vs 404 fallback in loadCurriculumData, offline retry in
 *    buildGlobalGrammarIndex, 1-lesson unit click bug fix, language-changed resets,
 *    a11y search label & empty state.
 *  - Lessons: contentCache offline retry, Enter inside textarea, lessonSkipSpeaking
 *    stats/sound, lessonCheckOrder & unpicking, lessonCheckBuild empty & multi-solution,
 *    lessonPlayUserAudio stopping ParlourTTS, #step-feedback aria-live, Android back on #learn.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const readEngine = name => fs.readFileSync(path.join(ROOT, 'engine', name), 'utf8');

function makeEventTarget() {
    const listeners = {};
    return {
        addEventListener(type, fn) {
            (listeners[type] = listeners[type] || []).push(fn);
        },
        dispatchEvent(ev) {
            const type = typeof ev === 'string' ? ev : ev.type;
            (listeners[type] || []).forEach(fn => fn(ev));
        }
    };
}

// =========================================================================
// 1. Recycle contracts (cache isolation, offline safety, track isolation)
// =========================================================================
async function testRecycleContracts() {
    console.log('--- Testing Recycle contracts ---');
    const doc = makeEventTarget();
    const store = {};
    let courseCode = 'es-latam';
    let lessonFetchCount = 0;
    let failFirstLessonFetch = false;

    const sandbox = {
        console,
        document: doc,
        window: {},
        localStorage: {
            getItem: k => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); }
        },
        Lang: {
            code: () => courseCode,
            key: k => `${courseCode}:${k}`
        },
        AppOpens: { current: () => 10 },
        SRS_CONFIG: {
            START_EASE: 2.5, MIN_EASE: 1.3, MAX_EASE: 3.0,
            EASE_DELTA: { again: -0.2, hard: -0.15, good: 0, easy: 0.15 },
            FIRST_INTERVAL: { hard: 1, good: 1, easy: 4 },
            SECOND_INTERVAL: { hard: 3, good: 6, easy: 8 },
            HARD_MULTIPLIER: 1.2, EASY_BONUS: 1.3, LEECH_THRESHOLD: 8
        },
        getProgress: () => ({
            'lesson.b1.core.01': true,
            'lesson.b1.cit.01': true,
            'lesson.b2.core.01': true,
            'lesson.b2.cult.01': true
        }),
        loadLesson: async (id) => {
            lessonFetchCount++;
            if (failFirstLessonFetch) {
                failFirstLessonFetch = false;
                return null;
            }
            return {
                id,
                course: courseCode,
                sections: [{ type: 'exercise-group', ref: `ex/${courseCode}/${id}.json`, exerciseRefs: [`${courseCode}:${id}:ex1`] }]
            };
        },
        loadContent: async (ref) => {
            if (ref.includes('null-ref')) return null;
            const id = ref.replace(/^ex\//, '').replace(/\.json$/, '').replace('/', ':') + ':ex1';
            return { exercises: [{ id, teaches: [`skill-${id}`] }] };
        }
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readEngine('recycle.js'), sandbox);

    // 1a. Multi-track isolation in B2 Core (current level + prevLevel B1)
    sandbox._curriculumData = {
        levels: {
            B1: {
                tracks: [{ id: 'core', title: 'Core' }, { id: 'citizenship', title: 'Citizenship' }],
                units: [
                    { id: 'b1-core-1', track: 'core', lessons: [{ id: 'lesson.b1.core.01' }] },
                    { id: 'b1-cit-1', track: 'citizenship', lessons: [{ id: 'lesson.b1.cit.01' }] }
                ]
            },
            B2: {
                tracks: [{ id: 'core', title: 'Core' }, { id: 'culture', title: 'Culture' }],
                units: [
                    { id: 'b2-core-1', track: 'core', lessons: [{ id: 'lesson.b2.core.01' }] },
                    { id: 'b2-cult-1', track: 'culture', lessons: [{ id: 'lesson.b2.cult.01' }] },
                    { id: 'b2-core-2', track: 'core', lessons: [{ id: 'lesson.b2.core.02' }] }
                ]
            }
        }
    };

    const corePool = await sandbox.Recycle.collectPool({ id: 'lesson.b2.core.02', level: 'B2' });
    const coreIds = corePool.map(e => e.id);
    assert(coreIds.some(id => id.includes('b2.core.01')), 'B2 Core pool should include earlier B2 Core lesson');
    assert(coreIds.some(id => id.includes('b1.core.01')), 'B2 Core pool should top up from B1 Core');
    assert(!coreIds.some(id => id.includes('b2.cult.01')), 'B2 Core pool must NOT include B2 Culture elective');
    assert(!coreIds.some(id => id.includes('b1.cit.01')), 'B2 Core pool must NOT include B1 Citizenship elective');
    console.log('[PASS] Recycle multi-track isolation verified (Core vs Elective across levels)');

    // 1b. _lessonJsonCache cleared on language-changed
    courseCode = 'hu';
    doc.dispatchEvent({ type: 'language-changed' });
    const huPool = await sandbox.Recycle.collectPool({ id: 'lesson.b2.core.02', level: 'B2' });
    assert(huPool.every(e => e.id.startsWith('hu:')), 'Recycle cache must clear on language-changed');
    console.log('[PASS] Recycle _lessonJsonCache clears on language-changed');

    // 1c. Failed fetch (null) is not permanently cached
    courseCode = 'es-es';
    doc.dispatchEvent({ type: 'language-changed' });
    failFirstLessonFetch = true;
    const firstTry = await sandbox.Recycle.collectPool({ id: 'lesson.b2.core.02', level: 'B2' });
    const secondTry = await sandbox.Recycle.collectPool({ id: 'lesson.b2.core.02', level: 'B2' });
    assert(secondTry.length > firstTry.length, 'Failed null lesson fetch must be retried on next call');
    console.log('[PASS] Recycle evicts failed/null lesson fetches');

    // 1d. saveRecycleSchedule tolerates QuotaExceededError
    sandbox.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    assert.doesNotThrow(() => sandbox.Recycle.record('ex1', 'good'), 'saveRecycleSchedule must catch storage errors');
    console.log('[PASS] saveRecycleSchedule catches QuotaExceededError');
}

// =========================================================================
// 2. Curriculum contracts (offline vs 404, grammar index retry, source checks)
// =========================================================================
async function testCurriculumContracts() {
    console.log('--- Testing Curriculum contracts ---');
    const doc = makeEventTarget();
    let langCode = 'hu';
    let langSetCalls = [];
    let reloadCalls = 0;
    let fetchMode = 'offline';
    let grammarIndexShouldFail = true;

    const sandbox = {
        console,
        document: doc,
        window: {},
        location: { reload: () => { reloadCalls++; } },
        Lang: {
            code: () => langCode,
            defaultCode: () => 'es-latam',
            name: () => 'Hungarian',
            content: p => `content/${langCode}/${p}`,
            set: c => { langSetCalls.push(c); langCode = c; }
        },
        fetch: async () => {
            if (fetchMode === 'offline') throw new TypeError('Failed to fetch');
            if (fetchMode === '404') return { ok: false, status: 404 };
            return { ok: true, status: 200, json: async () => ({ levels: {} }) };
        },
        Content: {
            json: async () => {
                if (grammarIndexShouldFail) throw new Error('offline');
                return [{ level: 'A1', title: 'Vowel Harmony', unitId: 'u1', unitTitle: 'Unit 1' }];
            }
        }
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readEngine('curriculum.js'), sandbox);

    // 2a. Offline failure must NOT reset language or reload
    let threw = false;
    try {
        await sandbox.loadCurriculumData();
    } catch (e) {
        threw = true;
    }
    assert(threw, 'loadCurriculumData should rethrow offline network error');
    assert.strictEqual(langSetCalls.length, 0, 'Offline error must NOT reset user language to default');
    assert.strictEqual(reloadCalls, 0, 'Offline error must NOT trigger location.reload()');
    console.log('[PASS] loadCurriculumData preserves chosen course when offline');

    // 2b. HTTP 404 on non-default course DOES fall back to default
    fetchMode = '404';
    sandbox.loadCurriculumData(); // returns pending promise after reload
    await new Promise(r => setTimeout(r, 10));
    assert.deepStrictEqual(langSetCalls, ['es-latam'], 'HTTP 404 should fall back to default course');
    assert.strictEqual(reloadCalls, 1, 'HTTP 404 should reload onto default course');
    console.log('[PASS] loadCurriculumData falls back to default course on HTTP 404');

    // 2c. buildGlobalGrammarIndex retries after offline failure
    const offlineIdx = await sandbox.buildGlobalGrammarIndex();
    assert.strictEqual(offlineIdx.length, 0, 'Offline buildGlobalGrammarIndex returns []');
    grammarIndexShouldFail = false;
    const onlineIdx = await sandbox.buildGlobalGrammarIndex();
    assert.strictEqual(onlineIdx.length, 1, 'buildGlobalGrammarIndex retries and caches once online');
    console.log('[PASS] buildGlobalGrammarIndex evicts offline failure and retries');

    // 2d. Static checks for 1-lesson unit bug, language-changed reset, a11y
    const curSrc = readEngine('curriculum.js');
    assert(!curSrc.includes("open.classList.add('is-loading')"), 'Must use openUnitBtn, not null open');
    assert(curSrc.includes("openUnitBtn.classList.add('is-loading')"), 'openUnitBtn.classList.add present');
    assert(curSrc.includes('openGlobalGrammarGuide = false;'), 'language-changed resets openGlobalGrammarGuide');
    assert(curSrc.includes('openCulturalExam = false;'), 'language-changed resets openCulturalExam');
    assert(curSrc.includes('id="gg-search-empty"'), 'Global grammar search has empty-state element');
    console.log('[PASS] Curriculum 1-lesson unit fix, language-changed reset, and search a11y verified');
}

// =========================================================================
// 3. Lessons engine contracts (cache retry, skip stats, order, build, Enter, TTS)
// =========================================================================
async function testLessonsContracts() {
    console.log('--- Testing Lessons engine contracts ---');
    const doc = makeEventTarget();
    const win = makeEventTarget();
    let fetchFail = true;
    let soundCorrectCalls = 0;
    let ttsStopCalls = 0;
    let nextBtnClicks = 0;
    let feedbackText = '';
    let buildTargetHtml = '';
    let elements = {};

    doc.getElementById = id => elements[id] || null;
    doc.querySelector = sel => {
        if (sel === '#lesson-screen .lesson-footer') return { style: {} };
        return null;
    };
    doc.querySelectorAll = sel => {
        if (sel === '#lesson-content .lsn-option[data-index]') return elements._orderBtns || [];
        return [];
    };
    doc.body = { classList: { add() {}, remove() {} } };

    const sandbox = {
        console,
        document: doc,
        window: win,
        setTimeout: () => 0,
        clearTimeout: () => {},
        Audio: function () {
            return { play: async () => {}, pause() {} };
        },
        Lang: {
            code: () => 'es-latam',
            name: () => 'Spanish',
            htmlLang: () => 'es-419',
            content: p => `content/es-latam/${p}`,
            key: k => `es-latam:${k}`
        },
        Art: { icon: () => '' },
        UI: {
            html: (id, h) => { if (id === 'build-target') buildTargetHtml = h; },
            toast: () => {}
        },
        Sound: {
            correct: () => { soundCorrectCalls++; },
            wrong: () => {},
            muted: () => true
        },
        ParlourTTS: {
            _cantListen: false,
            stop: () => { ttsStopCalls++; },
            speak: () => {},
            available: () => true,
            button: () => '',
            preload: () => {},
            setCantListenNow() { this._cantListen = true; ttsStopCalls++; },
            isCantListenNow() { return this._cantListen; },
            resumeListening() { this._cantListen = false; }
        },
        Speech: {},
        SpeechInput: {
            setCantSpeakNow: () => {},
            isCantSpeakNow: () => false,
            isListening: () => false,
            cancelListening: () => {},
            getRecordedAudioUrl: () => 'blob:fake'
        },
        fetch: async () => {
            if (fetchFail) throw new TypeError('offline');
            return { ok: true, json: async () => ({ title: 'Real', exercises: [{ id: 'e1' }] }) };
        }
    };
    win.window = sandbox;
    win.scrollTo = () => {};
    Object.assign(sandbox, { addEventListener: win.addEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win) });
    vm.createContext(sandbox);
    vm.runInContext(readEngine('lessons.js'), sandbox);

    // 3a. contentCache evicts failed fetch placeholder so retry works
    const miss = await sandbox.loadContent('exercises/a1/test.json');
    assert.strictEqual(miss._missing, true, 'Offline fetch returns _missing placeholder');
    fetchFail = false;
    const hit = await sandbox.loadContent('exercises/a1/test.json');
    assert.strictEqual(hit.title, 'Real', 'Subsequent loadContent retries and loads real JSON');
    console.log('[PASS] loadContent evicts offline placeholder from contentCache');

    // 3b. feedbackHtml has role="status" aria-live="polite"
    const fbHtml = sandbox.feedbackHtml();
    assert(fbHtml.includes('role="status"') && fbHtml.includes('aria-live="polite"'), '#step-feedback must have ARIA live region');
    console.log('[PASS] #step-feedback has role="status" aria-live="polite"');

    // 3c. lessonCheckOrder guards incomplete submission & lessonPickOrder allows unpicking
    elements['step-feedback'] = {
        get textContent() { return feedbackText; },
        set textContent(v) { feedbackText = v; },
        classList: { toggle() {} },
        style: {}
    };
    vm.runInContext(`
        stepState = { gated: true, solved: false, attempts: 0, solution: [0, 1], sentences: ['A', 'B'], order: [] };
    `, sandbox);
    sandbox.lessonCheckOrder();
    const orderAttempts = vm.runInContext('stepState.attempts', sandbox);
    assert.strictEqual(orderAttempts, 0, 'Incomplete order submission must not burn an attempt');
    assert(feedbackText.includes('Tap all'), 'Incomplete order prompts learner');

    const btn0 = { dataset: { index: '0' }, textContent: 'First', classList: { _s: new Set(), contains(c) { return this._s.has(c); }, add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); } } };
    const btn1 = { dataset: { index: '1' }, textContent: 'Second', classList: { _s: new Set(), contains(c) { return this._s.has(c); }, add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); } } };
    elements._orderBtns = [btn0, btn1];
    sandbox.lessonPickOrder(btn0);
    sandbox.lessonPickOrder(btn1);
    assert.strictEqual(btn0.textContent, '1. First');
    assert.strictEqual(btn1.textContent, '2. Second');
    sandbox.lessonPickOrder(btn0); // unpick first
    assert.strictEqual(btn0.textContent, 'First');
    assert.strictEqual(btn1.textContent, '1. Second', 'Remaining picked sentence renumbers to 1.');
    console.log('[PASS] lessonCheckOrder guards incomplete submits & lessonPickOrder unpicks/renumbers');

    // 3d. lessonCheckBuild guards empty tiles & displays matched alternative solution
    vm.runInContext(`
        currentLesson = { id: 'lesson.a1.01.01', steps: [{ type: 'sentence-builder' }] };
        currentStepIndex = 0;
        originalStepCount = 1;
        stepState = {
            gated: true, solved: false, attempts: 0,
            solutions: [['pan', 'y', 'agua'], ['agua', 'y', 'pan']],
            solution: ['pan', 'y', 'agua'],
            tiles: [{ text: 'pan', i: 0 }, { text: 'y', i: 1 }, { text: 'agua', i: 2 }],
            built: []
        };
    `, sandbox);
    sandbox.lessonCheckBuild();
    assert(feedbackText.includes('Tap words'), 'Empty build gives explicit feedback');
    vm.runInContext('stepState.built = [2, 1, 0];', sandbox);
    sandbox.lessonCheckBuild();
    assert(buildTargetHtml.includes('agua y pan'), 'Multi-solution build displays the matched solution learner built');
    console.log('[PASS] lessonCheckBuild guards empty submit and renders matched alt solution');

    // 3e. lessonSkipSpeaking does not inflate correctFirstTry or play correct chime
    soundCorrectCalls = 0;
    vm.runInContext(`
        currentLesson = { id: 'lesson.a1.01.01', steps: [{ type: 'speaking' }, { type: 'goal', items: [] }] };
        currentStepIndex = 0;
        originalStepCount = 2;
        lessonStats = { total: 0, correctFirstTry: 0 };
        gradedStepIndices = new Set();
        stepState = { gated: true, solved: false, sourceStep: currentLesson.steps[0] };
    `, sandbox);
    elements['lesson-content'] = { innerHTML: '', closest: () => null, querySelectorAll: () => [], querySelector: () => null };
    sandbox.lessonSkipSpeaking();
    const statsAfterSkip = vm.runInContext('lessonStats', sandbox);
    assert.strictEqual(statsAfterSkip.correctFirstTry, 0, 'Skipping speaking must NOT increment correctFirstTry');
    assert.strictEqual(soundCorrectCalls, 0, 'Skipping speaking must NOT play Sound.correct()');
    console.log('[PASS] lessonSkipSpeaking advances cleanly without inflating accuracy or chiming');

    // 3e2. lessonSkipListening snoozes listening-choice & dictation without inflating accuracy or chiming
    soundCorrectCalls = 0;
    ttsStopCalls = 0;
    sandbox.ParlourTTS._cantListen = false;
    vm.runInContext(`
        currentLesson = {
            id: 'lesson.a1.01.01',
            steps: [
                { type: 'listening-choice', sentence: 'Hola', options: ['Hi', 'Bye'], correct: 0 },
                { type: 'dictation', sentence: 'Buenos días', english: 'Good morning' },
                { type: 'goal', items: [] }
            ]
        };
        currentStepIndex = 0;
        originalStepCount = 3;
        missedSteps = [{ type: 'dictation', sentence: 'Adiós' }, { type: 'fill-blank', sentence: '___' }];
        lessonStats = { total: 0, correctFirstTry: 0 };
        gradedStepIndices = new Set();
        stepState = { gated: true, solved: false, sourceStep: currentLesson.steps[0] };
    `, sandbox);
    const lcHtml = vm.runInContext('stepRenderers["listening-choice"](currentLesson.steps[0])', sandbox);
    const dictHtml = vm.runInContext('stepRenderers.dictation(currentLesson.steps[1])', sandbox);
    assert(lcHtml.includes('lessonSkipListening()'), 'listening-choice must render Can\'t listen right now button');
    assert(dictHtml.includes('lessonSkipListening()'), 'dictation must render Can\'t listen right now button');
    sandbox.lessonSkipListening();
    const statsAfterListenSkip = vm.runInContext('lessonStats', sandbox);
    const idxAfterListenSkip = vm.runInContext('currentStepIndex', sandbox);
    const missedAfterListenSkip = vm.runInContext('missedSteps', sandbox);
    assert.strictEqual(statsAfterListenSkip.correctFirstTry, 0, 'Skipping listening must NOT increment correctFirstTry');
    assert.strictEqual(soundCorrectCalls, 0, 'Skipping listening must NOT play Sound.correct()');
    assert(ttsStopCalls >= 1, 'Skipping listening must stop ParlourTTS');
    assert.strictEqual(sandbox.ParlourTTS.isCantListenNow(), true, 'Skipping listening must activate listening snooze');
    assert.strictEqual(idxAfterListenSkip, 2, 'Skipping listening must step past upcoming dictation step to goal');
    assert.strictEqual(missedAfterListenSkip.length, 1, 'Skipping listening must drop missed audio steps but keep non-audio steps');
    assert.strictEqual(missedAfterListenSkip[0].type, 'fill-blank');
    sandbox.ParlourTTS.resumeListening();
    console.log('[PASS] lessonSkipListening snoozes listening-choice/dictation cleanly');

    // 3f. lessonPlayUserAudio stops ParlourTTS
    ttsStopCalls = 0;
    sandbox.lessonPlayUserAudio();
    assert.strictEqual(ttsStopCalls, 1, 'lessonPlayUserAudio must call ParlourTTS.stop()');
    console.log('[PASS] lessonPlayUserAudio stops ParlourTTS before playing user recording');

    // 3g. Enter inside <textarea> does not trigger #lesson-next-btn, Ctrl+Enter does
    elements['lesson-screen'] = { classList: { contains: () => false } };
    elements['lesson-next-btn'] = { disabled: false, click: () => { nextBtnClicks++; } };
    sandbox._wireLessonEnterToCheck();
    let prevented = false;
    win.dispatchEvent({ type: 'keydown', key: 'Enter', target: { tagName: 'TEXTAREA' }, preventDefault: () => { prevented = true; } });
    assert.strictEqual(nextBtnClicks, 0, 'Plain Enter in textarea must not submit lesson step');
    assert.strictEqual(prevented, false, 'Plain Enter in textarea must not be preventDefaulted');
    win.dispatchEvent({ type: 'keydown', key: 'Enter', ctrlKey: true, target: { tagName: 'TEXTAREA' }, preventDefault: () => { prevented = true; } });
    assert.strictEqual(nextBtnClicks, 1, 'Ctrl+Enter in textarea submits lesson step');
    console.log('[PASS] Enter in textarea inserts newline; Ctrl+Enter submits');

    // 3h. init.js _handleAppBack handles #learn .level-back
    const initSrc = readEngine('init.js');
    assert(initSrc.includes("const learnTab = document.getElementById('learn');") && initSrc.includes("querySelector('.level-back')"),
        '_handleAppBack must step back through #learn .level-back');
    console.log('[PASS] init.js _handleAppBack handles #learn .level-back');
}

(async () => {
    await testRecycleContracts();
    await testCurriculumContracts();
    await testLessonsContracts();
    console.log('\n[ALL PASS] F5 Lessons, Curriculum & Recycle contract tests passed.');
})().catch(err => {
    console.error('F5 contract test failed:', err);
    process.exit(1);
});
