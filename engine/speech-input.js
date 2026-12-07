// ============================================
// SPEECH INPUT & EVALUATION ENGINE
// ============================================
// Provides speech-to-text recognition, microphone audio capture, live visualizer
// analysis, and fuzzy word-by-word pronunciation evaluation for Parlour.
//
// Designed to fix the core flaws of automated language speaking apps:
// 1. Transparent word-by-word breakdown (matched vs missed) rather than a black box.
// 2. Resilient speech recognition that doesn't fail users on minor ASR transcription quirks.
// 3. 2.8s automatic silence commit: learners take their time without needing to tap done.
// 4. Graceful fallback to self-evaluation when speech recognition is unavailable.
// 5. One-tap "Can't speak right now" preference to bypass voice drills when in public.

const SpeechInput = (function () {
    'use strict';

    function _getRecognitionClass() {
        if (typeof window === 'undefined') return null;
        return window.SpeechRecognition || window.webkitSpeechRecognition || null;
    }

    let _activeRecognition = null;
    let _mediaStream = null;
    let _mediaRecorder = null;
    let _recordedChunks = [];
    let _recordedAudioBlob = null;
    let _recordedAudioUrl = null;
    let _isListening = false;
    let _hasSpoken = false;
    let _listenStartTime = 0;
    let _isCloudSttSession = false;

    const CANT_SPEAK_KEY = 'parlour_cant_speak_until';
    const DEFAULT_STT_ENDPOINT = 'https://parlour-stt.gergkar.workers.dev/transcribe';
    const STT_ENDPOINT_KEY = 'parlour_stt_endpoint';
    const STT_MODE_KEY = 'parlour_stt_mode'; // 'auto' | 'cloud' | 'native'

    function getSttEndpoint() {
        try {
            const stored = localStorage.getItem(STT_ENDPOINT_KEY);
            if (stored === 'none' || stored === 'disabled') return null;
            return stored || DEFAULT_STT_ENDPOINT;
        } catch (e) {
            return DEFAULT_STT_ENDPOINT;
        }
    }

    function setSttEndpoint(url) {
        try {
            if (url) localStorage.setItem(STT_ENDPOINT_KEY, url);
            else localStorage.removeItem(STT_ENDPOINT_KEY);
        } catch (e) {}
    }

    function getSttMode() {
        try {
            return localStorage.getItem(STT_MODE_KEY) || 'auto';
        } catch (e) {
            return 'auto';
        }
    }

    function setSttMode(mode) {
        try {
            if (mode) localStorage.setItem(STT_MODE_KEY, mode);
            else localStorage.removeItem(STT_MODE_KEY);
        } catch (e) {}
    }

    function _getCapacitorSpeechPlugin() {
        if (typeof window === 'undefined' || !window.Capacitor) return null;
        if (typeof window.Capacitor.isNativePlatform !== 'function' || !window.Capacitor.isNativePlatform()) return null;
        const plugin = window.Capacitor.Plugins && window.Capacitor.Plugins.SpeechRecognition;
        return (plugin && typeof plugin.start === 'function') ? plugin : null;
    }

    function isCloudSttAvailable() {
        const online = (typeof navigator === 'undefined') || navigator.onLine !== false;
        return online && !!getSttEndpoint() && typeof fetch === 'function';
    }

    function _encodeWav16k(samples, srcRate) {
        const targetRate = 16000;
        const ratio = (srcRate && srcRate > 0) ? (srcRate / targetRate) : 1;
        const outLength = Math.max(1, Math.floor(samples.length / ratio));
        const buffer = new ArrayBuffer(44 + outLength * 2);
        const view = new DataView(buffer);
        const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + outLength * 2, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, targetRate, true);
        view.setUint32(28, targetRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, outLength * 2, true);

        let offset = 44;
        for (let i = 0; i < outLength; i++) {
            const srcIdx = Math.min(samples.length - 1, Math.floor(i * ratio));
            const s = Math.max(-1, Math.min(1, samples[srcIdx] || 0));
            view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
            offset += 2;
        }
        return new Blob([buffer], { type: 'audio/wav' });
    }

    function _encodePcmChunksToWav(chunks, sampleRate) {
        if (!chunks || chunks.length === 0) return null;
        let totalLen = 0;
        for (let i = 0; i < chunks.length; i++) totalLen += chunks[i].length;
        if (totalLen === 0) return null;
        const merged = new Float32Array(totalLen);
        let offset = 0;
        for (let i = 0; i < chunks.length; i++) {
            merged.set(chunks[i], offset);
            offset += chunks[i].length;
        }
        return _encodeWav16k(merged, sampleRate || 44100);
    }

    async function _decodeBlobToWav16k(audioBlob) {
        if (!audioBlob || typeof audioBlob.arrayBuffer !== 'function') return null;
        const AudioCtx = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
        if (!AudioCtx) return null;
        let ctx = null;
        try {
            const rawBuf = await audioBlob.arrayBuffer();
            if (!rawBuf || rawBuf.byteLength < 64) return null;
            ctx = new AudioCtx();
            if (typeof ctx.decodeAudioData !== 'function') {
                if (typeof ctx.close === 'function') ctx.close().catch(() => {});
                return null;
            }
            const decoded = await new Promise(resolve => {
                try {
                    const p = ctx.decodeAudioData(
                        rawBuf.slice(0),
                        buf => resolve(buf || null),
                        () => resolve(null)
                    );
                    if (p && typeof p.then === 'function') {
                        p.then(buf => resolve(buf || null)).catch(() => resolve(null));
                    }
                } catch (e) {
                    resolve(null);
                }
            });
            if (typeof ctx.close === 'function') ctx.close().catch(() => {});
            if (!decoded || typeof decoded.getChannelData !== 'function' || decoded.length === 0) return null;
            const ch0 = decoded.getChannelData(0);
            let peak = 0;
            for (let i = 0; i < ch0.length; i += 8) {
                const a = Math.abs(ch0[i]);
                if (a > peak) peak = a;
            }
            if (peak === 0) return null;
            return _encodeWav16k(ch0, decoded.sampleRate || 44100);
        } catch (e) {
            if (ctx && typeof ctx.close === 'function') {
                try { ctx.close().catch(() => {}); } catch (e2) {}
            }
            return null;
        }
    }

    async function _postBlobToStt(blob, url, cleanLang, cleanHint) {
        const type = (blob && blob.type) || 'audio/webm';
        const headers = {
            'Content-Type': type,
            'X-Language': cleanLang
        };
        if (cleanHint) {
            headers['X-Prompt'] = cleanHint;
        }
        const response = await fetch(url, {
            method: 'POST',
            headers,
            body: blob
        });
        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData.error || `STT HTTP ${response.status}`);
        }
        const data = await response.json();
        return stripWhisperHallucinations((data && (data.text || data.transcript || '')).trim());
    }

    async function transcribeBlob(audioBlob, lang, hint) {
        const endpoint = getSttEndpoint();
        if (!endpoint) throw new Error('No STT endpoint configured');

        const cleanLang = (lang || getSpeechLang() || 'es').split(/[-_]/)[0];
        const hintList = (Array.isArray(hint) ? hint : [hint]).filter(Boolean);
        const cleanHint = hintList.join(' · ').replace(/\s+/g, ' ').trim().slice(0, 240);

        let url = `${endpoint}${endpoint.includes('?') ? '&' : '?'}lang=${encodeURIComponent(cleanLang)}`;
        if (cleanHint) {
            url += `&prompt=${encodeURIComponent(cleanHint)}`;
        }

        // On iOS WebKit, MediaRecorder outputs fragmented MP4 (fMP4 with empty moov stbl)
        // which backend decoders can read as 0 samples. When real browser audio data or
        // captured PCM is available for MP4/AAC, convert to 16kHz 16-bit mono WAV first.
        let primaryBlob = audioBlob;
        let fallbackBlob = null;
        const mime = ((audioBlob && audioBlob.type) || '').toLowerCase();
        if (audioBlob && typeof audioBlob.arrayBuffer === 'function' && (mime.includes('mp4') || mime.includes('aac') || mime.includes('m4a'))) {
            const decodedWav = await _decodeBlobToWav16k(audioBlob);
            if (decodedWav) {
                primaryBlob = decodedWav;
                fallbackBlob = audioBlob;
            }
        }

        let rawText = await _postBlobToStt(primaryBlob, url, cleanLang, cleanHint);
        if (!rawText && fallbackBlob) {
            try {
                rawText = await _postBlobToStt(fallbackBlob, url, cleanLang, cleanHint);
            } catch (e) {}
        }
        return hint ? canonicalizeTranscript(hint, rawText, cleanLang) : rawText;
    }

    // ---- Browser Support & State ----
    function isRecognitionSupported() {
        return !!_getRecognitionClass() || !!_getCapacitorSpeechPlugin() || (isRecordingSupported() && isCloudSttAvailable());
    }

    function isRecordingSupported() {
        return !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (typeof MediaRecorder !== 'undefined' || (typeof window !== 'undefined' && window.MediaRecorder)));
    }

    function canSpeakNow() {
        try {
            const until = parseInt(localStorage.getItem(CANT_SPEAK_KEY) || '0', 10);
            return Date.now() > until;
        } catch (e) {
            return true;
        }
    }

    function setCantSpeakNow(durationMinutes = 10) {
        try {
            const until = Date.now() + (durationMinutes * 60 * 1000);
            localStorage.setItem(CANT_SPEAK_KEY, String(until));
        } catch (e) {}
    }

    function resetCantSpeakNow() {
        try {
            localStorage.removeItem(CANT_SPEAK_KEY);
        } catch (e) {}
    }

    // Language code mapper via Lang.sttLocale()
    function getSpeechLang() {
        if (typeof Lang !== 'undefined') {
            if (typeof Lang.sttLocale === 'function') {
                return Lang.sttLocale();
            }
            const code = Lang.code();
            if (code === 'es-latam' || code === 'es') return 'es-MX';
            if (code === 'es-es') return 'es-ES';
            if (code === 'hu') return 'hu-HU';
            return code;
        }
        return 'es-ES';
    }

    // Clean up any previously recorded audio blob URL to prevent memory leaks
    function _cleanAudioUrl() {
        if (_recordedAudioUrl) {
            URL.revokeObjectURL(_recordedAudioUrl);
            _recordedAudioUrl = null;
        }
        _recordedAudioBlob = null;
    }

    function getRecordedAudioUrl() {
        return _recordedAudioUrl;
    }

    let _finishTimeout = null;
    let _meterInterval = null;
    let _initialSilenceTimeout = null;
    let _maxDurationTimeout = null;
    let _onFinalCallback = null;
    let _onAudioReadyCallback = null;
    let _accumulatedFinal = '';
    let _currentInterim = '';
    let _bestTranscript = '';

    let _audioCtx = null;
    let _audioSource = null;
    let _audioProcessor = null;
    let _audioZeroGain = null;
    let _audioAnalyser = null;
    let _audioDataArray = null;
    let _audioTimeArray = null;
    let _audioFloatTimeArray = null;
    let _pcmChunks = [];
    let _pcmSampleRate = 44100;
    let _pcmPeak = 0;
    let _pcmLevel = 0;
    let _meterSawSignal = false;
    let _stopFlushTimer = null;
    let _armInitialSilenceFn = null;

    function _clearStopFlushTimer() {
        if (_stopFlushTimer) {
            clearTimeout(_stopFlushTimer);
            _stopFlushTimer = null;
        }
    }

    function _disconnectAudioNodes() {
        if (_audioProcessor) {
            try { _audioProcessor.onaudioprocess = null; _audioProcessor.disconnect(); } catch (e) {}
            _audioProcessor = null;
        }
        if (_audioSource) {
            try { _audioSource.disconnect(); } catch (e) {}
            _audioSource = null;
        }
        if (_audioAnalyser) {
            try { _audioAnalyser.disconnect(); } catch (e) {}
            _audioAnalyser = null;
        }
        if (_audioZeroGain) {
            try { _audioZeroGain.disconnect(); } catch (e) {}
            _audioZeroGain = null;
        }
        _audioDataArray = null;
        _audioTimeArray = null;
        _audioFloatTimeArray = null;
    }

    function _cleanupAudioAnalysis() {
        _disconnectAudioNodes();
        if (_audioCtx) {
            try {
                if (_audioCtx.state !== 'closed' && typeof _audioCtx.close === 'function') {
                    _audioCtx.close().catch(() => {});
                }
            } catch (e) {}
            _audioCtx = null;
        }
        _pcmLevel = 0;
    }

    function _cleanupTimers() {
        _cleanupAudioAnalysis();
        _armInitialSilenceFn = null;
        if (_finishTimeout) {
            clearTimeout(_finishTimeout);
            _finishTimeout = null;
        }
        if (_initialSilenceTimeout) {
            clearTimeout(_initialSilenceTimeout);
            _initialSilenceTimeout = null;
        }
        if (_meterInterval) {
            clearInterval(_meterInterval);
            _meterInterval = null;
        }
        if (_maxDurationTimeout) {
            clearTimeout(_maxDurationTimeout);
            _maxDurationTimeout = null;
        }
    }

    let _sessionToken = 0;
    let _streamIdleTimer = null;
    let _currentRecognitionStarter = null;

    function _clearStreamIdleTimer() {
        if (_streamIdleTimer) {
            clearTimeout(_streamIdleTimer);
            _streamIdleTimer = null;
        }
    }

    function _releaseStream(targetStream) {
        _clearStreamIdleTimer();
        const s = targetStream || _mediaStream;
        if (!s) return;
        if (_isListening && s === _mediaStream) return;
        s.getTracks().forEach(track => {
            try { track.stop(); } catch (e) {}
        });
        if (_mediaStream === s) {
            _mediaStream = null;
        }
    }

    function _stopTracks() {
        _clearStreamIdleTimer();
        _clearStopFlushTimer();
        if (_mediaRecorder && _mediaRecorder.state !== 'inactive') {
            try { _mediaRecorder.stop(); } catch (e) {}
        }
        _mediaRecorder = null;
        if (_mediaStream) {
            _mediaStream.getTracks().forEach(track => {
                try { track.stop(); } catch (e) {}
            });
            _mediaStream = null;
        }
    }

    function releaseStream() {
        _stopTracks();
    }

    function _cleanupRecognition() {
        if (_activeRecognition) {
            try {
                _activeRecognition.onstart = null;
                _activeRecognition.onresult = null;
                _activeRecognition.onerror = null;
                _activeRecognition.onend = null;
                _activeRecognition.abort();
            } catch (e) {}
            _activeRecognition = null;
        }
    }

    function _connectStreamToAudioContext(ctx, stream) {
        if (!ctx || !stream) return false;
        _disconnectAudioNodes();
        try {
            ctx.onstatechange = () => {
                if (_isListening && _audioCtx === ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted') && typeof ctx.resume === 'function') {
                    ctx.resume().catch(() => {});
                }
            };
            if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
                ctx.resume().catch(() => {});
            }
            if (typeof ctx.createMediaStreamSource !== 'function' || typeof ctx.createAnalyser !== 'function') {
                return false;
            }
            const source = ctx.createMediaStreamSource(stream);
            _audioSource = source;
            _audioAnalyser = ctx.createAnalyser();
            _audioAnalyser.fftSize = 256;
            try {
                _audioAnalyser.minDecibels = -90;
                _audioAnalyser.maxDecibels = -10;
            } catch (eDb) {}
            _audioAnalyser.smoothingTimeConstant = 0.25;
            source.connect(_audioAnalyser);

            _audioDataArray = new Uint8Array(_audioAnalyser.frequencyBinCount || 128);
            if (typeof _audioAnalyser.getByteTimeDomainData === 'function') {
                _audioTimeArray = new Uint8Array(_audioAnalyser.fftSize || 256);
            }
            if (typeof _audioAnalyser.getFloatTimeDomainData === 'function') {
                _audioFloatTimeArray = new Float32Array(_audioAnalyser.fftSize || 256);
            }

            if (typeof ctx.createScriptProcessor === 'function' && typeof ctx.createGain === 'function' && ctx.destination) {
                try {
                    const proc = ctx.createScriptProcessor(2048, 1, 1);
                    const zeroGain = ctx.createGain();
                    zeroGain.gain.value = 0;
                    _pcmSampleRate = ctx.sampleRate || 44100;
                    proc.onaudioprocess = ev => {
                        if (!_isListening || !ev || !ev.inputBuffer) return;
                        const ch = ev.inputBuffer.getChannelData(0);
                        if (!ch || ch.length === 0) return;
                        let sumSq = 0;
                        let peak = 0;
                        for (let i = 0; i < ch.length; i++) {
                            const s = ch[i];
                            const abs = Math.abs(s);
                            if (abs > peak) peak = abs;
                            sumSq += s * s;
                        }
                        if (peak > 0) {
                            _meterSawSignal = true;
                            if (peak > _pcmPeak) _pcmPeak = peak;
                            const rms = Math.sqrt(sumSq / ch.length);
                            _pcmLevel = Math.min(1.0, Math.max(rms * 16, peak * 5.0));
                            if (_pcmChunks.length < 6500) {
                                _pcmChunks.push(new Float32Array(ch));
                            }
                        }
                    };
                    source.connect(proc);
                    proc.connect(zeroGain);
                    zeroGain.connect(ctx.destination);
                    _audioProcessor = proc;
                    _audioZeroGain = zeroGain;
                } catch (eProc) {}
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    // Capture audio stream for user playback and unsupported browser fallback
    function _startRecordingStream(options = {}) {
        if (!isRecordingSupported()) return;

        // Switch iOS WebKit audio route to play-and-record so microphone input is unblocked
        // after preceding lesson steps have played media in playback-only mode
        if (typeof navigator !== 'undefined' && navigator.audioSession) {
            try { navigator.audioSession.type = 'play-and-record'; } catch (e) {}
        }

        const lang = options.lang || getSpeechLang();
        _clearStreamIdleTimer();
        _clearStopFlushTimer();
        const currentToken = ++_sessionToken;

        // Create the level-meter AudioContext synchronously inside the tap
        // that started listening. iOS Safari leaves a context created later
        // suspended if not unlocked during the tap.
        _cleanupAudioAnalysis();
        _pcmChunks = [];
        _pcmPeak = 0;
        _pcmLevel = 0;
        _meterSawSignal = false;
        const AudioCtx = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
        if (AudioCtx) {
            try {
                _audioCtx = new AudioCtx();
                if (_audioCtx.state === 'suspended' && typeof _audioCtx.resume === 'function') {
                    _audioCtx.resume().catch(() => {});
                }
            } catch (e) {
                _audioCtx = null;
            }
        }

        function _setupRecorder(stream) {
            if (!_isListening || currentToken !== _sessionToken) {
                _releaseStream(stream);
                return;
            }
            _mediaStream = stream;

            if (typeof navigator !== 'undefined' && navigator.audioSession) {
                try { navigator.audioSession.type = 'play-and-record'; } catch (e) {}
            }

            // Reset grace period once microphone hardware actually starts streaming
            _listenStartTime = Date.now();
            if (!_hasSpoken && typeof _armInitialSilenceFn === 'function') {
                _armInitialSilenceFn();
            }
            if (typeof options.onStatusChange === 'function') {
                options.onStatusChange('listening');
            }

            try {
                if (!_audioCtx || _audioCtx.state === 'closed') {
                    const AC = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
                    if (AC) _audioCtx = new AC();
                }
                if (_audioCtx && !_connectStreamToAudioContext(_audioCtx, stream)) {
                    const AC = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
                    if (AC) {
                        _audioCtx = new AC();
                        _connectStreamToAudioContext(_audioCtx, stream);
                    }
                }
            } catch (e) {}

            let mimeType = '';
            if (window.MediaRecorder && typeof MediaRecorder.isTypeSupported === 'function') {
                if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) mimeType = 'audio/webm;codecs=opus';
                else if (MediaRecorder.isTypeSupported('audio/webm')) mimeType = 'audio/webm';
                else if (MediaRecorder.isTypeSupported('audio/mp4')) mimeType = 'audio/mp4';
                else if (MediaRecorder.isTypeSupported('audio/aac')) mimeType = 'audio/aac';
            }

            let recorder = null;
            try {
                recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            } catch (e) {
                try {
                    recorder = new MediaRecorder(stream);
                } catch (e2) {
                    console.warn('SpeechInput: MediaRecorder initialization failed:', e2);
                    _mediaRecorder = null;
                    return;
                }
            }
            _mediaRecorder = recorder;

            _recordedChunks = [];
            recorder.ondataavailable = e => {
                if (currentToken === _sessionToken && e.data && e.data.size > 0) {
                    _recordedChunks.push(e.data);
                }
            };

            recorder.onstop = async () => {
                _clearStopFlushTimer();
                _releaseStream(stream);
                if (!_isListening && typeof navigator !== 'undefined' && navigator.audioSession) {
                    try { navigator.audioSession.type = 'playback'; } catch (e) {}
                }
                if (currentToken !== _sessionToken) return;

                const pcmWavBlob = (_pcmChunks.length > 0 && _pcmPeak > 0.002)
                    ? _encodePcmChunksToWav(_pcmChunks, _pcmSampleRate)
                    : null;
                _pcmChunks = [];

                const hasRecorderChunks = _recordedChunks && _recordedChunks.length > 0;
                if (!hasRecorderChunks && !pcmWavBlob) {
                    if (_isCloudSttSession) {
                        const onErr = options.onError || null;
                        if (onErr) onErr('no-speech');
                        else if (_onFinalCallback) _onFinalCallback('');
                    }
                    return;
                }

                _cleanAudioUrl();
                const type = (recorder && recorder.mimeType) || mimeType || 'audio/webm';
                _recordedAudioBlob = hasRecorderChunks ? new Blob(_recordedChunks, { type }) : pcmWavBlob;
                _recordedAudioUrl = URL.createObjectURL(_recordedAudioBlob);
                const audioCb = _onAudioReadyCallback || options.onAudioReady || null;
                _onAudioReadyCallback = null;
                if (audioCb) audioCb(_recordedAudioUrl);

                if (_isCloudSttSession && _onFinalCallback) {
                    const cb = _onFinalCallback;
                    _onFinalCallback = null;
                    const onStatus = options.onStatusChange || null;
                    if (onStatus) onStatus('analyzing');
                    try {
                        // Prefer clean 16kHz PCM WAV on iOS MP4 sessions when live PCM was captured,
                        // falling back to the MediaRecorder blob if needed.
                        const isMp4 = String(type).toLowerCase().includes('mp4') || String(type).toLowerCase().includes('aac');
                        let transcript = '';
                        if (pcmWavBlob && isMp4 && typeof _recordedAudioBlob.arrayBuffer === 'function') {
                            transcript = await transcribeBlob(pcmWavBlob, lang, options.target);
                        }
                        if (!transcript) {
                            transcript = await transcribeBlob(_recordedAudioBlob, lang, options.target);
                        }
                        if (currentToken !== _sessionToken) return;
                        if (transcript) {
                            cb(transcript);
                        } else {
                            const onErr = options.onError || null;
                            if (onErr) onErr('no-speech');
                            else cb('');
                        }
                    } catch (err) {
                        if (currentToken !== _sessionToken) return;
                        console.warn('SpeechInput: Cloud STT transcription failed:', err);
                        const onErr = options.onError || null;
                        if (onErr) onErr('stt-failed');
                        else cb('');
                    }
                }
            };

            try {
                try {
                    recorder.start(200);
                } catch (eSlice) {
                    recorder.start();
                }
                if (_audioCtx && _audioCtx.state !== 'running' && typeof _audioCtx.resume === 'function') {
                    _audioCtx.resume().catch(() => {});
                }
            } catch (e) {
                console.warn('SpeechInput: mediaRecorder.start failed:', e);
            }
        }

        // Reuse warm stream if still active and has live audio tracks
        if (_mediaStream && _mediaStream.active && _mediaStream.getAudioTracks().some(t => t.readyState === 'live')) {
            _setupRecorder(_mediaStream);
            return;
        }

        navigator.mediaDevices.getUserMedia({ audio: true, video: false })
            .then(stream => {
                _setupRecorder(stream);
            })
            .catch(err => {
                console.warn('SpeechInput: audio recording stream unavailable:', err);
                if (!options._triedNativeFallback && !options._triedCloudFallback && typeof _currentRecognitionStarter === 'function') {
                    console.log('SpeechInput: audio recording unavailable, falling back to native SpeechRecognition');
                    options._triedNativeFallback = true;
                    _isCloudSttSession = false;
                    _currentRecognitionStarter();
                    return;
                }
                if (!isRecognitionSupported() || !_activeRecognition) {
                    _isListening = false;
                    const errCode = (err && err.name === 'SecurityError') ? 'insecure-context'
                                  : (err && err.name === 'NotReadableError') ? 'device-busy'
                                  : 'permission-denied';
                    const onError = options.onError || (() => {});
                    onError(errCode);
                }
            });
    }

    // ---- Start Voice Capture & Recognition ----
    function startListening(options = {}) {
        if (typeof ParlourTTS !== 'undefined' && typeof ParlourTTS.stop === 'function') {
            ParlourTTS.stop();
        } else if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
            if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
                window.speechSynthesis.cancel();
            }
        }
        if (typeof Sound !== 'undefined' && typeof Sound.suspend === 'function') {
            Sound.suspend();
        }

        if (_isListening) {
            cancelListening();
        } else {
            _cleanupRecognition();
            _stopTracks();
        }

        if (typeof navigator !== 'undefined' && navigator.audioSession) {
            try { navigator.audioSession.type = 'play-and-record'; } catch (e) {}
        }

        _cleanAudioUrl();
        _cleanupTimers();
        _recordedChunks = [];
        _pcmChunks = [];
        _pcmPeak = 0;
        _pcmLevel = 0;
        _meterSawSignal = false;
        _accumulatedFinal = '';
        _currentInterim = '';
        _bestTranscript = '';
        _hasSpoken = false;
        _isListening = true;
        _listenStartTime = Date.now();

        const lang = options.lang || getSpeechLang();
        const target = options.target || null;
        const onInterim = options.onInterim || (() => {});
        const onFinal = options.onFinal || (() => {});
        const onError = options.onError || (() => {});
        const onAudioLevel = options.onAudioLevel || null;
        _onFinalCallback = onFinal;
        _onAudioReadyCallback = options.onAudioReady || null;

        const manualStop = !!options.manualStop;
        const maxDurationMs = options.maxDurationMs || (manualStop ? 300000 : 30000);

        const RecognitionClass = _getRecognitionClass();

        // Mobile browsers (both iOS WebKit and Android Chrome) require single-shot recognition (continuous: false).
        // Android Chrome does not support continuous: true reliably and aborts or fires premature no-speech errors.
        const isMobile = typeof navigator !== 'undefined' && (
            /iPad|iPhone|iPod|Android/i.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
        );

        const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

        // Allow learner to read prompt/prepare before speaking (30s in manual mode, 10s in quick drills)
        _armInitialSilenceFn = () => {
            if (_initialSilenceTimeout) clearTimeout(_initialSilenceTimeout);
            _initialSilenceTimeout = setTimeout(() => {
                if (_isListening && !_hasSpoken && !manualStop) {
                    // In a cloud session, a meter that never got a running AudioContext
                    // or never received non-zero float signal from WebKit's MediaStreamAudioSourceNode
                    // can't tell silence from speech -- send the recording to Whisper
                    // (stopListening does) instead of declaring 'no-speech'.
                    const meterBlind = _isCloudSttSession && (
                        !(_audioCtx && _audioCtx.state === 'running') ||
                        (!!_audioFloatTimeArray && !_meterSawSignal)
                    );
                    stopListening();
                    if (meterBlind) return;
                    _onFinalCallback = null;
                    onError('no-speech');
                }
            }, manualStop ? 30000 : 10000);
        };
        _armInitialSilenceFn();

        // Safety cap: default 30s for quick drills, up to 5 minutes (300s) for extended verbal production
        _maxDurationTimeout = setTimeout(() => {
            if (_isListening) {
                stopListening();
            }
        }, maxDurationMs);

        let simAngle = 0;
        let consecutiveVoiceFrames = 0;
        let lastNotifiedHearing = false;
        let zeroSignalTicks = 0;
        let retriedPostGumCtx = false;
        _meterInterval = setInterval(() => {
            if (!_isListening) return;

            let realLevel = 0;
            let isHearing = false;

            if (_audioAnalyser && _audioDataArray) {
                try {
                    if (_audioCtx && (_audioCtx.state === 'suspended' || _audioCtx.state === 'interrupted') && typeof _audioCtx.resume === 'function') {
                        _audioCtx.resume().catch(() => {});
                    }
                    _audioAnalyser.getByteFrequencyData(_audioDataArray);
                    const speechBins = Math.min(_audioDataArray.length, 16);
                    let speechSum = 0;
                    let fullSum = 0;
                    for (let i = 0; i < _audioDataArray.length; i++) {
                        fullSum += _audioDataArray[i];
                        if (i < speechBins) speechSum += _audioDataArray[i];
                    }
                    const speechAvg = speechBins > 0 ? speechSum / speechBins : 0;
                    const fullAvg = _audioDataArray.length > 0 ? fullSum / _audioDataArray.length : 0;
                    let freqLevel = Math.max(speechAvg / 55, fullAvg / 70);
                    if (fullSum > 0) _meterSawSignal = true;

                    let timeLevel = 0;
                    if (_audioFloatTimeArray && typeof _audioAnalyser.getFloatTimeDomainData === 'function') {
                        _audioAnalyser.getFloatTimeDomainData(_audioFloatTimeArray);
                        let sumSq = 0;
                        let peak = 0;
                        for (let i = 0; i < _audioFloatTimeArray.length; i++) {
                            const s = _audioFloatTimeArray[i];
                            const abs = Math.abs(s);
                            if (abs > peak) peak = abs;
                            sumSq += s * s;
                        }
                        if (peak > 0) {
                            _meterSawSignal = true;
                        } else if (_mediaStream && !retriedPostGumCtx) {
                            zeroSignalTicks++;
                            // iOS WebKit Bug 216762/230878: an AudioContext created before getUserMedia()
                            // activates VoiceProcessingIO outputs pure 0.0 from createMediaStreamSource.
                            // Recreate the AudioContext now that the mic stream is live.
                            if (zeroSignalTicks >= 3) {
                                retriedPostGumCtx = true;
                                const AC = (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
                                if (AC) {
                                    try {
                                        if (_audioCtx && _audioCtx.state !== 'closed' && typeof _audioCtx.close === 'function') {
                                            _audioCtx.close().catch(() => {});
                                        }
                                        _audioCtx = new AC();
                                        _connectStreamToAudioContext(_audioCtx, _mediaStream);
                                    } catch (eRebind) {}
                                }
                            }
                        }
                        const rms = Math.sqrt(sumSq / _audioFloatTimeArray.length);
                        timeLevel = Math.max(rms * 16, peak * 5.0);
                    } else if (_audioTimeArray && typeof _audioAnalyser.getByteTimeDomainData === 'function') {
                        if (_audioCtx && _audioCtx.state === 'running') _meterSawSignal = true;
                        _audioAnalyser.getByteTimeDomainData(_audioTimeArray);
                        let sumSq = 0;
                        let peakDev = 0;
                        for (let i = 0; i < _audioTimeArray.length; i++) {
                            const dev = (_audioTimeArray[i] - 128) / 128;
                            const abs = Math.abs(dev);
                            if (abs > peakDev) peakDev = abs;
                            sumSq += dev * dev;
                        }
                        timeLevel = Math.max(Math.sqrt(sumSq / _audioTimeArray.length) * 8.0, peakDev * 4.0);
                    } else if (_audioCtx && _audioCtx.state === 'running') {
                        _meterSawSignal = true;
                    }

                    realLevel = Math.min(1.0, Math.max(0, freqLevel, timeLevel, _pcmLevel));
                    _pcmLevel *= 0.6;
                    if (realLevel > 0.05) {
                        consecutiveVoiceFrames++;
                        if (consecutiveVoiceFrames >= 2) {
                            _hasSpoken = true;
                            isHearing = true;
                        }
                    } else {
                        consecutiveVoiceFrames = 0;
                    }
                } catch (e) {}
            }

            if (isHearing !== lastNotifiedHearing) {
                lastNotifiedHearing = isHearing;
                if (typeof options.onStatusChange === 'function') {
                    options.onStatusChange(isHearing ? 'hearing' : 'listening');
                }
            }

            // Automatic silence commit for Cloud STT sessions (matches native STT behavior)
            if (_isCloudSttSession && !manualStop) {
                if (isHearing) {
                    if (_initialSilenceTimeout) {
                        clearTimeout(_initialSilenceTimeout);
                        _initialSilenceTimeout = null;
                    }
                    if (_finishTimeout) {
                        clearTimeout(_finishTimeout);
                        _finishTimeout = null;
                    }
                } else if (_hasSpoken && !_finishTimeout) {
                    _finishTimeout = setTimeout(() => {
                        if (_isListening) stopListening();
                    }, 2600);
                }
            }

            if (realLevel < 0.05) {
                simAngle += 0.25;
                const basePulse = _hasSpoken ? 0.24 : 0.18 + Math.sin(simAngle) * 0.08;
                realLevel = Math.max(realLevel, basePulse);
            }

            if (onAudioLevel) {
                onAudioLevel(realLevel, { isHearingVoice: isHearing, hasSpoken: _hasSpoken });
            }
        }, 60);

        // STT Provider resolution: 'auto' (default), 'cloud', 'native'
        const requestedProvider = options.sttProvider || 'auto';
        let useCloudStt = false;
        if (requestedProvider === 'cloud') {
            useCloudStt = isCloudSttAvailable();
        } else if (requestedProvider === 'native') {
            useCloudStt = false;
        } else {
            const pref = getSttMode();
            if (pref === 'cloud') {
                useCloudStt = isCloudSttAvailable();
            } else if (pref === 'native') {
                useCloudStt = false;
            } else if (options.preferRecording && isMobile && isCloudSttAvailable()) {
                useCloudStt = true;
            } else if (!RecognitionClass && isCloudSttAvailable()) {
                useCloudStt = true;
            }
        }

        _isCloudSttSession = useCloudStt;

        function _startRecognitionInstance(isRestart = false) {
            if (!_isListening) return;
            try {
                const recognition = new RecognitionClass();
                recognition.lang = lang;
                recognition.continuous = !isMobile;
                recognition.interimResults = true;
                recognition.maxAlternatives = 1;

                recognition.onstart = () => {
                    _isListening = true;
                };

                recognition.onresult = event => {
                    if (!_isListening) return;

                    let interim = '';
                    for (let i = event.resultIndex; i < event.results.length; ++i) {
                        const item = event.results[i];
                        if (item && item[0]) {
                            if (item.isFinal) {
                                const text = item[0].transcript.trim();
                                if (text) {
                                    _accumulatedFinal += (_accumulatedFinal ? ' ' : '') + text;
                                }
                            } else {
                                interim += item[0].transcript;
                            }
                        }
                    }
                    _currentInterim = interim;
                    const rawCombined = (_accumulatedFinal + ' ' + _currentInterim).trim();
                    const combined = (target && rawCombined) ? canonicalizeTranscript(target, rawCombined) : rawCombined;

                    if (combined) {
                        _hasSpoken = true;
                        _bestTranscript = combined;
                        if (_initialSilenceTimeout) {
                            clearTimeout(_initialSilenceTimeout);
                            _initialSilenceTimeout = null;
                        }

                        onInterim(combined);
                        if (onAudioLevel) {
                            onAudioLevel(0.5 + Math.random() * 0.45, { isHearingVoice: true, hasSpoken: true });
                        }

                        // Auto-stop recording immediately if learner hits 100% accuracy on target
                        if (target) {
                            const targetList = Array.isArray(target) ? target : [target];
                            const fullMatch = targetList.some(tgt => isFullTargetMatch(tgt, combined));
                            if (fullMatch) {
                                stopListening();
                                return;
                            }
                        }

                        // Silence buffer: automatically finish 2.8s after learner stops speaking (in auto mode only)
                        if (!manualStop) {
                            if (_finishTimeout) clearTimeout(_finishTimeout);
                            _finishTimeout = setTimeout(() => {
                                stopListening();
                            }, 2800);
                        }
                    }
                };

                recognition.onerror = event => {
                    console.warn('SpeechInput recognition error:', event.error);
                    const combined = (_accumulatedFinal + ' ' + _currentInterim).trim() || _bestTranscript || '';
                    const isFatal = event.error === 'not-allowed' || event.error === 'service-not-allowed';

                    if (manualStop && _hasSpoken && !isFatal) {
                        try {
                            _startRecognitionInstance(true);
                            return;
                        } catch (e) {
                            console.warn('SpeechInput: recognition restart threw:', e);
                        }
                    }

                    // If the learner already spoke or a transcript was captured, any subsequent silence / no-speech
                    // error from the OS simply marks the end of their speech — never report an error!
                    if (_hasSpoken || combined) {
                        stopListening();
                        return;
                    }

                    if (event.error === 'no-speech') {
                        if (manualStop) return;

                        // If learner hasn't spoken yet and still within initial grace period, keep waiting
                        if (Date.now() - _listenStartTime < 10000) {
                            return;
                        }
                        stopListening();
                        onError('no-speech');
                    } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
                        if (!options._triedCloudFallback && !options._triedNativeFallback && isCloudSttAvailable() && isRecordingSupported()) {
                            console.log('SpeechInput: native recognition ' + event.error + ', falling back to Cloud STT recording');
                            options._triedCloudFallback = true;
                            _cleanupRecognition();
                            _isCloudSttSession = true;
                            _startRecordingStream(options);
                            return;
                        }
                        stopListening();
                        onError(event.error === 'service-not-allowed' ? 'service-not-allowed' : 'permission-denied');
                    } else if (event.error === 'aborted') {
                        stopListening();
                        if (!_hasSpoken && !combined) {
                            onError('no-speech');
                        }
                    } else if (event.error === 'network') {
                        stopListening();
                        onError('network');
                    } else {
                        stopListening();
                        onError(event.error || 'recognition-failed');
                    }
                };

                recognition.onend = () => {
                    if (!_isListening || _activeRecognition !== recognition) return;

                    const combined = (_accumulatedFinal + ' ' + _currentInterim).trim() || _bestTranscript || '';

                    // Manual mode only ends on Finish/max-duration -- native
                    // recognition sessions commonly end on their own well before
                    // then (most browsers cap a single continuous session at
                    // roughly a minute, or end after a short pause), so this is
                    // not "the learner is done." Restart instead of committing.
                    if (manualStop && _hasSpoken) {
                        try {
                            _startRecognitionInstance(true);
                            return;
                        } catch (e) {
                            console.warn('SpeechInput: recognition restart threw:', e);
                        }
                    }

                    // If learner already spoke, their utterance has completed — commit the answer immediately
                    if (_hasSpoken || combined) {
                        stopListening();
                        return;
                    }

                    // If learner hasn't spoken yet and still within initial grace period, keep listening
                    if (Date.now() - _listenStartTime < (manualStop ? 30000 : 10000)) {
                        try {
                            _startRecognitionInstance(true);
                            return;
                        } catch (e) {
                            console.warn('SpeechInput: recognition restart threw:', e);
                        }
                    }

                    // Grace period expired without speech
                    stopListening();
                    onError('no-speech');
                };

                _activeRecognition = recognition;
                recognition.start();
            } catch (e) {
                console.warn('SpeechInput: recognition start threw:', e);
                _activeRecognition = null;
                if (!isRestart && !options._triedCloudFallback && !options._triedNativeFallback && isCloudSttAvailable() && isRecordingSupported()) {
                    console.log('SpeechInput: recognition start threw, falling back to Cloud STT recording');
                    options._triedCloudFallback = true;
                    _isCloudSttSession = true;
                    _startRecordingStream(options);
                    return;
                }
                stopListening();
                onError(isRestart ? 'no-speech' : 'recognition-failed');
            }
        }

        if (RecognitionClass) {
            _currentRecognitionStarter = _startRecognitionInstance;
        } else {
            _currentRecognitionStarter = null;
        }

        const nativePlugin = !RecognitionClass ? _getCapacitorSpeechPlugin() : null;
        if (nativePlugin && !_isCloudSttSession) {
            (async () => {
                try {
                    if (typeof nativePlugin.requestPermissions === 'function') {
                        const perm = await nativePlugin.requestPermissions();
                        if (perm && perm.speechRecognition && perm.speechRecognition !== 'granted') {
                            _isListening = false;
                            onError('permission-denied');
                            return;
                        }
                    }
                    const res = await nativePlugin.start({
                        language: lang,
                        maxResults: 1,
                        partialResults: false,
                        popup: false
                    });
                    if (!_isListening) return;
                    const matches = res && Array.isArray(res.matches) ? res.matches : [];
                    const raw = String(matches[0] || '').trim();
                    const text = (target && raw) ? canonicalizeTranscript(target, raw, lang) : raw;
                    _bestTranscript = text;
                    _hasSpoken = !!text;
                    stopListening();
                    if (!text) onError('no-speech');
                } catch (e) {
                    if (!_isListening) return;
                    if (isCloudSttAvailable() && isRecordingSupported()) {
                        _isCloudSttSession = true;
                        _startRecordingStream(options);
                        return;
                    }
                    _isListening = false;
                    onError('recognition-failed');
                }
            })();
            return;
        }

        // 1. Primary: Native SpeechRecognition Engine
        if (RecognitionClass && !_isCloudSttSession) {
            _startRecognitionInstance();
        }

        // 2. Microphone audio recording for user playback and unsupported browser fallback
        // On mobile devices (both iOS WebKit and Android), getUserMedia and webkitSpeechRecognition
        // cannot run concurrently without microphone contention: the OS audio session / HAL strictly
        // allows only one active recording client, and getUserMedia locks the hardware, starving
        // SpeechRecognition of audio samples. As a result, SpeechRecognition receives silence:
        // audio is recorded into the blob (and can be replayed), but no transcript is ever produced
        // and speech recognition fails completely.
        // Therefore, on mobile devices (iOS and Android), SpeechRecognition gets exclusive microphone
        // access whenever native STT is available. Audio recording for playback runs only when native
        // STT is unsupported (fallback self-evaluation mode), or on desktop where concurrent capture
        // is fully supported by the platform's audio subsystem.
        const canRecordConcurrently = !isMobile;
        const needsAudioRecording = _isCloudSttSession || !RecognitionClass || (!!options.onAudioReady && canRecordConcurrently);
        if (isRecordingSupported() && needsAudioRecording) {
            _startRecordingStream(options);
        } else if (!RecognitionClass && !_isCloudSttSession && !isRecordingSupported()) {
            _isListening = false;
            onError('not-supported');
        }
    }

    function stopListening() {
        const wasListening = _isListening;
        const isCloud = _isCloudSttSession;
        _isListening = false;
        _currentRecognitionStarter = null;
        _cleanupTimers();
        _cleanupRecognition();

        if (_mediaRecorder && _mediaRecorder.state !== 'inactive') {
            const activeRecorder = _mediaRecorder;
            const activeStream = _mediaStream;
            _mediaRecorder = null;
            _clearStopFlushTimer();
            _stopFlushTimer = setTimeout(() => {
                _stopFlushTimer = null;
                _releaseStream(activeStream);
                if (!_isListening && typeof navigator !== 'undefined' && navigator.audioSession) {
                    try { navigator.audioSession.type = 'playback'; } catch (e) {}
                }
            }, 1500);
            try {
                // Do not call requestData() before stop(): stop() flushes the final segment,
                // and requestData()+stop() back-to-back corrupts fMP4 on iOS WebKit.
                // Tracks and audioSession are released inside recorder.onstop once flushed.
                activeRecorder.stop();
            } catch (e) {
                _clearStopFlushTimer();
                _releaseStream(activeStream);
                if (!_isListening && typeof navigator !== 'undefined' && navigator.audioSession) {
                    try { navigator.audioSession.type = 'playback'; } catch (e2) {}
                }
            }
        } else {
            _stopTracks();
            if (typeof navigator !== 'undefined' && navigator.audioSession) {
                try { navigator.audioSession.type = 'playback'; } catch (e) {}
            }
        }

        const finalText = (_accumulatedFinal + ' ' + _currentInterim).trim() || _bestTranscript || '';
        _accumulatedFinal = '';
        _currentInterim = '';
        _bestTranscript = '';

        if (wasListening && _onFinalCallback && !isCloud) {
            const cb = _onFinalCallback;
            _onFinalCallback = null;
            cb(finalText || '');
        }
    }

    function cancelListening() {
        _isListening = false;
        _sessionToken++;
        _currentRecognitionStarter = null;
        _onFinalCallback = null;
        _onAudioReadyCallback = null;
        _accumulatedFinal = '';
        _currentInterim = '';
        _bestTranscript = '';
        _cleanupTimers();
        _cleanupRecognition();
        const nativePlugin = _getCapacitorSpeechPlugin();
        if (nativePlugin && typeof nativePlugin.stop === 'function') {
            try { nativePlugin.stop().catch(() => {}); } catch (e) {}
        }
        _stopTracks();
        if (typeof navigator !== 'undefined' && navigator.audioSession) {
            try { navigator.audioSession.type = 'playback'; } catch (e) {}
        }
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && _isListening) cancelListening();
        });
    }

    // ---- Text Normalization & Fuzzy Token Matching ----
    function normalizeForSpeech(text) {
        return String(text || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') // remove accent marks for relaxed comparison
            .replace(/[¿?¡!.,;:«»"'\(\)\/\-_–—]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // Splits on whitespace, colons between digits, hyphens, dashes, and punctuation
    // so signs (e.g. -, --, --, quotes) don't form phantom tokens that lower accuracy.
    function tokenize(text) {
        const cleaned = String(text || '')
            .replace(/(\d):(\d)/g, '$1 $2')
            .replace(/[-–—/\\()[\]{}«»"“”'’¿?¡!.,;:*~_+=]/g, ' ')
            .trim();
        const rawTokens = cleaned.split(/\s+/).filter(Boolean);
        return rawTokens.map(raw => ({
            raw,
            norm: normalizeForSpeech(raw)
        })).filter(t => t.norm.length > 0);
    }

    // Word-level Levenshtein distance
    function levenshtein(a, b) {
        const matrix = [];
        for (let i = 0; i <= b.length; i++) matrix[i] = [i];
        for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

        for (let i = 1; i <= b.length; i++) {
            for (let j = 1; j <= a.length; j++) {
                if (b.charAt(i - 1) === a.charAt(j - 1)) {
                    matrix[i][j] = matrix[i - 1][j - 1];
                } else {
                    matrix[i][j] = Math.min(
                        matrix[i - 1][j - 1] + 1, // substitution
                        matrix[i][j - 1] + 1,     // insertion
                        matrix[i - 1][j] + 1      // deletion
                    );
                }
            }
        }
        return matrix[b.length][a.length];
    }

    const WHISPER_HALLUCINATION_PATTERNS = [
        /subt[íi]tulos\s+(realizados|creados|hechos|por)\b[^.?!]*/gi,
        /subtitulado\s+por\b[^.?!]*/gi,
        /amara\.org/gi,
        /suscr[íi]bete\s+al\s+canal[^.?!]*/gi,
        /gracias\s+por\s+ver(\s+el\s+v[íi]deo)?[^.?!]*/gi,
        /feliratozta\b[^.?!]*/gi,
        /a\s+feliratokat\s+k[ée]sz[íi]tette\b[^.?!]*/gi,
        /k[öo]sz[öo]n[öo]m\s+a\s+figyelmet[^.?!]*/gi,
        /subtitles\s+by\b[^.?!]*/gi,
        /thank\s+you\s+for\s+watching[^.?!]*/gi,
        /sous-titrage\s+(st'?501|soci[ée]t[ée]\s+radio-canada)\b[^.?!]*/gi,
        /sous-titres\s+(r[ée]alis[ée]s|faits|par)\b[^.?!]*/gi,
        /merci\s+d['’]avoir\s+regard[ée]\b[^.?!]*/gi,
        /n['’]h[ée]sitez\s+pas\s+[àa]\s+vous\s+abonner\b[^.?!]*/gi,
        /visionnage\b[^.?!]*/gi,
        /sottotitoli\s+(creati|a\s+cura\s+di)\b[^.?!]*/gi,
        /grazie\s+per\s+la\s+visione\b[^.?!]*/gi
    ];

    function stripWhisperHallucinations(text) {
        if (!text) return '';
        let cleaned = String(text);
        for (const pattern of WHISPER_HALLUCINATION_PATTERNS) {
            cleaned = cleaned.replace(pattern, '');
        }
        return cleaned.replace(/\s+/g, ' ').trim();
    }

    function _detectPhoneticLang(langHint, textSample) {
        if (langHint) {
            const l = String(langHint).toLowerCase().split('-')[0];
            if (typeof PHONETIC_FOLDERS !== 'undefined' && PHONETIC_FOLDERS[l]) return l;
            if (l.startsWith('hu')) return 'hu';
            if (l.startsWith('es')) return 'es';
            if (l.startsWith('fr')) return 'fr';
            if (l.startsWith('it')) return 'it';
            if (l.startsWith('pl')) return 'pl';
        }
        if (textSample) {
            const s = String(textSample);
            if (/[őűŐŰ]|\b(hogy|vagy|laksz|szia|köszönöm|milyen)\b|(gy|sz|zs|cs|ly|ny|ty)/i.test(s)) {
                return 'hu';
            }
            if (/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/i.test(s) || /\b(jest|bardzo|dzień|proszę|dziękuję|przepraszam)\b/i.test(s)) {
                return 'pl';
            }
            if (/[ñ¿¡]/i.test(s)) {
                return 'es';
            }
        }
        const active = getSpeechLang();
        if (active) {
            const actBase = active.toLowerCase().split('-')[0];
            if (typeof PHONETIC_FOLDERS !== 'undefined' && PHONETIC_FOLDERS[actBase]) return actBase;
        }
        if (typeof Lang !== 'undefined' && typeof Lang.code === 'function') {
            const code = Lang.code().toLowerCase().split('-')[0];
            if (typeof PHONETIC_FOLDERS !== 'undefined' && PHONETIC_FOLDERS[code]) return code;
        }
        return 'es';
    }

    // Hungarian phonetic folding: resolves Hungarian digraph homophones and assimilations
    // while preserving Hungarian 'h' and 'b'/'v' distinctions.
    function phoneticFoldHu(word) {
        if (!word) return '';
        return String(word)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/x/g, 'ksz')
            .replace(/ggy|gyj|dj/g, 'gy')
            .replace(/tty|tyj|tj/g, 'ty')
            .replace(/nny|nyj|nj/g, 'ny')
            .replace(/ly|jj/g, 'j')
            .replace(/ccs|tsz|ts/g, 'cs')
            .replace(/ddzs|dzsj|ds/g, 'dzs')
            .replace(/szs/g, 's')
            .replace(/ssz/g, 'sz')
            .replace(/(.)\1+/g, '$1');
    }

    // Spanish phonetic folding: resolves betacismo (b/v), silent h, seseo (z/ce/ci <-> s),
    // yeísmo (ll <-> y, word-final -y <-> -i), g/j before e/i, c/qu/k velars, and sinalefa
    // vowel fusions across word boundaries (e.g. 'voy a hablar' <-> 'voy hablar', 'a ver' <-> 'haber').
    function phoneticFoldEs(word) {
        if (!word) return '';
        return String(word)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/ch/g, '\u010d')      // protect 'ch' (/tʃ/) before stripping silent 'h'
            .replace(/h/g, '')             // silent 'h' ('hola' <-> 'ola', 'haber' <-> 'a ver', 'hablar' <-> 'ablar')
            .replace(/ll/g, 'y')           // yeísmo ('valla' <-> 'vaya', 'calló' <-> 'cayó', 'pollo' <-> 'poyo')
            .replace(/y$/g, 'i')           // word-final '-y' /i/ ('hay' <-> 'ahí' <-> 'ay', 'hoy' <-> 'oi')
            .replace(/v/g, 'b')            // betacismo ('vaca' <-> 'baca', 'tubo' <-> 'tuvo', 'vienes' <-> 'bienes')
            .replace(/que/g, 'ke')
            .replace(/qui/g, 'ki')
            .replace(/ce/g, 'se')          // seseo ('cena' <-> 'sena', 'cocer' <-> 'coser', 'hice' <-> 'hise')
            .replace(/ci/g, 'si')          // seseo ('cien' <-> 'sien', 'cierra' <-> 'sierra')
            .replace(/z/g, 's')            // seseo ('casa' <-> 'caza', 'vez' <-> 'ves', 'haz' <-> 'has')
            .replace(/ge/g, 'je')          // velar fricative ('gente' <-> 'jente', 'coger' <-> 'cojer')
            .replace(/gi/g, 'ji')          // velar fricative ('elegir' <-> 'elejir', 'gira' <-> 'jira')
            .replace(/gue/g, 'ge')
            .replace(/gui/g, 'gi')
            .replace(/ca/g, 'ka')
            .replace(/co/g, 'ko')
            .replace(/cu/g, 'ku')
            .replace(/qu/g, 'k')
            .replace(/x/g, 'ks')
            .replace(/(.)\1+/g, '$1');     // collapse adjacent duplicates ('rr'->'r', sinalefa 'aa'->'a', 'ee'->'e')
    }

    // French phonetic folding: resolves silent final consonants (-s, -t, -d, -p, -x, -z),
    // silent h (both muet and aspiré), verb ending homophones (-er/-ez/-é/-és/-ée/-ées),
    // soft/hard c & g, ç -> s, qu/k -> k, ph -> f, eau/au -> o, ai/ei -> e, ou -> u,
    // and nasal/consonant fusions.
    function phoneticFoldFr(word) {
        if (!word) return '';
        let w = String(word)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');

        // 1. Common digraphs & sound equivalences
        w = w
            .replace(/ph/g, 'f')
            .replace(/eau|au/g, 'o')
            .replace(/ou/g, 'u')
            .replace(/ai|ei/g, 'e')
            .replace(/qu/g, 'k')
            .replace(/ç/g, 's')
            .replace(/ch/g, '\u0161'); // protect 'ch' (/ʃ/)

        // Soft c and g before e/i/y
        w = w
            .replace(/c(?=[eiy])/g, 's')
            .replace(/c/g, 'k')
            .replace(/g(?=[eiy])/g, 'j');

        // Silent h
        w = w.replace(/h/g, '');

        // Verb infinitives / participles ending homophones: -er, -ez -> -e
        w = w.replace(/e[rz]$/, 'e');

        // 3rd person plural verb ending -ent (e.g. parlent -> parle)
        w = w.replace(/ent$/, 'e');

        // Strip silent final consonants in French: -s, -t, -d, -p, -x, -z, -g
        w = w.replace(/[stpd xzg]+$/, '');

        // Collapse duplicate letters
        w = w.replace(/(.)\1+/g, '$1');

        return w;
    }

    // Italian phonetic folding: resolves silent h (ho/o, hanno/anno, ha/a),
    // ch/gh velars, soft c/g before e/i, sc before e/i, gn, gl,
    // and double consonant degemination.
    function phoneticFoldIt(word) {
        if (!word) return '';
        let w = String(word)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');

        // 1. ch and gh before e/i are velars (/k/ and /g/)
        w = w.replace(/ch/g, 'k').replace(/gh/g, 'g');
        // Silent h in Italian: ho -> o, ha -> a, hanno -> anno
        w = w.replace(/h/g, '');

        // 2. Soft c and g before e/i
        w = w.replace(/c(?=[ei])/g, '\u010d');
        w = w.replace(/g(?=[ei])/g, '\u01f5');
        w = w.replace(/c/g, 'k');

        // 3. Digraphs sc (/ʃ/), gl (/ʎ/), gn (/ɲ/)
        w = w.replace(/sc(?=[ei])/g, '\u0161');
        w = w.replace(/gli(?=[aeou])/g, '\u028e');
        w = w.replace(/gn/g, '\u0272');

        // 4. Degemination: collapse double consonants
        w = w.replace(/(.)\1+/g, '$1');

        return w;
    }

    // Polish phonetic folding: resolves rz/ż, ó/u, ch/h homophones,
    // soft consonants (ci, si, zi, ni, dzi before vowels),
    // word-final nasal reduction (-ę -> -e), word-final devoicing (b->p, d->t, g->k, w->f, z->s, etc.),
    // and double consonant degemination.
    function phoneticFoldPl(word) {
        if (!word) return '';
        let w = String(word).toLowerCase().trim();

        // 1. Strict homophones
        w = w.replace(/rz/g, 'ż')
             .replace(/ó/g, 'u')
             .replace(/ch/g, 'h');

        // 2. Soft/palatal consonant variants before vowels (ci/si/zi/ni/dzi + vowel)
        w = w.replace(/dzi(?=[aąeęioóuy])/g, 'dź')
             .replace(/ci(?=[aąeęioóuy])/g, 'ć')
             .replace(/si(?=[aąeęioóuy])/g, 'ś')
             .replace(/zi(?=[aąeęioóuy])/g, 'ź')
             .replace(/ni(?=[aąeęioóuy])/g, 'ń');

        // 3. Word-final nasal vowel reduction (-ę -> -e)
        w = w.replace(/ę$/g, 'e');

        // 4. Voicing assimilation in clusters: w after voiceless consonant -> f
        w = w.replace(/([ptkscśchf])w/g, '$1f');

        // 5. Final obstruent devoicing at word end
        w = w.replace(/b$/g, 'p')
             .replace(/d$/g, 't')
             .replace(/g$/g, 'k')
             .replace(/w$/g, 'f')
             .replace(/z$/g, 's')
             .replace(/ż$/g, 'sz')
             .replace(/ź$/g, 'ś')
             .replace(/dź$/g, 'ć');

        // 6. Degemination: collapse duplicate letters
        w = w.replace(/(.)\1+/g, '$1');

        return w;
    }

    // Czech phonetic folding: resolves i/y, í/ý, ú/ů, mě/mně homophones,
    // soft palatal clusters (dě/tě/ně, di/ti/ni),
    // word-final devoicing (b->p, d->t, ď->ť, v->f, z->s, ž->š, h->ch),
    // and double consonant degemination.
    function phoneticFoldCs(word) {
        if (!word) return '';
        let w = String(word).toLowerCase().trim();

        // 1. Strict homophones
        w = w.replace(/mně/g, 'mě')
             .replace(/y/g, 'i')
             .replace(/ý/g, 'í')
             .replace(/ů/g, 'ú');

        // 2. Soft/palatal consonant normalizations before e/i
        w = w.replace(/mě/g, 'mňe')
             .replace(/dě/g, 'ďe')
             .replace(/tě/g, 'ťe')
             .replace(/ně/g, 'ňe')
             .replace(/di/g, 'ďi')
             .replace(/ti/g, 'ťi')
             .replace(/ni/g, 'ňi')
             .replace(/dí/g, 'ďí')
             .replace(/tí/g, 'ťí')
             .replace(/ní/g, 'ňí');

        // 3. Regressive voicing assimilation before voiceless consonants
        w = w.replace(/v(?=[ptkscštchf])/g, 'f')
             .replace(/b(?=[ptkscštchf])/g, 'p')
             .replace(/d(?=[ptkscštchf])/g, 't')
             .replace(/z(?=[ptkscštchf])/g, 's')
             .replace(/ž(?=[ptkscštchf])/g, 'š');

        // 4. Final obstruent devoicing at word end
        w = w.replace(/b$/g, 'p')
             .replace(/d$/g, 't')
             .replace(/ď$/g, 'ť')
             .replace(/g$/g, 'k')
             .replace(/v$/g, 'f')
             .replace(/z$/g, 's')
             .replace(/ž$/g, 'š')
             .replace(/h$/g, 'ch');

        // 5. Degemination: collapse duplicate letters
        w = w.replace(/(.)\1+/g, '$1');

        return w;
    }

    // Slovak phonetic folding: resolves i/y, í/ý homophones, ä/e equivalence,
    // soft palatal clusters (de/te/ne/le, di/ti/ni/li),
    // word-final devoicing (b->p, d->t, ď->ť, v->f, z->s, ž->š, h->ch, dz->c, dž->č),
    // regressive voicing assimilation, and double consonant degemination.
    function phoneticFoldSk(word) {
        if (!word) return '';
        let w = String(word).toLowerCase().trim();

        // 1. Strict homophones & vowel equivalents
        w = w.replace(/y/g, 'i')
             .replace(/ý/g, 'í')
             .replace(/ä/g, 'e');

        // 2. Soft/palatal consonant normalizations before e/i
        w = w.replace(/de/g, 'ďe')
             .replace(/te/g, 'ťe')
             .replace(/ne/g, 'ňe')
             .replace(/le/g, 'ľe')
             .replace(/di/g, 'ďi')
             .replace(/ti/g, 'ťi')
             .replace(/ni/g, 'ňi')
             .replace(/li/g, 'ľi')
             .replace(/dí/g, 'ďí')
             .replace(/tí/g, 'ťí')
             .replace(/ní/g, 'ňí')
             .replace(/lí/g, 'ľí');

        // 3. Regressive voicing assimilation before voiceless consonants
        w = w.replace(/v(?=[ptkscštchf])/g, 'f')
             .replace(/b(?=[ptkscštchf])/g, 'p')
             .replace(/d(?=[ptkscštchf])/g, 't')
             .replace(/ď(?=[ptkscštchf])/g, 'ť')
             .replace(/g(?=[ptkscštchf])/g, 'k')
             .replace(/z(?=[ptkscštchf])/g, 's')
             .replace(/ž(?=[ptkscštchf])/g, 'š')
             .replace(/h(?=[ptkscštchf])/g, 'ch');

        // 4. Final obstruent devoicing at word end
        w = w.replace(/dz$/g, 'c')
             .replace(/dž$/g, 'č')
             .replace(/b$/g, 'p')
             .replace(/d$/g, 't')
             .replace(/ď$/g, 'ť')
             .replace(/g$/g, 'k')
             .replace(/v$/g, 'f')
             .replace(/z$/g, 's')
             .replace(/ž$/g, 'š')
             .replace(/h$/g, 'ch');

        // 5. Degemination: collapse duplicate letters
        w = w.replace(/(.)\1+/g, '$1');

        return w;
    }

    function genericPhoneticFold(word) {
        if (!word) return '';
        return String(word)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/(.)\1+/g, '$1');
    }

    const PHONETIC_FOLDERS = {
        hu: phoneticFoldHu,
        es: phoneticFoldEs,
        fr: phoneticFoldFr,
        it: phoneticFoldIt,
        pl: phoneticFoldPl,
        cs: phoneticFoldCs,
        sk: phoneticFoldSk
    };

    function registerPhoneticFolder(langCode, folderFn) {
        if (!langCode || typeof folderFn !== 'function') return;
        const code = String(langCode).toLowerCase().split('-')[0];
        PHONETIC_FOLDERS[code] = folderFn;
    }

    function _getPhoneticFolder(lang) {
        const base = String(lang || (typeof Lang !== 'undefined' ? Lang.code() : 'es')).toLowerCase().split('-')[0];
        return PHONETIC_FOLDERS[base] || genericPhoneticFold;
    }

    function phoneticFold(word, langHint) {
        if (!word) return '';
        const lang = _detectPhoneticLang(langHint, word);
        const folder = _getPhoneticFolder(lang);
        return folder(word);
    }

    // Check if two individual words are phonetically close enough
    function isWordMatch(targetNorm, recNorm, langHint) {
        if (!targetNorm || !recNorm) return false;
        if (targetNorm === recNorm) return true;

        const lang = _detectPhoneticLang(langHint, `${targetNorm} ${recNorm}`);
        const folder = _getPhoneticFolder(lang);
        const targetFold = folder(targetNorm);
        const recFold = folder(recNorm);
        if (targetFold && targetFold === recFold) return true;

        // Number words vs digits tolerance from language profile
        const numMap = (typeof Lang !== 'undefined' && typeof Lang.numberWords === 'function')
            ? Lang.numberWords(lang)
            : {
                '1': ['uno', 'una', 'un', 'egy'], '2': ['dos', 'ketto', 'ket'], '3': ['tres', 'harom'],
                '4': ['cuatro', 'negy'], '5': ['cinco', 'ot'], '6': ['seis', 'hat'],
                '7': ['siete', 'het'], '8': ['ocho', 'nyolc'], '9': ['nueve', 'kilenc'],
                '10': ['diez', 'tiz']
            };
        if ((numMap[recNorm] || []).includes(targetNorm) || (numMap[targetNorm] || []).includes(recNorm)) return true;

        // Abbreviation & contraction equivalence from language profile
        const abbrMap = (typeof Lang !== 'undefined' && typeof Lang.speechAbbreviations === 'function')
            ? Lang.speechAbbreviations(lang)
            : { 'db': 'darab', 'pa': 'para', 'pal': 'parael', 'al': 'ael', 'del': 'deel' };
        if (abbrMap[recNorm] === targetNorm || abbrMap[targetNorm] === recNorm) return true;

        // Short words (<= 3 chars) need exact or phonetic match
        if (targetNorm.length <= 3) return false;

        // Allow Levenshtein distance 1 for 4-7 chars, 2 for 8+ chars (on raw norm or phonetic fold)
        const maxDist = targetNorm.length >= 8 ? 2 : 1;
        if (levenshtein(targetNorm, recNorm) <= maxDist) return true;
        if (targetFold.length >= 4 && levenshtein(targetFold, recFold) <= (targetFold.length >= 8 ? 2 : 1)) return true;
        return false;
    }

    // Boundary merge/split check: requires exact normalized or phoneticFold equality
    // so 1-letter words (like Spanish 'a') are only merged when a genuine phonetic fusion
    // occurred (e.g. 'va'+'a' -> 'ba' === 'va', 'a'+'hablar' -> 'ablar' === 'hablar',
    // 'a'+'ver' -> 'aber' === 'haber', 'hol'+'laksz' -> 'holaksz' === 'hollax'),
    // and never swallowed by a 1-char Levenshtein deletion on an unrelated word like 'vamos'.
    function isBoundaryMergeMatch(mergedNorm, singleNorm, lang) {
        if (!mergedNorm || !singleNorm) return false;
        if (mergedNorm === singleNorm) return true;
        const folder = _getPhoneticFolder(lang);
        const mFold = folder(mergedNorm);
        const sFold = folder(singleNorm);
        return !!(mFold && mFold === sFold);
    }

    // Evaluates target sentence against spoken transcript with word-by-word alignment
    // and multi-token word boundary handling (merged compounds/sinalefa like 'hol laksz' -> 'hollax',
    // 'voy a hablar' -> 'voy hablar', 'vamos a ver' -> 'vamos haber', 'por qué' <-> 'porque').
    function evaluate(targetSentence, recognizedTranscript, langHint) {
        const cleanedTranscript = stripWhisperHallucinations(recognizedTranscript);
        const targetTokens = tokenize(targetSentence);
        const recTokens = tokenize(cleanedTranscript);
        const lang = _detectPhoneticLang(langHint, `${targetSentence || ''} ${cleanedTranscript || ''}`);

        if (!targetTokens.length) {
            return { isCorrect: true, accuracy: 100, words: [], transcript: cleanedTranscript };
        }

        // Align target tokens with recognized tokens
        const matchedIndices = new Set();
        const wordResults = [];
        let recPointer = 0;

        for (let i = 0; i < targetTokens.length; i++) {
            const t = targetTokens[i];
            let found = false;

            // Check if t + nextT fused into a single recognized token (e.g. 'hol laksz' -> 'hollax',
            // 'a ver' -> 'haber', 'voy a hablar' -> 'voy hablar', or leftward sinalefa 'va a ir' -> 'va ir')
            // when the following recognized token does not separately match nextT.
            if (i + 1 < targetTokens.length) {
                const nextT = targetTokens[i + 1];
                const mergedTargetNorm = t.norm + nextT.norm;
                for (let j = recPointer; j < recTokens.length; j++) {
                    if (matchedIndices.has(j)) continue;
                    if (isBoundaryMergeMatch(mergedTargetNorm, recTokens[j].norm, lang)) {
                        const nextRecExistsAndMatchesNextT = (j + 1 < recTokens.length) &&
                            !matchedIndices.has(j + 1) &&
                            isWordMatch(nextT.norm, recTokens[j + 1].norm, lang);
                        if (!nextRecExistsAndMatchesNextT) {
                            matchedIndices.add(j);
                            recPointer = Math.max(recPointer, j + 1);
                            wordResults.push({ word: t.raw, status: 'matched' });
                            wordResults.push({ word: nextT.raw, status: 'matched' });
                            i++; // Advance past nextT since both target tokens are matched
                            found = true;
                            break;
                        }
                    }
                }
                if (found) continue;
            }

            // 1. Search ahead up to 3 tokens in recognized list for 1-to-1 match
            const searchEnd = Math.min(recTokens.length, recPointer + 4);
            for (let j = recPointer; j < searchEnd; j++) {
                if (!matchedIndices.has(j) && isWordMatch(t.norm, recTokens[j].norm, lang)) {
                    matchedIndices.add(j);
                    recPointer = j + 1;
                    found = true;
                    break;
                }
            }

            // If not found ahead, scan backwards once if missed
            if (!found) {
                for (let j = 0; j < recTokens.length; j++) {
                    if (!matchedIndices.has(j) && isWordMatch(t.norm, recTokens[j].norm, lang)) {
                        matchedIndices.add(j);
                        found = true;
                        break;
                    }
                }
            }

            // 2. Fallback 2-to-1 merged boundary scan across all remaining tokens
            if (!found && i + 1 < targetTokens.length) {
                const nextT = targetTokens[i + 1];
                const mergedTargetNorm = t.norm + nextT.norm;
                for (let j = 0; j < recTokens.length; j++) {
                    if (!matchedIndices.has(j) && isBoundaryMergeMatch(mergedTargetNorm, recTokens[j].norm, lang)) {
                        matchedIndices.add(j);
                        recPointer = Math.max(recPointer, j + 1);
                        wordResults.push({ word: t.raw, status: 'matched' });
                        wordResults.push({ word: nextT.raw, status: 'matched' });
                        i++;
                        found = true;
                        break;
                    }
                }
                if (found) continue;
            }

            // 3. 1-to-2 split boundary match: ASR split one target word into two tokens
            // (e.g. 'porque' -> 'por qué', 'haber' -> 'a ver', 'viszontlátásra' -> 'viszont látásra')
            if (!found) {
                for (let j = 0; j + 1 < recTokens.length; j++) {
                    if (!matchedIndices.has(j) && !matchedIndices.has(j + 1)) {
                        const mergedRecNorm = recTokens[j].norm + recTokens[j + 1].norm;
                        if (isBoundaryMergeMatch(t.norm, mergedRecNorm, lang)) {
                            matchedIndices.add(j);
                            matchedIndices.add(j + 1);
                            recPointer = Math.max(recPointer, j + 2);
                            found = true;
                            break;
                        }
                    }
                }
            }

            wordResults.push({
                word: t.raw,
                status: found ? 'matched' : 'missed'
            });
        }

        const matchedCount = wordResults.filter(w => w.status === 'matched').length;
        const accuracy = Math.round((matchedCount / targetTokens.length) * 100);

        // A realistic threshold: 70%+ match counts as correct (or 100% for 1-word responses),
        // preventing learners from being failed due to minor background noise or ASR quirks.
        const minPassPercent = targetTokens.length <= 2 ? 100 : (targetTokens.length <= 4 ? 75 : 65);
        const isCorrect = accuracy >= minPassPercent;

        return {
            isCorrect,
            accuracy,
            matchedCount,
            totalCount: targetTokens.length,
            words: wordResults,
            transcript: cleanedTranscript
        };
    }

    function _applyCasingOf(sourceWord, replacementText) {
        if (!sourceWord || !replacementText) return replacementText;
        const firstChar = sourceWord.charAt(0);
        const isCap = firstChar === firstChar.toUpperCase() && firstChar !== firstChar.toLowerCase();
        if (isCap) {
            return replacementText.charAt(0).toUpperCase() + replacementText.slice(1).toLowerCase();
        }
        return replacementText.toLowerCase();
    }

    // Normalises phonetic homophones, sinalefa merges, and word boundaries in an ASR transcript
    // against the expected target sentence (e.g. 'hogy vadj' -> 'hogy vagy', 'hollax' -> 'hol laksz',
    // 'vamos haber' -> 'vamos a ver', 'voy hablar' -> 'voy a hablar', 'va ir' -> 'va a ir', 'baca' -> 'vaca'),
    // while leaving genuinely different or mispronounced words untouched.
    function canonicalizeTranscript(target, rawTranscript, langHint) {
        const cleanedRaw = stripWhisperHallucinations(rawTranscript);
        if (!target || !cleanedRaw) return cleanedRaw || '';
        const targetList = (Array.isArray(target) ? target : [target]).filter(Boolean);
        if (!targetList.length) return cleanedRaw;

        let bestTarget = targetList[0];
        if (targetList.length > 1) {
            let bestAcc = -1;
            for (const cand of targetList) {
                const res = evaluate(cand, cleanedRaw, langHint);
                if (res.accuracy > bestAcc) {
                    bestAcc = res.accuracy;
                    bestTarget = cand;
                }
            }
        }

        const lang = _detectPhoneticLang(langHint, `${bestTarget} ${cleanedRaw}`);
        const targetTokens = tokenize(bestTarget);
        const recTokens = tokenize(cleanedRaw);
        if (!targetTokens.length || !recTokens.length) return cleanedRaw;

        const usedTarget = new Set();
        const outEntries = [];

        for (let j = 0; j < recTokens.length; j++) {
            const r = recTokens[j];
            let replaced = false;

            // 1. Check 2-to-1 merged boundary / sinalefa match when nextR does not separately match t2
            for (let i = 0; i + 1 < targetTokens.length; i++) {
                if (usedTarget.has(i) || usedTarget.has(i + 1)) continue;
                const t1 = targetTokens[i];
                const t2 = targetTokens[i + 1];
                if (isBoundaryMergeMatch(t1.norm + t2.norm, r.norm, lang)) {
                    const nextRecMatchesT2 = (j + 1 < recTokens.length) && isWordMatch(t2.norm, recTokens[j + 1].norm, lang);
                    if (!nextRecMatchesT2) {
                        usedTarget.add(i);
                        usedTarget.add(i + 1);
                        outEntries.push({ text: _applyCasingOf(r.raw, `${t1.raw} ${t2.raw.toLowerCase()}`), matched: true });
                        replaced = true;
                        break;
                    }
                }
            }
            if (replaced) continue;

            // 2. 1-to-1 phonetic / fuzzy match
            for (let i = 0; i < targetTokens.length; i++) {
                if (usedTarget.has(i)) continue;
                const t = targetTokens[i];
                if (isWordMatch(t.norm, r.norm, lang)) {
                    usedTarget.add(i);
                    if (r.norm === t.norm) {
                        outEntries.push({ text: r.raw, matched: true });
                    } else {
                        outEntries.push({ text: _applyCasingOf(r.raw, t.raw), matched: true });
                    }
                    replaced = true;
                    break;
                }
            }
            if (replaced) continue;

            // 3. 1-to-2 split boundary match
            if (j + 1 < recTokens.length) {
                const nextR = recTokens[j + 1];
                for (let i = 0; i < targetTokens.length; i++) {
                    if (usedTarget.has(i)) continue;
                    const t = targetTokens[i];
                    if (isBoundaryMergeMatch(t.norm, r.norm + nextR.norm, lang)) {
                        usedTarget.add(i);
                        outEntries.push({ text: _applyCasingOf(r.raw, t.raw), matched: true });
                        j++;
                        replaced = true;
                        break;
                    }
                }
            }
            if (replaced) continue;

            outEntries.push({ text: r.raw, matched: false });
        }

        // If 100% of target words were spoken and matched, strip at most 1 stray trailing/leading
        // hallucinated noise word (e.g. from a trailing breath or button tap) so it doesn't fail the user.
        if (usedTarget.size === targetTokens.length && recTokens.length <= targetTokens.length + 1) {
            return outEntries.filter(e => e.matched).map(e => e.text).join(' ');
        }

        return outEntries.map(e => e.text).join(' ');
    }

    // Determine if candidate speech has cleanly and fully matched the target (100% words matched)
    function isFullTargetMatch(targetSentence, candidateTranscript) {
        if (!targetSentence || !candidateTranscript) return false;
        const targetTokens = tokenize(targetSentence);
        const recTokens = tokenize(candidateTranscript);
        if (!targetTokens.length || !recTokens.length) return false;

        // Ensure learner didn't just speak a long rambling sentence that happened to contain the target words
        const maxTokens = targetTokens.length <= 2
            ? targetTokens.length + 1
            : targetTokens.length + Math.max(2, Math.floor(targetTokens.length * 0.35));

        if (recTokens.length > maxTokens) return false;

        const evalResult = evaluate(targetSentence, candidateTranscript);
        return evalResult.accuracy >= 100 && evalResult.matchedCount === targetTokens.length;
    }

    return {
        isRecognitionSupported,
        isRecordingSupported,
        isSupported: () => isRecognitionSupported() || isRecordingSupported(),
        canSpeakNow,
        isCantSpeakNow: () => !canSpeakNow(),
        setCantSpeakNow,
        resetCantSpeakNow,
        resumeSpeaking: resetCantSpeakNow,
        startListening,
        stopListening,
        cancelListening,
        isListening: () => _isListening,
        releaseStream,
        getRecordedAudioUrl,
        getSttEndpoint,
        setSttEndpoint,
        getSttMode,
        setSttMode,
        isCloudSttAvailable,
        transcribeBlob,
        evaluate,
        isFullTargetMatch,
        normalizeForSpeech,
        phoneticFold,
        registerPhoneticFolder,
        canonicalizeTranscript
    };
})();

if (typeof window !== 'undefined') {
    window.SpeechInput = SpeechInput;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = SpeechInput;
}

