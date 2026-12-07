// ============================================
// TEST SUITE: F7 — HOME, RECOMMENDATIONS, STUDY PLAN & GUIDE HARDENING
// ============================================
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '../..');

function readEngine(rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
}

// 1. Static route & contract checks
console.log('=== F7 Home, Recommendations, Study Plan & Guide Tests ===');
{
    const homeSrc = readEngine('engine/home.js');
    assert.ok(!homeSrc.includes("goTab('lessons')"), 'home.js must route Learn chip to tab "learn", not dead "lessons"');
    assert.ok(homeSrc.includes("goTab('learn')"), 'home.js routes Learn chip to "learn"');
    assert.ok(!homeSrc.includes('function reviewAlert('), 'dead reviewAlert() helper removed from home.js');
    assert.ok(homeSrc.includes('let _renderGen = 0'), 'Home.render() has concurrency staleness guard');
    assert.ok(homeSrc.includes('hm-title-alt"${altLangAttr}'), 'bilingual lesson subtitle carries target lang attribute');

    const recSrc = readEngine('engine/recommendationEngine.js');
    assert.ok(!recSrc.includes('Reader.openStory'), 'recommendationEngine must not call nonexistent Reader.openStory');
    assert.ok(!recSrc.includes("showTab('library'"), 'recommendationEngine must not switch to nonexistent tab "library"');
    assert.ok(recSrc.includes('Reader.loadStory(primary.storyId)'), 'reading recommendation opens via Reader.loadStory');
    assert.ok(recSrc.includes("showTab('reader'"), 'reading recommendation switches to "reader" tab');

    const initSrc = readEngine('engine/init.js');
    const spIdx = initSrc.indexOf("document.getElementById('study-plan-screen')");
    const lsnIdx = initSrc.indexOf("document.getElementById('lesson-screen')");
    assert.ok(spIdx > 0 && lsnIdx > 0 && spIdx < lsnIdx, '_handleAppBack checks #study-plan-screen before #lesson-screen');
    assert.ok(!initSrc.includes("classList.contains('in-lesson')) ||\n        _isElementVisible(lessonScreen)"),
        '_handleAppBack does not treat body.in-lesson as lessonScreen when StudyPlan is open');

    const runnerSrc = readEngine('engine/studyPlanRunner.js');
    assert.ok(runnerSrc.includes("pushNavState('study-plan-screen')"), 'StudyPlanRunner.open pushes nav state');
    assert.ok(runnerSrc.includes("goTab('review', { skipReviewReset: true })"), 'StudyPlanRunner review launch preserves session');
    assert.ok(runnerSrc.includes('autoStart: true'), 'StudyPlanRunner grammar launch passes autoStart: true');
    assert.ok(runnerSrc.includes('role="dialog" aria-modal="true" aria-labelledby="sp-budget-picker-title"'), 'Budget picker has dialog ARIA');

    console.log('✓ Static route, Back-button, and a11y contracts verified');
}

// 2. RecommendationEngine runtime: _routeTo('reading' & 'welcome-back'), offline cache recovery, HU _missedWords, outcomeStats down-ranking
(async () => {
    const store = {};
    const calls = { showTab: [], loadStory: [], reviewDeck: [] };
    let titlesFailOnce = true;

    const ctx = {
        console, Math, JSON, Map, Set, Promise, Object, Array, Number, String, isFinite, Date,
        localStorage: {
            getItem: k => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: k => { delete store[k]; }
        },
        document: { querySelector: () => null, getElementById: () => null },
        Lang: {
            code: () => 'hu',
            key: k => 'hu:' + k,
            content: p => 'content/hu/' + p,
            targetLemma: c => c && (c.lemma || c.hungarian || c.spanish || c.target)
        },
        Content: {
            json: async p => {
                if (p.endsWith('grammar-titles.json')) {
                    if (titlesFailOnce) {
                        titlesFailOnce = false;
                        throw new Error('offline');
                    }
                    return { 'hu-tárgyeset': 'the accusative case' };
                }
                if (p.endsWith('skill-registry.json')) return { skills: {} };
                return {};
            }
        },
        showTab: (id, btn, opts) => calls.showTab.push({ id, opts }),
        Reader: { loadStory: id => calls.loadStory.push(id) },
        Decks: { reviewDeck: (id, opts) => calls.reviewDeck.push({ id, opts }) },
        AppOpens: { current: () => 20, returned: () => null },
        LEVEL_ORDER: ['A1', 'A2', 'B1', 'B2', 'C1'],
        SRS_CONFIG: { START_EASE: 2.5 },
        srsDeck: [
            { lemma: 'alma', english: 'apple', ease: 1.8, nextReview: '2020-01-01T00:00:00Z' },
            { lemma: 'kenyér', english: 'bread', ease: 1.9, nextReview: '2020-01-01T00:00:00Z' },
            { lemma: 'víz', english: 'water', ease: 1.7, nextReview: '2020-01-01T00:00:00Z' }
        ],
        LearnerPath: {
            currentLevel: () => 'A1',
            lastCompletedLessonId: () => 'lesson.a1.01.01',
            unitFor: () => null,
            nextStep: () => null,
            readyPairs: async () => Array(10).fill({ hu: 'x', en: 'y' })
        },
        LearnerModel: {
            weakWords: () => [
                { lemma: 'alma', translation: 'apple', ease: 1.8 },
                { lemma: 'kenyér', translation: 'bread', ease: 1.9 },
                { lemma: 'víz', translation: 'water', ease: 1.7 }
            ],
            troubleSkills: async () => [{ skillId: 'hu-tárgyeset', levelTest: null }],
            weakConjugations: () => [],
            weakDrillers: () => [],
            weakProductionSkills: async () => [],
            encounteredTenses: async () => [],
            encounteredVerbs: async () => [],
            tenseForSkill: async () => null
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(readEngine('engine/recommendationEngine.js'), ctx, { filename: 'recommendationEngine.js' });
    const RE = ctx.RecommendationEngine;

    // 2a. Reading route opens Reader.loadStory on 'reader' tab
    RE.open({ kind: 'reading', storyId: 'hu-a1-01' });
    assert.strictEqual(calls.showTab[0].id, 'reader', 'reading route activates reader tab');
    assert.strictEqual(calls.loadStory[0], 'hu-a1-01', 'reading route calls Reader.loadStory');

    // 2b. Welcome-back route passes skipReviewReset: true
    RE.open({ kind: 'welcome-back', days: 4, due: 8 });
    assert.strictEqual(calls.showTab[1].id, 'review', 'welcome-back activates review tab');
    assert.strictEqual(calls.showTab[1].opts && calls.showTab[1].opts.skipReviewReset, true, 'welcome-back preserves review session');
    assert.strictEqual(calls.reviewDeck[0].id, 'all', 'welcome-back starts full deck review');

    // 2c. Offline failure does not poison grammar-titles cache
    const firstTry = await RE.ensureGrammarTitles();
    assert.strictEqual(Object.keys(firstTry).length, 0, 'offline fetch returns empty object');
    const secondTry = await RE.ensureGrammarTitles();
    assert.strictEqual(secondTry['hu-tárgyeset'], 'the accusative case', 'reconnect recovers uncached grammar-titles');
    assert.strictEqual(RE.humanizeSkill('hu-tárgyeset'), 'the accusative case', 'humanizeSkill uses recovered titles');

    // 2d. HU srsDeck using `lemma` (not `spanish`) is recognized by _missedWords()
    const cands = await RE.getCandidates({ level: 'a1', lessonId: 'lesson.a1.01.01', weakOnly: true });
    assert.ok(cands.some(c => c.drillerId === 'srs'), 'Hungarian lemma-keyed SRS cards produce weak-words candidate');

    // 2e. ROADMAP #154 outcomeStats() down-ranking: repeatedly skipped grammar yields to srs once cooldown passes
    store['hu:recommendationOutcomes'] = JSON.stringify([
        { key: 'grammar:other-1', outcome: 'skipped', open: 1, at: '2026-01-01T00:00:00Z' },
        { key: 'grammar:other-2', outcome: 'skipped', open: 2, at: '2026-01-02T00:00:00Z' },
        { key: 'grammar:other-3', outcome: 'skipped', open: 3, at: '2026-01-03T00:00:00Z' }
    ]);
    const mini = await RE._miniGameNudge();
    assert.strictEqual(mini.drillerId, 'srs', 'repeatedly skipped grammar type (priority 100-15=85) yields to srs (93)');

    console.log('✓ RecommendationEngine routing, offline cache recovery, HU SRS parity & outcomeStats down-ranking verified');

    // 3. Guide.openOverviewModal() Escape listener cleanup on button close
    const listeners = [];
    const elements = {};
    const makeNode = (id) => ({
        id: id || '',
        className: '',
        innerHTML: '',
        parentNode: null,
        querySelectorAll: () => [],
        addEventListener: () => {}
    });
    const guideCtx = {
        console, setTimeout, clearTimeout, Date, parseInt,
        localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {}, length: 0, key: () => null },
        window: { addEventListener: () => {}, removeEventListener: () => {} },
        document: {
            getElementById: id => elements[id] || null,
            createElement: () => makeNode(),
            body: {
                appendChild: el => { if (el.id) elements[el.id] = el; el.parentNode = guideCtx.document.body; return el; },
                removeChild: el => { if (el.id) delete elements[el.id]; el.parentNode = null; }
            },
            addEventListener: (ev, fn) => { if (ev === 'keydown') listeners.push(fn); },
            removeEventListener: (ev, fn) => {
                if (ev === 'keydown') {
                    const idx = listeners.indexOf(fn);
                    if (idx >= 0) listeners.splice(idx, 1);
                }
            }
        }
    };
    vm.createContext(guideCtx);
    vm.runInContext(readEngine('engine/guide.js'), guideCtx, { filename: 'guide.js' });
    const GuideMod = vm.runInContext('Guide', guideCtx);
    GuideMod.openOverviewModal();
    assert.strictEqual(listeners.length, 1, 'openOverviewModal registers one Escape listener');
    GuideMod.closeOverviewModal();
    assert.strictEqual(listeners.length, 0, 'closeOverviewModal cleans up Escape listener (no leak)');
    console.log('✓ Guide.openOverviewModal Escape listener cleanup verified');

    console.log('\nAll F7 hardening tests passed!');
})().catch(err => {
    console.error(err);
    process.exit(1);
});
