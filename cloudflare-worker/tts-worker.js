// ============================================
// CLOUDFLARE GOOGLE TTS PROXY WORKER
// ============================================
// Zero-dependency production Google Cloud Text-to-Speech proxy for Parlour.
// Keeps GOOGLE_TTS_API_KEY secure in Cloudflare Worker secrets.
//
// Deploy via Cloudflare Dashboard (Workers & Pages -> Create -> paste this in)
// or via Wrangler CLI. Add GOOGLE_TTS_API_KEY in Worker Settings -> Variables & Secrets
// (`wrangler secret put GOOGLE_TTS_API_KEY`), from a GCP project with the
// Cloud Text-to-Speech API enabled and billing linked.
//
// Audio is content-addressed and cached permanently in an R2 bucket bound as
// TTS_CACHE: lesson text is fixed, so almost every synthesis after the first
// is a repeat across learners and sessions. A cache hit skips Google TTS
// entirely. Bind an R2 bucket named TTS_CACHE in Worker Settings -> Bindings
// (see CLOUDFLARE_TTS_SETUP.md for the full walkthrough).

const ALLOWED_ORIGINS = [
    'https://gergkar-gif.github.io',
    'https://parlour.me.uk',
    'http://localhost:8131',
    'http://localhost:8000',
    'http://127.0.0.1:8000'
];

const MAX_TEXT_CHARS = 3000;
const DEFAULT_DAILY_CHAR_CAP = 30000;
// Per-visitor share of the global cap above, so one client (a script faking
// the Origin header, or a runaway loop) can't spend the whole day's budget
// and leave every other learner without new audio. Only cache misses count:
// lesson text is fixed, so a learner walking existing content barely touches
// it. Override with the TTS_PER_IP_DAILY_CHAR_CAP variable.
const DEFAULT_PER_IP_DAILY_CHAR_CAP = 8000;

function isAllowedOrigin(origin) {
    if (!origin) return false;
    if (ALLOWED_ORIGINS.includes(origin)) return true;
    return /^(https?|capacitor):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsHeaders(origin) {
    return {
        'Access-Control-Allow-Origin': isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0],
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Vary': 'Origin'
    };
}

function json(data, status, cors) {
    const headers = Object.assign({
        'Content-Type': 'application/json',
        'Cache-Control': status === 200 ? 'public, max-age=31536000, immutable' : 'no-store'
    }, cors);
    return new Response(JSON.stringify(data), {
        status: status || 200,
        headers
    });
}

const LANGUAGE_CODE = { en: 'en-US', es: 'es-ES', hu: 'hu-HU', fr: 'fr-FR', it: 'it-IT', pl: 'pl-PL', cs: 'cs-CZ', sk: 'sk-SK' };

// Chirp3-HD voice names are used for Spanish and Hungarian alike. Enceladus (deep
// male) is the main voice for both: words, drills and readings. English short-form uses Neural2.
const SHORT_VOICE = {
    male: 'Charon',        // firm, deep — default dialogue/character voice
    female: 'Kore',        // firm — default dialogue/character voice
    dialogue: 'Charon',    // default dialogue voice when gender unspecified
    narrator: 'Sulafat',   // warm, steady — stories and long reading passages
    reading: 'Sulafat',
    vocabulary: 'Enceladus', // deep male — the main course voice
    listening: 'Enceladus',
    pronunciation: 'Enceladus',
    example: 'Despina',    // smooth
    instruction: 'Achird'  // friendly — reads as the app talking to you, not the language
};

function resolveVoiceName(payload, languageCode) {
    if (payload.voiceName) return payload.voiceName; // full override, e.g. a specific test voice

    // If a named story character is specified, preserve the distinct Chirp3-HD character voice
    if (payload.character) {
        return `${languageCode}-Chirp3-HD-${payload.character}`;
    }

    // Story narration and reading passages use rich multi-voice Chirp3-HD
    const isLongForm = payload.type === 'story' || payload.type === 'reading';

    // Spanish: Enceladus for everything without an explicit dialogue gender (words, drills, readings)
    if (languageCode === 'es-ES' && !SHORT_VOICE[payload.gender]) {
        return 'es-ES-Chirp3-HD-Enceladus';
    }

    if (languageCode === 'en-US' && !isLongForm) {
        if (payload.gender === 'male') return 'en-US-Neural2-D';
        return 'en-US-Neural2-F';
    }

    // Hungarian: Enceladus for story/reading narration and words (via SHORT_VOICE); dialogue genders and other types use SHORT_VOICE table
    if (languageCode === 'hu-HU') {
        if (payload.gender && SHORT_VOICE[payload.gender]) {
            return `hu-HU-Chirp3-HD-${SHORT_VOICE[payload.gender]}`;
        }
        if (isLongForm || payload.type === 'narrator') return 'hu-HU-Chirp3-HD-Enceladus';
        const short = SHORT_VOICE[payload.type] || 'Enceladus';
        return `hu-HU-Chirp3-HD-${short}`;
    }

    const short = SHORT_VOICE[payload.gender] || SHORT_VOICE[payload.type] || SHORT_VOICE.narrator;
    return `${languageCode}-Chirp3-HD-${short}`;
}

// ----------------------------------------
// R2 AUDIO CACHE (content-addressed by everything that affects the audio
// bytes — voice, rate and pitch, not just text — so two requests that
// resolve to identical synthesis params always hit the same object)
// ----------------------------------------

async function cacheKey(languageCode, voiceName, speakingRate, pitch, text) {
    const raw = `${languageCode}::${voiceName}::${speakingRate}::${pitch}::${text}`;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    const hex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    return `${languageCode}/${voiceName}/${hex}.mp3`;
}

// Daily per-connection counters live under _meta/ip/<day>/ and hold a hash
// of the IP mixed with the day, never the address itself, so yesterday's
// keys can't be linked to today's. IPv4 is small enough to brute-force a
// plain hash, so set the secret TTS_IP_SALT to make it one-way in practice,
// and give the bucket a lifecycle rule deleting _meta/ip/ after 2 days
// (docs/SERVICES.md); the privacy policy describes both.
async function ipCounterKey(ip, day, salt) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(day + '::' + (salt || '') + '::' + ip));
    const hex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    return `_meta/ip/${day}/${hex.slice(0, 32)}.json`;
}

async function readCounter(r2, key) {
    try {
        const obj = await r2.get(key);
        if (!obj) return 0;
        const parsed = JSON.parse(await obj.text());
        return Number(parsed && parsed.chars) || 0;
    } catch {
        return 0;
    }
}

async function writeCounter(r2, key, chars) {
    try {
        await r2.put(key, JSON.stringify({ chars }), {
            httpMetadata: { contentType: 'application/json' }
        });
    } catch {}
}

function bytesToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

function base64ToBytes(b64) {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || '';
        const cors = corsHeaders(origin);

        if (request.method === 'OPTIONS') {
            return new Response(null, { headers: cors });
        }

        const url = new URL(request.url);

        // GET /health
        if (request.method === 'GET' && url.pathname === '/health') {
            return json({
                status: 'ok',
                service: 'parlour-google-tts-proxy',
                hasApiKey: Boolean(env && env.GOOGLE_TTS_API_KEY),
                hasR2Cache: Boolean(env && env.TTS_CACHE),
                dailyCharCap: parseInt(env && env.TTS_DAILY_CHAR_CAP, 10) || DEFAULT_DAILY_CHAR_CAP,
                perIpDailyCharCap: parseInt(env && env.TTS_PER_IP_DAILY_CHAR_CAP, 10) || DEFAULT_PER_IP_DAILY_CHAR_CAP
            }, 200, cors);
        }

        if (request.method !== 'POST') {
            return json({ error: 'Method not allowed' }, 405, cors);
        }

        if (!isAllowedOrigin(origin)) {
            return json({ error: 'Origin not allowed' }, 403, cors);
        }

        let payload;
        try {
            payload = await request.json();
        } catch {
            return json({ error: 'Invalid JSON body' }, 400, cors);
        }

        let text = (payload.text || '').trim();
        if (!text) {
            return json({ error: 'Missing text in payload' }, 400, cors);
        }
        if (text.length > MAX_TEXT_CHARS) {
            return json({ error: 'Text exceeds maximum length', code: 'TEXT_TOO_LONG' }, 400, cors);
        }

        // Resolve language early — normalization rules below depend on it.
        const lang = payload.lang || 'es';
        const languageCode = payload.languageCode || LANGUAGE_CODE[lang] || LANGUAGE_CODE.es;

        // Phonetic adaptation & homograph fixes for Hungarian only.
        if (languageCode === 'hu-HU') {
            // 'ly' sounds like 'y', so Károly is pronounced Károy.
            text = text.replace(/\bKároly\b/g, 'Károy').replace(/\bKaroly\b/g, 'Károy');
            // English-homograph fix: Hungarian 'mind' ("all") is spelled identically to
            // the English noun "mind", and Chirp3-HD voices default to English
            // pronunciation for it when it stands alone. Doubling the 'n' is a legal
            // Hungarian spelling pattern that breaks the exact match without changing
            // the vowel sound.
            text = text.replace(/\bmind\b/g, 'minnd').replace(/\bMind\b/g, 'Minnd');
        }

        // Intonation fix: if text has no terminal punctuation, append '.' to enforce falling
        // declarative cadence. Critical for Hungarian isolated vocabulary words (e.g. "kutya" → "kutya.")
        // — without punctuation the neural model treats the word as an open clause and raises pitch.
        // For Hungarian, also capitalize the first letter: lowercase isolated words like "ez.",
        // "az.", "ki." are mistaken by Google TTS's normalizer for abbreviations (ezelőtt, azaz, kiadás)
        // and synthesized as empty silence.
        if (!/[.!?…]$/.test(text)) {
            if (languageCode === 'hu-HU') {
                text = text.charAt(0).toUpperCase() + text.slice(1);
            }
            text = text + '.';
        }

        // Hungarian Wh-question cadence: Hungarian Wh-questions naturally use a falling tone
        // (eső hanglejtés), exactly like declarative sentences. When '?' is sent to Google TTS,
        // it produces an English-style high-rising uptalk on the final syllable which sounds
        // unnatural. Replace the terminal '?' with '.' so the model uses falling declarative cadence.
        // We match all interrogatives (including short 'hogy', accusative 'mit', 'hány', 'hová',
        // inflected case forms like 'kivel', 'mivel') and allow conversational openers (és, de, hát, te...).
        const HU_WH_WORDS = /^(?:(?:és|de|hát|akkor|nos|meg|te|ti|ön|önök|maga|maguk)\s+)*(ki|kik|kit|kiket|kinek|kiknek|kivel|kikkel|kiről|kitől|kihez|kiben|kinél|mi|mik|mit|miket|minek|mivel|mikkel|miről|mitől|mihez|miben|minél|mire|hol|hova|hová|honnan|honnét|merre|merrefelé|mikor|mikorra|meddig|mettől|mióta|miért|hogy|hogyan|mennyi|mennyit|mennyibe|mennyiért|mennyivel|hány|hányat|hányan|hányas|hányszor|hányadik|milyen|milyet|milyenre|milyenben|milyennel|melyik|melyiket|melyikre|melyikkel|melyikben|melyiknél|miféle)\b/i;
        if (languageCode === 'hu-HU' && text.endsWith('?') && HU_WH_WORDS.test(text)) {
            // A single clause only has a '?' at the very end, so stripping the
            // terminal one used to be enough. But a compound cell can hold more
            // than one question in one utterance ("Ki vagy? / Ki ő?", "Ki vagy?
            // Hol laksz?"), and leaving an *internal* '?' in place still cues the
            // model's rising uptalk mid-utterance, right where the next clause
            // starts — reported as "ki" getting an inserted sound before "ő" in
            // #222. Every clause of a Hungarian Wh-question wants the same
            // falling cadence, so flatten every '?' to '.', not just the last.
            text = text.charAt(0).toUpperCase() + text.slice(1).replace(/\?/g, '.');
        }

        // Hungarian story comma cadence: in narrative readings, commas mark rhythmic clause
        // boundaries (szólamhatárok). Appending a typographic em-dash after commas followed by
        // whitespace provides a natural breathing pause so complex Hungarian sentences don't
        // feel rushed. Only applies to long-form reading/story narration; preserves decimal numbers (e.g. 1,5).
        // Must NEVER apply to dialogue or character speech, where an em-dash breaks natural vocatives
        // ("Szia, Meg!") and short conversational replies into halting, unnatural fragments.
        const isDialogue = payload.type === 'dialogue' || Boolean(payload.character);
        if (languageCode === 'hu-HU' && !isDialogue && (payload.type === 'story' || payload.type === 'reading' || payload.type === 'narrator')) {
            text = text.replace(/,(\s+)(?![—–])/g, ', —$1');
        }

        const apiKey = env && env.GOOGLE_TTS_API_KEY;
        if (!apiKey) {
            return json({
                error: 'Google Cloud TTS API key not configured. Please set GOOGLE_TTS_API_KEY secret on Cloudflare Worker.',
                code: 'API_KEY_MISSING'
            }, 500, cors);
        }

        const voiceName = resolveVoiceName(payload, languageCode);
        const defaultRate = isDialogue ? 1.05 : 1.0;
        const speakingRate = Number(payload.speakingRate) || defaultRate;
        let pitch = Number(payload.pitch) || 0.0;

        // Forced resynthesis for specific isolated words reported as mispronounced
        // on first listen (bug reports #215 "vicces" sounds like "viccses", #216
        // "szoba" sounds like "szobá", #219 "kié" reported wrong with no further
        // detail). The R2 cache below is keyed on exactly
        // {languageCode, voiceName, speakingRate, pitch, text}, so if any of
        // these reports is actually a one-off bad clip stuck in that cache rather
        // than a genuine model mispronunciation, nothing short of changing one of
        // those inputs ever gets a fresh clip. A pitch nudge this small (in
        // semitones) is inaudible, so it only forces a new cache key and a real
        // Google TTS call — it doesn't deliberately change how the word sounds.
        // If a clip still has the same defect after this deploys, the cause is
        // the model/text, not the cache, and that entry should be replaced with a
        // real phonetic fix (the Károly/mind pattern above) instead of removed.
        const RESYNTH_BUST_PITCH = { 'Vicces.': 0.01, 'Szoba.': 0.02, 'Kié.': 0.01 };
        if (!payload.pitch && languageCode === 'hu-HU' && RESYNTH_BUST_PITCH[text] !== undefined) {
            pitch = RESYNTH_BUST_PITCH[text];
        }

        const r2 = env && env.TTS_CACHE;
        const key = r2 ? await cacheKey(languageCode, voiceName, speakingRate, pitch, text) : null;

        if (r2) {
            const cached = await r2.get(key);
            if (cached) {
                const bytes = new Uint8Array(await cached.arrayBuffer());
                // Only serve cached audio if it contains substantive audio data (corrupted silent clips are < 1200 bytes)
                if (bytes.length >= 1200) {
                    return json({
                        audioContent: bytesToBase64(bytes),
                        voiceName,
                        lang,
                        cached: true
                    }, 200, cors);
                }
            }

            // shortcut: non-atomic R2 counters allow tiny burst overshoot under concurrency; upgrade to Durable Object only if traffic warrants
            const day = new Date().toISOString().slice(0, 10);
            const cap = parseInt(env && env.TTS_DAILY_CHAR_CAP, 10) || DEFAULT_DAILY_CHAR_CAP;
            const ipCap = parseInt(env && env.TTS_PER_IP_DAILY_CHAR_CAP, 10) || DEFAULT_PER_IP_DAILY_CHAR_CAP;
            const capKey = '_meta/daily-cap-' + day + '.json';
            const ipKey = await ipCounterKey(request.headers.get('CF-Connecting-IP') || 'unknown', day, env && env.TTS_IP_SALT);
            const used = await readCounter(r2, capKey);
            const ipUsed = await readCounter(r2, ipKey);

            if (ipUsed + text.length > ipCap) {
                return json({
                    error: 'Daily cloud TTS synthesis limit reached for this connection',
                    code: 'IP_DAILY_CAP'
                }, 429, cors);
            }
            if (used + text.length > cap) {
                return json({
                    error: 'Daily cloud TTS synthesis limit reached',
                    code: 'DAILY_CAP'
                }, 429, cors);
            }

            await writeCounter(r2, capKey, used + text.length);
            await writeCounter(r2, ipKey, ipUsed + text.length);
        }

        const googlePayload = {
            input: { text },
            voice: {
                languageCode,
                name: voiceName
            },
            audioConfig: {
                audioEncoding: 'MP3',
                speakingRate,
                pitch
            }
        };

        try {
            const ttsRes = await fetch(
                `https://texttospeech.googleapis.com/v1/text:synthesize?key=${apiKey}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(googlePayload)
                }
            );

            if (!ttsRes.ok) {
                const errText = await ttsRes.text();
                return json({ error: 'Google TTS synthesis failed: ' + ttsRes.status, detail: errText }, 502, cors);
            }

            const data = await ttsRes.json();
            if (!data.audioContent) {
                return json({ error: 'No audioContent in Google TTS response' }, 502, cors);
            }

            const rawBytes = base64ToBytes(data.audioContent);
            if (r2 && rawBytes.length >= 1200) {
                // Best-effort: a write failure shouldn't fail the response the
                // learner is waiting on, just cost a repeat Google TTS call later.
                try {
                    await r2.put(key, rawBytes, {
                        httpMetadata: { contentType: 'audio/mpeg' }
                    });
                } catch (cacheErr) {
                    console.error('TTS_CACHE put failed:', cacheErr.message);
                }
            }

            return json({
                audioContent: data.audioContent,
                voiceName,
                lang,
                cached: false
            }, 200, cors);

        } catch (err) {
            return json({ error: 'Worker synthesis error', detail: err.message }, 500, cors);
        }
    }
};
