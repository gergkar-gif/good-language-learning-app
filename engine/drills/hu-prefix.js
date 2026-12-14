// ============================================
// PREFIX DRILLER (Hungarian)
// ============================================
// Hungarian's separable verbal prefixes (meg-, el-, ki-, be-, ...). The
// first version of this driller synthesised prefix+verb pairs by simple
// concatenation (any of the 15 prefixes onto any bare verb lemma) — wrong,
// caught by live testing turning up sentences like "emlékezik" + "át-" =
// "átemlékezik", which isn't a real Hungarian word. Prefix+verb combination
// in Hungarian isn't freely compositional (same reason "look up" and
// "look into" are real English phrasal verbs but "look sideways-under"
// isn't just because the pieces exist) — only specific pairs are attested,
// real words with real meanings.
//
// So instead: only pairs where BOTH the prefixed form and its bare stem
// are independent headwords in imports/dictionary/hungarian-en.json are
// used, and the prefixed form's own dictionary gloss is the answer for
// "what does this mean" — never a composed guess. That still leaves 1,000+
// attested pairs (checked directly against the dictionary file, 2026-08-19)
// to draw from. No A1 curriculum backing exists for this yet — prefixes
// only get "limited high-frequency exposure" in A1, the full system is an
// A2 topic — so like the Suffix Driller this runs dictionary-wide.
//
// Not in v1: prefix movement ("Bemegyek" vs "Megyek be") — the design doc
// itself calls this optional for a first pass.

const HuPrefixDriller = (function () {
    'use strict';

    const PHASE = { SETTINGS: 1, SESSION: 2, RESULTS: 3 };
    const MODE = { COUNT: 'count', TIMED: 'timed' };
    const COUNT_OPTIONS = [5, 10, 15, 20, 30];
    const TIMER_PRESETS = [1, 2, 3, 5];
    const DECOY_COUNT = 3;
    const MAX_LEMMA_RANK = 5000;

    // Same leak hu-verb.js already had to filter (2026-08-19): a dictionary
    // entry can carry a verb-tagged sense that's really a leftover
    // "participle of X:"/"verbal noun of X:" gloss, not a real translation
    // ("költő" = the noun "poet", not a conjugatable verb, despite
    // verbSense() finding a verb-tagged sense on it). hu-verb.js filters
    // this after calling verbSense(); this file called the same function on
    // both halves of every prefix pair without it — found auditing this
    // driller against the fix already made in its sibling (2026-08-20).
    const FORM_OF_GLOSS = /\b(participle|verbal noun|gerund|imperative) of\b/i;

    // Both halves being real dictionary headwords still isn't proof the
    // language actually treats them as a pair: "felejt" ("to forget")
    // happens to start with the prefix "fel-" ("up"), and the remainder
    // "ejt" ("to drop") is a real verb too — but no native speaker derives
    // "felejt" from those two pieces, and it doesn't behave like a real
    // separable-prefix verb (there's no "fel ejtem" for "I forget" the way
    // "fel" + "kelek" <-> "kelek fel" actually works). Found by a learner
    // hitting exactly this pairing in the driller (2026-08-21). Keyed by
    // "prefix:bareLemma" since only this specific coincidence is wrong —
    // "fel-" pairs with other real bare verbs are unaffected.
    // "kiabál" ("to shout") happens to start with "ki-" ("out") followed by
    // "abál" ("to steam/parboil food") — both real dictionary headwords,
    // but kiabál isn't derived from them (it's from kiált + the -bál
    // frequentative, unrelated to abál). Found via a learner report
    // (2026-09-01): the driller was showing kiabál's real "to shout" gloss
    // as if it were built from ki- + abál, which reads as nonsense.
    const KNOWN_FALSE_PAIRS = new Set(['fel:ejt', 'ki:abál']);

    // VERB_PREFIXES' own sense text is written for the Reader's tap-word
    // popup, where a qualifier reads fine alongside the whole surrounding
    // explanation. Every entry there is already a short word/phrase except
    // "meg" (Hungarian's single most common verb prefix, so this shows up
    // constantly), whose sense is dense enough to read as broken quiz copy
    // ("Which prefix means 'completive — often "up"/"through"/"done"'?").
    // Overridden here for display only — engine/morphology/hungarian.js's
    // own table is untouched, so the Reader's explanation is unaffected.
    const QUIZ_SENSE_OVERRIDE = { meg: 'completive, up/through/done' };
    function _quizSense(prefix) {
        return QUIZ_SENSE_OVERRIDE[prefix.prefix] || prefix.sense;
    }

    let _phase = PHASE.SETTINGS;
    let _container = null;

    let _prefixes = null; // [{prefix, sense}], longest prefix first
    let _loadError = false;
    let _renderGen = 0;

    // content/hu/reference/prefixes.json — a deeper note on each preverb
    // than the bare sense gloss (`_quizSense()`) already shown in the
    // question/explanation: aspectual role, dialectal variants, common
    // idiomatic extensions. Null if it failed to load; _referenceFor()
    // tolerates that (no "Learn more" panel shown).
    let _reference = null;
    function _referenceFor(prefix) {
        return (_reference && _reference[prefix]) || null;
    }
    // Each entry: an attested pair, both halves real dictionary headwords.
    let _pairs = null;    // [{prefix, sense, bareLemma, bareGloss, prefixedLemma, prefixedGloss}]

    let _mode = MODE.COUNT;
    let _knownOnly = false; // opt-in: only bare verbs already met in a completed lesson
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
        if (_prefixes && _pairs) return true;
        _loadError = false;
        const [dict] = await Promise.all([
            fetch('imports/dictionary/hungarian-en.json').then(r => r.ok ? r.json() : null).catch(() => null),
            (typeof Lexicon !== 'undefined' && Lexicon.load) ? Lexicon.load().catch(() => {}) : Promise.resolve(),
            Content.json(Lang.content('reference/prefixes.json')).catch(() => null).then(r => { _reference = r; }),
            (typeof TaughtWords !== 'undefined' && TaughtWords.load) ? TaughtWords.load().catch(() => {}) : Promise.resolve()
        ]);

        if (!dict || !Object.keys(dict).length) {
            _loadError = true;
            return false;
        }

        // Longest-first, same reason VERB_PREFIXES itself is sorted that
        // way: "elő-" must be tried before "el-" or "előmegy" would be
        // mis-split as "el" + "őmegy".
        _prefixes = HungarianMorphology.prefixList().sort((a, b) => b.prefix.length - a.prefix.length);

        _pairs = [];
        for (const lemma in dict) {
            const prefixedSense = HungarianMorphology.verbSense(dict[lemma]);
            if (!prefixedSense || FORM_OF_GLOSS.test(prefixedSense.en)) continue;
            const prefixedRank = Lexicon.frequencyRank(lemma);

            for (const p of _prefixes) {
                if (!lemma.startsWith(p.prefix) || lemma.length - p.prefix.length < 2) continue;
                const bareLemma = lemma.slice(p.prefix.length);
                const bareSense = HungarianMorphology.verbSense(dict[bareLemma]);
                if (!bareSense || FORM_OF_GLOSS.test(bareSense.en)) continue; // only pairs where the bare verb is ALSO a real, genuine headword
                if (KNOWN_FALSE_PAIRS.has(p.prefix + ':' + bareLemma)) continue;
                const bareRank = Lexicon.frequencyRank(bareLemma);
                const isCommon = (prefixedRank !== null && prefixedRank < MAX_LEMMA_RANK)
                    || (bareRank !== null && bareRank < MAX_LEMMA_RANK);
                if (!isCommon) break;
                _pairs.push({
                    prefix: p.prefix, sense: p.sense,
                    bareLemma, bareGloss: Lexicon.shortGloss(bareSense.en),
                    prefixedLemma: lemma, prefixedGloss: Lexicon.shortGloss(prefixedSense.en)
                });
                break; // longest matching prefix wins, don't also try shorter ones
            }
        }
        return true;
    }

    function _renderLoadError(options) {
        if (!_container) return;
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        _container.innerHTML = `
            <div class="gd-empty">
                <p>${offline ? 'You appear to be offline and the Hungarian verb dictionary is not cached yet.' : 'Could not load the Hungarian verb dictionary right now.'}</p>
                <button type="button" class="vbtn vbtn-primary" data-action="retry-load">Retry</button>
            </div>
        `;
        const retryBtn = _container.querySelector('[data-action="retry-load"]');
        if (retryBtn) retryBtn.addEventListener('click', () => render(_container, options));
    }

    // ---- Exercise builders -> GrammarRunner shapes ----
    // Excludes by SENSE, not just by prefix string — fel-/föl- are real
    // dialectal variants sharing the exact same "up" sense, so filtering
    // only `p.prefix !== target.prefix` used to let föl- stand as a decoy
    // for fel- (and vice versa), producing a "which prefix means X?"
    // question where two of the shown options were both correct.
    function _decoyPrefixes(target, n) {
        const targetSense = _quizSense(target);
        const candidates = _prefixes.filter(p => p.prefix !== target.prefix && _quizSense(p) !== targetSense);
        return _shuffled(candidates).slice(0, n).map(p => p.prefix);
    }

    // One real attested pair for this prefix, if _pairs has loaded one, to
    // ground the abstract sense in a concrete example rather than just
    // restating the question.
    function _exampleFor(prefix) {
        const match = _pairs && _pairs.find(p => p.prefix === prefix.prefix);
        return match ? ` E.g. "${match.bareLemma}" (${match.bareGloss}) → "${match.prefixedLemma}" (${match.prefixedGloss}).` : '';
    }

    // 1. Meaning -> prefix. Doesn't need a verb pairing at all — just the
    // prefix table itself, so always safe regardless of dictionary data.
    function _buildMeaningToPrefix(prefix) {
        const decoys = _decoyPrefixes(prefix, DECOY_COUNT);
        const options = _shuffled([prefix.prefix, ...decoys]);
        return {
            kind: 'multiple-choice',
            question: `Which prefix means "${_quizSense(prefix)}"?`,
            options,
            optionsLang: 'hu',
            correct: options.indexOf(prefix.prefix),
            explanation: `"${prefix.prefix}-" means "${_quizSense(prefix)}".${_exampleFor(prefix)}`,
            targetAnswer: true,
            moreInfo: _referenceFor(prefix.prefix)
        };
    }

    // 2. Form -> meaning. The prefixed word's own dictionary gloss is the
    // answer — a real translation, not a composed guess — so decoys are
    // OTHER pairs' real prefixed-form glosses, never invented text.
    function _buildFormToMeaning(pair, pool) {
        const decoys = _shuffled(pool.filter(p => p.prefixedGloss !== pair.prefixedGloss))
            .slice(0, DECOY_COUNT).map(p => p.prefixedGloss);
        if (decoys.length < DECOY_COUNT) return null;
        const options = _shuffled([pair.prefixedGloss, ...decoys]);
        return {
            kind: 'multiple-choice',
            question: `What does "${pair.prefixedLemma}" mean?`,
            options,
            correct: options.indexOf(pair.prefixedGloss),
            explanation: `${pair.bareLemma} (${pair.bareGloss}) + "${pair.prefix}-" (${_quizSense(pair)})`,
            audioText: pair.prefixedLemma,
            moreInfo: _referenceFor(pair.prefix)
        };
    }

    // 3. Construction. Both halves are real dictionary headwords and the
    // combination itself is an attested word, verified at load time — so
    // the expected answer is never a synthesised guess.
    function _buildConstruction(pair) {
        return {
            kind: 'fill-blank',
            sentence: `"${pair.bareLemma}" (${pair.bareGloss}) + "${pair.prefix}-" (${_quizSense(pair)}) = ______`,
            answer: pair.prefixedLemma,
            explanation: `${pair.prefixedLemma} = ${pair.prefixedGloss}`,
            audioText: pair.prefixedLemma,
            targetAnswer: true,
            moreInfo: _referenceFor(pair.prefix)
        };
    }

    function _buildExerciseFor(pair, pool) {
        const candidates = [_buildMeaningToPrefix(pair), _buildFormToMeaning(pair, pool), _buildConstruction(pair)]
            .filter(Boolean);
        return _sample(candidates);
    }

    function _buildPool(targetCount) {
        let pool = _pairs;
        if (_knownOnly && typeof TaughtWords !== 'undefined') {
            pool = pool.filter(p => TaughtWords.isReached(p.bareLemma));
        }
        if (!pool || !pool.length) return [];
        const limit = targetCount || 300;
        const shuffled = _shuffled(pool);
        const out = [];
        for (let i = 0; i < shuffled.length && out.length < limit; i++) {
            const ex = _buildExerciseFor(shuffled[i], pool);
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
        let pool = _pairs || [];
        if (_knownOnly && typeof TaughtWords !== 'undefined') {
            pool = pool.filter(p => TaughtWords.isReached(p.bareLemma));
        }
        return pool.length;
    }

    function _renderSettings() {
        const matchCount = _matchingCount();
        _container.innerHTML = `
            <div class="gd-settings">
                <h2 class="gd-title">Prefix Driller</h2>
                ${DrillInfo.buttonHtml('hu-prefix')}
                <p class="gd-hint">Meaning and construction for Hungarian's separable verb prefixes
                    (<span lang="hu">meg-, el-, ki-, be-</span>, ...). Draws from the full dictionary — prefixes get only light
                    coverage in the early lessons, so this runs ahead of the curriculum.</p>

                <div class="vb-setting vb-setting-row${_knownOnly ? ' hv-setting-open' : ''}">
                    <label id="hp-known-label">Only verbs from my lessons</label>
                    <button type="button" class="geo-toggle" data-action="toggle-known" role="switch"
                        aria-checked="${_knownOnly}" aria-labelledby="hp-known-label">
                        <span class="geo-toggle-track"></span>
                        <span class="geo-toggle-shape geo-toggle-shape--off"></span>
                        <span class="geo-toggle-shape geo-toggle-shape--on"></span>
                    </button>
                </div>
                ${_knownOnly ? `<p class="gd-hint hv-info">${matchCount
                    ? `${matchCount} verb pairs match — only bare verbs already met in a completed lesson.`
                    : 'No verbs from your completed lessons match yet — complete a lesson or turn this off to drill the full dictionary.'}</p>` : ''}

                <div class="vb-mode-switcher" role="tablist">
                    <button type="button" class="vb-mode-btn${_mode === MODE.COUNT ? ' active' : ''}"
                        data-mode="${MODE.COUNT}" role="tab" aria-selected="${_mode === MODE.COUNT}">By Count</button>
                    <button type="button" class="vb-mode-btn${_mode === MODE.TIMED ? ' active' : ''}"
                        data-mode="${MODE.TIMED}" role="tab" aria-selected="${_mode === MODE.TIMED}">Timed</button>
                </div>

                ${_mode === MODE.COUNT ? `
                    <div class="gd-setting">
                        <label for="hp-count">Number of questions</label>
                        <select id="hp-count" class="vb-select">
                            ${COUNT_OPTIONS.map(n => `
                                <option value="${n}"${n === _questionCount ? ' selected' : ''}>${n} questions</option>
                            `).join('')}
                        </select>
                    </div>
                ` : `
                    <div class="gd-setting">
                        <label for="hp-timer">Timer</label>
                        <select id="hp-timer" class="vb-select">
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

        const countSelect = _container.querySelector('#hp-count');
        if (countSelect) countSelect.addEventListener('change', e => { _questionCount = Number(e.target.value); });

        const timerSelect = _container.querySelector('#hp-timer');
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
                    <p>No verbs available yet.</p>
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
            DrillHistory.record('hu-prefix', { correct: _correct, wrong: _seen - _correct });
        }
        if (_correct > 0 && typeof XP !== 'undefined' && typeof XP.award === 'function') {
            XP.award(_correct * 2, 'hu-prefix', 'Hungarian Prefix Practice');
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
            RecommendationEngine.mountNextAction(_container, { excludeDrillerId: 'hu-prefix' });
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
