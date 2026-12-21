// ==========================================================
// F14 Regression Suite: Speaking Studio, Conversation Scenarios,
// Grader Engine/Prompts/LocalGrader/Schema & Grader Worker
// ==========================================================
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '../../');
const read = rel => fs.readFileSync(path.join(rootDir, rel), 'utf8');

const LocalGrader = require(path.join(rootDir, 'engine/grader/local-grader.js'));
const { buildGraderPrompt } = require(path.join(rootDir, 'engine/grader/grader-prompt.js'));
const { validateAndCleanResult } = require(path.join(rootDir, 'engine/grader/schema.js'));
const GraderEngine = require(path.join(rootDir, 'engine/grader/grader-engine.js'));

function loadWorker(relPath, extraGlobals = {}) {
    const raw = read(relPath);
    const cjs = raw.replace(/export\s+default\s+/, 'module.exports = ');
    const m = { exports: {} };
    const keys = ['module', 'exports', 'Response', 'URL', 'AbortSignal', ...Object.keys(extraGlobals)];
    const vals = [m, m.exports, global.Response, global.URL, global.AbortSignal, ...Object.values(extraGlobals)];
    new Function(...keys, cjs)(...vals);
    return m.exports;
}

function makeReq(method, url, { origin = 'https://parlour.me.uk', body = null, headers = {} } = {}) {
    const h = Object.assign({}, headers);
    if (origin !== null) h.origin = origin;
    return {
        method,
        url,
        headers: { get: name => h[name.toLowerCase()] || h[name] || null },
        json: async () => body
    };
}

let checks = 0;
function ok(cond, msg) {
    assert(cond, msg);
    checks++;
}

(async function run() {
    console.log('--- 1. Grader Worker Hardening (F14) ---');
    const worker = loadWorker('cloudflare-worker/grader-worker.js');
    const aiEnv = {
        GRADER_IP_WINDOW_LIMIT: 2,
        AI: {
            run: async () => ({ response: '{"overallScore":85}' })
        }
    };

    // Content-Length pre-check
    const tooLargeBody = await worker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'content-length': '40000', 'cf-connecting-ip': '198.51.100.1' },
        body: { prompt: 'hi' }
    }), aiEnv);
    ok(tooLargeBody.status === 413, 'Content-Length > 32KB rejected with 413');

    // Messages validation: invalid role or empty array
    const badRole = await worker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'cf-connecting-ip': '198.51.100.2' },
        body: { messages: [{ role: 'tool', content: 'x' }] }
    }), aiEnv);
    ok(badRole.status === 400, 'Invalid message role rejected with 400');

    const tooManyMsgs = await worker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'cf-connecting-ip': '198.51.100.2' },
        body: { messages: Array.from({ length: 9 }, () => ({ role: 'user', content: 'a' })) }
    }), aiEnv);
    ok(tooManyMsgs.status === 400, 'Messages array > 8 rejected with 400');

    // Per-IP sliding window rate limit
    const r1 = await worker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'cf-connecting-ip': '198.51.100.3' },
        body: { prompt: 'Test 1' }
    }), aiEnv);
    const r2 = await worker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'cf-connecting-ip': '198.51.100.3' },
        body: { prompt: 'Test 2' }
    }), aiEnv);
    const r3 = await worker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'cf-connecting-ip': '198.51.100.3' },
        body: { prompt: 'Test 3' }
    }), aiEnv);
    ok(r1.status === 200 && r2.status === 200, 'First two requests within IP window succeed');
    ok(r3.status === 429 && (await r3.json()).code === 'RATE_LIMITED', 'Third request triggers 429 RATE_LIMITED');

    // Tightened quota error detection (token/context limit is 500, quota is 429)
    const tokenLimitEnv = {
        GRADER_IP_WINDOW_LIMIT: 10,
        AI: { run: async () => { throw new Error('Input exceeds context length limit'); } }
    };
    const tokenRes = await worker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'cf-connecting-ip': '198.51.100.4' },
        body: { prompt: 'Test' }
    }), tokenLimitEnv);
    ok(tokenRes.status === 500, 'Non-quota "context length limit" returns 500, not 429');

    // Null aiResult guard
    const nullResultEnv = {
        GRADER_IP_WINDOW_LIMIT: 10,
        AI: { run: async () => null }
    };
    const nullRes = await worker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'cf-connecting-ip': '198.51.100.5' },
        body: { prompt: 'Test' }
    }), nullResultEnv);
    ok(nullRes.status === 200, 'Null aiResult does not throw TypeError');

    // Upstream gateway sanitized error (no details leak)
    const badUpWorker = loadWorker('cloudflare-worker/grader-worker.js', {
        fetch: async () => { throw new Error('secret-upstream-token-leak'); }
    });
    const upRes = await badUpWorker.fetch(makeReq('POST', 'https://grader.test/grade', {
        headers: { 'cf-connecting-ip': '198.51.100.6' },
        body: { prompt: 'Test' }
    }), { AI_GATEWAY_URL: 'https://upstream.invalid/v1' });
    const upJson = await upRes.json();
    ok(upRes.status === 502 && !upJson.details, 'Upstream error returns 502 without leaking details');

    console.log('--- 2. LocalGrader Parity & Edge Cases (F14) ---');
    // Spanish ¿/¡ handling
    const esStats = LocalGrader.analyze('¡Hola! ¿Cómo estás?', { cefrLevel: 'A1', language: 'es-latam' });
    ok(esStats.sentenceCount === 2, `Spanish ¿/¡ splits into 2 sentences (got ${esStats.sentenceCount})`);
    ok(esStats.structuralChecks.startsWithCapital === true, 'Spanish sentence starting with ¡ counts as capitalized');

    // Empty text
    const emptyStats = LocalGrader.analyze('   ', { cefrLevel: 'A1', language: 'es-es' });
    ok(emptyStats.wordCount === 0 && emptyStats.sentenceCount === 0, 'Empty text reports 0 words and 0 sentences');

    // Hungarian agglutinative word-count scaling
    const huStats = LocalGrader.analyze('Budapesten lakom és nagyon szeretem a várost mert sok szép épület van itt és kedvesek az emberek.', { cefrLevel: 'A1', language: 'hu' });
    const esSame = LocalGrader.analyze('Budapesten lakom és nagyon szeretem a várost mert sok szép épület van itt és kedvesek az emberek.', { cefrLevel: 'A1', language: 'es-es' });
    ok(huStats.targetRange.min < esSame.targetRange.min, 'Hungarian scales CEFR min word count below Spanish');

    // Word-boundary validateTurn (no substring false-positives)
    const turnFalsePos = LocalGrader.validateTurn('iskola', { minWords: 1, targetKeywords: ['is'] });
    ok(turnFalsePos.matchedKeywords.length === 0, 'validateTurn does not false-match "is" inside "iskola"');
    const turnTruePos = LocalGrader.validateTurn('Én is jövök', { minWords: 2, targetKeywords: ['is'] });
    ok(turnTruePos.matchedKeywords.includes('is'), 'validateTurn matches whole-word "is"');

    // Empty conversation debrief returns 0 score and no fake demonstratedSkills
    const emptyConv = LocalGrader.gradeConversation([], { cefrLevel: 'A1', targetSkills: ['greetings'] });
    ok(emptyConv.overallScore === 0, 'Empty conversation returns overallScore 0');
    ok(emptyConv.demonstratedSkills.length === 0, 'Empty conversation does not fabricate demonstratedSkills');
    ok(emptyConv.dimensions && emptyConv.dimensionScores, 'gradeConversation provides both dimensions and dimensionScores');

    console.log('--- 3. GraderSchema Clamping & Clean Priorities (F14) ---');
    const nullScore = validateAndCleanResult({ overallScore: null, taskCompletion: '', feedback: { strengths: ['Good'], priorities: [] } }, { wordCount: 25, cefrLevel: 'B1' });
    ok(nullScore.overallScore === 70, `null overallScore falls back to 70 (got ${nullScore.overallScore})`);

    const decScore = validateAndCleanResult({ overallScore: 0.84, feedback: { strengths: ['Clear'], priorities: [] } }, { wordCount: 30, cefrLevel: 'B1' });
    ok(decScore.overallScore === 84, `0.84 overallScore rescales to 84 (got ${decScore.overallScore})`);
    ok(decScore.feedback.priorities.length === 0, 'Explicitly empty priorities preserved on clean >=80 response');

    console.log('--- 4. GraderPrompt Course Parity (F14) ---');
    const latamPrompt = buildGraderPrompt('A2', 'oral_production', 'Talk about food.', ['food'], 'Me gusta el jugo.', { language: 'es-latam', modality: 'oral' });
    ok(/NEVER suggest vosotros/i.test(latamPrompt), 'es-latam prompt forbids vosotros suggestions');
    const huPrompt = buildGraderPrompt('B1', 'oral_production', 'Beszélj a városodról.', ['hu-cases'], 'Budapesten élek.', { language: 'hu', modality: 'oral' });
    ok(!/adjective gender agreement/i.test(huPrompt), 'Hungarian prompt does not inject Spanish gender agreement example');
    ok(/vowel harmony/i.test(huPrompt), 'Hungarian prompt includes Hungarian-specific examples');

    console.log('--- 5. GraderEngine Empty Short-Circuit, 429 No-Retry & Single-Line Repair (F14) ---');
    let fetchCalls = 0;
    const origFetch = global.fetch;
    global.fetch = async () => {
        fetchCalls++;
        return { ok: false, status: 429, text: async () => 'QUOTA_EXHAUSTED' };
    };
    try {
        const eng = new GraderEngine({ endpoint: 'https://grader.test/grade', maxRetries: 2 });
        const emptyRes = await eng.grade('   ', { cefrLevel: 'A1', language: 'es-latam', modality: 'oral' });
        ok(emptyRes.overallScore === 0 && fetchCalls === 0, 'Empty production short-circuits without calling fetch');

        let threw429 = false;
        try {
            await eng.grade('Hola me llamo Ana y vivo en Bogotá.', { cefrLevel: 'A1', language: 'es-latam', modality: 'oral', throwOnError: true });
        } catch (e) {
            threw429 = /HTTP 429/.test(e.message);
        }
        ok(threw429 && fetchCalls === 1, `429 does not retry (fetchCalls=${fetchCalls})`);

        const repaired = eng._parseJson('{"overallScore":82,"feedback":{"strengths":["Used "hola" well"],"priorities":[]}}');
        ok(repaired.overallScore === 82, 'Single-line JSON with unescaped internal quotes parses cleanly');
    } finally {
        global.fetch = origFetch;
    }

    console.log('--- 6. Speaking Studio, Runner, Init & CSS Contracts (F14) ---');
    const runnerSrc = read('engine/drills/speaking-runner.js');
    const speakingSrc = read('engine/drills/speaking.js');
    const initSrc = read('engine/init.js');
    const cssSrc = read('styles/workshop.css');

    ok(/return\s*\{\s*render,\s*stop\s*\}/.test(runnerSrc), 'SpeakingRunner exports stop()');
    ok(/let _renderGen = 0/.test(runnerSrc), 'SpeakingRunner tracks _renderGen');
    ok(/isSnoozed:\s*true/.test(runnerSrc) && /_resolve\(false\)/.test(runnerSrc), 'SpeakingRunner snooze does not resolve true');
    ok(/lang="\$\{langAttr\}"/.test(runnerSrc), 'SpeakingRunner sets target lang attributes');
    ok(/Lang\.sttLocale\(\)/.test(runnerSrc), 'SpeakingRunner passes Lang.sttLocale() to SpeechInput');
    ok((speakingSrc.match(/Lang\.sttLocale\(\)/g) || []).length >= 2, 'SpeakingDriller passes Lang.sttLocale() to SpeechInput in production and scenarios');
    ok(!/====/.test(read('content/hu/speaking-prompts.json')), 'HU speaking-prompts.json has no stray ==== separators');

    ok(/querySelectorAll\('\[data-action="scenarios-list"\]'\)/.test(speakingSrc), 'Debrief binds ALL scenarios-list buttons');
    ok(/data-action="type-turn-reply"/.test(speakingSrc), 'Scenario conversation includes Type Your Reply fallback');
    ok(/const isReview = _scenarioPhase === SCENARIO_PHASE\.RECORDING && !_scenarioIsRecording;/.test(speakingSrc), 'Scenario review panel does not dead-end on empty transcript');
    ok(/Number\.isFinite\(secs\)/.test(speakingSrc) && /Number\.isFinite\(audio\.duration\)/.test(speakingSrc), 'Custom audio player guards Infinity WebM duration');
    ok(/UI\.diacriticsBarHtml/.test(speakingSrc) && /UI\.attachDiacriticsBar/.test(speakingSrc), 'Speaking Studio wires diacritics bar on transcript editors');
    ok(!/Lang\.contentFallback/.test(speakingSrc), 'Speaking Studio no longer falls back from es-latam to es-es prompts');
    ok(/DrillHistory\.record\('speaking-production'/.test(speakingSrc) && /DrillHistory\.record\('speaking-scenario'/.test(speakingSrc), 'Speaking Studio records DrillHistory for production and scenarios');
    ok(/document\.addEventListener\('visibilitychange'/.test(speakingSrc), 'Speaking Studio handles visibilitychange');
    ok(/function handleBack\(\)/.test(speakingSrc) && (/SpeakingDriller\.handleBack/.test(initSrc) || /Workshop\.handleBack/.test(initSrc)), 'SpeakingDriller.handleBack() wired in init.js');
    ok(/sp-offline-grading-note/.test(speakingSrc), 'Offline local-grading notice surfaced in UI');
    ok(/lang="\$\{langAttr\}"/.test(speakingSrc), 'Speaking Studio sets target lang attributes');

    ok(!/:root:not\(\[data-theme="light"\]\)\s*\.sp-audio-compare-btn/.test(cssSrc), 'Unscoped light-mode-breaking .sp-audio-compare-btn rule removed');
    ok(!/:root:not\(\[data-theme="light"\]\)\s*\.sp-coach-note-header/.test(cssSrc), 'Unscoped .sp-coach-note-header rule removed');
    ok(!/\.sp-scenario-card:hover\s*\{\s*transform:\s*translateY/.test(cssSrc), 'Hover lift removed from .sp-scenario-card');
    ok(!/\.sp-player-toggle:hover\s*\{\s*transform:\s*scale/.test(cssSrc), 'Hover scale removed from .sp-player-toggle');
    ok(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.sp-recording-dot/.test(cssSrc), 'prefers-reduced-motion disables speaking animations');

    console.log(`[ALL PASS] F14 Speaking Studio & Grader regression suite passed (${checks} checks).`);
})();
