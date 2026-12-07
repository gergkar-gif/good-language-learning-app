// ============================================
// LISTENING DRILLER
// ============================================
// Draws from content/<lang>/indexes/translation-index.json — the same
// sentence pairs Translation and Vocabulary Driller use, per-course —
// nothing authored specifically for this driller, per
// PARLOUR_LISTENING_SPEC.md §4's "the existing curriculum should provide
// much of the initial controlled content".
//
// Audio goes through engine/tts.js's ParlourTTS (cloud TTS, falling back to
// device speechSynthesis offline) — no audio files, no pipeline (spec §3,
// §13: "TTS can be used where appropriate", "do not build... long-form
// authentic listening infrastructure" for v1). The settings screen gates on
// ParlourTTS.available() (online, or a device voice as fallback) rather than
// requiring a device voice outright, so this driller works purely from the
// cloud provider on a device with no voice installed.
//
// Same shell as engine/drills/translation.js — settings -> session ->
// results, Count/Timed modes — but rendering goes to ListeningRunner
// instead of GrammarRunner, per spec §12: "Do not force audio exercises
// into the existing GrammarRunner."
//
// Four exercise types (spec §2), each normalised from the same pair:
//   Listen -> Meaning        multiple-choice English translations
//   Listen -> Spanish        multiple-choice Spanish sentences
//   Listen -> Type           type the full sentence
//   Listen -> Missing Word   partial transcript, type the blanked word
// One random applicable type per pair, same "mix instead of a type picker"
// approach as Vocabulary Driller — a builder returns null when a pair can't
// support it (e.g. too small a pool to find plausible decoys), so a session
// still naturally favours whichever types the data actually supports.

const ListeningDriller = (function () {
    'use strict';

    const PHASE = { SETTINGS: 1, SESSION: 2, RESULTS: 3 };
    const MODE = { COUNT: 'count', TIMED: 'timed' };
    const COUNT_OPTIONS = [5, 10, 15, 20, 30];
    const TIMER_PRESETS = [1, 2, 3, 5];
    const DECOY_COUNT = 3;
    const WORD_RE = /\p{L}+/gu;
    // Canonical CEFR ordering for the level picker — only levels the course
    // actually has sentences for are shown (found 2026-09-01: this picker
    // hardcoded A1/A2 only, so B1 — the majority of the Spanish course's
    // translation-index sentences — was reachable only via "All levels",
    // never as its own filter).
    const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

    let _phase = PHASE.SETTINGS;
    let _container = null;

    let _pairs = null; // content/<lang>/indexes/translation-index.json -> pairs[]
    let _loadedLang = null;
    let _loadError = false;
    let _renderGen = 0;
    let _pausedRemainingMs = 0;

    const TRACK = { CORE: 'core' };
    const TRACK_LABELS = { latam: 'Latin America', citizenship: 'Citizenship', cultura: 'Cultura y Ciudadanía' };

    let _mode = MODE.COUNT;
    let _level = 'all';
    let _track = TRACK.CORE;
    let _questionCount = 10;
    let _timerMinutes = 2;

    let _queue = [];
    let _queueIndex = 0;
    let _seen = 0;
    let _correct = 0;
    let _missedDetails = [];

    let _timerInterval = null;
    let _endTime = 0;
    let _timeRemaining = 0;

    // ---- Helpers ----
    function _esc(text) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(text)
            : String(text == null ? '' : text)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
    }

    function _shuffled(list) {
        const copy = list.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    function _formatTime(totalSeconds) {
        const m = Math.floor(totalSeconds / 60);
        const s = totalSeconds % 60;
        return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    function _wordCount(text) {
        return (text.match(/\S+/g) || []).length;
    }

    // ---- Data loading (per language) ----
    async function _load() {
        const lang = Lang.code();
        if (_pairs && _loadedLang === lang && !_loadError) return true;
        try {
            const index = await Content.json(Lang.content('indexes/translation-index.json'));
            if (Lang.code() !== lang) return false;
            if (!index || !Array.isArray(index.pairs)) {
                _loadError = true;
                _pairs = null;
                _loadedLang = null;
                return false;
            }
            _pairs = index.pairs;
            _loadedLang = lang;
            _loadError = false;
            return true;
        } catch (e) {
            if (Lang.code() === lang) {
                _loadError = true;
                _pairs = null;
                _loadedLang = null;
            }
            return false;
        }
    }

    document.addEventListener('language-changed', () => {
        _renderGen++;
        if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
        _pausedRemainingMs = 0;
        _pairs = null;
        _loadedLang = null;
        _loadError = false;
        _phase = PHASE.SETTINGS;
        _level = 'all';
        _track = TRACK.CORE;
    });

    document.addEventListener('visibilitychange', () => {
        if (_phase !== PHASE.SESSION || _mode !== MODE.TIMED) return;
        if (document.hidden) {
            if (_timerInterval) {
                clearInterval(_timerInterval);
                _timerInterval = null;
                _pausedRemainingMs = Math.max(0, _endTime - Date.now());
            }
        } else if (!_timerInterval && _pausedRemainingMs > 0) {
            _endTime = Date.now() + _pausedRemainingMs;
            _pausedRemainingMs = 0;
            _timerInterval = setInterval(_tick, 250);
        }
    });

    function _byLevel(level) {
        if (!level || level === 'all') return _pairs || [];
        const target = level.toUpperCase();
        return (_pairs || []).filter(p => p.level && p.level.toUpperCase() === target);
    }

    function _secondTrack(level) {
        const pair = _byLevel(level).find(p => p.track && p.track !== TRACK.CORE);
        return pair ? pair.track : null;
    }

    function _trackLabel(track) {
        return TRACK_LABELS[track] || (track.charAt(0).toUpperCase() + track.slice(1));
    }

    // Set by render() for engine- or plan-launched sessions (autoStart):
    // only sentences from lessons the learner has reached, and no falling
    // back to the whole index (ROADMAP 154). Manual Workshop use stays open.
    let _ready = false;

    function _poolFor(level, track) {
        let pool = _byLevel(level);
        if (_ready && typeof LearnerPath !== 'undefined' && LearnerPath.filterReached) pool = LearnerPath.filterReached(pool);
        if (_secondTrack(level)) pool = pool.filter(p => (p.track || TRACK.CORE) === track);
        return pool.length || _ready ? pool : _pairs;
    }

    // ---- Exercise builders — one per type in PARLOUR_LISTENING_SPEC.md §2 ----

    function _pairTarget(p) {
        return (typeof Lang !== 'undefined' && Lang.targetText) ? Lang.targetText(p) : (p.target || p.spanish || p.hungarian || '');
    }

    // Decoys of similar length from the same pool, so a learner can't just
    // spot the odd one out by size — spec §6's "linguistically plausible,
    // not obvious elimination", applied as a light, data-driven heuristic
    // rather than hand-authored near-miss sentences.
    function _pickSimilar(pool, pair, key, n) {
        const getVal = (p) => (key === 'english' || key === 'translation') ? (p.english || p.translation || '') : _pairTarget(p);
        const targetVal = getVal(pair);
        const targetLen = _wordCount(targetVal);
        const targetLower = targetVal.toLowerCase();
        let candidates = pool.filter(p => p !== pair && getVal(p).toLowerCase() !== targetLower);
        const similar = candidates.filter(p => Math.abs(_wordCount(getVal(p)) - targetLen) <= 2);
        if (similar.length >= n) candidates = similar;
        return _shuffled(candidates).slice(0, n).map(p => getVal(p));
    }

    function _buildMeaning(pair, pool) {
        const decoys = _pickSimilar(pool, pair, 'english', DECOY_COUNT);
        if (decoys.length < DECOY_COUNT) return null;
        const targetText = _pairTarget(pair);
        const english = pair.english || pair.translation || '';
        const options = _shuffled([english, ...decoys]);
        return {
            kind: 'listen-choice',
            audio: targetText,
            promptText: 'What does it mean?',
            options,
            correct: options.indexOf(english),
            transcript: targetText,
            translation: english
        };
    }

    function _buildSpanishChoice(pair, pool) {
        const targetText = _pairTarget(pair);
        const decoys = _pickSimilar(pool, pair, 'target', DECOY_COUNT);
        if (decoys.length < DECOY_COUNT) return null;
        const options = _shuffled([targetText, ...decoys]);
        const baseLang = (typeof Lang !== 'undefined' && Lang.baseCode) ? Lang.baseCode() : '';
        return {
            kind: 'listen-choice',
            audio: targetText,
            promptText: 'Which sentence did you hear?',
            options,
            optionsLang: baseLang,
            correct: options.indexOf(targetText),
            transcript: targetText,
            translation: pair.english || pair.translation || ''
        };
    }

    function _buildType(pair) {
        const targetText = _pairTarget(pair);
        return {
            kind: 'listen-type',
            audio: targetText,
            answer: targetText,
            transcript: targetText,
            translation: pair.english || pair.translation || ''
        };
    }

    // A blank shorter than 3 letters is usually "de/un/la" — trivially
    // guessable without listening at all, so the target word is picked from
    // whatever's left first.
    function _pickBlankWord(sentence) {
        const words = sentence.match(WORD_RE) || [];
        const eligible = words.filter(w => w.length >= 3);
        const pool = eligible.length ? eligible : words;
        return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
    }

    // Unicode-aware word boundaries so an accented word (día) is matched
    // correctly — plain \b treats accented letters as non-word characters.
    function _blank(sentence, word) {
        const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp('(^|[^\\p{L}])(' + escaped + ')([^\\p{L}]|$)', 'iu');
        const m = sentence.match(re);
        if (!m) return null;
        const start = m.index + m[1].length;
        return sentence.slice(0, start) + '_____' + sentence.slice(start + m[2].length);
    }

    function _buildMissingWord(pair) {
        const targetText = _pairTarget(pair);
        const word = _pickBlankWord(targetText);
        if (!word) return null;
        const blanked = _blank(targetText, word);
        if (!blanked) return null;
        return {
            kind: 'listen-missing-word',
            audio: targetText,
            sentence: blanked,
            answer: word,
            transcript: targetText,
            translation: pair.english || pair.translation || ''
        };
    }

    const BUILDERS = [_buildMeaning, _buildSpanishChoice, _buildType, _buildMissingWord];

    function _buildExerciseFor(pair, pool) {
        const candidates = BUILDERS.map(fn => fn(pair, pool)).filter(Boolean);
        return candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : null;
    }

    function _takeN(pool, n) {
        const shuffled = _shuffled(pool);
        const out = [];
        for (let i = 0; i < shuffled.length && out.length < n; i++) {
            const ex = _buildExerciseFor(shuffled[i], pool);
            if (ex) out.push(ex);
        }
        return out;
    }

    // ================================================================
    //  RENDERING — Settings
    // ================================================================
    function _renderSettings() {
        if (_loadError || !_pairs) {
            _container.innerHTML = `
                <h2 class="gd-title">Listening Practice</h2>
                <div class="gd-empty">Could not load listening sentences. Check your connection and try again.</div>
                <button type="button" class="vbtn vbtn-secondary" data-action="retry-load">Retry</button>
            `;
            const retryBtn = _container.querySelector('[data-action="retry-load"]');
            if (retryBtn) retryBtn.addEventListener('click', () => render(_container));
            return;
        }

        if (!ParlourTTS.available()) {
            _container.innerHTML = `
                <h2 class="gd-title">Listening Practice</h2>
                <div class="gd-empty">There's no audio available right now — you're offline and this
                    browser has no ${typeof Lang !== 'undefined' ? Lang.name() : 'course'} voice installed.
                    Reconnect, or add a device voice in your language/speech settings, then reopen
                    this driller.</div>
            `;
            return;
        }

        const levels = CEFR_ORDER.filter(l => _pairs.some(p => p.level === l));
        const secondTrack = _secondTrack(_level);
        if (_track !== TRACK.CORE && _track !== secondTrack) _track = TRACK.CORE;

        _container.innerHTML = `
            <div class="gd-settings">
                <h2 class="gd-title">Listening Practice</h2>
                ${DrillInfo.buttonHtml('listening')}
                <p class="gd-hint">Decode spoken ${Lang.name()} — meaning, matching, dictation and missing
                    words, all by ear. Play as many times as you like.</p>

                <div class="vb-mode-switcher" role="tablist">
                    <button type="button" class="vb-mode-btn${_mode === MODE.COUNT ? ' active' : ''}"
                        data-mode="${MODE.COUNT}" role="tab" aria-selected="${_mode === MODE.COUNT}">By Count</button>
                    <button type="button" class="vb-mode-btn${_mode === MODE.TIMED ? ' active' : ''}"
                        data-mode="${MODE.TIMED}" role="tab" aria-selected="${_mode === MODE.TIMED}">Timed</button>
                </div>

                <div class="gd-setting">
                    <label for="ld-level">Level</label>
                    <select id="ld-level" class="vb-select">
                        <option value="all">All levels (${_pairs.length} sentences)</option>
                        ${levels.map(l => `
                            <option value="${l}">${l} (${_pairs.filter(p => p.level === l).length} sentences)</option>
                        `).join('')}
                    </select>
                </div>

                ${secondTrack ? `
                    <div class="gd-setting">
                        <label>Track</label>
                        <div class="vb-mode-switcher" role="tablist">
                            <button type="button" class="vb-mode-btn${_track === TRACK.CORE ? ' active' : ''}"
                                data-track="${TRACK.CORE}" role="tab" aria-selected="${_track === TRACK.CORE}">Core</button>
                            <button type="button" class="vb-mode-btn${_track === secondTrack ? ' active' : ''}"
                                data-track="${secondTrack}" role="tab" aria-selected="${_track === secondTrack}">${_trackLabel(secondTrack)}</button>
                        </div>
                    </div>
                ` : ''}

                ${_mode === MODE.COUNT ? `
                    <div class="gd-setting">
                        <label for="ld-count">Number of items</label>
                        <select id="ld-count" class="vb-select">
                            ${COUNT_OPTIONS.map(n => `
                                <option value="${n}"${n === _questionCount ? ' selected' : ''}>${n} items</option>
                            `).join('')}
                        </select>
                    </div>
                ` : `
                    <div class="gd-setting">
                        <label for="ld-timer">Timer</label>
                        <select id="ld-timer" class="vb-select">
                            ${TIMER_PRESETS.map(v => `
                                <option value="${v}"${v === _timerMinutes ? ' selected' : ''}>${v === 1 ? '1 minute' : v + ' minutes'}</option>
                            `).join('')}
                        </select>
                    </div>
                `}

                <button type="button" class="vbtn vbtn-primary vbtn-block" data-action="start">Start</button>
            </div>
        `;

        if (typeof DrillInfo !== 'undefined') DrillInfo.attach(_container);

        _container.querySelectorAll('[data-mode]').forEach(btn => {
            btn.addEventListener('click', () => { _mode = btn.dataset.mode; _renderSettings(); });
        });

        _container.querySelectorAll('[data-track]').forEach(btn => {
            btn.addEventListener('click', () => { _track = btn.dataset.track; _renderSettings(); });
        });

        const levelSelect = _container.querySelector('#ld-level');
        levelSelect.value = _level;
        levelSelect.addEventListener('change', e => { _level = e.target.value; _renderSettings(); });

        const countSelect = _container.querySelector('#ld-count');
        if (countSelect) countSelect.addEventListener('change', e => { _questionCount = Number(e.target.value); });

        const timerSelect = _container.querySelector('#ld-timer');
        if (timerSelect) timerSelect.addEventListener('change', e => { _timerMinutes = Number(e.target.value); });

        _container.querySelector('[data-action="start"]').addEventListener('click', _startSession);
    }

    // ================================================================
    //  RENDERING — Session
    function _startSession() {
        const pool = _poolFor(_level, _track);
        _seen = 0;
        _correct = 0;
        _missedDetails = [];

        if (!pool.length) {
            _phase = PHASE.SETTINGS;
            _container.innerHTML = `
                <div class="gd-empty">No listening items found for this level yet.</div>
                <button type="button" class="vbtn vbtn-secondary" data-action="change-settings">Change settings</button>
            `;
            _container.querySelector('[data-action="change-settings"]').addEventListener('click', _abortSession);
            return;
        }

        const count = (_mode === MODE.COUNT) ? _questionCount : Math.min(30, pool.length);
        _queue = _takeN(pool, count);

        if (!_queue.length) {
            _phase = PHASE.SETTINGS;
            _container.innerHTML = `
                <div class="gd-empty">No listening items found for this level yet.</div>
                <button type="button" class="vbtn vbtn-secondary" data-action="change-settings">Change settings</button>
            `;
            _container.querySelector('[data-action="change-settings"]').addEventListener('click', _abortSession);
            return;
        }

        if (_mode === MODE.TIMED) {
            _pausedRemainingMs = 0;
            _timeRemaining = _timerMinutes * 60;
            _endTime = Date.now() + _timeRemaining * 1000;
            _timerInterval = setInterval(_tick, 250);
        }

        _queueIndex = 0;
        _phase = PHASE.SESSION;
        _renderSession();
    }

    function _tick() {
        const remaining = Math.max(0, Math.ceil((_endTime - Date.now()) / 1000));
        _timeRemaining = remaining;
        const el = _container.querySelector('.vspeed-timer-display');
        if (el) el.textContent = _formatTime(remaining);
        if (remaining <= 0) _finishSession();
    }

    function _scoreLabel() {
        const base = `${_correct}/${_seen} correct`;
        return _mode === MODE.COUNT ? `${base} · Item ${_queueIndex + 1} of ${_queue.length}` : base;
    }

    function _progressPercent() {
        if (_mode === MODE.COUNT) {
            return Math.min(100, Math.round((_seen / Math.max(1, _queue.length)) * 100));
        }
        const total = _timerMinutes * 60;
        const elapsed = Math.max(0, total - _timeRemaining);
        return Math.min(100, Math.round((elapsed / Math.max(1, total)) * 100));
    }

    function _renderSession() {
        _container.innerHTML = `
            <div class="driller-progress-track" aria-hidden="true">
                <div class="driller-progress-bar" style="width: ${_progressPercent()}%"></div>
            </div>
            <div class="gd-hud">
                <span class="gd-hud-score">${_scoreLabel()}</span>
                ${_mode === MODE.TIMED ? `<span class="vspeed-timer-display">${_formatTime(_timeRemaining)}</span>` : ''}
                <button type="button" class="gd-change-skill" data-action="change-settings">← Settings</button>
            </div>
            <div class="gd-exercise"></div>
        `;
        _container.querySelector('[data-action="change-settings"]').addEventListener('click', _abortSession);

        const exerciseRoot = _container.querySelector('.gd-exercise');
        if (typeof ParlourTTS !== 'undefined' && ParlourTTS.preload) {
            if (_queue[_queueIndex] && _queue[_queueIndex].audio) {
                ParlourTTS.preload({ text: _queue[_queueIndex].audio, type: 'listening' });
            }
            if (_queue[_queueIndex + 1] && _queue[_queueIndex + 1].audio) {
                ParlourTTS.preload({ text: _queue[_queueIndex + 1].audio, type: 'listening' });
            }
        }
        ListeningRunner.render(exerciseRoot, {
            exercise: _queue[_queueIndex],
            onResult: (correct, details) => {
                _seen++;
                if (correct) {
                    _correct++;
                } else {
                    const cur = _queue[_queueIndex];
                    _missedDetails.push({
                        question: (details && details.question) || (cur ? cur.transcript || cur.audio : 'Question'),
                        correct: (details && details.correct) || (cur ? cur.translation || cur.answer : ''),
                        user: (details && details.user) || ''
                    });
                }
                const score = _container.querySelector('.gd-hud-score');
                if (score) score.textContent = _scoreLabel();
                const bar = _container.querySelector('.driller-progress-bar');
                if (bar) bar.style.width = _progressPercent() + '%';
            },
            onNext: _nextExercise
        });
    }

    function _nextExercise() {
        if (_mode === MODE.COUNT && _queueIndex + 1 >= _queue.length) {
            _finishSession();
            return;
        }

        _queueIndex++;
        if (_queueIndex >= _queue.length) {
            const pool = _poolFor(_level, _track);
            _queue = _takeN(pool, Math.min(30, pool.length));
            _queueIndex = 0;
        }
        _renderSession();
    }

    // ================================================================
    //  RENDERING — Results
    // ================================================================
    function _finishSession() {
        if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
        _phase = PHASE.RESULTS;
        if (typeof DrillHistory !== 'undefined') {
            DrillHistory.record('listening', { correct: _correct, wrong: _seen - _correct });
        }
        if (_correct > 0 && typeof XP !== 'undefined' && typeof XP.award === 'function') {
            XP.award(_correct * 2, 'listening-driller', 'Listening Decoding');
        }
        _renderResults();
    }

    function _renderResults() {
        const accuracy = _seen ? Math.round((_correct / _seen) * 100) : 0;

        _container.innerHTML = `
            <div class="vspeed-results">
                <h3 class="vspeed-results-title">Session Results</h3>
                <div class="vspeed-results-grid">
                    <div class="vspeed-stat">
                        <span class="vspeed-stat-label">Correct</span>
                        <span class="vspeed-stat-value">${_correct}</span>
                    </div>
                    <div class="vspeed-stat">
                        <span class="vspeed-stat-label">Wrong</span>
                        <span class="vspeed-stat-value">${_seen - _correct}</span>
                    </div>
                    <div class="vspeed-stat">
                        <span class="vspeed-stat-label">Accuracy</span>
                        <span class="vspeed-stat-value">${accuracy}%</span>
                    </div>
                    <div class="vspeed-stat">
                        <span class="vspeed-stat-label">Total</span>
                        <span class="vspeed-stat-value">${_seen}</span>
                    </div>
                </div>
                ${_missedDetails.length ? `
                    <div class="gd-missed-recap">
                        <h4 class="gd-missed-title">Review Missed Items</h4>
                        <div class="gd-missed-list">
                            ${_missedDetails.map(item => `
                                <div class="gd-missed-card">
                                    <div class="gd-missed-q">${_esc(item.question)}</div>
                                    <div class="gd-missed-answers">
                                        ${item.user ? `<div class="gd-missed-user"><span class="gd-badge-wrong">Your answer:</span> ${_esc(item.user)}</div>` : ''}
                                        <div class="gd-missed-correct"><span class="gd-badge-correct">Correct:</span> <strong>${_esc(item.correct)}</strong></div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
                <div class="vspeed-results-actions">
                    <button type="button" class="vbtn vbtn-primary" data-action="play-again">Practice Again</button>
                    <button type="button" class="vbtn vbtn-secondary" data-action="change-settings">Change Settings</button>
                    <button type="button" class="vbtn vbtn-secondary" data-action="exit-workshop">Back to Workshop</button>
                </div>
            </div>
        `;

        _container.querySelector('[data-action="play-again"]').addEventListener('click', _startSession);
        _container.querySelector('[data-action="change-settings"]').addEventListener('click', _abortSession);
        const exitBtn = _container.querySelector('[data-action="exit-workshop"]');
        if (exitBtn) exitBtn.addEventListener('click', () => { if (typeof Workshop !== 'undefined') Workshop.close(); });

        if (typeof RecommendationEngine !== 'undefined') {
            RecommendationEngine.mountNextAction(_container, { excludeDrillerId: 'listening' });
        }
    }

    function _abortSession() {
        if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
        _pausedRemainingMs = 0;
        _phase = PHASE.SETTINGS;
        _renderSettings();
    }

    // ================================================================
    //  PUBLIC API
    // ================================================================
    async function render(root, options) {
        const gen = ++_renderGen;
        _container = root;
        _ready = options ? !!options.autoStart : (_phase === PHASE.SETTINGS ? false : _ready);

        if (options && (options.autoStart || options.count)) {
            if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
            _pausedRemainingMs = 0;
            _phase = PHASE.SETTINGS;
        }

        if (_phase === PHASE.SETTINGS) {
            _container.innerHTML = `<div class="gd-loading">Loading…</div>`;
            const ok = await _load();
            if (gen !== _renderGen) return;
            if (ok && options && (options.autoStart || options.count)) {
                if (options.count) {
                    _mode = MODE.COUNT;
                    _questionCount = options.count;
                }
                if (options.level) _level = options.level;
                _startSession();
            } else {
                _renderSettings();
            }
        } else if (_phase === PHASE.SESSION) {
            _renderSession();
        } else {
            _renderResults();
        }
    }

    // Called when the learner leaves this driller mid-session via the main
    // nav rather than its own "change settings"/finish controls — without
    // this, a Timed-mode session's setInterval keeps ticking forever
    // against a container that's already been torn down. Idempotent: safe
    // to call even when no timer is running.
    function stop() {
        _renderGen++;
        if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
        _pausedRemainingMs = 0;
        _phase = PHASE.SETTINGS;
        if (typeof ParlourTTS !== 'undefined' && ParlourTTS.stop) ParlourTTS.stop();
    }

    return { render, stop, _secondTrack, _poolFor, _load };
})();
