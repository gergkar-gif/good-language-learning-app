// ============================================
// TRANSLATION DRILLER
// ============================================
// Draws from content/<lang>/indexes/translation-index.json (built per-course
// by scripts/build_translation_index.py out of grammar examples and
// sentence-builder exercises — nothing authored specifically for this
// driller).
//
// Same shell as engine/drills/grammar.js — settings -> session -> results,
// Count/Timed modes reusing engine/verbs/speed.js's .vspeed-* timer/results
// CSS — but rendering is handed to TranslationRunner instead of
// GrammarRunner, since translation is self-graded rather than auto-checked.

const TranslationDriller = (function () {
    'use strict';

    const PHASE = { SETTINGS: 1, SESSION: 2, RESULTS: 3 };
    const MODE = { COUNT: 'count', TIMED: 'timed' };
    const DIRECTION = { ALTERNATE: 'alternate', EN_ES: 'en-es', ES_EN: 'es-en', MIXED: 'mixed' };
    // Only "core" is a fixed id — a dual-track level's second track is
    // whatever scripts/build_translation_index.py labelled it for this
    // course (ES B1: "latam", HU B1: "citizenship"), read straight off the
    // data rather than hardcoded here (see _secondTrack()). Display labels
    // for known second tracks live in TRACK_LABELS; an unrecognised one
    // still works, just title-cased as a reasonable fallback.
    const TRACK = { CORE: 'core' };
    const TRACK_LABELS = { latam: 'Latin America', citizenship: 'Citizenship', cultura: 'Cultura y Ciudadanía' };
    const COUNT_OPTIONS = [5, 10, 15, 20, 30];
    const TIMER_PRESETS = [1, 2, 3, 5];

    let _phase = PHASE.SETTINGS;
    let _container = null;

    let _pairs = null; // content/<lang>/indexes/translation-index.json -> pairs[]

    let _mode = MODE.COUNT;
    let _direction = DIRECTION.ALTERNATE;
    let _level = 'all';
    let _topic = 'all';
    // Only meaningful where a level actually has more than one track (today,
    // ES B1's core-grammar vs. LatAm-history track, and HU B1's core-grammar
    // vs. citizenship-exam track) — sentences with no `track` field are
    // always treated as "core" (see scripts/build_translation_index.py), so
    // this never hides content on a single-track level; the tab itself only
    // renders when the current level pool actually contains a second track,
    // per _secondTrack() below.
    let _track = TRACK.CORE;
    let _questionCount = 10;
    let _timerMinutes = 2;
    let _optionsOpen = false;

    let _queue = [];
    let _queueIndex = 0;
    let _seen = 0;
    let _correct = 0;
    let _missedDetails = [];

    let _timerInterval = null;
    let _endTime = 0;
    let _timeRemaining = 0;
    let _pausedRemaining = null;
    let _visibilityWired = false;
    let _renderGen = 0;
    let _loadError = false;
    const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];

    // ---- Helpers ----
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

    function _esc(text) {
        return (typeof UI !== 'undefined' && UI.escape) ? UI.escape(text) : String(text == null ? '' : text);
    }

    let _loadedLang = null;

    // ---- Data loading (per language) ----
    async function _load() {
        const lang = Lang.code();
        if (_pairs && !_loadError && _loadedLang === lang) return;
        try {
            const index = await Content.json(Lang.content('indexes/translation-index.json'));
            if (Lang.code() !== lang) return;
            _pairs = (index && Array.isArray(index.pairs)) ? index.pairs : [];
            _loadedLang = lang;
            _loadError = false;
        } catch (e) {
            if (Lang.code() !== lang) return;
            _pairs = null;
            _loadedLang = null;
            _loadError = true;
        }
    }

    function _wireVisibility() {
        if (_visibilityWired || typeof document === 'undefined') return;
        _visibilityWired = true;
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                if (_phase === PHASE.SESSION && _mode === MODE.TIMED && _timerInterval) {
                    clearInterval(_timerInterval);
                    _timerInterval = null;
                    _pausedRemaining = Math.max(1, Math.ceil((_endTime - Date.now()) / 1000));
                }
            } else if (_pausedRemaining != null && _phase === PHASE.SESSION && _mode === MODE.TIMED) {
                _endTime = Date.now() + _pausedRemaining * 1000;
                _pausedRemaining = null;
                _timerInterval = setInterval(_tick, 250);
            }
        });
    }

    if (typeof document !== 'undefined') {
        document.addEventListener('language-changed', () => {
            if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
            _pausedRemaining = null;
            _pairs = null;
            _loadedLang = null;
            _loadError = false;
            _phase = PHASE.SETTINGS;
            _level = 'all';
            _topic = 'all';
            _track = TRACK.CORE;
            _queue = [];
            _queueIndex = 0;
            _seen = 0;
            _correct = 0;
            _missedDetails = [];
            _renderGen++;
            if (typeof TranslationRunner !== 'undefined' && TranslationRunner.stop) TranslationRunner.stop();
        });
    }

    function _byLevel(level) {
        if (!level || level === 'all') return _pairs;
        const target = level.toUpperCase();
        return _pairs.filter(p => p.level && p.level.toUpperCase() === target);
    }

    // Any pair with no `track` is single-track content and always counts as
    // "core" — only a dual-track level's LatAm pairs are ever excluded here.
    function _byTrack(pairs, track) {
        return pairs.filter(p => (p.track || TRACK.CORE) === track);
    }

    // The given level's second track id, if it has one (e.g. "latam" for ES
    // B1, "citizenship" for HU B1) — read off the data itself rather than
    // hardcoded per language, since track ids already come out of
    // build_translation_index.py language-scoped and never collide. Returns
    // null for a single-track level (currently everything but B1), which is
    // also when the Core/second-track tab stays hidden.
    function _secondTrack(level) {
        const pair = _byLevel(level).find(p => p.track && p.track !== TRACK.CORE);
        return pair ? pair.track : null;
    }

    function _trackLabel(track) {
        return TRACK_LABELS[track] || (track.charAt(0).toUpperCase() + track.slice(1));
    }

    // Set by render() for engine- or plan-launched sessions (autoStart):
    // only sentences from lessons the learner knows (complete with 70%+
    // first-try accuracy, LearnerPath.isLessonKnown, ROADMAP 154).
    // Manual Workshop use stays open.
    let _ready = false;

    function _poolFor(level, topic, track) {
        let pool = _byLevel(level);
        if (_ready && typeof LearnerPath !== 'undefined' && LearnerPath.filterKnown) pool = LearnerPath.filterKnown(pool);
        if (_secondTrack(level)) pool = _byTrack(pool, track);
        return topic === 'all' ? pool : pool.filter(p => p.topic === topic);
    }

    // Distinct topics among this level+track's pairs, alphabetical, with
    // counts — scoped the same way the level itself is, so switching level
    // or track always shows a topic list that's actually browsable (the
    // full cross-level set is 100+, one level's worth is usually a few
    // dozen). Pairs without a derived topic (a handful of irregular
    // filenames — see build_translation_index.py) aren't lost, they're
    // just not filterable by topic; "All topics" still includes them.
    function _topicsFor(level, track) {
        let pool = _byLevel(level);
        if (_secondTrack(level)) pool = _byTrack(pool, track);
        const counts = new Map();
        pool.forEach(p => {
            if (!p.topic) return;
            counts.set(p.topic, (counts.get(p.topic) || 0) + 1);
        });
        return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    }

    // ---- Normalisation: a pair + direction -> TranslationRunner's shape ----
    function _normalisePair(pair, index) {
        let dir = _direction;
        if (dir === DIRECTION.MIXED) {
            dir = Math.random() < 0.5 ? DIRECTION.EN_ES : DIRECTION.ES_EN;
        } else if (dir === DIRECTION.ALTERNATE) {
            // Alternates: even index -> English to Target Language; odd index -> Target Language to English
            dir = (typeof index === 'number' && index % 2 === 1) ? DIRECTION.ES_EN : DIRECTION.EN_ES;
        }

        const langName = (typeof Lang !== 'undefined') ? Lang.name() : 'Target Language';

        return dir === DIRECTION.ES_EN
            ? {
                prompt: (typeof Lang !== 'undefined' && Lang.targetText) ? Lang.targetText(pair) : (pair.target || pair.spanish || pair.hungarian || ''),
                model: pair.english,
                promptLabel: `${langName} → English`,
                direction: 'es-en',
                placeholder: 'Translate to English…'
            }
            : {
                prompt: pair.english,
                model: (typeof Lang !== 'undefined' && Lang.targetText) ? Lang.targetText(pair) : (pair.target || pair.spanish || pair.hungarian || ''),
                promptLabel: `English → ${langName}`,
                direction: 'en-es',
                placeholder: `Translate to ${langName}…`
            };
    }

    function _takeN(pool, n) {
        const out = [];
        while (out.length < n) out.push(..._shuffled(pool));
        return out.slice(0, n).map((pair, index) => _normalisePair(pair, index));
    }

    // ================================================================
    //  RENDERING — Settings
    // ================================================================
    function _renderSettings() {
        if (_loadError || !_pairs) {
            _container.innerHTML = `
                <div class="gd-settings">
                    <h2 class="gd-title">Translation Driller</h2>
                    <div class="gd-empty">Could not load translation sentences right now. Check your connection and try again.</div>
                    <button type="button" class="vbtn vbtn-primary" data-action="retry-load">Retry</button>
                </div>
            `;
            const retryBtn = _container.querySelector('[data-action="retry-load"]');
            if (retryBtn) retryBtn.addEventListener('click', () => render(_container));
            return;
        }

        const levelCounts = CEFR_LEVELS.map(lvl => ({
            level: lvl,
            count: _pairs.filter(p => p.level && p.level.toUpperCase() === lvl).length
        })).filter(entry => entry.count > 0);
        if (_level !== 'all' && !levelCounts.some(e => e.level === _level.toUpperCase())) {
            _level = 'all';
        }
        const secondTrack = _secondTrack(_level);
        const topics = _topicsFor(_level, _track);
        // The level select above can leave _topic pointing at a topic that
        // doesn't exist at the newly-chosen level/track (e.g. picking A1
        // right after selecting a B1-only topic, or switching Core -> the
        // second track on B1) — fall back to "All topics" rather than
        // silently filtering to nothing.
        if (_topic !== 'all' && !topics.some(([name]) => name === _topic)) _topic = 'all';

        const langName = (typeof Lang !== 'undefined' && Lang.name) ? Lang.name() : 'Target';
        const directionChoices = [
            { val: DIRECTION.ALTERNATE, label: 'Alternating' },
            { val: DIRECTION.EN_ES, label: `EN → ${langName}` },
            { val: DIRECTION.ES_EN, label: `${langName} → EN` },
            { val: DIRECTION.MIXED, label: 'Mixed' }
        ];
        const _optionsSummaryText = () => {
            const dir = directionChoices.find(d => d.val === _direction);
            const dirLabel = dir ? dir.label : 'Alternating';
            const pace = _mode === MODE.COUNT ? `${_questionCount} sentences` : `${_timerMinutes} min timed`;
            return _topic === 'all' ? `${dirLabel} · ${pace}` : `${dirLabel} · ${pace} · ${_topic}`;
        };

        _container.innerHTML = `
            <div class="gd-settings td-settings">
                <div class="sp-setup-head">
                    <h2 class="sp-setup-title">Sentence Translation</h2>
                    ${typeof DrillInfo !== 'undefined' ? DrillInfo.buttonHtml('translation') : ''}
                    <p class="sp-setup-sub">Translate curriculum sentences both ways and compare against a natural model.</p>
                </div>

                <div class="wk-config-group">
                    <label class="wk-config-label">Level</label>
                    <div class="wk-pill-row" role="group" aria-label="Difficulty level">
                        <button type="button" class="wk-pill${_level === 'all' ? ' active' : ''}" data-level="all" aria-pressed="${_level === 'all'}">All</button>
                        ${levelCounts.map(e => `
                            <button type="button" class="wk-pill${_level === e.level ? ' active' : ''}" data-level="${_esc(e.level)}" aria-pressed="${_level === e.level}">${_esc(e.level)}</button>
                        `).join('')}
                    </div>
                </div>

                ${secondTrack ? `
                    <div class="wk-config-group">
                        <label class="wk-config-label">Track</label>
                        <div class="wk-pill-row" role="group" aria-label="Course track">
                            <button type="button" class="wk-pill${_track === TRACK.CORE ? ' active' : ''}" data-track="${TRACK.CORE}" aria-pressed="${_track === TRACK.CORE}">Core</button>
                            <button type="button" class="wk-pill${_track === secondTrack ? ' active' : ''}" data-track="${_esc(secondTrack)}" aria-pressed="${_track === secondTrack}">${_esc(_trackLabel(secondTrack))}</button>
                        </div>
                    </div>
                ` : ''}

                <details class="sp-options-disclosure"${_optionsOpen ? ' open' : ''}>
                    <summary class="sp-options-summary">
                        <span>Options</span>
                        <span class="sp-options-summary-meta">${_esc(_optionsSummaryText())}</span>
                    </summary>
                    <div class="sp-options-body">
                        <div class="wk-config-group">
                            <label class="wk-config-label">Direction</label>
                            <div class="wk-pill-row" role="group" aria-label="Translation direction">
                                ${directionChoices.map(d => `
                                    <button type="button" class="wk-pill${_direction === d.val ? ' active' : ''}" data-direction="${d.val}" aria-pressed="${_direction === d.val}">${_esc(d.label)}</button>
                                `).join('')}
                            </div>
                        </div>

                        <div class="wk-config-group">
                            <label class="wk-config-label">Mode</label>
                            <div class="wk-pill-row" role="group" aria-label="Practice mode">
                                <button type="button" class="wk-pill${_mode === MODE.COUNT ? ' active' : ''}" data-mode="${MODE.COUNT}" aria-pressed="${_mode === MODE.COUNT}">By Count</button>
                                <button type="button" class="wk-pill${_mode === MODE.TIMED ? ' active' : ''}" data-mode="${MODE.TIMED}" aria-pressed="${_mode === MODE.TIMED}">Timed</button>
                            </div>
                        </div>

                        ${_mode === MODE.COUNT ? `
                            <div class="wk-config-group">
                                <label class="wk-config-label">Sentences</label>
                                <div class="wk-pill-row" role="group" aria-label="Number of sentences">
                                    ${COUNT_OPTIONS.map(n => `
                                        <button type="button" class="wk-pill${n === _questionCount ? ' active' : ''}" data-count="${n}" aria-pressed="${n === _questionCount}">${n}</button>
                                    `).join('')}
                                </div>
                            </div>
                        ` : `
                            <div class="wk-config-group">
                                <label class="wk-config-label">Timer</label>
                                <div class="wk-pill-row" role="group" aria-label="Timer duration">
                                    ${TIMER_PRESETS.map(v => `
                                        <button type="button" class="wk-pill${v === _timerMinutes ? ' active' : ''}" data-timer="${v}" aria-pressed="${v === _timerMinutes}">${v} min</button>
                                    `).join('')}
                                </div>
                            </div>
                        `}

                        <div class="gd-setting">
                            <label for="td-topic">Topic</label>
                            <select id="td-topic" class="vb-select">
                                <option value="all">All topics</option>
                                ${topics.map(([name, count]) => `
                                    <option value="${_esc(name)}">${_esc(name)} (${count})</option>
                                `).join('')}
                            </select>
                        </div>
                    </div>
                </details>

                <button type="button" class="vbtn vbtn-primary vbtn-block" data-action="start">Start</button>
            </div>
        `;

        if (typeof DrillInfo !== 'undefined') DrillInfo.attach(_container);

        const optionsDetails = _container.querySelector('.sp-options-disclosure');
        if (optionsDetails) {
            optionsDetails.addEventListener('toggle', () => { _optionsOpen = optionsDetails.open; });
        }
        const summaryMeta = _container.querySelector('.sp-options-summary-meta');
        const refreshSummary = () => { if (summaryMeta) summaryMeta.textContent = _optionsSummaryText(); };

        _container.querySelectorAll('[data-mode]').forEach(btn => {
            btn.addEventListener('click', () => { _mode = btn.dataset.mode; _renderSettings(); });
        });

        _container.querySelectorAll('[data-direction]').forEach(btn => {
            btn.addEventListener('click', () => {
                _direction = btn.dataset.direction;
                _container.querySelectorAll('[data-direction]').forEach(b => {
                    const active = b.dataset.direction === _direction;
                    b.classList.toggle('active', active);
                    b.setAttribute('aria-pressed', String(active));
                });
                refreshSummary();
            });
        });

        _container.querySelectorAll('[data-level]').forEach(btn => {
            // Full re-render, since the topic list below is scoped to whichever
            // level is selected, and the Track row only appears when a level has
            // a second track — picking a new level needs to refresh both.
            btn.addEventListener('click', () => { _level = btn.dataset.level; _renderSettings(); });
        });

        _container.querySelectorAll('[data-track]').forEach(btn => {
            btn.addEventListener('click', () => { _track = btn.dataset.track; _renderSettings(); });
        });

        _container.querySelectorAll('[data-count]').forEach(btn => {
            btn.addEventListener('click', () => {
                _questionCount = Number(btn.dataset.count);
                _container.querySelectorAll('[data-count]').forEach(b => {
                    const active = Number(b.dataset.count) === _questionCount;
                    b.classList.toggle('active', active);
                    b.setAttribute('aria-pressed', String(active));
                });
                refreshSummary();
            });
        });

        _container.querySelectorAll('[data-timer]').forEach(btn => {
            btn.addEventListener('click', () => {
                _timerMinutes = Number(btn.dataset.timer);
                _container.querySelectorAll('[data-timer]').forEach(b => {
                    const active = Number(b.dataset.timer) === _timerMinutes;
                    b.classList.toggle('active', active);
                    b.setAttribute('aria-pressed', String(active));
                });
                refreshSummary();
            });
        });

        const topicSelect = _container.querySelector('#td-topic');
        if (topicSelect) {
            topicSelect.value = _topic;
            topicSelect.addEventListener('change', e => {
                _topic = e.target.value;
                refreshSummary();
            });
        }

        _container.querySelector('[data-action="start"]').addEventListener('click', _startSession);
    }

    // ================================================================
    //  RENDERING — Session
    // ================================================================
    function _startSession() {
        const pool = _poolFor(_level, _topic, _track);
        _seen = 0;
        _correct = 0;
        _missedDetails = [];

        if (!pool.length) {
            _phase = PHASE.SETTINGS;
            _container.innerHTML = `
                <div class="gd-empty">No sentences found for this level/topic yet.</div>
                <button type="button" class="vbtn vbtn-secondary" data-action="change-settings">Change settings</button>
            `;
            _container.querySelector('[data-action="change-settings"]').addEventListener('click', _abortSession);
            return;
        }

        if (_mode === MODE.COUNT) {
            _queue = _takeN(pool, _questionCount);
        } else {
            _queue = _shuffled(pool).map((pair, index) => _normalisePair(pair, index));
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
        return _mode === MODE.COUNT ? `${base} · Sentence ${_queueIndex + 1} of ${_queue.length}` : base;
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
        TranslationRunner.render(exerciseRoot, {
            exercise: _queue[_queueIndex],
            onResult: (correct, details) => {
                _seen++;
                if (correct) {
                    _correct++;
                } else {
                    const cur = _queue[_queueIndex];
                    _missedDetails.push({
                        question: (details && details.question) || (cur ? cur.prompt : 'Sentence'),
                        correct: (details && details.correct) || (cur ? cur.model : ''),
                        user: (details && details.user) || '',
                        direction: cur ? cur.direction : 'en-es'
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
            const pool = _poolFor(_level, _topic, _track);
            const offset = _seen;
            _queue = _shuffled(pool).map((pair, index) => _normalisePair(pair, offset + index));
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
            DrillHistory.record('translation', { correct: _correct, wrong: _seen - _correct });
        }
        if (_correct > 0 && typeof XP !== 'undefined' && typeof XP.award === 'function') {
            XP.award(_correct * 2, 'translation-driller', 'Translation Practice');
        }
        _renderResults();
    }

    function _renderResults() {
        const accuracy = _seen ? Math.round((_correct / _seen) * 100) : 0;
        const targetLang = (typeof Lang !== 'undefined' && typeof Lang.baseCode === 'function')
            ? Lang.baseCode()
            : ((typeof Lang !== 'undefined' && typeof Lang.code === 'function') ? String(Lang.code()).split('-')[0] : 'es');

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
                            ${_missedDetails.map(item => {
                                const qLang = item.direction === 'es-en' ? targetLang : 'en';
                                const aLang = item.direction === 'es-en' ? 'en' : targetLang;
                                return `
                                <div class="gd-missed-card">
                                    <div class="gd-missed-q" lang="${_esc(qLang)}">${_esc(item.question)}</div>
                                    <div class="gd-missed-answers">
                                        ${item.user ? `<div class="gd-missed-user"><span class="gd-badge-wrong">Your answer:</span> <span lang="${_esc(aLang)}">${_esc(item.user)}</span></div>` : ''}
                                        <div class="gd-missed-correct"><span class="gd-badge-correct">Correct:</span> <strong lang="${_esc(aLang)}">${_esc(item.correct)}</strong></div>
                                    </div>
                                </div>`;
                            }).join('')}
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
            RecommendationEngine.mountNextAction(_container, { excludeDrillerId: 'translation' });
        }
    }

    function _abortSession() {
        if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
        _pausedRemaining = null;
        if (typeof TranslationRunner !== 'undefined' && TranslationRunner.stop) TranslationRunner.stop();
        _phase = PHASE.SETTINGS;
        _renderSettings();
    }

    // ================================================================
    //  PUBLIC API
    // ================================================================
    async function render(root, options) {
        _container = root;
        _wireVisibility();
        _ready = options ? !!options.autoStart : (_phase === PHASE.SETTINGS ? false : _ready);

        if (options && (options.autoStart || options.count)) {
            if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
            _pausedRemaining = null;
            _phase = PHASE.SETTINGS;
        }

        if (_phase === PHASE.SETTINGS) {
            const gen = ++_renderGen;
            _container.innerHTML = `<div class="gd-loading">Loading…</div>`;
            await _load();
            if (gen !== _renderGen || _container !== root) return;
            if (!_loadError && _pairs && options && (options.autoStart || options.count)) {
                if (options.count) {
                    _mode = MODE.COUNT;
                    _questionCount = options.count;
                }
                if (options.level) _level = options.level;
                _direction = options.direction || DIRECTION.ALTERNATE;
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

    function handleBack() {
        if (_phase === PHASE.SESSION || _phase === PHASE.RESULTS) {
            _abortSession();
            return true;
        }
        return false;
    }

    // Called when the learner leaves this driller mid-session via the main
    // nav rather than its own "change settings"/finish controls — without
    // this, a Timed-mode session's setInterval keeps ticking forever
    // against a container that's already been torn down. Idempotent: safe
    // to call even when no timer is running.
    function stop() {
        if (_timerInterval) { clearInterval(_timerInterval); _timerInterval = null; }
        _pausedRemaining = null;
        _renderGen++;
        if (typeof TranslationRunner !== 'undefined' && TranslationRunner.stop) TranslationRunner.stop();
        _phase = PHASE.SETTINGS;
    }

    return { render, stop, handleBack };
})();
