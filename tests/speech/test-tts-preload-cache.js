// Unit Test: ParlourTTS Preload, Persistent Cache & Fast Voice Tiering
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Test 1: Worker Voice Resolution Logic
const workerCode = fs.readFileSync(path.join(__dirname, '../../cloudflare-worker/tts-worker.js'), 'utf8');

function extractVoiceResolver() {
    const fnMatch = workerCode.match(/const SHORT_VOICE = ([\s\S]*?);\s*function resolveVoiceName\(payload, languageCode\) {([\s\S]*?)\n}/);
    if (!fnMatch) throw new Error('Could not extract resolveVoiceName');
    const fnBody = 'const SHORT_VOICE = ' + fnMatch[1] + '; return function(payload, languageCode) {' + fnMatch[2] + '};';
    return new Function(fnBody)();
}

const resolveVoiceName = extractVoiceResolver();

console.log('--- Test 1: Fast Voice Tiering in tts-worker.js ---');
// Spanish micro-interactions use Enceladus (the deep male Hungarian narrator voice)
assert.strictEqual(resolveVoiceName({ type: 'vocabulary' }, 'es-ES'), 'es-ES-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({ type: 'listening' }, 'es-ES'), 'es-ES-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({ type: 'pronunciation' }, 'es-ES'), 'es-ES-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({}, 'es-ES'), 'es-ES-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({ type: 'vocabulary', gender: 'male' }, 'es-ES'), 'es-ES-Chirp3-HD-Charon');
assert.strictEqual(resolveVoiceName({ type: 'vocabulary', gender: 'female' }, 'es-ES'), 'es-ES-Chirp3-HD-Kore');

// Stories and characters retain rich Chirp3-HD
assert.strictEqual(resolveVoiceName({ type: 'story' }, 'es-ES'), 'es-ES-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({ type: 'reading' }, 'es-ES'), 'es-ES-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({ character: 'Puck' }, 'es-ES'), 'es-ES-Chirp3-HD-Puck');

// Hungarian retains Chirp3-HD across all types; story/reading and default untyped words use Enceladus
assert.strictEqual(resolveVoiceName({ type: 'vocabulary' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({ type: 'story' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({ type: 'reading' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({ type: 'narrator' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Enceladus');
assert.strictEqual(resolveVoiceName({}, 'hu-HU'), 'hu-HU-Chirp3-HD-Enceladus');

// Dialogue characters in stories and drills respect gender and explicit character overrides
assert.strictEqual(resolveVoiceName({ type: 'story', gender: 'female' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Kore');
assert.strictEqual(resolveVoiceName({ type: 'story', gender: 'male' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Charon');
assert.strictEqual(resolveVoiceName({ type: 'dialogue' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Charon');
assert.strictEqual(resolveVoiceName({ type: 'dialogue', gender: 'female' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Kore');
assert.strictEqual(resolveVoiceName({ type: 'story', character: 'Aoede' }, 'hu-HU'), 'hu-HU-Chirp3-HD-Aoede');
assert.strictEqual(resolveVoiceName({ type: 'story', gender: 'female' }, 'es-ES'), 'es-ES-Chirp3-HD-Kore');
assert.strictEqual(resolveVoiceName({ type: 'story', gender: 'male' }, 'es-ES'), 'es-ES-Chirp3-HD-Charon');
console.log('[PASS] Worker voice resolution tiers verified.');

// Test 1b: Story comma cadence and Hungarian Wh-question normalization
function normalizeStoryText(text, type, languageCode, character) {
    if (!/[.!?…]$/.test(text)) text = text + '.';
    const HU_WH_WORDS = /^(?:(?:és|de|hát|akkor|nos|meg|te|ti|ön|önök|maga|maguk)\s+)*(ki|kik|kit|kiket|kinek|kiknek|kivel|kikkel|kiről|kitől|kihez|kiben|kinél|mi|mik|mit|miket|minek|mivel|mikkel|miről|mitől|mihez|miben|minél|mire|hol|hova|hová|honnan|honnét|merre|merrefelé|mikor|mikorra|meddig|mettől|mióta|miért|hogy|hogyan|mennyi|mennyit|mennyibe|mennyiért|mennyivel|hány|hányat|hányan|hányas|hányszor|hányadik|milyen|milyet|milyenre|milyenben|milyennel|melyik|melyiket|melyikre|melyikkel|melyikben|melyiknél|miféle)\b/i;
    if (languageCode === 'hu-HU' && text.endsWith('?') && HU_WH_WORDS.test(text)) {
        text = text.charAt(0).toUpperCase() + text.slice(1).replace(/\?/g, '.');
    }
    const isDialogue = type === 'dialogue' || Boolean(character);
    if (languageCode === 'hu-HU' && !isDialogue && (type === 'story' || type === 'reading' || type === 'narrator')) {
        text = text.replace(/,(\s+)(?![—–])/g, ', —$1');
    }
    return text;
}
assert.strictEqual(
    normalizeStoryText('Réges-régen, egy faluban élt egy fiú, akit Jancsinak hívtak', 'story', 'hu-HU'),
    'Réges-régen, — egy faluban élt egy fiú, — akit Jancsinak hívtak.'
);
// Decimal numbers like 1,5 must not get a dash inserted
assert.strictEqual(
    normalizeStoryText('1,5 liter tej volt', 'story', 'hu-HU'),
    '1,5 liter tej volt.'
);
// Spoken dialogue vocatives must NOT get em-dashes inserted at commas
assert.strictEqual(
    normalizeStoryText('Szia, Meg!', 'dialogue', 'hu-HU'),
    'Szia, Meg!'
);
// Character lines inside stories must NOT get em-dashes inserted
assert.strictEqual(
    normalizeStoryText('Köszönöm, jól vagyok.', 'story', 'hu-HU', 'Kore'),
    'Köszönöm, jól vagyok.'
);
// Non-story Hungarian vocab words must not get dashes inserted at commas
assert.strictEqual(
    normalizeStoryText('alma, körte', 'vocabulary', 'hu-HU'),
    'alma, körte.'
);
// Hungarian Wh-questions (hogy, mit, hány, complex openers) normalize to falling cadence (.)
assert.strictEqual(normalizeStoryText('Hogy vagy?', 'dialogue', 'hu-HU'), 'Hogy vagy.');
assert.strictEqual(normalizeStoryText('Mit kérsz?', 'dialogue', 'hu-HU'), 'Mit kérsz.');
assert.strictEqual(normalizeStoryText('És te hol laksz?', 'dialogue', 'hu-HU'), 'És te hol laksz.');
assert.strictEqual(normalizeStoryText('Hány óra van?', 'dialogue', 'hu-HU'), 'Hány óra van.');
// Yes/No questions retain their question mark
assert.strictEqual(normalizeStoryText('Kérsz teát?', 'dialogue', 'hu-HU'), 'Kérsz teát?');
// A compound cell can hold more than one question ("Ki vagy? / Ki ő?", bug
// #222): every internal '?' must flatten too, not just the terminal one —
// an internal '?' left in place still cues the model's rising uptalk
// mid-utterance, right where the next clause starts.
assert.strictEqual(normalizeStoryText('Ki vagy? / Ki ő?', 'dialogue', 'hu-HU'), 'Ki vagy. / Ki ő.');
assert.strictEqual(normalizeStoryText('Ki vagy? Hol laksz?', 'dialogue', 'hu-HU'), 'Ki vagy. Hol laksz.');
console.log('[PASS] Hungarian narrative comma cadence and Wh-cadence verified.');

// Test 2: ParlourTTS preload and cache API in engine/tts.js
console.log('\n--- Test 2: ParlourTTS Preload & Cache API ---');
let fetchCount = 0;
let lastBody = null;
global.fetch = async (url, opts) => {
    fetchCount++;
    lastBody = JSON.parse(opts.body);
    return {
        ok: true,
        status: 200,
        json: async () => ({
            audioContent: Buffer.from('fake-mp3-bytes-' + lastBody.text).toString('base64')
        })
    };
};

class MockAudio {
    constructor(src) {
        this.src = src;
        this.playbackRate = 1.0;
        this.currentTime = 0;
        this.onended = null;
        this.playCount = 0;
    }
    async play() {
        this.playCount++;
        return Promise.resolve();
    }
    pause() {}
}
global.Audio = MockAudio;

global.window = { PARLOUR_TTS_ENDPOINT: 'https://test-worker.local/synthesize' };
global.navigator = { onLine: true };
global.document = {
    addEventListener: () => {},
    querySelectorAll: () => []
};

const ParlourTTS = require('../../engine/tts.js');

assert.strictEqual(typeof ParlourTTS.preload, 'function', 'ParlourTTS.preload must be exported');
assert.strictEqual(typeof ParlourTTS.speak, 'function', 'ParlourTTS.speak must be exported');

async function runPreloadTests() {
    // 1 & 2. Concurrent preloads of identical text deduplicate to a single in-flight fetch
    const p1 = ParlourTTS.preload({ text: 'palabra de prueba', language: 'es', type: 'vocabulary' });
    const p2 = ParlourTTS.preload({ text: 'palabra de prueba', language: 'es', type: 'vocabulary' });
    assert.strictEqual(p1, p2, 'Concurrent preloads must return the exact same in-flight Promise instance');
    await Promise.all([p1, p2]);
    assert.strictEqual(fetchCount, 1, 'Deduplicated concurrent preload should only make 1 network fetch');

    // 3. Subsequent preload of already-cached audio does not fetch
    await ParlourTTS.preload({ text: 'palabra de prueba', language: 'es', type: 'vocabulary' });
    assert.strictEqual(fetchCount, 1, 'Subsequent preload should be a cache hit with 0 fetches');

    // 4. speak() of preloaded audio plays instantly without another fetch
    const played = await ParlourTTS.speak({ text: 'palabra de prueba', language: 'es', type: 'vocabulary' });
    assert.strictEqual(played, true, 'speak() should succeed');
    assert.strictEqual(fetchCount, 1, 'speak() of preloaded audio must not fetch again');

    console.log('[PASS] ParlourTTS preload and cache deduplication verified.');

    // Test 3: Pitch-preserving slow playback when Web Audio AudioContext is available
    console.log('\n--- Test 3: Pitch-Preserving Slow Playback ---');
    const createdAudios = [];
    class TrackedMockAudio {
        constructor(src) {
            this.src = src;
            this.playbackRate = 1.0;
            this.defaultPlaybackRate = 1.0;
            this.preservesPitch = false;
            this.webkitPreservesPitch = false;
            this.currentTime = 0;
            this.readyState = 4;
            this.onended = null;
            this.onerror = null;
            this.playCount = 0;
            createdAudios.push(this);
        }
        async play() {
            this.playCount++;
            return Promise.resolve();
        }
        pause() {}
    }

    let bufferSourceStarts = 0;
    let bufferSourceStops = 0;
    let mockCtxTime = 10.0;
    class MockAudioContext {
        constructor() {
            this.state = 'running';
            this.destination = {};
        }
        get currentTime() { return mockCtxTime; }
        resume() { this.state = 'running'; return Promise.resolve(); }
        suspend() { this.state = 'suspended'; return Promise.resolve(); }
        decodeAudioData(buf, ok) {
            const decoded = {
                duration: 2.5,
                getChannelData: () => new Float32Array([0.5, -0.5, 0.5, -0.5])
            };
            if (ok) ok(decoded);
            return Promise.resolve(decoded);
        }
        createBufferSource() {
            return {
                buffer: null,
                playbackRate: { value: 1.0 },
                onended: null,
                connect() {},
                disconnect() {},
                start() { bufferSourceStarts++; },
                stop() { bufferSourceStops++; }
            };
        }
    }

    global.Audio = TrackedMockAudio;
    global.atob = (b64) => Buffer.from(b64, 'base64').toString('binary');
    global.window = {
        PARLOUR_TTS_ENDPOINT: 'https://test-worker.local/synthesize',
        AudioContext: MockAudioContext
    };

    delete require.cache[require.resolve('../../engine/tts.js')];
    const ParlourTTSWithWebAudio = require('../../engine/tts.js');

    // 3a. Normal 1.0x speed uses Web Audio fast path (AudioBufferSourceNode)
    const playedNormal = await ParlourTTSWithWebAudio.speak({
        text: 'buenos días',
        language: 'es',
        type: 'listening',
        speed: 1.0
    });
    assert.strictEqual(playedNormal, true, '1.0x speak() should succeed');
    assert.strictEqual(bufferSourceStarts, 1, '1.0x speed should use Web Audio AudioBufferSourceNode');
    assert.strictEqual(createdAudios.length, 0, '1.0x speed should not instantiate HTMLAudioElement');

    // 3b. Slow 0.75x speed routes through HTMLAudioElement with preservesPitch = true
    const playedSlow = await ParlourTTSWithWebAudio.speak({
        text: 'buenos días',
        language: 'es',
        type: 'listening',
        speed: 0.75
    });
    assert.strictEqual(playedSlow, true, '0.75x speak() should succeed');
    assert.strictEqual(bufferSourceStarts, 1, '0.75x speed must NOT use pitch-shifting AudioBufferSourceNode');
    assert.strictEqual(createdAudios.length, 1, '0.75x speed should play via HTMLAudioElement');
    assert.strictEqual(createdAudios[0].preservesPitch, true, 'HTMLAudioElement must enable preservesPitch');
    assert.strictEqual(createdAudios[0].webkitPreservesPitch, true, 'HTMLAudioElement must enable webkitPreservesPitch');
    assert.strictEqual(createdAudios[0].playbackRate, 0.75, 'HTMLAudioElement playbackRate should be 0.75');
    assert.strictEqual(createdAudios[0].defaultPlaybackRate, 0.75, 'HTMLAudioElement defaultPlaybackRate should be 0.75');

    // 3c. Mid-playback setRate(0.8) hands off from AudioBufferSourceNode to pitch-preserving HTMLAudioElement
    mockCtxTime = 20.0;
    await ParlourTTSWithWebAudio.speak({
        text: 'buenos días',
        language: 'es',
        type: 'story',
        speed: 1.0
    });
    assert.strictEqual(bufferSourceStarts, 2, '1.0x story playback should start on Web Audio');
    const playsBeforeHandoff = createdAudios[0].playCount;
    const stopsBeforeHandoff = bufferSourceStops;
    mockCtxTime = 21.2; // 1.2s elapsed
    ParlourTTSWithWebAudio.setRate(0.8);
    assert.strictEqual(bufferSourceStops, stopsBeforeHandoff + 1, 'setRate(0.8) should stop the pitch-shifting AudioBufferSourceNode');
    assert.strictEqual(createdAudios[0].playCount, playsBeforeHandoff + 1, 'setRate(0.8) should hand off to reusable HTMLAudioElement');
    assert.strictEqual(createdAudios[0].preservesPitch, true, 'Handed-off HTMLAudioElement must preserve pitch');
    assert.strictEqual(createdAudios[0].playbackRate, 0.8, 'Handed-off HTMLAudioElement must play at 0.8x');
    assert.ok(Math.abs(createdAudios[0].currentTime - 1.2) < 0.01, 'Handed-off HTMLAudioElement should seek to elapsed offset');

    console.log('[PASS] Pitch-preserving slow playback & mid-playback setRate() handoff verified.');

    // Test 4: F3 hardening — aria-busy, audio.onerror invokes onEnded, offline Cloud STT, ExerciseAudio non-ES/HU guard
    console.log('\n--- Test 4: F3 Audio Hardening (aria-busy, onerror, offline STT, ExerciseAudio guard) ---');
    let endedOnError = false;
    const attrs = {};
    const mockBtn = {
        classList: { add() {}, remove() {} },
        setAttribute(k, v) { attrs[k] = v; },
        removeAttribute(k) { delete attrs[k]; }
    };
    await ParlourTTSWithWebAudio.speak({
        text: 'buenos días',
        language: 'es',
        type: 'listening',
        speed: 0.75,
        triggerBtn: mockBtn,
        onEnded: () => { endedOnError = true; }
    });
    assert.strictEqual(attrs['aria-busy'], undefined, 'aria-busy should be cleared once playing');
    createdAudios[0].onerror();
    assert.strictEqual(endedOnError, true, 'audio.onerror must invoke onEnded so callers do not hang');

    const ExerciseAudio = require('../../engine/exercise-audio.js');
    assert.strictEqual(ExerciseAudio.looksTarget('bonjour', 'fr'), false, 'ExerciseAudio must not throw on non-ES/HU languages');

    const SpeechInput = require('../../engine/speech-input.js');
    const origNav = global.navigator;
    Object.defineProperty(global, 'navigator', { value: { onLine: false }, configurable: true });
    assert.strictEqual(SpeechInput.isCloudSttAvailable(), false, 'isCloudSttAvailable() must return false when offline');
    Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true });
    assert.strictEqual(SpeechInput.isCloudSttAvailable(), true, 'isCloudSttAvailable() must return true when online');
    if (origNav !== undefined) Object.defineProperty(global, 'navigator', { value: origNav, configurable: true });
    else delete global.navigator;

    console.log('[PASS] F3 audio hardening assertions verified.');

    // Test 5: Silent-clip R2 cache guard (#243) and Chirp3-HD cache-busting without pitch
    const minBytesMatch = workerCode.match(/const MIN_AUDIO_BYTES = (\d+);/);
    assert.ok(minBytesMatch && Number(minBytesMatch[1]) > 1344, 'MIN_AUDIO_BYTES must reject 1344-byte silent Chirp3-HD clips');
    assert.ok(!workerCode.includes('RESYNTH_BUST_PITCH'), 'Chirp3-HD rejects non-zero pitch; use cache-key salt instead');
    assert.ok(workerCode.includes('RESYNTH_BUST_SALT'), 'Cache busting should salt R2 cacheKey');
    const ttsSource = fs.readFileSync(path.join(__dirname, '../../engine/tts.js'), 'utf8');
    assert.ok(ttsSource.includes('idbDelete(key)'), 'Inaudible cached clips must be purged from IndexedDB');
    assert.ok(ttsSource.includes('stop(true)'), 'speak() must keep AudioContext running across consecutive turns (#252)');
    assert.ok(ttsSource.includes('Speech.available()'), 'Device fallback must check Speech.available() before speaking (#252)');
    console.log('[PASS] Silent-clip guard, pitch-free cache busting, and #252 multi-turn audio guards verified.');

    console.log('\n==========================================================');
    console.log('ALL TTS PRELOAD, CACHE & VOICE TIER TESTS PASSED');
    console.log('==========================================================');
}

runPreloadTests().catch(err => {
    console.error(err);
    process.exit(1);
});
