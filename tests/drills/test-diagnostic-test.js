// ============================================
// TEST SUITE: CEFR LEVEL DIAGNOSTIC TEST
// ============================================
// Verifies:
// 1. Content schema and validity for ES and HU diagnostic tests
// 2. Absence of emojis (Parlour constructivist design principle)
// 3. Pedagogical preface text & communication-first philosophy
// 4. Adaptive placement ladder logic (A1 -> A2 -> B1 -> B2 placement)
// 5. Open-ended level extensibility (e.g., adding B2 / C1 dynamically)
// 6. Preceding level completion logic on placement acceptance

const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('=== Running CEFR Diagnostic Test Suite ===\n');

// Helper to detect emojis
const EMOJI_REGEX = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

// 1. Test Content Validation (all 3 courses: es-es, es-latam, hu)
const courses = [
    { dir: 'es-es', expectedLang: 'es' },
    { dir: 'es-latam', expectedLang: 'es' },
    { dir: 'hu', expectedLang: 'hu' }
];
const testData = {};

for (const { dir, expectedLang } of courses) {
    const filePath = path.join(__dirname, `../../content/${dir}/tests/diagnostic-test.json`);
    assert(fs.existsSync(filePath), `diagnostic-test.json must exist for ${dir}`);
    
    const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    testData[dir] = content;
    
    assert(content.language === expectedLang, `${dir}: language should match ${expectedLang}`);
    assert(Array.isArray(content.tiers), `${dir}: tiers should be an array`);
    assert(content.tiers.length >= 3, `${dir}: should have at least A1, A2, B1 tiers`);
    
    content.tiers.forEach((tier, tIdx) => {
        assert(tier.level, `${dir}: tier ${tIdx} missing level`);
        assert(tier.name, `${dir}: tier ${tIdx} missing name`);
        assert(Array.isArray(tier.questions), `${dir}: tier ${tier.level} questions should be array`);
        assert(tier.questions.length >= 5, `${dir}: tier ${tier.level} should have at least 5 questions`);
        
        tier.questions.forEach((q, qIdx) => {
            assert(q.id, `${dir} ${tier.level} Q${qIdx}: missing id`);
            assert(q.sentence, `${dir} ${tier.level} Q${qIdx}: missing sentence`);
            // Emoji check
            assert(!EMOJI_REGEX.test(q.sentence), `${dir} ${tier.level} Q${qIdx}: sentence must not contain emojis`);

            // Open-production questions (graded against answer/altAnswers in engine/diagnostic.js)
            if (q.type === 'text-input') {
                assert(typeof q.answer === 'string' && q.answer.trim(), `${dir} ${tier.level} Q${qIdx}: text-input needs an answer`);
                assert(!q.altAnswers || Array.isArray(q.altAnswers), `${dir} ${tier.level} Q${qIdx}: altAnswers should be array`);
                return;
            }

            assert(Array.isArray(q.options), `${dir} ${tier.level} Q${qIdx}: options should be array`);
            assert(q.options.length >= 3, `${dir} ${tier.level} Q${qIdx}: should have at least 3 options`);
            assert(typeof q.correct === 'number', `${dir} ${tier.level} Q${qIdx}: correct must be a number`);
            assert(q.correct >= 0 && q.correct < q.options.length, `${dir} ${tier.level} Q${qIdx}: correct index out of bounds`);
            q.options.forEach((opt, oIdx) => {
                assert(!EMOJI_REGEX.test(opt), `${dir} ${tier.level} Q${qIdx} Opt ${oIdx}: option must not contain emojis`);
            });
        });
    });
    console.log(`[PASS] Content schema & emoji validation passed for ${dir.toUpperCase()}`);
}

// 2. Engine Verification: File inspection
const enginePath = path.join(__dirname, '../../engine/diagnostic.js');
assert(fs.existsSync(enginePath), 'engine/diagnostic.js must exist');
const engineSource = fs.readFileSync(enginePath, 'utf8');

// Check for zero emojis in engine source
assert(!EMOJI_REGEX.test(engineSource), 'engine/diagnostic.js must contain zero emojis');
console.log('[PASS] Zero emojis in engine/diagnostic.js verified');

// Check pedagogical preface quote in engine
// The quote lives in a wrapped header comment — collapse line breaks and "//" markers first
const engineProse = engineSource.replace(/\s*\r?\n\s*\/\/\s*/g, ' ');
assert(engineProse.includes('we are not doing language learning to finish a course, but to actually be able to communicate') ||
       engineProse.includes('we do not learn a language merely to finish a course, but to actually be able to communicate'),
       'Engine must contain the pedagogical preface statement about learning to communicate');
console.log('[PASS] Pedagogical philosophy quote present in engine');

// 3. Adaptive Placement Ladder Logic (tested against the real engine)
const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1'];
const Engine = require('../../engine/diagnostic.js');

// Case A: Fails A1 tier -> placed into A1
const resA = [{ level: 'A1', passed: false, correct: 2, total: 12 }];
assert.strictEqual(Engine._determinePlacement(resA), 'A1', 'Failing A1 should place into A1');

// Case B: Passes A1, fails A2 -> placed into A2
const resB = [
    { level: 'A1', passed: true, correct: 11, total: 12 },
    { level: 'A2', passed: false, correct: 4, total: 12 }
];
assert.strictEqual(Engine._determinePlacement(resB), 'A2', 'Passing A1 and failing A2 should place into A2');

// Case C: Passes A1+A2, fails B1 -> placed into B1
const resC = [
    { level: 'A1', passed: true, correct: 11, total: 12 },
    { level: 'A2', passed: true, correct: 11, total: 12 },
    { level: 'B1', passed: false, correct: 5, total: 12 }
];
assert.strictEqual(Engine._determinePlacement(resC), 'B1', 'Passing A1+A2 and failing B1 should place into B1');

// Case D: Passes A1+A2+B1 -> placed into B2
const resD = [
    { level: 'A1', passed: true, correct: 12, total: 12 },
    { level: 'A2', passed: true, correct: 12, total: 12 },
    { level: 'B1', passed: true, correct: 10, total: 12 }
];
assert.strictEqual(Engine._determinePlacement(resD), 'B2', 'Passing A1, A2, B1 should place into B2');
console.log('[PASS] Placement ladder logic correctly resolves A1, A2, B1, and B2 placements (real engine)');

// 3b. "Nearly there" band, run against the real engine: a borderline score on
// the first missed tier places one level up; a plain miss does not.
assert.strictEqual(Engine._determinePlacement([{ level: 'A1', passed: false, borderline: true }]), 'A2',
    'Borderline A1 should place into A2');
assert.strictEqual(Engine._determinePlacement([{ level: 'A1', passed: false, borderline: false }]), 'A1',
    'Clear miss on A1 should place into A1');
assert.strictEqual(Engine._determinePlacement([
    { level: 'A1', passed: true },
    { level: 'A2', passed: false, borderline: true }
]), 'B1', 'Passing A1 and borderline A2 should place into B1');
console.log('[PASS] Borderline band places one level up, clear misses do not');

// 4. Future Extensibility: Passing B2 places into C1
const resExt = [
    { level: 'A1', passed: true },
    { level: 'A2', passed: true },
    { level: 'B1', passed: true },
    { level: 'B2', passed: true }
];
assert.strictEqual(Engine._determinePlacement(resExt), 'C1', 'Passing B2 tier should place into C1');
console.log('[PASS] Extensibility: Passing B2 tier places cleared learner into C1 (real engine)');

// 5. Preceding levels resolution for jump-ahead
function getPrecedingLevels(placedLevel) {
    const idx = LEVEL_ORDER.indexOf(placedLevel.toUpperCase());
    return idx > 0 ? LEVEL_ORDER.slice(0, idx) : [];
}

assert.deepStrictEqual(getPrecedingLevels('A1'), []);
assert.deepStrictEqual(getPrecedingLevels('A2'), ['A1']);
assert.deepStrictEqual(getPrecedingLevels('B1'), ['A1', 'A2']);
assert.deepStrictEqual(getPrecedingLevels('B2'), ['A1', 'A2', 'B1']);
console.log('[PASS] Preceding levels for jump-ahead calculated accurately');

// 6. Language Selection Prior to Diagnostic
const homeSource = fs.readFileSync(path.join(__dirname, '../../engine/home.js'), 'utf8');
assert(homeSource.includes('data-welcome-language'), 'First-open welcome screen must let the learner choose a target language');
assert(!engineSource.includes('data-diag-lang'), 'The course is chosen on the first-open screen, not in the diagnostic preface');
console.log('[PASS] Language selection verified on first-open welcome screen, not the Diagnostic Preface');

console.log('\nAll CEFR Diagnostic Test Suite checks PASSED successfully!');
