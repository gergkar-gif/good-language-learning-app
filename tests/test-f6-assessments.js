// ============================================
// F6 REGRESSION TESTS — Placement Diagnostic & Level Tests (ROADMAP 160 / 164)
// ============================================
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const ltSrc = fs.readFileSync(path.join(ROOT, 'engine/leveltest.js'), 'utf8');
const diagSrc = fs.readFileSync(path.join(ROOT, 'engine/diagnostic.js'), 'utf8');
const initSrc = fs.readFileSync(path.join(ROOT, 'engine/init.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(ROOT, 'styles/components.css'), 'utf8');
const valSrc = fs.readFileSync(path.join(ROOT, 'scripts/validate-content.py'), 'utf8');

// 1. ROADMAP #160: Diagnostic does not collide with LevelTest on readingScores
assert(!diagSrc.includes("Lang.key('readingScores')"),
    'diagnostic.js must not write to readingScores (owned by leveltest.js)');
assert(ltSrc.includes("Lang.key('readingScores')"),
    'leveltest.js retains ownership of readingScores');
console.log('[PASS] DiagnosticTest and LevelTest do not collide on readingScores');

// 2. ROADMAP #160: validate-content.py validates diagnostic-test.json & all 3 courses have schema
assert(!valSrc.includes('"diagnostic-test.json"'),
    'validate-content.py must not skip diagnostic-test.json');
assert(valSrc.includes('"diagnostic-test": "tests/diagnostic-test.json"'),
    'validate-content.py must target tests/diagnostic-test.json');
for (const c of ['es-es', 'es-latam', 'hu']) {
    assert(fs.existsSync(path.join(ROOT, 'content', c, 'schemas/diagnostic-test.schema.json')),
        `${c} must have diagnostic-test.schema.json`);
}
console.log('[PASS] validate-content.py and schemas cover diagnostic-test.json');

// 3. LevelTest course/level isolation & state cleanup
assert(ltSrc.includes("loadedLang !== currentLang"),
    'LevelTest.render() must reload when course changes');
assert(ltSrc.includes("addEventListener('language-changed'"),
    'LevelTest must reset cached test on language-changed');
assert(ltSrc.includes('resetSittingState()'),
    'LevelTest must reset writingText/speakingTranscript/speakingAudioUrl on level switch and retake');
assert(ltSrc.includes('URL.revokeObjectURL'),
    'LevelTest must revoke speakingAudioUrl blob URLs');
assert(ltSrc.includes('listeningTurnTimer') && ltSrc.includes('listeningPlayGen'),
    'LevelTest must cancel inter-turn timeout and guard playback generation');
console.log('[PASS] LevelTest course/level isolation, blob cleanup, and audio timer guards');

// 4. LevelTest listening TFNS uses Lang.examLabels (no hardcoded Spanish labels in HU)
assert(!ltSrc.includes("const labels = ['Verdadero', 'Falso', 'No se menciona'];"),
    'LevelTest listeningQuestionHtml must not hardcode Spanish TFNS labels');
assert(ltSrc.includes('function tfnsLabels()'),
    'LevelTest must share tfnsLabels() helper across reading and listening');
console.log('[PASS] LevelTest listening TFNS uses localized Lang.examLabels');

// 5. LevelTest Check button not blocked by optional feedback-only production tasks
assert(!ltSrc.includes('countWords(writingText) >= 5'),
    'LevelTest Check button must not be blocked by feedback-only writingTask');
assert(!ltSrc.includes('speakingTranscript.trim().length > 0 || speakingAudioUrl'),
    'LevelTest Check button must not be blocked by feedback-only speakingTask');
console.log('[PASS] LevelTest Check button not blocked by feedback-only production tasks');

// 6. LevelTest NFC + whitespace normalization (accent-sensitive) via real _testHooks
global.localStorage = (function () {
    const store = {};
    return {
        getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem(k, v) { store[k] = String(v); },
        removeItem(k) { delete store[k]; }
    };
})();
global.Lang = {
    code: () => 'es-latam',
    current: () => 'es-latam',
    baseCode: () => 'es',
    key: (k) => 'es-latam_' + k,
    content: (p) => 'content/es-latam/' + p
};
const LevelTest = require(path.join(ROOT, 'engine/leveltest.js'));
const fakeTest = {
    level: 'A1',
    passMark: 0.8,
    questions: [
        { id: 'q1', type: 'text-input', sentence: 'Ella ___ aquí.', answer: 'esté', teaches: ['ser'] },
        { id: 'q2', type: 'text-input', sentence: 'Dos ___ palabras.', answer: 'más bien', teaches: ['ser'] }
    ]
};
// NFD decomposed 'e\u0301' should match NFC 'é'; extra spaces should collapse; missing accent fails
const rGood = LevelTest._testHooks.markSitting(fakeTest, {
    answers: { q1: '  este\u0301 ', q2: 'MÁS   bien' }
});
assert.strictEqual(rGood.part1.correct, 2, 'NFC and whitespace-collapsed typed answers must be accepted');
const rNoAccent = LevelTest._testHooks.markSitting(fakeTest, {
    answers: { q1: 'este', q2: 'mas bien' }
});
assert.strictEqual(rNoAccent.part1.correct, 0, 'Missing accents must remain wrong');
console.log('[PASS] LevelTest typed-answer NFC/whitespace normalization & accent sensitivity');

// 7. Human-readable skill titles, diacritics, offline guards, popstate back, a11y, CSS
assert(ltSrc.includes('indexes/grammar-titles.json') && ltSrc.includes('skillTitle('),
    'LevelTest must load grammar-titles.json and display readable topic titles');
assert(ltSrc.includes('UI.diacriticsBarHtml'),
    'LevelTest must include diacritics bars for typed inputs');
assert(ltSrc.includes('not cached for offline use') && diagSrc.includes('not cached for offline use'),
    'Both LevelTest and DiagnosticTest must show explicit offline message when uncached');
assert(initSrc.includes('LevelTest.close({ fromPopstate: true })') &&
       initSrc.includes('DiagnosticTest.close({ fromPopstate: true })'),
    'init.js _handleAppBack must pass { fromPopstate: true } to LevelTest.close and DiagnosticTest.close');
assert(ltSrc.includes('role="radiogroup"') && ltSrc.includes('aria-live="polite"'),
    'LevelTest must expose radiogroup and audio aria-live attributes');
assert(diagSrc.includes('aria-expanded="false"') && diagSrc.includes('aria-controls="diag-review-drawer"'),
    'DiagnosticTest review drawer toggle must expose aria-expanded and aria-controls');
assert(cssSrc.includes('.lt-mic-btn.recording { animation: none; }'),
    'components.css must disable pulse-recording under prefers-reduced-motion');
console.log('[PASS] Skill titles, diacritics, offline guards, back-nav, a11y, and reduced-motion verified');

// 8. Content parity across all 15 Level Tests (registered teaches, listeningSection, no vosotros in es-latam)
const vosRe = /\b(vosotros|vosotras|vuestro|vuestra|vuestros|vuestras|sois|estáis|tenéis|hacéis|podéis|queréis|sabéis|habláis|coméis|vivís|vais|venís|decís|dais|veis|oís|habéis|fuisteis|tuvisteis|hicisteis|dijisteis|pudisteis|estuvisteis|hablabais|comíais|vivíais|erais|ibais|hablaréis|comeréis|viviréis|hablaríais|habléis|comáis|viváis|seáis|estéis|tengáis|hagáis|podáis|queráis|sepáis|vayáis|hablad|comed|vivid)\b/i;
for (const { dir, skillsFile } of [
    { dir: 'es-es', skillsFile: 'skills/es.json' },
    { dir: 'es-latam', skillsFile: 'skills/es.json' },
    { dir: 'hu', skillsFile: 'skills/hu.json' }
]) {
    const sk = JSON.parse(fs.readFileSync(path.join(ROOT, skillsFile), 'utf8')).skills;
    for (const lvl of ['a1', 'a2', 'b1', 'b2', 'c1']) {
        const p = path.join(ROOT, 'content', dir, 'tests', `${lvl}-test.json`);
        const d = JSON.parse(fs.readFileSync(p, 'utf8'));
        assert(d.listeningSection && Array.isArray(d.listeningSection.questions) && d.listeningSection.questions.length >= 3,
            `${dir} ${lvl}-test.json must have listeningSection with >= 3 questions`);
        for (const q of d.questions || []) {
            for (const t of q.teaches || []) {
                assert(sk[t], `${dir} ${lvl}-test.json question ${q.id} has unregistered teaches slug: ${t}`);
            }
        }
        if (dir === 'es-latam') {
            const m = JSON.stringify(d).match(vosRe);
            assert(!m, `es-latam ${lvl}-test.json contains vosotros form: ${m && m[0]}`);
        }
    }
}
console.log('[PASS] All 15 Level Tests verified: registered teaches, listening parity, zero es-latam vosotros');

console.log('\n[ALL PASS] F6 Placement Diagnostic & Level Tests regression suite.');
