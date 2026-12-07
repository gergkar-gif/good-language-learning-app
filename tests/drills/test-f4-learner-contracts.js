/**
 * F4 regression tests: LearnerPath elective-track isolation & offline retry,
 * TaughtWords language scoping & article matching, LearnerModel distractor
 * tracking (#131 prereq) & offline cache recovery, and Lang es-es/C1 parity.
 *
 * Run: node tests/drills/test-f4-learner-contracts.js
 */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const store = {};
let throwStorage = false;
global.localStorage = {
    getItem: k => { if (throwStorage) throw new Error('blocked'); return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: (k, v) => { if (throwStorage) throw new Error('blocked'); store[k] = String(v); },
    removeItem: k => { delete store[k]; }
};
global.window = global;
global.document = { addEventListener: () => {}, dispatchEvent: () => {} };
global.LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1'];

let currentLang = 'es-latam';
const Lang = require('../../engine/lang.js');
global.Lang = Lang;
Lang.code = () => currentLang;
Lang.key = (k) => `${currentLang}:${k}`;
Lang.content = (p) => `content/${currentLang}/${p}`;

// Minimal progress & recycle globals
let progressMap = {};
global.getProgress = () => progressMap;
global.isLessonComplete = id => !!progressMap[id];
global.loadRecycleSchedule = () => ({});
global.knownWords = [];
global.srsDeck = [];

let contentBehavior = async () => { throw new Error('offline'); };
global.Content = { json: (p) => contentBehavior(p) };

vm.runInThisContext(fs.readFileSync('engine/learnerPath.js', 'utf8'));
vm.runInThisContext(fs.readFileSync('engine/taughtWords.js', 'utf8'));
vm.runInThisContext(fs.readFileSync('engine/learnerModel.js', 'utf8'));

(async () => {
    // 1. Lang parity: es-es paradigm & C1 discourse connectors
    const esEsP = Lang.paradigm('es-es');
    const esLatamP = Lang.paradigm('es-latam');
    assert(esEsP && esEsP.hasVosotros === true, 'es-es paradigm must exist with hasVosotros=true');
    assert(esLatamP && esLatamP.hasVosotros === false, 'es-latam paradigm must have hasVosotros=false');
    for (const c of ['es-es', 'es-latam', 'hu']) {
        assert(Lang.discourseConnectors('C1', c).length >= 5, `${c} must define C1 discourseConnectors`);
    }
    console.log('✓ Lang paradigm (es-es) and C1 discourse connectors verified');

    // 2. LearnerPath: elective track completion does not snap nextStep() back to A1 or inflate reachedExerciseRefs()
    window._curriculumData = {
        levels: {
            A1: {
                title: 'A1',
                units: [
                    { id: 'u1', title: 'Unit 1', lessons: [{ id: 'lesson.a1.01.01' }, { id: 'lesson.a1.01.02' }] }
                ]
            },
            A2: {
                title: 'A2',
                units: [
                    { id: 'u2', title: 'Unit 2', lessons: [{ id: 'lesson.a2.01.01' }, { id: 'lesson.a2.01.02' }] }
                ]
            },
            B1: {
                title: 'B1',
                units: [
                    { id: 'u3', title: 'B1 Core', lessons: [{ id: 'lesson.b1.01.01' }] },
                    { id: 'elective', title: 'Elective', track: 'cultura', lessons: [{ id: 'lesson.b1.99.01' }] }
                ]
            }
        }
    };
    // Learner skipped A1.01.01, completed A2.01.01 earlier, and just completed B1 elective lesson
    progressMap = {
        'lesson.a2.01.01': { completedAt: '2026-12-01T10:00:00Z', accuracy: 90 },
        'lesson.b1.99.01': { completedAt: '2026-12-07T10:00:00Z', accuracy: 90 }
    };
    const next = LearnerPath.nextStep();
    assert.strictEqual(next.lesson.id, 'lesson.a2.01.02', 'nextStep must continue core track (A2.01.02), not snap back to A1');
    const reached = LearnerPath.reachedExerciseRefs();
    assert(reached.has('exercises/a2/a2-01-01-ex.json'), 'completed core lesson is reached');
    assert(reached.has('exercises/b1/b1-99-01-ex.json'), 'completed elective lesson is reached');
    assert(!reached.has('exercises/b1/b1-01-01-ex.json'), 'unreached B1 core lesson must NOT be marked reached by elective completion');
    console.log('✓ LearnerPath elective-track isolation verified');

    // 3. LearnerPath: readyPairs() retries after offline failure & lastActivityAt() tolerates blocked storage
    contentBehavior = async () => { throw new Error('offline'); };
    const offlinePairs = await LearnerPath.readyPairs('A2', null, false);
    assert.deepStrictEqual(offlinePairs, []);
    contentBehavior = async () => ({ pairs: [{ level: 'A2', ref: 'exercises/a2/a2-01-01-ex.json', target: 'hola' }] });
    const onlinePairs = await LearnerPath.readyPairs('A2', null, false);
    assert.strictEqual(onlinePairs.length, 1, 'readyPairs must retry and succeed once back online');

    throwStorage = true;
    assert.strictEqual(LearnerPath.lastActivityAt(), null, 'lastActivityAt must not throw when storage is blocked');
    throwStorage = false;
    console.log('✓ LearnerPath offline retry and storage guard verified');

    // 4. TaughtWords: Spanish article matching in knownWords, HU ny guard, offline load retry
    currentLang = 'es-latam';
    global.knownWords = [{ spanish: 'el perro' }];
    assert.strictEqual(TaughtWords.isReached('perro'), true, 'TaughtWords must match article-prefixed knownWords entry');
    global.knownWords = [];

    currentLang = 'hu';
    contentBehavior = async () => { throw new Error('offline'); };
    await TaughtWords.load();
    contentBehavior = async () => ({ byLemma: { 'könyv': 'lesson.a2.01.01', 'köñv': 'lesson.a2.01.01' } });
    await TaughtWords.load();
    assert.strictEqual(TaughtWords.isReached('könyv'), true, 'TaughtWords must reload after offline failure');
    // Ensure Hungarian does not apply Spanish ny -> ñ mutation
    contentBehavior = async () => ({ byLemma: { 'köñv': 'lesson.a2.01.01' } });
    currentLang = 'es-es'; // reset lang cache
    await TaughtWords.load();
    currentLang = 'hu';
    await TaughtWords.load();
    assert.strictEqual(TaughtWords.isReached('könyv'), false, 'HU TaughtWords must not rewrite ny -> ñ');
    console.log('✓ TaughtWords article matching, HU scoping, and offline retry verified');

    // 5. LearnerModel: distractor_skills tracking (#131 prereq) + offline retry + wordLookups cap
    currentLang = 'es-latam';
    contentBehavior = async (p) => {
        if (p.includes('grammar-index.json')) return { bySkill: { 'ser-vs-estar': [], 'ser': [] } };
        if (p.includes('skill-registry.json')) return { skills: { 'ser-vs-estar': { level: 'A1', aliases: ['old-ser-estar'] }, 'ser': { level: 'A1' } } };
        throw new Error('404');
    };
    await LearnerModel.migrateProductionAliases();
    LearnerModel.recordDistractorError('old-ser-estar', 'ser');
    LearnerModel.recordDistractorError('ser-vs-estar', 'ser');
    const mis = LearnerModel.mislearnedSkills();
    assert.strictEqual(mis.length, 1);
    assert.strictEqual(mis[0].skillId, 'ser-vs-estar');
    assert.strictEqual(mis[0].count, 2);
    assert.strictEqual(mis[0].topDistractor, 'ser');
    const st = await LearnerModel.skillState('ser-vs-estar');
    assert(st.mislearned && st.mislearned.count === 2 && st.mislearned.distractors.ser === 2, 'skillState must expose mislearned counts');

    // Offline retry for _prereqs() via isReady()
    currentLang = 'hu';
    contentBehavior = async () => { throw new Error('offline'); };
    assert.deepStrictEqual(await LearnerModel.isReady('hu-cases'), { ready: true, missing: [] });
    contentBehavior = async (p) => {
        if (p.includes('skill-prereqs.json')) return { 'hu-cases': ['hu-vowels'] };
        if (p.includes('grammar-index.json')) return { bySkill: { 'hu-vowels': [] } };
        if (p.includes('skill-registry.json')) return { skills: { 'hu-vowels': { level: 'A1' } } };
        throw new Error('404');
    };
    const readyAfterReconnect = await LearnerModel.isReady('hu-cases');
    assert.strictEqual(readyAfterReconnect.ready, false, 'prereqs must reload after offline failure');
    assert.deepStrictEqual(readyAfterReconnect.missing, ['hu-vowels']);

    // wordLookups cap at 500
    for (let i = 0; i < 510; i++) {
        LearnerModel.recordLookup('word_' + i, 'en_' + i, 'noun');
    }
    const savedLookups = JSON.parse(localStorage.getItem(Lang.key('wordLookups')));
    assert(Object.keys(savedLookups).length <= 500, 'wordLookups must be capped at 500 entries');
    console.log('✓ LearnerModel distractor tracking, offline retry, and wordLookups cap verified');

    console.log('\nAll F4 learner contract tests passed!');
})();
