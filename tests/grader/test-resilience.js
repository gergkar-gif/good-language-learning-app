// ============================================
// RESILIENCE, JSON REPAIR & FALLBACK TESTS
// ============================================
const assert = require('assert');
const { GraderEngine, GraderSchema, LocalGrader } = require('../../engine/grader');

async function testJsonRepair() {
    console.log('\n--- Testing JSON Repair & Sanitization ---');
    const engine = new GraderEngine();

    // 1. Markdown fences
    const fenced = '```json\n{"overallScore": 85, "taskCompletion": 0.9, "dimensions": {"grammar": 0.85, "vocabulary": 0.8, "coherence": 0.8, "complexity": 0.8, "naturalness": 0.8}, "errors": [], "demonstratedSkills": [], "weakSkills": [], "feedback": {"strengths": ["Good"], "priorities": ["Keep going"]}}\n```';
    const parsed1 = engine._parseJson(fenced);
    assert.strictEqual(parsed1.overallScore, 85, 'Should strip markdown fences');
    console.log('✓ Markdown fence stripping');

    // 2. Extraneous conversational text before and after JSON
    const surrounded = 'Here is your evaluation report:\n{"overallScore": 76, "taskCompletion": 0.8, "dimensions": {"grammar": 0.75, "vocabulary": 0.8, "coherence": 0.8, "complexity": 0.7, "naturalness": 0.75}, "errors": [], "demonstratedSkills": [], "weakSkills": [], "feedback": {"strengths": ["Solid"], "priorities": ["Practice"]}}\nI hope this helps your studies!';
    const parsed2 = engine._parseJson(surrounded);
    assert.strictEqual(parsed2.overallScore, 76, 'Should extract outermost JSON braces');
    console.log('✓ Conversational prose stripping (outer brace extraction)');

    // 3. Trailing commas in arrays and objects
    const trailingCommas = '{"overallScore": 90, "taskCompletion": 0.95, "dimensions": {"grammar": 0.9, "vocabulary": 0.9, "coherence": 0.9, "complexity": 0.9, "naturalness": 0.9, }, "errors": [], "demonstratedSkills": ["skill1", ], "weakSkills": [], "feedback": {"strengths": ["Accurate", ], "priorities": ["None", ], }, }';
    const parsed3 = engine._parseJson(trailingCommas);
    assert.strictEqual(parsed3.overallScore, 90, 'Should clean trailing commas');
    console.log('✓ Trailing comma repair');

    // 4. Unescaped double quotes inside JSON string values
    const unescapedQuotes = '{\n  "overallScore": 82,\n  "taskCompletion": 0.9,\n  "dimensions": {"grammar": 0.8, "vocabulary": 0.8, "coherence": 0.9, "complexity": 0.7, "naturalness": 0.9},\n  "errors": [\n    {\n      "category": "grammar",\n      "severity": "minor",\n      "text": "me llamo Juan",\n      "explanation": "In Spanish, the verb "llamar" is used with the preposition "a" when referring to oneself.",\n      "skillId": null\n    }\n  ],\n  "demonstratedSkills": [],\n  "weakSkills": [],\n  "feedback": {\n    "strengths": ["You said "bueno" naturally."],\n    "priorities": ["Practice more."]\n  }\n}';
    const parsed4 = engine._parseJson(unescapedQuotes);
    assert.strictEqual(parsed4.overallScore, 82, 'Should repair unescaped quotes');
    assert.strictEqual(parsed4.errors[0].explanation, "In Spanish, the verb 'llamar' is used with the preposition 'a' when referring to oneself.", 'Should sanitize inner quotes to single quotes');
    assert.strictEqual(parsed4.feedback.strengths[0], "You said 'bueno' naturally.", 'Should sanitize array inner quotes');
    console.log('✓ Unescaped internal double quote repair in string values');

    // 4b. Single-quoted JSON string values (e.g. Mistral outputting 'Esto es el coche')
    const singleQuotedValues = '{\n  "overallScore": 82,\n  "taskCompletion": 0.9,\n  "dimensions": {"grammar": 0.8, "vocabulary": 0.8, "coherence": 0.9, "complexity": 0.7, "naturalness": 0.9},\n  "errors": [\n    {\n      "category": "grammar",\n      "severity": "minor",\n      "text": \'Esto es el coche\',\n      "explanation": "The demonstrative \'esto\' should agree with \'coche\'.",\n      "skillId": "demonstratives"\n    },\n    {\n      "category": "spelling",\n      "severity": "minor",\n      "text": \'don\\\'t use "pantilla"\',\n      "explanation": "Use "pantalla" instead.",\n      "skillId": null\n    }\n  ],\n  "demonstratedSkills": [],\n  "weakSkills": [],\n  "feedback": {"strengths": ["Clear"], "priorities": ["Check spelling"]}\n}';
    const parsed4b = engine._parseJson(singleQuotedValues);
    assert.strictEqual(parsed4b.overallScore, 82, 'Should repair single-quoted JSON values');
    assert.strictEqual(parsed4b.errors[0].text, 'Esto es el coche');
    assert.strictEqual(parsed4b.errors[0].explanation, "The demonstrative 'esto' should agree with 'coche'.", 'Should preserve single quotes inside double-quoted strings');
    assert.strictEqual(parsed4b.errors[1].text, 'don\'t use "pantilla"', 'Should escape internal double quotes and unescape apostrophes');
    console.log('✓ Single-quoted JSON string value repair');

    // 5. Already-parsed object (Cloudflare Workers AI auto-parses JSON responses for some models)
    const preParsedObj = {
        overallScore: 85,
        taskCompletion: 1,
        dimensionScores: { taskCompletion: 1, grammar: 1, vocabulary: 0.9, complexity: 0.8, coherence: 1, naturalness: 0.9 },
        demonstratedSkills: [{ skillId: 'written_interaction', confidence: 1 }],
        weakSkills: [],
        errors: [],
        feedback: { strengths: ['Clear and polite'], priorities: [] }
    };
    const parsed5 = engine._parseJson(preParsedObj);
    assert.strictEqual(parsed5.overallScore, 85, 'Should accept already-parsed object in _parseJson');

    const origFetch = global.fetch;
    try {
        global.fetch = async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                model: '@cf/mistralai/mistral-small-3.1-24b-instruct',
                choices: [{ message: { role: 'assistant', content: preParsedObj } }]
            })
        });
        const liveEngine = new GraderEngine({ endpoint: 'https://parlour-grader.gergkar.workers.dev/grade', maxRetries: 0 });
        const graded = await liveEngine.grade('Hola, quiero un café con leche, por favor.', {
            cefrLevel: 'A1',
            taskType: 'written_exchange',
            language: 'es',
            modality: 'written'
        });
        assert.strictEqual(graded.aiEvaluated, true, 'Should mark AI evaluation as succeeded when worker returns object content');
        assert.strictEqual(graded.overallScore, 85, 'Should preserve overallScore from object content');
        assert.strictEqual(graded.feedback.strengths[0], 'Clear and polite', 'Should preserve strengths from object content');
    } finally {
        global.fetch = origFetch;
    }
    console.log('✓ Already-parsed object in choices[0].message.content (Workers AI)');
}

async function testSchemaSanitization() {
    console.log('\n--- Testing Schema Normalization & Clamping ---');

    // Score clamping
    const rawOutlier = {
        overallScore: 145, // > 100
        taskCompletion: 1.8, // > 1.0
        dimensions: {
            grammar: -0.5, // < 0
            vocabulary: 0.85,
            coherence: 0.9,
            complexity: 0.8,
            naturalness: 0.8
        },
        errors: [
            { category: 'grammar', text: 'algo', explanation: 'error expl', severity: 'critical', skillId: 'ser' }
        ],
        demonstratedSkills: ['contrast_connectors'], // raw string instead of object
        weakSkills: [{ skillId: 'past_tense', confidence: 0.7 }],
        feedback: {
            strengths: ['Great vocabulary'],
            priorities: ['Review past tense']
        }
    };

    const cleaned = GraderSchema.validateAndCleanResult(rawOutlier);
    assert.strictEqual(cleaned.overallScore, 100, 'Score should clamp to 100');
    assert.strictEqual(cleaned.taskCompletion, 1.0, 'Task completion should clamp to 1.0');
    assert.strictEqual(cleaned.dimensions.grammar, 0.0, 'Dimension should clamp to 0.0');
    assert.strictEqual(cleaned.errors[0].severity, 'major', 'Critical severity should normalize to major');
    assert.strictEqual(cleaned.demonstratedSkills[0].skillId, 'contrast_connectors', 'String skill should normalize to object');
    assert.strictEqual(cleaned.demonstratedSkills[0].confidence, 0.8, 'Default confidence should be set');
    console.log('✓ Score clamping, severity normalization, and skill array normalization');

    // Degenerate self-identical hallucinations, repeated sentences, and duplicate cards should be cleaned
    const rawDegenerate = {
        overallScore: 80,
        taskCompletion: 0.9,
        dimensions: { grammar: 0.8, vocabulary: 0.8, coherence: 0.8, complexity: 0.8, naturalness: 0.8 },
        errors: [
            { category: 'grammar', text: 'un jugo', explanation: 'Use `un` instead of `un` before `jugo` because it starts with a consonant', severity: 'minor' },
            { category: 'grammar', text: 'az egész hét az autókat hajtanak', explanation: "The verb 'hajt' should be in the third-person plural present tense 'hajtanak' to match the subject 'az autókat'. The learner used the present tense 'hajtanak' instead of the present tense 'hajtanak'.", severity: 'moderate' },
            { category: 'spelling', text: 'a városomban', explanation: "The correct spelling is 'a városomban' should be 'a városomban'.", severity: 'minor' },
            { category: 'grammar', text: 'un jugo', explanation: 'Use `una` instead of `un` before `naranja` for gender agreement', severity: 'minor' },
            { category: 'grammar', text: 'un jugo', explanation: 'Use `una` instead of `un` before `naranja` for gender agreement', severity: 'minor' },
            { category: 'spelling', text: 'ayer hablo', explanation: "Use 'habló' instead of 'hablo' for the preterite. Use 'habló' instead of 'hablo' for the preterite.", severity: 'minor' }
        ],
        demonstratedSkills: [],
        weakSkills: [],
        feedback: {
            strengths: ['Good communication'],
            priorities: ["Use `es` instead of `es` here", 'Vary sentence structure more']
        }
    };
    const cleanedDegenerate = GraderSchema.validateAndCleanResult(rawDegenerate);
    assert.strictEqual(cleanedDegenerate.errors.length, 2, 'Degenerate corrections and duplicate error cards should be dropped');
    assert.strictEqual(cleanedDegenerate.errors[0].explanation, 'Use `una` instead of `un` before `naranja` for gender agreement', 'Genuine correction should survive');
    assert.strictEqual(cleanedDegenerate.errors[1].explanation, "Use 'habló' instead of 'hablo' for the preterite.", 'Accent correction should survive and repeated sentences should collapse');
    assert.strictEqual(cleanedDegenerate.feedback.priorities.length, 1, 'Degenerate priority should be dropped');
    assert.strictEqual(cleanedDegenerate.feedback.priorities[0], 'Vary sentence structure more', 'Genuine priority should survive');
    console.log('✓ Degenerate self-identical corrections, repeated sentences, and duplicate cards cleaned');
}

async function testOfflineFallback() {
    console.log('\n--- Testing Graceful Local Fallback ---');
    const local = LocalGrader.analyze('Esta es una prueba rápida de producción escrita en español para verificar las métricas locales.', { cefrLevel: 'A2' });

    assert.ok(local.wordCount > 10, 'Word count computed');
    assert.ok(local.sentenceCount >= 1, 'Sentence count computed');
    assert.ok(local.avgSentenceLength > 0, 'Average sentence length computed');
    assert.strictEqual(local.structuralChecks.startsWithCapital, true, 'Capitalization check works');
    assert.strictEqual(local.structuralChecks.endsWithPunctuation, true, 'Ending punctuation check works');
    console.log('✓ LocalGrader deterministic metrics verify cleanly');

    const engine = new GraderEngine({ endpoint: 'http://127.0.0.1:9999/unreachable' });
    const fallback = engine._fallbackAssessment('Texto de prueba...', 'B1', local, 'Connection refused');

    assert.strictEqual(fallback.aiEvaluated, false, 'aiEvaluated should be false in fallback');
    assert.strictEqual(fallback.offline, true, 'offline should be true in fallback');
    assert.ok(typeof fallback.overallScore === 'number', 'Fallback includes overall score');
    assert.ok(fallback.feedback.strengths.length > 0, 'Fallback provides constructive feedback');
    console.log('✓ Fallback assessment generates complete, safe object without crashing');
}

async function main() {
    await testJsonRepair();
    await testSchemaSanitization();
    await testOfflineFallback();
    console.log('\n[SUCCESS] All resilience and sanitization tests passed.');
}

main()
    .then(() => process.exit(0))
    .catch(err => {
        console.error('\n[FAILURE] Resilience test failed:', err);
        process.exit(1);
    });
