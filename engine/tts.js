// ============================================
// PARLOUR TTS
// ============================================
// The one interface every piece of spoken content goes through, regardless
// of whether it's a vocabulary word, a story paragraph, or a listening
// exercise: content -> ParlourTTS -> provider -> audio. Callers never talk
// to a provider directly, so the provider can change (or fail over) without
// any caller knowing.
//
// "Best available" is decided here, not exposed as a setting: try the cloud
// provider (natural, Google Cloud TTS via the Cloudflare worker), and fall
// back to the device's own speechSynthesis (engine/speech.js's `Speech`
// module) when offline, the worker errors, or no API key is configured yet.
//
// Persistent local storage: audio is content-addressed and cached in the
// browser's IndexedDB ('parlour_tts_cache'). Anything heard once loads in
// <5ms across browser restarts, and works offline.
// In-session preloading: callers can invoke ParlourTTS.preload() to
// speculatively fetch upcoming story paragraphs, cards, or drill items
// so user interactions feel 0ms instantaneous.

const ParlourTTS = (function () {
    const CLOUD_ENDPOINT = (typeof window !== 'undefined' && window.PARLOUR_TTS_ENDPOINT) ||
        (typeof localStorage !== 'undefined' && localStorage.getItem('parlour_tts_endpoint')) ||
        'https://parlour-tts.gergkar.workers.dev/synthesize';

    const MAX_MEM_CACHE = 60;
    const MAX_IDB_ENTRIES = 500;
    const CANT_LISTEN_KEY = 'parlour_cant_listen_until';
    const cache = {}; // sessionKey -> HTMLAudioElement | { __buffer: AudioBuffer, __b64: string }, memory cache
    const bufferCache = {}; // sessionKey -> AudioBuffer (pre-decoded PCM for 0ms mobile playback)
    const memOrder = []; // FIFO eviction order to bound mobile RAM
    const inFlight = {}; // sessionKey -> Promise<any>
    let idbWriteCount = 0;

    function rememberKey(key) {
        const idx = memOrder.indexOf(key);
        if (idx !== -1) memOrder.splice(idx, 1);
        memOrder.push(key);
        while (memOrder.length > MAX_MEM_CACHE) {
            const oldest = memOrder.shift();
            delete cache[oldest];
            delete bufferCache[oldest];
        }
    }
    let activeAudio = null;
    let activeSource = null;
    let activeSourceMeta = null;
    let activeTriggerBtn = null;
    let audioCtx = null;
    let sharedAudio = null;

    function enablePreservesPitch(audio) {
        if (!audio) return;
        try {
            audio.preservesPitch = true;
            if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = true;
            if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
        } catch {}
    }

    function getReusableAudio(src) {
        if (typeof Audio === 'undefined') return null;
        if (!sharedAudio) {
            sharedAudio = new Audio(src);
        } else if (sharedAudio.src !== src) {
            sharedAudio.src = src;
        }
        return sharedAudio;
    }

    function getAudioCtx() {
        if (audioCtx) return audioCtx;
        const Ctx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
        if (!Ctx) return null;
        try {
            audioCtx = new Ctx();
        } catch {
            audioCtx = null;
        }
        return audioCtx;
    }

    function isBufferAudible(buffer) {
        if (!buffer || buffer.duration < 0.1) return false;
        try {
            const data = buffer.getChannelData(0);
            const len = data.length;
            let peak = 0;
            for (let i = 0; i < len; i += 16) {
                const val = Math.abs(data[i]);
                if (val > peak) peak = val;
                if (peak > 0.04) return true;
            }
            return peak > 0.04;
        } catch {
            return true;
        }
    }

    function decodeBase64ToBuffer(key, b64) {
        if (bufferCache[key]) return Promise.resolve(bufferCache[key]);
        const ctx = getAudioCtx();
        if (!ctx || typeof ctx.decodeAudioData !== 'function' || typeof atob !== 'function') {
            return Promise.resolve(null);
        }
        try {
            const binary = atob(b64);
            const len = binary.length;
            const bytes = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
                bytes[i] = binary.charCodeAt(i);
            }
            return new Promise((resolve) => {
                try {
                    const res = ctx.decodeAudioData(
                        bytes.buffer,
                        (decoded) => {
                            if (decoded) bufferCache[key] = decoded;
                            resolve(decoded || null);
                        },
                        () => resolve(null)
                    );
                    if (res && typeof res.then === 'function') {
                        res.then((decoded) => {
                            if (decoded) bufferCache[key] = decoded;
                            resolve(decoded || null);
                        }).catch(() => resolve(null));
                    }
                } catch {
                    resolve(null);
                }
            });
        } catch {
            return Promise.resolve(null);
        }
    }

    async function cacheAudioFromBase64(key, b64) {
        const decoded = await decodeBase64ToBuffer(key, b64);
        if (decoded) {
            const holder = { __buffer: decoded, __b64: b64 };
            cache[key] = holder;
            rememberKey(key);
            return holder;
        }
        if (typeof Audio !== 'undefined') {
            const audio = new Audio('data:audio/mp3;base64,' + b64);
            cache[key] = audio;
            rememberKey(key);
            return audio;
        }
        return null;
    }

    // ----------------------------------------
    // INDEXEDDB PERSISTENT CACHE
    // ----------------------------------------
    let dbPromise = null;
    function getDb() {
        if (dbPromise) return dbPromise;
        if (typeof indexedDB === 'undefined') return Promise.resolve(null);
        dbPromise = new Promise((resolve) => {
            try {
                const req = indexedDB.open('parlour_tts_cache', 1);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains('audio')) {
                        db.createObjectStore('audio', { keyPath: 'key' });
                    }
                };
                req.onsuccess = (e) => resolve(e.target.result);
                req.onerror = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
        return dbPromise;
    }

    async function idbGet(key) {
        const db = await getDb();
        if (!db) return null;
        return new Promise((resolve) => {
            try {
                const tx = db.transaction('audio', 'readonly');
                const store = tx.objectStore('audio');
                const req = store.get(key);
                req.onsuccess = () => resolve(req.result ? req.result.audioContent : null);
                req.onerror = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
    }

    async function idbPrune(db) {
        try {
            const tx = db.transaction('audio', 'readwrite');
            const store = tx.objectStore('audio');
            if (typeof store.getAll !== 'function') return;
            const req = store.getAll();
            req.onsuccess = () => {
                const rows = req.result || [];
                if (rows.length <= MAX_IDB_ENTRIES) return;
                rows.sort((a, b) => (a.created || 0) - (b.created || 0));
                const excess = rows.length - MAX_IDB_ENTRIES;
                for (let i = 0; i < excess; i++) {
                    if (rows[i] && rows[i].key) store.delete(rows[i].key);
                }
            };
        } catch {}
    }

    async function idbSet(key, audioContent) {
        const db = await getDb();
        if (!db) return;
        try {
            const tx = db.transaction('audio', 'readwrite');
            const store = tx.objectStore('audio');
            store.put({ key, audioContent, created: Date.now() });
            if (++idbWriteCount % 25 === 0) {
                idbPrune(db);
            }
        } catch {
            // Silently ignore storage quota or private-browsing write errors
        }
    }

    async function idbDelete(key) {
        const db = await getDb();
        if (!db) return;
        try {
            const tx = db.transaction('audio', 'readwrite');
            tx.objectStore('audio').delete(key);
        } catch {}
    }

    function sessionKey(text, language, voiceName, character, gender, type) {
        // 'v4' = Hungarian short-word abbreviation fix + Enceladus untyped default fallback
        return `v4::${language}::${voiceName || ''}::${character || ''}::${gender || ''}::${type || ''}::${text}`;
    }

    function isOnline() {
        return typeof navigator === 'undefined' || navigator.onLine !== false;
    }

    async function cloudSynthesize(text, { language, voiceName, character, gender, type }) {
        const res = await fetch(CLOUD_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, lang: language, voiceName, character, gender, type })
        });
        if (!res.ok) throw new Error(`TTS worker error: ${res.status}`);

        const data = await res.json();
        if (!data.audioContent) throw new Error('No audioContent in response');

        return data.audioContent;
    }

    // Speculatively fetches and caches audio in the background without playing it.
    // Callers invoke this for upcoming cards, next story paragraphs, or drill prompts.
    function preload({ text, language, type, voiceName, character, gender } = {}) {
        const lang = language || (typeof Lang !== 'undefined' ? Lang.code() : 'es');
        const said = (typeof Speech !== 'undefined') ? Speech.sayable(text) : String(text || '').trim();
        if (!said) return Promise.resolve(null);

        const key = sessionKey(said, lang, voiceName, character, gender, type);
        if (cache[key]) return Promise.resolve(cache[key]);
        if (inFlight[key]) return inFlight[key];

        inFlight[key] = (async () => {
            try {
                // 1. Check IndexedDB persistent store first
                const storedB64 = await idbGet(key);
                if (storedB64) {
                    return await cacheAudioFromBase64(key, storedB64);
                }

                // 2. Fetch from Cloudflare Worker / Google TTS
                if (isOnline()) {
                    const b64 = await cloudSynthesize(said, { language: lang, voiceName, character, gender, type });
                    idbSet(key, b64);
                    return await cacheAudioFromBase64(key, b64);
                }
            } catch (err) {
                // Best-effort preload; failures fall back during speak()
            } finally {
                delete inFlight[key];
            }
            return null;
        })();

        return inFlight[key];
    }

    // Adjusts the pace of whatever is playing right now — a story's speed
    // control changing mid-paragraph, for instance. No-op on the device
    // path: SpeechSynthesisUtterance.rate can't be changed after speak().
    function setRate(rate) {
        if (activeAudio) {
            enablePreservesPitch(activeAudio);
            activeAudio.defaultPlaybackRate = rate;
            activeAudio.playbackRate = rate;
            return;
        }
        if (activeSource) {
            const needsPitch = Math.abs(rate - 1.0) > 0.001;
            if (needsPitch && activeSourceMeta && activeSourceMeta.b64 && typeof Audio !== 'undefined') {
                const meta = activeSourceMeta;
                const ctx = getAudioCtx();
                const elapsed = ctx ? Math.max(0, ctx.currentTime - meta.startedAt) : 0;
                try {
                    activeSource.onended = null;
                    activeSource.stop(0);
                    activeSource.disconnect();
                } catch {}
                activeSource = null;
                activeSourceMeta = null;

                const audio = getReusableAudio('data:audio/mp3;base64,' + meta.b64);
                if (audio) {
                    activeAudio = audio;
                    enablePreservesPitch(audio);
                    audio.defaultPlaybackRate = rate;
                    audio.playbackRate = rate;
                    const seekTarget = Math.min(elapsed, Math.max(0, (meta.duration || elapsed) - 0.05));
                    if (seekTarget > 0) {
                        const applySeek = () => {
                            try { audio.currentTime = seekTarget; } catch {}
                        };
                        if (audio.readyState >= 1) {
                            applySeek();
                        } else if (typeof audio.addEventListener === 'function') {
                            audio.addEventListener('loadedmetadata', applySeek, { once: true });
                        } else {
                            applySeek();
                        }
                    }
                    audio.onended = () => {
                        if (activeAudio === audio) activeAudio = null;
                        if (meta.cleanupBtn) meta.cleanupBtn();
                        if (meta.onEnded) meta.onEnded();
                    };
                    audio.onerror = () => {
                        if (activeAudio === audio) activeAudio = null;
                        if (meta.cleanupBtn) meta.cleanupBtn();
                        if (meta.onEnded) meta.onEnded();
                    };
                    audio.play().catch(() => {
                        if (activeAudio === audio) activeAudio = null;
                        if (meta.cleanupBtn) meta.cleanupBtn();
                    });
                    return;
                }
            }
            if (activeSource.playbackRate) {
                try { activeSource.playbackRate.value = rate; } catch {}
            }
        }
    }

    // Bumped by every stop() (and so by every speak()). A speak() that is
    // still awaiting IndexedDB or the cloud when it's superseded checks this
    // after each await and gives up, instead of starting to play late on top
    // of (or after) whatever replaced it.
    let generation = 0;

    function stop(keepContext) {
        generation++;
        if (activeSource) {
            try {
                activeSource.onended = null;
                activeSource.stop(0);
                activeSource.disconnect();
            } catch {}
            activeSource = null;
        }
        activeSourceMeta = null;
        if (activeAudio) {
            try {
                activeAudio.onended = null;
                activeAudio.onerror = null;
                activeAudio.pause();
            } catch {}
            activeAudio = null;
        }
        if (!keepContext && audioCtx && audioCtx.state === 'running' && typeof audioCtx.suspend === 'function') {
            try { audioCtx.suspend().catch(() => {}); } catch {}
        }
        if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
            // Only invoke native cancel() if speechSynthesis is actually speaking or queued;
            // unconditional cancel() triggers a blocking 150ms+ OS IPC call on Android/iOS.
            if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
                window.speechSynthesis.cancel();
            }
        }
        if (typeof Speech !== 'undefined' && typeof Speech.stopFile === 'function') {
            Speech.stopFile();
        }
        if (activeTriggerBtn) {
            activeTriggerBtn.classList.remove('is-loading', 'is-playing');
            if (typeof activeTriggerBtn.removeAttribute === 'function') {
                activeTriggerBtn.removeAttribute('aria-busy');
            }
            activeTriggerBtn = null;
        }
    }

    async function speak({ text, language, type, voiceName, character, gender, speed, onEnded, triggerBtn } = {}) {
        // Keep AudioContext running across consecutive utterances so preloaded
        // multi-turn audio does not race stop()'s async suspend() with resume().
        stop(true);
        const myGeneration = generation;
        const superseded = () => myGeneration !== generation;

        const lang = language || (typeof Lang !== 'undefined' ? Lang.code() : 'es');
        const said = (typeof Speech !== 'undefined') ? Speech.sayable(text) : String(text || '').trim();
        if (!said) return false;

        const key = sessionKey(said, lang, voiceName, character, gender, type);
        const rate = speed || 1.0;

        let btn = triggerBtn || null;
        if (btn) {
            activeTriggerBtn = btn;
            if (!cache[key]) {
                btn.classList.add('is-loading');
                if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-busy', 'true');
            }
        }

        const cleanupBtn = () => {
            if (btn) {
                btn.classList.remove('is-loading', 'is-playing');
                if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-busy');
            }
            if (activeTriggerBtn === btn) activeTriggerBtn = null;
        };

        // iOS mutes Web Audio under the ring/silent switch (unlike <audio>);
        // declaring this as media playback opts out of that (Safari 16.4+),
        // provided the microphone is not currently recording.
        if (typeof navigator !== 'undefined' && navigator.audioSession &&
            !(typeof SpeechInput !== 'undefined' && typeof SpeechInput.isListening === 'function' && SpeechInput.isListening())) {
            try { navigator.audioSession.type = 'playback'; } catch {}
        }

        // Ensure Web Audio context is resumed while inside user gesture
        const ctx = getAudioCtx();
        if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            try { ctx.resume(); } catch {}
        }

        let cached = cache[key] || null;

        // If not in memory, resolve via in-flight preload, IndexedDB, or cloud synthesis
        if (!cached) {
            if (inFlight[key]) {
                cached = await inFlight[key];
            } else {
                const storedB64 = await idbGet(key);
                if (storedB64) {
                    cached = await cacheAudioFromBase64(key, storedB64);
                } else if (isOnline()) {
                    try {
                        const b64 = await cloudSynthesize(said, { language: lang, voiceName, character, gender, type });
                        idbSet(key, b64);
                        cached = await cacheAudioFromBase64(key, b64);
                    } catch (error) {
                        console.warn('ParlourTTS: cloud provider unavailable, falling back to device speech', error);
                    }
                }
            }
        }

        // Stopped, or replaced by another speak(), while we were loading.
        if (superseded()) {
            if (btn) {
                btn.classList.remove('is-loading', 'is-playing');
                if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-busy');
            }
            return false;
        }

        const pcmBuffer = bufferCache[key] || (cached && cached.__buffer);
        if (pcmBuffer && !isBufferAudible(pcmBuffer)) {
            delete bufferCache[key];
            delete cache[key];
            idbDelete(key);
            cached = null;
        }

        // AudioBufferSourceNode.playbackRate resamples without preserving pitch
        // (making 0.75x sound comically deep). Use HTMLAudioElement with
        // preservesPitch = true whenever rate !== 1.0; keep the Web Audio fast
        // path for normal 1.0x playback.
        const needsPitchPreservation = Math.abs(rate - 1.0) > 0.001;

        // Fast path: Play pre-decoded Web Audio PCM buffer in <0.02ms with zero main-thread blocking
        if (pcmBuffer && cached && ctx && !needsPitchPreservation) {
            if (btn) {
                btn.classList.remove('is-loading');
                if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-busy');
                btn.classList.add('is-playing');
            }
            try {
                if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
                    await ctx.resume();
                    if (superseded()) {
                        cleanupBtn();
                        return false;
                    }
                }
                const source = ctx.createBufferSource();
                source.buffer = pcmBuffer;
                if (source.playbackRate) source.playbackRate.value = rate;
                source.connect(ctx.destination);
                activeSource = source;
                activeSourceMeta = {
                    b64: cached && cached.__b64,
                    startedAt: ctx.currentTime || 0,
                    duration: pcmBuffer.duration || 0,
                    onEnded,
                    cleanupBtn
                };
                source.onended = () => {
                    if (activeSource === source) {
                        activeSource = null;
                        activeSourceMeta = null;
                    }
                    cleanupBtn();
                    if (onEnded) onEnded();
                };
                source.start(0);
                return true;
            } catch (err) {
                activeSource = null;
                activeSourceMeta = null;
                cleanupBtn();
            }
        }

        // Pitch-preserving / fallback path: HTMLAudioElement
        const audio = (cached && !cached.__buffer)
            ? cached
            : (cached && cached.__b64 ? getReusableAudio('data:audio/mp3;base64,' + cached.__b64) : null);
        if (audio) {
            if (btn) {
                btn.classList.remove('is-loading');
                if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-busy');
                btn.classList.add('is-playing');
            }
            activeAudio = audio;
            enablePreservesPitch(audio);
            audio.defaultPlaybackRate = rate;
            audio.playbackRate = rate;
            try { audio.currentTime = 0; } catch {}
            audio.onended = () => {
                if (activeAudio === audio) activeAudio = null;
                cleanupBtn();
                if (onEnded) onEnded();
            };
            audio.onerror = () => {
                if (activeAudio === audio) activeAudio = null;
                cleanupBtn();
                if (onEnded) onEnded();
            };
            try {
                await audio.play();
                return true;
            } catch (playErr) {
                if (activeAudio === audio) activeAudio = null;
                cleanupBtn();
                console.warn('ParlourTTS play failed:', playErr);
            }
        }

        cleanupBtn();

        if (typeof Speech !== 'undefined' && (typeof Speech.available !== 'function' || Speech.available())) {
            return Speech.speak(said, { rate: speed || 0.9, onEnd: onEnded });
        }
        return false;
    }

    // Whether *something* can plausibly speak right now — online (cloud is
    // worth trying even before an API key is confirmed, same best-effort
    // assumption StoryAudioPlayer already makes) or a device voice as
    // fallback. Callers use this to decide whether to render a listen
    // button/offer at all, not to predict which provider will actually run.
    function available() {
        return isOnline() || (typeof Speech !== 'undefined' && Speech.available());
    }

    // Markup for a speak-on-click button, rendering to nothing when
    // available() is false so callers can drop it into a template
    // unconditionally — same ergonomics as Speech.button().
    function button(text, options) {
        if (!available()) return '';
        const said = (typeof Speech !== 'undefined') ? Speech.sayable(text) : String(text || '').trim();
        if (!said) return '';
        const escaped = said.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const opts = options || {};
        const mark = (typeof Art !== 'undefined') ? Art.icon('listening') : '';
        const attrs = [`data-tts-text="${escaped}"`];
        if (opts.type) attrs.push(`data-tts-type="${esc(opts.type)}"`);
        if (opts.language) attrs.push(`data-tts-lang="${esc(opts.language)}"`);
        if (opts.character) attrs.push(`data-tts-character="${esc(opts.character)}"`);
        if (opts.gender) attrs.push(`data-tts-gender="${esc(opts.gender)}"`);
        return `<button class="speak-btn" ${attrs.join(' ')} type="button" aria-label="${opts.label || 'Listen'}">${mark}</button>`;
    }

    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // One delegated listener rather than a handler per button — mirrors
    // engine/speech.js's own [data-speak] listener, on its own attribute so
    // the two don't collide as call sites migrate one at a time.
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) stop();
        });
        document.addEventListener('click', event => {
            const btn = event.target.closest && event.target.closest('[data-tts-text]');
            if (!btn) return;
            event.preventDefault();
            event.stopPropagation();
            speak({
                text: btn.getAttribute('data-tts-text'),
                type: btn.getAttribute('data-tts-type') || undefined,
                language: btn.getAttribute('data-tts-lang') || undefined,
                character: btn.getAttribute('data-tts-character') || undefined,
                gender: btn.getAttribute('data-tts-gender') || undefined,
                triggerBtn: btn
            });
        });
    }

    function isCantListenNow() {
        try {
            const until = parseInt(localStorage.getItem(CANT_LISTEN_KEY) || '0', 10);
            return Date.now() <= until;
        } catch (e) {
            return false;
        }
    }

    function setCantListenNow(durationMinutes = 10) {
        try {
            const until = Date.now() + (durationMinutes * 60 * 1000);
            localStorage.setItem(CANT_LISTEN_KEY, String(until));
        } catch (e) {}
        stop();
    }

    function resetCantListenNow() {
        try {
            localStorage.removeItem(CANT_LISTEN_KEY);
        } catch (e) {}
    }

    return {
        speak, stop, setRate, available, button, preload,
        isCantListenNow, setCantListenNow, resetCantListenNow,
        resumeListening: resetCantListenNow
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = ParlourTTS;
}
