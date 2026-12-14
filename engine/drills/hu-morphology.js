// ============================================
// MORPHOLOGY DRILLER (Hungarian)
// ============================================
// A UI wrapper around engine/morphology/hungarian.js's ladder() — the exact
// function that already powers the Reader's tap-a-word step-by-step popup
// ("barátaimmal" -> barát -> barátaim -> barátaimmal). Nothing new to
// author: every question here is built from a real word-index entry run
// through the same decomposition the Reader already ships.
//
// Framed as decoding practice bridging Reader and Workshop, per the design
// doc's own description of this driller — dictionary-wide rather than
// curriculum-scoped, since multi-morpheme words need real inflectional
// stacking (case+possessive, plural+case) that the 5-lesson A1 course
// hasn't reached yet.
//
// Both exercise kinds here are multiple-choice, rendered by GrammarRunner.
// "Construction" (put a decomposed word back together) is a fill-blank
// rather than sentence-builder — GrammarRunner's sentence-builder always
// labels itself "Build the sentence", which reads wrong for assembling one
// word, so fill-blank fits the copy better without changes to the shared
// renderer.

const HuMorphologyDriller = (function () {
    'use strict';

    const PHASE = { SETTINGS: 1, SESSION: 2, RESULTS: 3 };
    const MODE = { COUNT: 'count', TIMED: 'timed' };
    const COUNT_OPTIONS = [5, 10, 15, 20, 30];
    const TIMER_PRESETS = [1, 2, 3, 5];
    const DECOY_COUNT = 3;
    const MAX_LEMMA_RANK = 6000;

    let _phase = PHASE.SETTINGS;
    let _container = null;

    // Each entry: { word, chain, breakdown } — ladder()'s own return
    // shape, kept as-is rather than re-normalised.
    let _stacked = null; // breakdown.length >= 2 - genuinely multi-suffix
    let _single = null;  // breakdown.length === 1
    let _loadError = false;
    let _renderGen = 0;

    // content/hu/reference/cases.json, shared with the Suffix Driller —
    // this driller decomposes the exact same case/plural/possessive
    // suffixes, just as a stack rather than one at a time, so the same
    // reference answers "what is this suffix, in general" here too. Each
    // ladder() breakdown row now carries a `concept` key (a case code, or
    // 'plural'/'possessive') matching this file's own top-level keys.
    let _reference = null;

    function _referenceFor(concept) {
        if (!_reference || !concept) return null;
        if (concept === 'plural' || concept === 'possessive') return _reference[concept] || null;
        return (_reference.cases && _reference.cases[concept]) || null;
    }

    let _mode = MODE.COUNT;
    let _knownOnly = false; // opt-in: only words already met in a completed lesson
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
    let _visHandler = null;
    let _pausedRemaining = 0;

    // ---- Helpers ----
    function _escapeHtml(text) {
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

    function _sample(list) {
        return list[Math.floor(Math.random() * list.length)];
    }

    function _formatTime(totalSeconds) {
        const m = Math.floor(totalSeconds / 60);
        const s = totalSeconds % 60;
        return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    // ---- Data loading (once) ----
    async function _load() {
        if (_stacked && _single) return true;
        _loadError = false;
        const [dict, wordIndex] = await Promise.all([
            fetch('imports/dictionary/hungarian-en.json').then(r => r.ok ? r.json() : null).catch(() => null),
            Content.json(Lang.content('indexes/word-index.json')).catch(() => null),
            (typeof Lexicon !== 'undefined' && Lexicon.load) ? Lexicon.load().catch(() => {}) : Promise.resolve(),
            Content.json(Lang.content('reference/cases.json')).catch(() => null).then(r => { _reference = r; }),
            (typeof TaughtWords !== 'undefined' && TaughtWords.load) ? TaughtWords.load().catch(() => {}) : Promise.resolve()
        ]);

        if (!dict || !Object.keys(dict).length || !wordIndex || !Object.keys(wordIndex).length) {
            _loadError = true;
            return false;
        }

        _stacked = [];
        _single = [];

        // word-index.json is grouped lemma-by-lemma (~100 forms per noun), so
        // cap forms per lemma to spread the 300-entry pool across 100+ lemmas.
        const MAX_PER_LEMMA_STACKED = 2;
        const MAX_PER_LEMMA_SINGLE = 1;
        const lemmaStackedCount = new Map();
        const lemmaSingleCount = new Map();

        const seen = new Set();
        for (const form in wordIndex) {
            if (_stacked.length >= 150 && _single.length >= 150) break;
            const tag = wordIndex[form][0];
            if (!tag || (tag.pos !== 'noun' && tag.pos !== 'adjective')) continue;
            const rank = Lexicon.frequencyRank(tag.lemma);
            if (rank === null || rank >= MAX_LEMMA_RANK) continue;
            if (seen.has(form)) continue;
            const sc = lemmaStackedCount.get(tag.lemma) || 0;
            const sg = lemmaSingleCount.get(tag.lemma) || 0;
            if (sc >= MAX_PER_LEMMA_STACKED && sg >= MAX_PER_LEMMA_SINGLE) continue;
            seen.add(form);

            const result = HungarianMorphology.ladder(form, dict, wordIndex, tag.lemma);
            if (!result.chain.length) continue;

            const entry = { word: form, lemma: tag.lemma, chain: result.chain, breakdown: result.breakdown };
            if (result.breakdown.length >= 2) {
                if (_stacked.length < 150 && sc < MAX_PER_LEMMA_STACKED) {
                    _stacked.push(entry);
                    lemmaStackedCount.set(tag.lemma, sc + 1);
                }
            } else {
                if (_single.length < 150 && sg < MAX_PER_LEMMA_SINGLE) {
                    _single.push(entry);
                    lemmaSingleCount.set(tag.lemma, sg + 1);
                }
            }
        }
        return true;
    }

    function _renderLoadError(options) {
        if (!_container) return;
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        _container.innerHTML = `
            <div class="gd-empty">
                <p>${offline ? 'You appear to be offline and the Hungarian morphology index is not cached yet.' : 'Could not load the Hungarian morphology index right now.'}</p>
                <button type="button" class="vbtn vbtn-primary" data-action="retry-load">Retry</button>
            </div>
        `;
        const retryBtn = _container.querySelector('[data-action="retry-load"]');
        if (retryBtn) retryBtn.addEventListener('click', () => render(_container, options));
    }

    // ---- Exercise builders -> GrammarRunner shapes ----
    function _decoyRoots(entry, pool, n) {
        const root = entry.chain[0].form;
        const candidates = pool.filter(e => e.chain[0].form !== root);
        return _shuffled(candidates).slice(0, n).map(e => e.chain[0].form);
    }

    function _buildDecomposition(entry, pool) {
        const decoys = _decoyRoots(entry, pool, DECOY_COUNT);
        if (decoys.length < DECOY_COUNT) return null;
        const root = entry.chain[0].form;
        const options = _shuffled([root, ...decoys]);
        return {
            kind: 'multiple-choice',
            question: `What's the root of "${entry.word}"?`,
            options,
            optionsLang: 'hu',
            correct: options.indexOf(root),
            explanation: `${entry.word} = ${entry.chain[entry.chain.length - 1].translation}`,
            audioText: entry.word,
            targetAnswer: true
        };
    }

    // Bug found 2026-08-20: this used to always read entry.breakdown[0] —
    // fine for a single-suffix word, but _buildRecognition below samples a
    // RANDOM row of entry.breakdown, and for a stacked word (the pool
    // deliberately weights toward these) that's often the 2nd or 3rd
    // suffix, not the 1st. Decoys ended up filtered/drawn against whatever
    // the word's FIRST suffix meant, unrelated to the suffix the question
    // actually asks about — e.g. a question about an instrumental case
    // ending could get possessive-meaning decoys, since those just
    // happened to be other entries' first suffix. Now takes the sampled
    // row itself, and samples one row per OTHER entry (matching the
    // original's "one decoy candidate per other entry" variety) rather
    // than always their first row either.
    function _decoyLabels(row, pool, n) {
        const candidates = pool
            .map(e => _sample(e.breakdown))
            .filter(b => b.label !== row.label);
        return _shuffled(candidates).slice(0, n).map(b => b.label);
    }

    function _buildRecognition(entry, pool) {
        const row = _sample(entry.breakdown);
        const decoys = _decoyLabels(row, pool, DECOY_COUNT);
        if (decoys.length < DECOY_COUNT) return null;
        const options = _shuffled([row.label, ...decoys]);
        return {
            kind: 'multiple-choice',
            question: `What does "-${row.suffix}" contribute to "${entry.word}"?`,
            options,
            correct: options.indexOf(row.label),
            explanation: row.why || undefined,
            audioText: entry.word,
            moreInfo: _referenceFor(row.concept)
        };
    }

    function _buildConstruction(entry) {
        const steps = entry.breakdown.map(b => `+ -${b.suffix} (${b.label})`).join(' ');
        // The reference for the LAST layer applied — usually the case,
        // when there is one, since a stack builds inside-out (plural or
        // possessive first, case last) and that's the layer a learner
        // most often stumbles on.
        const lastRow = entry.breakdown[entry.breakdown.length - 1];
        return {
            kind: 'fill-blank',
            sentence: `"${entry.chain[0].form}" (${entry.chain[0].translation}) ${steps} = ______`,
            answer: entry.word,
            explanation: `${entry.word} = ${entry.chain[entry.chain.length - 1].translation}`,
            audioText: entry.word,
            targetAnswer: true,
            moreInfo: _referenceFor(lastRow && lastRow.concept)
        };
    }

    function _buildExerciseFor(entry, pool) {
        const candidates = [_buildDecomposition(entry, pool), _buildRecognition(entry, pool)].filter(Boolean);
        if (entry.breakdown.length >= 2) candidates.push(_buildConstruction(entry));
        return candidates.length ? _sample(candidates) : null;
    }

    function _buildPool(targetCount) {
        // Weight toward stacked forms (the genuinely multi-step ones) but
        // keep some single-suffix items in the mix — a session that's only
        // ever three-layer words is a harder driller than the settings
        // screen promises.
        let source = _stacked.concat(_shuffled(_single).slice(0, Math.max(_stacked.length, 50)));
        if (_knownOnly && typeof TaughtWords !== 'undefined') {
            source = source.filter(entry => TaughtWords.isReached(entry.lemma));
        }
        if (!source || !source.length) return [];
        const limit = targetCount || 400;
        const shuffled = _shuffled(source);
        const out = [];
        for (let i = 0; i < shuffled.length && out.length < limit; i++) {
            const ex = _buildExerciseFor(shuffled[i], source);
            if (ex) out.push(ex);
        }
        return out;
    }

    function _takeN(pool, n) {
        const out = [];
        while (out.length < n) out.push(..._shuffled(pool));
        return out.slice(0, n);
    }

    // ================================================================
    //  RENDERING — Settings
    // ================================================================
    function _matchingCount() {
        let source = (_stacked || []).concat(_single || []);
        if (_knownOnly && typeof TaughtWords !== 'undefined') {
            source = source.filter(entry => TaughtWords.isReached(entry.lemma));
        }
        return source.length;
    }

    function _renderSettings() {
        const matchCount = _matchingCount();
        _container.innerHTML = `
            <div class="gd-settings">
                <h2 class="gd-title">Morphology Driller</h2>
                ${DrillInfo.buttonHtml('hu-morphology')}
                <p class="gd-hint">Take Hungarian words apart, and put them back together — the same
                    step-by-step breakdown the Reader shows when you tap a word. Runs on the full
                    dictionary, so it can go beyond your lessons so far.</p>

                <div class="vb-setting vb-setting-row${_knownOnly ? ' hv-setting-open' : ''}">
                    <label id="hm-known-label">Only words from my lessons</label>
                    <button type="button" class="geo-toggle" data-action="toggle-known" role="switch"
                        aria-checked="${_knownOnly}" aria-labelledby="hm-known-label">
                        <span class="geo-toggle-track"></span>
                        <span class="geo-toggle-shape geo-toggle-shape--off"></span>
                        <span class="geo-toggle-shape geo-toggle-shape--on"></span>
                    </button>
                </div>
                ${_knownOnly ? `<p class="gd-hint hv-info">${matchCount
                    ? `${matchCount} words match — only ones already met in a completed lesson.`
                    : 'No words from your completed lessons match yet — complete a lesson or turn this off to drill the full dictionary.'}</p>` : ''}

                <div class="vb-mode-switcher" role="tablist">
                    <button type="button" class="vb-mode-btn${_mode === MODE.COUNT ? ' active' : ''}"
                        data-mode="${MODE.COUNT}" role="tab" aria-selected="${_mode === MODE.COUNT}">By Count</button>
                    <button type="button" class="vb-mode-btn${_mode === MODE.TIMED ? ' active' : ''}"
                        data-mode="${MODE.TIMED}" role="tab" aria-selected="${_mode === MODE.TIMED}">Timed</button>
                </div>

                ${_mode === MODE.COUNT ? `
                    <div class="gd-setting">
                        <label for="hm-count">Number of questions</label>
                        <select id="hm-count" class="vb-select">
                            ${COUNT_OPTIONS.map(n => `
                                <option value="${n}"${n === _questionCount ? ' selected' : ''}>${n} questions</option>
                            `).join('')}
                        </select>
                    </div>
                ` : `
                    <div class="gd-setting">
                        <label for="hm-timer">Timer</label>
                        <select id="hm-timer" class="vb-select">
                            ${TIMER_PRESETS.map(v => `
                                <option value="${v}"${v === _timerMinutes ? ' selected' : ''}>${v === 1 ? '1 minute' : v + ' minutes'}</option>
                            `).join('')}
                        </select>
                    </div>
                `}

                <button type="button" class="vbtn vbtn-primary vbtn-block" data-action="start"${!matchCount ? ' disabled' : ''}>Start</button>
            </div>
        `;

        if (typeof DrillInfo !== 'undefined') DrillInfo.attach(_container);

        _container.querySelectorAll('[data-mode]').forEach(btn => {
            btn.addEventListener('click', () => { _mode = btn.dataset.mode; _renderSettings(); });
        });

        _container.querySelector('[data-action="toggle-known"]').addEventListener('click', function () {
            _knownOnly = !_knownOnly;
            _renderSettings();
        });

        const countSelect = _container.querySelector('#hm-count');
        if (countSelect) countSelect.addEventListener('change', e => { _questionCount = Number(e.target.value); });

        const timerSelect = _container.querySelector('#hm-timer');
        if (timerSelect) timerSelect.addEventListener('change', e => { _timerMinutes = Number(e.target.value); });

        _container.querySelector('[data-action="start"]').addEventListener('click', _startSession);
    }

    // ================================================================
    //  RENDERING — Session
    // ================================================================
    function _clearTimer() {
        if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
        if (_visHandler && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', _visHandler);
            _visHandler = null;
        }
        _pausedRemaining = 0;
    }

    function _attachVisibilityPause() {
        if (typeof document === 'undefined' || _visHandler) return;
        _visHandler = () => {
            if (_phase !== PHASE.SESSION || _mode !== MODE.TIMED) return;
            if (document.hidden) {
                if (_timerInterval) {
                    _pausedRemaining = Math.max(0, _endTime - Date.now());
                    clearInterval(_timerInterval);
                    _timerInterval = null;
                }
            } else if (!_timerInterval && _pausedRemaining > 0) {
                _endTime = Date.now() + _pausedRemaining;
                _pausedRemaining = 0;
                _timerInterval = setInterval(_tick, 250);
            }
        };
        document.addEventListener('visibilitychange', _visHandler);
    }

    function _startSession() {
        _clearTimer();
        const targetCount = _mode === MODE.COUNT ? _questionCount : 60;
        const pool = _buildPool(targetCount);
        _seen = 0;
        _correct = 0;
        _missedDetails = [];

        if (!pool.length) {
            _phase = PHASE.SETTINGS;
            _container.innerHTML = `
                <div class="gd-empty">
                    <p>No decomposable words available yet.</p>
                    <button type="button" class="vbtn vbtn-secondary" data-action="change-settings">Change settings</button>
                </div>
            `;
            _container.querySelector('[data-action="change-settings"]').addEventListener('click', _abortSession);
            return;
        }

        if (_mode === MODE.COUNT) {
            _queue = _takeN(pool, _questionCount);
        } else {
            _queue = _shuffled(pool);
            _timeRemaining = _timerMinutes * 60;
            _endTime = Date.now() + _timeRemaining * 1000;
            _timerInterval = setInterval(_tick, 250);
            _attachVisibilityPause();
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
        return _mode === MODE.COUNT ? `${base} · Question ${_queueIndex + 1} of ${_queue.length}` : base;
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
        GrammarRunner.render(exerciseRoot, {
            exercise: _queue[_queueIndex],
            onResult: (correct, details) => {
                _seen++;
                if (correct) {
                    _correct++;
                } else {
                    const ex = _queue[_queueIndex];
                    _missedDetails.push({
                        question: (details && details.question) || (ex ? ex.question || ex.sentence : 'Question'),
                        correct: (details && details.correct) || (ex ? ex.answer || ex.solution : ''),
                        user: (details && details.user) || '',
                        targetAnswer: !!(ex && ex.targetAnswer)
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
            _queue = _shuffled(_queue);
            _queueIndex = 0;
        }
        _renderSession();
    }

    // ================================================================
    //  RENDERING — Results
    // ================================================================
    function _finishSession() {
        _clearTimer();
        _phase = PHASE.RESULTS;
        if (typeof DrillHistory !== 'undefined') {
            DrillHistory.record('hu-morphology', { correct: _correct, wrong: _seen - _correct });
        }
        if (_correct > 0 && typeof XP !== 'undefined' && typeof XP.award === 'function') {
            XP.award(_correct * 2, 'hu-morphology', 'Hungarian Decomposition');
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
                                    <div class="gd-missed-q">${_escapeHtml(item.question)}</div>
                                    <div class="gd-missed-answers">
                                        ${item.user ? `<div class="gd-missed-user"><span class="gd-badge-wrong">Your answer:</span> <span${item.targetAnswer ? ' lang="hu"' : ''}>${_escapeHtml(item.user)}</span></div>` : ''}
                                        <div class="gd-missed-correct"><span class="gd-badge-correct">Correct:</span> <strong${item.targetAnswer ? ' lang="hu"' : ''}>${_escapeHtml(item.correct)}</strong></div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
                <div class="vspeed-results-actions">
                    <button type="button" class="vbtn vbtn-primary" data-action="play-again">Practice Again</button>
                    <button type="button" class="vbtn vbtn-secondary" data-action="change-settings">Change Settings</button>
                    <button type="button" class="sp-btn-link hu-results-exit" data-action="exit-workshop">Back to Workshop</button>
                </div>
            </div>
        `;

        _container.querySelector('[data-action="play-again"]').addEventListener('click', _startSession);
        _container.querySelector('[data-action="change-settings"]').addEventListener('click', _abortSession);
        const exitBtn = _container.querySelector('[data-action="exit-workshop"]');
        if (exitBtn) exitBtn.addEventListener('click', () => { if (typeof Workshop !== 'undefined') Workshop.close(); });

        if (typeof RecommendationEngine !== 'undefined') {
            RecommendationEngine.mountNextAction(_container, { excludeDrillerId: 'hu-morphology' });
        }
    }

    function _abortSession() {
        _clearTimer();
        _phase = PHASE.SETTINGS;
        _renderSettings();
    }

    // ================================================================
    //  PUBLIC API
    // ================================================================
    async function render(root, options) {
        const gen = ++_renderGen;
        _container = root;

        if (options && (options.autoStart || options.count)) {
            _clearTimer();
            _phase = PHASE.SETTINGS;
        }

        if (_phase === PHASE.SETTINGS) {
            _container.innerHTML = `<div class="gd-loading">Loading…</div>`;
            const ok = await _load();
            if (gen !== _renderGen) return;
            if (!ok) { _renderLoadError(options); return; }
            if (options && (options.autoStart || options.count)) {
                if (options.count) {
                    _mode = MODE.COUNT;
                    _questionCount = options.count;
                }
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
        _clearTimer();
        _phase = PHASE.SETTINGS;
    }

    return { render, stop };
})();
