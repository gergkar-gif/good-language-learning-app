// ============================================
// VERB DRILLER (Hungarian)
// ============================================
// A second, separate Verb Driller entry alongside the existing Spanish one
// in engine/workshop.js (same title, disjoint `langs`, so only one shows
// per course) — NOT a change to engine/verbs.js. That module hardcodes
// Spanish tense-path strings, a single global Spanish verb list, and
// Content.verb()'s imports/verbs/ path across three files; Hungarian's
// paradigm (no gender, indefinite/definite conjugation, a different tense
// inventory) doesn't fit through that pipe without breaking Spanish, so
// this is its own module with its own data and paradigm constants,
// following the Settings->Session->Results shell every other driller uses.
//
// Present and past tense, indefinite and definite conjugation, per
// engine/morphology/hungarian.js's conjugate() — see that function's own
// scope note for what it does and doesn't cover (2026-08-20: extended from
// present-indefinite-only to all four). Two settings-screen toggles
// (Tense, Conjugation), same `.geo-toggle` component engine/verbs.js
// already uses for its "include vosotros" switch, control which of the
// four cells the pool is built from — a session drills one at a time
// rather than mixing them, so a "which person is this" question never
// needs to also disclose tense/definiteness to stay answerable.
//
// Four exercise types from HUNGARIAN_WORKSHOP_IMPLEMENTATION_HANDOVER.md's
// Verb Driller section: recognition, selection, production, transformation.
//
// The verb pool itself draws from the full dictionary rather than just the
// learner's lessons so far (see _buildVerbs()) — but which PERSONS are
// drilled is curriculum-gated (_availablePersons()): singular only until
// lesson.a1.97 teaches the plural endings, since RecommendationEngine can
// launch this driller as an unattended "for you" nudge well before that
// lesson, and testing -unk/-ünk etc. before they're taught reads as broken,
// not challenging.

const HuVerbDriller = (function () {
    'use strict';

    const PHASE = { SETTINGS: 1, SESSION: 2, RESULTS: 3 };
    const MODE = { COUNT: 'count', TIMED: 'timed' };
    const COUNT_OPTIONS = [5, 10, 15, 20, 30];
    const TIMER_PRESETS = [1, 2, 3, 5];
    const DECOY_COUNT = 3;
    const MAX_LEMMA_RANK = 4000;

    // scripts/import_hu_dictionary.py generally filters out "form-of"
    // dictionary entries (inflected-form pages, not real lemmas) but keeps
    // a "noun-from-verb" exception for genuinely independent meanings
    // ("alvás" = "sleep", derived from "alszik") — some of those exceptions
    // still carry a leftover gloss like "present participle of költ:"
    // rather than a real translation (caught live testing this driller:
    // "költő" is really the noun "poet", not a conjugatable verb). Filter
    // those out here rather than treating any verb-tagged sense as safe to
    // conjugate.
    const FORM_OF_GLOSS = /\b(participle|verbal noun|gerund|imperative) of\b/i;

    const TENSE_OPTIONS = [
        { value: 'pres', label: 'Present' },
        { value: 'past', label: 'Past (-t/-tt)' },
        { value: 'cond', label: 'Conditional (-na/-ne)' },
        { value: 'imp',  label: 'Imperative / Subjunctive (-j-)' }
    ];

    const TENSE_INFO = {
        pres: 'Hungarian present tense covers both "I read" and "I am reading". Endings follow front/back/rounded vowel harmony: <span lang="hu">olvasok</span> (I read), <span lang="hu">beszélek</span> (I speak), <span lang="hu">ülök</span> (I sit).',
        past: 'Hungarian has just one past tense — no separate "was doing" vs "did". Add -t or -tt before the personal ending: <span lang="hu">olvasok</span> (I read, now) becomes <span lang="hu">olvastam</span> (I read, before).',
        cond: 'The conditional expresses "would …" (requests, wishes, hypotheticals). Add -na/-ne/-ná/-né to the stem: <span lang="hu">olvasnék</span> (I would read), <span lang="hu">olvasnám</span> (I would read it).',
        imp:  'The imperative/subjunctive (-j-) expresses commands, suggestions, and "that … should" clauses. Final consonants often assimilate: <span lang="hu">adj</span> (give!), <span lang="hu">olvass</span> (read!), <span lang="hu">menj</span> (go!).'
    };
    const DEFINITE_INFO = 'Hungarian verbs conjugate differently depending on '
        + 'the object. Indefinite: no object, or a non-specific one — '
        + '<span lang="hu">olvasok egy könyvet</span> (I read a book). Definite: a specific, known '
        + 'object — usually "the", "this/that", or a possessive — <span lang="hu">olvasom '
        + 'a könyvet</span> (I read the book). No object at all → always indefinite.';

    function _plainText(html) {
        return String(html || '').replace(/<[^>]+>/g, '');
    }

    // [person, number, pronoun] — no gendered 3rd person, matches
    // Hungarian's actual pronoun set.
    const PERSONS = [
        [1, 'sg', 'Én'], [2, 'sg', 'Te'], [3, 'sg', 'Ő'],
        [1, 'pl', 'Mi'], [2, 'pl', 'Ti'], [3, 'pl', 'Ők']
    ];

    // The curriculum only teaches the singular persons early (1sg at
    // unit.a1.13, 3sg -ik verbs at unit.a1.17); the plural endings (-unk/
    // -ünk, -tok/-tek/-tök, -nak/-nek) aren't named as their own grammar
    // point until lesson.a1.97's "Review of Present Tense Verbs" table.
    // Before that lesson is done, restrict the pool to singular persons so
    // this driller — and RecommendationEngine's "weak driller"/mini-game
    // nudges, which just launch it with a person count, not a specific
    // cell — can't quiz a form the learner hasn't been taught yet.
    function _availablePersons() {
        const pluralsTaught = (typeof LearnerPath === 'undefined' || !LearnerPath.isComplete)
            ? true // LearnerPath unavailable (e.g. a test harness) — don't block on it
            : LearnerPath.isComplete('lesson.a1.97');
        return pluralsTaught ? PERSONS : PERSONS.filter(([, number]) => number === 'sg');
    }

    let _phase = PHASE.SETTINGS;
    let _container = null;

    let _dict = null; // imports/dictionary/hungarian-en.json, fetched once
    let _loadError = false;
    let _renderGen = 0;
    // Each entry: { lemma, gloss, forms: [{person, number, pronoun, form}] }
    // — rebuilt (cheaply, no re-fetch) whenever _tense/_definite change,
    // since conjugate()'s output differs per cell.
    let _verbs = null;

    let _tense = 'pres';    // 'pres' | 'past' | 'cond' | 'imp'
    let _definite = false;
    let _knownOnly = false; // opt-in: only verbs already met in a completed lesson
    let _showTenseInfo = false;
    let _showDefiniteInfo = false;
    let _mode = MODE.COUNT;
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
        if (_dict) return true;
        _loadError = false;
        const [dict] = await Promise.all([
            fetch('imports/dictionary/hungarian-en.json').then(r => r.ok ? r.json() : null).catch(() => null),
            (typeof Lexicon !== 'undefined' && Lexicon.load) ? Lexicon.load().catch(() => {}) : Promise.resolve(),
            (typeof TaughtWords !== 'undefined' && TaughtWords.load) ? TaughtWords.load().catch(() => {}) : Promise.resolve()
        ]);
        if (!dict || !Object.keys(dict).length) {
            _loadError = true;
            return false;
        }
        _dict = dict;
        _buildVerbs();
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

    // Cheap and synchronous (no re-fetch) — called on load and again
    // whenever the Tense/Conjugation toggles change. A verb only makes it
    // into the pool if conjugate() filled in all 6 persons for the
    // CURRENT tense/definite combo — e.g. intransitive irregular verbs
    // (van, megy, jön, alszik, lesz) correctly drop out of the definite
    // present pool (conjugate() returns null for them there on purpose,
    // see its own comment), so the toggle set isn't just relabelling the
    // same verb list four ways.
    function _buildVerbs(forceAll) {
        _verbs = [];
        const persons = _availablePersons();
        const filterKnown = _knownOnly && !forceAll && typeof TaughtWords !== 'undefined';
        for (const lemma in _dict) {
            const rank = Lexicon.frequencyRank(lemma);
            if (rank === null || rank >= MAX_LEMMA_RANK) continue;
            if (filterKnown && !TaughtWords.isReached(lemma)) continue;
            const sense = HungarianMorphology.verbSense(_dict[lemma]);
            if (!sense || FORM_OF_GLOSS.test(sense.en)) continue;

            const forms = persons.map(([person, number, pronoun]) => ({
                person, number, pronoun,
                form: HungarianMorphology.conjugate(lemma, { tense: _tense, person, number, definite: _definite })
            })).filter(f => f.form);
            if (forms.length < persons.length) continue; // skip anything conjugate() couldn't fill in

            _verbs.push({ lemma, gloss: sense.en, forms });
        }
    }

    // ---- Exercise builders -> GrammarRunner shapes ----
    function _personLabel(f) {
        return HungarianMorphology.personLabel(f.person, f.number);
    }

    // The general reference for whichever tense/definiteness combo the
    // whole SESSION is set to — unlike Suffix/Morphology's per-word
    // reference, this doesn't vary question to question, since a Verb
    // Driller session tests one fixed combo throughout (see the Tense/
    // Definite toggles above). Definiteness is the one genuinely hard
    // concept here, so it's always included; the past-tense note (a
    // smaller, easier fact already covered by the settings-screen toggle)
    // only joins it for a past-tense session, where it's actually relevant.
    function _moreInfo() {
        const tenseInfo = _plainText(TENSE_INFO[_tense] || '');
        const defInfo = _plainText(DEFINITE_INFO);
        return {
            title: (_definite ? 'Definite' : 'Indefinite') + ' Conjugation',
            explanation: _tense !== 'pres' && tenseInfo ? tenseInfo + ' ' + defInfo : defInfo
        };
    }

    // 1. Recognition — a conjugated form -> which person is it.
    function _buildRecognition(verb) {
        const target = _sample(verb.forms);
        const decoys = _shuffled(verb.forms.filter(f => f !== target)).slice(0, DECOY_COUNT);
        const options = _shuffled([target, ...decoys]).map(_personLabel);
        return {
            kind: 'multiple-choice',
            question: `"${target.form}" — which person is this?`,
            options,
            correct: options.indexOf(_personLabel(target)),
            explanation: `${verb.lemma} = ${verb.gloss}`,
            audioText: target.form,
            personKey: `${target.person}${target.number}`,
            moreInfo: _moreInfo()
        };
    }

    // 2. Selection — fill in the sentence with the right person's form.
    function _buildSelection(verb) {
        const target = _sample(verb.forms);
        const decoys = _shuffled(verb.forms.filter(f => f !== target)).slice(0, DECOY_COUNT);
        const options = _shuffled([target, ...decoys]).map(f => f.form);
        return {
            kind: 'multiple-choice',
            question: `"${verb.lemma}" (${verb.gloss}) — ${target.pronoun} ___.`,
            options,
            optionsLang: 'hu',
            correct: options.indexOf(target.form),
            explanation: `${verb.lemma} = ${verb.gloss}`,
            audioText: target.form,
            targetAnswer: true,
            personKey: `${target.person}${target.number}`,
            moreInfo: _moreInfo()
        };
    }

    // 3. Production — lemma + person prompt -> type the form.
    function _buildProduction(verb) {
        const target = _sample(verb.forms);
        return {
            kind: 'fill-blank',
            sentence: `"${verb.lemma}" (${verb.gloss}), ${_personLabel(target)} (${target.pronoun}) = ______`,
            answer: target.form,
            explanation: `${verb.lemma} = ${verb.gloss}`,
            audioText: target.form,
            targetAnswer: true,
            personKey: `${target.person}${target.number}`,
            moreInfo: _moreInfo()
        };
    }

    // 4. Transformation — one person's form given, produce another's.
    function _buildTransformation(verb) {
        const [from, to] = _shuffled(verb.forms).slice(0, 2);
        if (!from || !to || from === to) return null;
        return {
            kind: 'fill-blank',
            sentence: `${from.pronoun} ${from.form} → ${to.pronoun} ______`,
            answer: to.form,
            explanation: `${verb.lemma} = ${verb.gloss}`,
            audioText: to.form,
            targetAnswer: true,
            personKey: `${to.person}${to.number}`,
            moreInfo: _moreInfo()
        };
    }

    const BUILDERS = [_buildRecognition, _buildSelection, _buildProduction, _buildTransformation];

    function _buildExerciseFor(verb) {
        const candidates = BUILDERS.map(fn => fn(verb)).filter(Boolean);
        return candidates.length ? _sample(candidates) : null;
    }

    function _buildPool() {
        return _shuffled(_verbs).slice(0, 300).map(_buildExerciseFor).filter(Boolean);
    }

    function _takeN(pool, n) {
        const out = [];
        while (out.length < n) out.push(..._shuffled(pool));
        return out.slice(0, n);
    }

    // ================================================================
    //  RENDERING — Settings
    // ================================================================
    function _renderSettings() {
        _container.innerHTML = `
            <div class="gd-settings">
                <h2 class="gd-title">Verb Practice</h2>
                ${DrillInfo.buttonHtml('hu-verb')}
                <p class="gd-hint">Decode and produce Hungarian verb forms. Draws from the full dictionary
                    rather than just your lessons so far — ${_verbs.length} verbs available for this combination.
                    ${_availablePersons().length < PERSONS.length ? ' Singular persons (I/you/he-she) only, until a later lesson introduces the plural endings.' : ''}</p>

                <div class="gd-setting${_showTenseInfo ? ' hv-setting-open' : ''}">
                    <label for="hv-tense">Tense / Mood
                        <button class="hv-info-link" type="button" data-action="toggle-tense-info" aria-expanded="${_showTenseInfo}">What's this?</button>
                    </label>
                    <select id="hv-tense" class="vb-select">
                        ${TENSE_OPTIONS.map(opt => `
                            <option value="${opt.value}"${opt.value === _tense ? ' selected' : ''}>${opt.label}</option>
                        `).join('')}
                    </select>
                </div>
                ${_showTenseInfo ? `<p class="gd-hint hv-info">${TENSE_INFO[_tense] || ''}</p>` : ''}

                <div class="vb-setting vb-setting-row${_showDefiniteInfo ? ' hv-setting-open' : ''}">
                    <label id="hv-definite-label">Definite conjugation
                        <button class="hv-info-link" type="button" data-action="toggle-definite-info" aria-expanded="${_showDefiniteInfo}">What's this?</button>
                    </label>
                    <button type="button" class="geo-toggle" data-action="toggle-definite" role="switch"
                        aria-checked="${_definite}" aria-labelledby="hv-definite-label">
                        <span class="geo-toggle-track"></span>
                        <span class="geo-toggle-shape geo-toggle-shape--off"></span>
                        <span class="geo-toggle-shape geo-toggle-shape--on"></span>
                    </button>
                </div>
                ${_showDefiniteInfo ? `<p class="gd-hint hv-info">${DEFINITE_INFO}</p>` : ''}

                <div class="vb-setting vb-setting-row${_knownOnly ? ' hv-setting-open' : ''}">
                    <label id="hv-known-label">Only verbs from my lessons</label>
                    <button type="button" class="geo-toggle" data-action="toggle-known" role="switch"
                        aria-checked="${_knownOnly}" aria-labelledby="hv-known-label">
                        <span class="geo-toggle-track"></span>
                        <span class="geo-toggle-shape geo-toggle-shape--off"></span>
                        <span class="geo-toggle-shape geo-toggle-shape--on"></span>
                    </button>
                </div>
                ${_knownOnly ? `<p class="gd-hint hv-info">${_verbs.length
                    ? `${_verbs.length} verbs match — only ones already met in a completed lesson.`
                    : 'No verbs from your completed lessons match yet — complete a lesson or turn this off to drill the full dictionary.'}</p>` : ''}

                <div class="vb-mode-switcher" role="tablist">
                    <button type="button" class="vb-mode-btn${_mode === MODE.COUNT ? ' active' : ''}"
                        data-mode="${MODE.COUNT}" role="tab" aria-selected="${_mode === MODE.COUNT}">By Count</button>
                    <button type="button" class="vb-mode-btn${_mode === MODE.TIMED ? ' active' : ''}"
                        data-mode="${MODE.TIMED}" role="tab" aria-selected="${_mode === MODE.TIMED}">Timed</button>
                </div>

                ${_mode === MODE.COUNT ? `
                    <div class="gd-setting">
                        <label for="hv-count">Number of questions</label>
                        <select id="hv-count" class="vb-select">
                            ${COUNT_OPTIONS.map(n => `
                                <option value="${n}"${n === _questionCount ? ' selected' : ''}>${n} questions</option>
                            `).join('')}
                        </select>
                    </div>
                ` : `
                    <div class="gd-setting">
                        <label for="hv-timer">Timer</label>
                        <select id="hv-timer" class="vb-select">
                            ${TIMER_PRESETS.map(v => `
                                <option value="${v}"${v === _timerMinutes ? ' selected' : ''}>${v === 1 ? '1 minute' : v + ' minutes'}</option>
                            `).join('')}
                        </select>
                    </div>
                `}

                <button type="button" class="vbtn vbtn-primary vbtn-block" data-action="start"${!_verbs.length ? ' disabled' : ''}>Start</button>
            </div>
        `;

        if (typeof DrillInfo !== 'undefined') DrillInfo.attach(_container);

        _container.querySelectorAll('[data-mode]').forEach(btn => {
            btn.addEventListener('click', () => { _mode = btn.dataset.mode; _renderSettings(); });
        });

        const tenseSelect = _container.querySelector('#hv-tense');
        if (tenseSelect) {
            tenseSelect.addEventListener('change', e => {
                _tense = e.target.value;
                _buildVerbs();
                _renderSettings();
            });
        }
        _container.querySelector('[data-action="toggle-definite"]').addEventListener('click', function () {
            _definite = !_definite;
            _buildVerbs();
            _renderSettings();
        });
        _container.querySelector('[data-action="toggle-known"]').addEventListener('click', function () {
            _knownOnly = !_knownOnly;
            _buildVerbs();
            _renderSettings();
        });
        _container.querySelector('[data-action="toggle-tense-info"]').addEventListener('click', function () {
            _showTenseInfo = !_showTenseInfo;
            _renderSettings();
        });
        _container.querySelector('[data-action="toggle-definite-info"]').addEventListener('click', function () {
            _showDefiniteInfo = !_showDefiniteInfo;
            _renderSettings();
        });

        const countSelect = _container.querySelector('#hv-count');
        if (countSelect) countSelect.addEventListener('change', e => { _questionCount = Number(e.target.value); });

        const timerSelect = _container.querySelector('#hv-timer');
        if (timerSelect) timerSelect.addEventListener('change', e => { _timerMinutes = Number(e.target.value); });

        _container.querySelector('[data-action="start"]').addEventListener('click', _startSession);
    }

    // ================================================================
    //  RENDERING — Session
    // ================================================================
    let _sessionRecycle = [];

    function _flushRecycle() {
        if (_sessionRecycle.length && typeof Recycle !== 'undefined' && Recycle.credit) {
            Recycle.credit(_sessionRecycle);
        }
        _sessionRecycle = [];
    }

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
        const pool = _buildPool();
        _seen = 0;
        _correct = 0;
        _missedDetails = [];
        _sessionRecycle = [];

        if (!pool.length) {
            _phase = PHASE.SETTINGS;
            _container.innerHTML = `
                <div class="gd-empty">
                    <p>No verbs available for this combination yet.</p>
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
                const ex = _queue[_queueIndex];
                if (ex && ex.personKey) {
                    const cellKey = `${_tense}.${_definite ? 'def' : 'indef'}`;
                    _sessionRecycle.push({
                        id: `verb:${cellKey}:${ex.personKey}`,
                        rating: correct ? 'good' : 'again'
                    });
                }
                if (correct) {
                    _correct++;
                } else {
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
        _flushRecycle();
        if (typeof DrillHistory !== 'undefined') {
            DrillHistory.record('hu-verb', { correct: _correct, wrong: _seen - _correct });
        }
        if (_correct > 0 && typeof XP !== 'undefined' && typeof XP.award === 'function') {
            XP.award(_correct * 2, 'hu-verb', 'Hungarian Verb Practice');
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
            RecommendationEngine.mountNextAction(_container, { excludeDrillerId: 'hu-verb' });
        }
    }

    function _abortSession() {
        _clearTimer();
        _flushRecycle();
        _phase = PHASE.SETTINGS;
        _renderSettings();
    }

    // ================================================================
    //  PUBLIC API
    // ================================================================
    async function render(root, options) {
        const gen = ++_renderGen;
        _container = root;

        let changedCell = false;
        if (options) {
            if (typeof options.tense === 'string') {
                const validTenses = ['pres', 'past', 'cond', 'imp'];
                if (options.tense.indexOf('.') !== -1) {
                    const [t, d] = options.tense.split('.');
                    if (validTenses.includes(t)) { _tense = t; changedCell = true; }
                    if (d === 'def' || d === 'indef') { _definite = (d === 'def'); changedCell = true; }
                } else if (validTenses.includes(options.tense)) {
                    _tense = options.tense;
                    changedCell = true;
                }
            }
            if (typeof options.definite === 'boolean') {
                _definite = options.definite;
                changedCell = true;
            }
            if (typeof options.knownOnly === 'boolean') {
                _knownOnly = options.knownOnly;
                changedCell = true;
            }
        }

        if (options && (options.autoStart || options.count || changedCell)) {
            _clearTimer();
            _phase = PHASE.SETTINGS;
        }

        if (_phase === PHASE.SETTINGS) {
            _container.innerHTML = `<div class="gd-loading">Loading…</div>`;
            const ok = await _load();
            if (gen !== _renderGen) return;
            if (!ok) { _renderLoadError(options); return; }
            if (changedCell && _dict) {
                if (_knownOnly && typeof TaughtWords !== 'undefined' && TaughtWords.load) {
                    await TaughtWords.load().catch(() => {});
                    if (gen !== _renderGen) return;
                }
                _buildVerbs();
            }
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
        _flushRecycle();
        _phase = PHASE.SETTINGS;
    }

    return { render, stop };
})();
