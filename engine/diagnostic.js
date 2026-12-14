// ============================================
// CEFR LEVEL DIAGNOSTIC PLACEMENT TEST
// ============================================
// Multi-tier, deterministic diagnostic placement exam assessing learner
// proficiency across CEFR tiers (A1, A2, B1, and expandable to B2/C1).
//
// Pedagogical principle:
// "This is just a quick diagnostic test; mistakes are possible. If you feel
// shaky, you should still do the classes — we are not doing language learning
// to finish a course, but to actually be able to communicate."
//
// Designed to be completely course-agnostic: reads whatever tiers are defined
// in content/<lang>/tests/diagnostic-test.json and dynamically evaluates placement.

const DiagnosticTest = (function () {
    'use strict';

    const PHASE = {
        PREFACE: 'preface',
        TESTING: 'testing',
        TIER_TRANSITION: 'tier_transition',
        DEBRIEF: 'debrief'
    };

    let _testData = null;
    let _loadedLang = null;
    let _skillTitles = {}; // skill slug -> learner-facing title (grammar-titles.json)
    let _phase = PHASE.PREFACE;
    let _currentTierIdx = 0;
    let _currentQuestionIdx = 0;
    let _answers = {}; // qId -> optionIndex or typed string
    let _shuffledOptions = {}; // qId -> array of { text, originalIdx }
    let _tierResults = []; // array of { level, correct, total, passed }
    let _openingTab = 'home';
    let _exitCallback = null;

    let _isRetake = false;

    function _storageKey() {
        return (typeof Lang !== 'undefined') ? Lang.key('diagnosticResult') : 'parlour_diagnostic_result';
    }

    function _onboardingDismissedKey() {
        return (typeof Lang !== 'undefined') ? Lang.key('diagnosticOnboardingDismissed') : 'parlour_diag_dismissed';
    }

    function result() {
        try {
            return JSON.parse(localStorage.getItem(_storageKey()) || 'null');
        } catch (e) {
            return null;
        }
    }

    function hasTaken() {
        return !!result();
    }

    function isOnboardingDismissed() {
        return localStorage.getItem(_onboardingDismissedKey()) === 'true';
    }

    function dismissOnboarding() {
        localStorage.setItem(_onboardingDismissedKey(), 'true');
    }

    function _saveResult(placedLevel, tierResults, jumpedAhead) {
        const now = new Date().toISOString();
        const payload = {
            level: placedLevel,
            completedAt: now,
            tierResults: tierResults || [],
            jumpedAhead: !!jumpedAhead,
            // The "nearly there" tier's missed skills. LearnerModel counts
            // them as recent trouble (like a level test's topics to
            // revisit), so practice suggestions pick them up.
            reviewSkills: _reviewSkills(tierResults),
            takenAt: now,
            takenAtOpen: (typeof AppOpens !== 'undefined') ? AppOpens.current() : null
        };
        let firstTime = true;
        try {
            firstTime = !localStorage.getItem(_storageKey());
            localStorage.setItem(_storageKey(), JSON.stringify(payload));
        } catch (e) {
            console.warn('Could not save diagnostic result:', e);
        }
        if (firstTime && typeof XP !== 'undefined' && typeof XP.recordExam === 'function') {
            try { XP.recordExam(25, 'Placement Diagnostic'); } catch (e) {}
        }
        dismissOnboarding();
        if (typeof document !== 'undefined') {
            document.dispatchEvent(new CustomEvent('diagnostic-completed', { detail: payload }));
        }
    }

    async function _load() {
        const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        if (_testData && _loadedLang === lang) return _testData;
        try {
            const url = (typeof Lang !== 'undefined')
                ? Lang.content('tests/diagnostic-test.json')
                : `content/${lang}/tests/diagnostic-test.json`;
            const res = await fetch(url);
            _testData = res.ok ? await res.json() : null;
            _loadedLang = lang;
            _skillTitles = {};
            try {
                const titlesUrl = (typeof Lang !== 'undefined')
                    ? Lang.content('indexes/grammar-titles.json')
                    : `content/${lang}/indexes/grammar-titles.json`;
                const tRes = await fetch(titlesUrl);
                if (tRes.ok) _skillTitles = await tRes.json();
            } catch (e) {
                _skillTitles = {};
            }
        } catch (e) {
            console.warn('DiagnosticTest: failed to load diagnostic-test.json', e);
            _testData = null;
        }
        return _testData;
    }

    function _shuffle(arr) {
        const out = arr.slice();
        for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
    }

    function _targetLangCode() {
        if (typeof Lang !== 'undefined' && typeof Lang.baseCode === 'function') return Lang.baseCode();
        const code = (typeof Lang !== 'undefined' && typeof Lang.code === 'function') ? Lang.code() : 'es';
        return String(code).split('-')[0];
    }

    function _esc(v) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(v)
            : String(v == null ? '' : v).replace(/[&<>"']/g, c => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            }[c]));
    }

    function _host() {
        let el = document.getElementById('leveltest-root');
        if (!el) el = document.getElementById('diagnostic-root');
        return el;
    }

    function _render() {
        const host = _host();
        if (!host) return;

        if (_phase === PHASE.PREFACE) {
            _renderPreface(host);
        } else if (_phase === PHASE.TESTING) {
            _renderTesting(host);
        } else if (_phase === PHASE.TIER_TRANSITION) {
            _renderTierTransition(host);
        } else if (_phase === PHASE.DEBRIEF) {
            _renderDebrief(host);
        }
    }

    // 0.83 is 10 of a tier's 12 items (user, 2026-11-10): one slip on one
    // item should not stop the test.
    function _passRatio() {
        return (_testData && typeof _testData.passRatio === 'number') ? _testData.passRatio : 0.83;
    }

    // A tier scored at or above this, but under the pass mark, is "nearly
    // there": testing stops, but the learner is placed one level up and
    // offered the tier's own level as the review option.
    function _borderlineRatio() {
        return (_testData && typeof _testData.borderlineRatio === 'number') ? _testData.borderlineRatio : 0.7;
    }

    // Correct answers needed out of `total` to reach a ratio: the learner
    // is told "11 of 12", not a percentage the item count can't hit.
    function _needed(ratio, total) {
        return Math.min(total, Math.ceil(ratio * total - 1e-9));
    }

    // Up to three skills missed on the "nearly there" tier, in question
    // order: the short review list that goes with a placement one level up.
    const REVIEW_SKILLS_MAX = 3;
    function _reviewSkills(results) {
        const nearly = (results || []).find(r => r.borderline);
        return nearly ? (nearly.missedSkills || []).slice(0, REVIEW_SKILLS_MAX) : [];
    }

    function _skillTitle(slug) {
        const t = _skillTitles && _skillTitles[slug];
        return (typeof t === 'string' && t) ? t : String(slug).replace(/-/g, ' ');
    }

    // False only when the course's curriculum is loaded and the level has
    // no units (es-es B2, for one). Unknown counts as "has content".
    function _levelHasContent(level) {
        const data = (typeof window !== 'undefined') ? window._curriculumData : null;
        if (!data || !data.levels) return true;
        const lvl = data.levels[level] || data.levels[String(level).toUpperCase()] || data.levels[String(level).toLowerCase()];
        return !!(lvl && Array.isArray(lvl.units) && lvl.units.length > 0);
    }

    // Typed answers: case, outer spaces and runs of spaces are ignored;
    // accents are not (user, 2026-11-10), the same as in lessons. An accent
    // is part of the form in every course (almát / *almat, estén / *esten).
    // NFC only makes a composed and a decomposed letter compare equal.
    function _normTyped(v) {
        return String(v == null ? '' : v).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    }

    function _stripAccents(v) {
        return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    function _typedAccepted(q) {
        return [q.answer].concat(q.altAnswers || []).filter(Boolean).map(_normTyped);
    }

    function _isTypedCorrect(q, userAns) {
        const typed = (typeof userAns === 'string') ? _normTyped(userAns) : '';
        return typed.length > 0 && _typedAccepted(q).indexOf(typed) !== -1;
    }

    // Right letters, wrong or missing accents: marked wrong, but the
    // review says so.
    function _isAccentOnlyMiss(q, userAns) {
        if (typeof userAns !== 'string' || _isTypedCorrect(q, userAns)) return false;
        const typed = _stripAccents(_normTyped(userAns));
        return typed.length > 0 && _typedAccepted(q).some(a => _stripAccents(a) === typed);
    }

    function _renderPreface(host) {
        const langName = (typeof Lang !== 'undefined') ? Lang.name() : 'the language';
        const firstTier = (_testData && _testData.tiers && _testData.tiers[0]) || {};
        const perTier = (firstTier.questions || []).length +
            ((firstTier.readingSection && firstTier.readingSection.questions) || []).length;
        const passNeed = _needed(_passRatio(), perTier);
        const nearNeed = _needed(_borderlineRatio(), perTier);

        host.innerHTML = `
            <div class="diag-wrap">
                <div class="diag-header-bar">
                    <button type="button" class="dk-back" data-action="close-diag">← Back</button>
                    <span class="sp-level-pill">CEFR Diagnostic</span>
                </div>

                <div class="diag-preface-card">
                    <h2 class="diag-title">Find your starting level</h2>
                    <p class="diag-lead">
                        A short test to show where to begin in ${langName}. It gets harder as you go and stops when it finds your level.
                    </p>

                    <div class="diag-preface-meta">
                        <div class="diag-meta-item">
                            <span class="diag-meta-label">Questions</span>
                            <span class="diag-meta-val">${perTier} per level, mixed choice, short answers and reading</span>
                        </div>
                        <div class="diag-meta-item">
                            <span class="diag-meta-label">Time</span>
                            <span class="diag-meta-val">About 5 minutes per level</span>
                        </div>
                        <div class="diag-meta-item">
                            <span class="diag-meta-label">To move up a level</span>
                            <span class="diag-meta-val">${passNeed} of ${perTier} correct</span>
                        </div>
                        <div class="diag-meta-item">
                            <span class="diag-meta-label">Close call</span>
                            <span class="diag-meta-val">${nearNeed === passNeed - 1 ? nearNeed + ' of ' + perTier : nearNeed + ' or more'}: you start one level higher, with a short list of topics to review</span>
                        </div>
                    </div>

                    <p class="diag-callout-text diag-honest-note">
                        This is a screener, not a certificate. To confirm a level, take its Level Test at the end of that level.
                    </p>

                    <div class="diag-preface-actions">
                        <button type="button" class="wk-primary-btn diag-btn-start" data-action="begin-diag">
                            Begin the test
                        </button>
                        <button type="button" class="wk-secondary-btn diag-btn-skip" data-action="skip-to-a1">
                            Start at A1 instead
                        </button>
                    </div>
                </div>
            </div>
        `;

        const closeBtn = host.querySelector('[data-action="close-diag"]');
        if (closeBtn) closeBtn.addEventListener('click', close);

        const startBtn = host.querySelector('[data-action="begin-diag"]');
        if (startBtn) startBtn.addEventListener('click', _startTesting);

        const skipBtn = host.querySelector('[data-action="skip-to-a1"]');
        if (skipBtn) skipBtn.addEventListener('click', () => {
            dismissOnboarding();
            close();
            if (typeof showTab === 'function') {
                showTab('learn', document.querySelector('.nav button[data-tab="learn"]'));
            }
        });
    }

    // Quit mid-test throws the answers away (nothing is saved until a tier is
    // marked), so ask first once anything has been answered (ROADMAP 155).
    function _quitTest() {
        const answered = Object.keys(_answers || {}).length;
        if (answered && typeof confirm === 'function' &&
            !confirm(`Quit the placement test? Your ${answered} answer${answered === 1 ? '' : 's'} so far will be lost.`)) {
            return;
        }
        close();
    }

    function _startTesting() {
        // A retake doesn't send its answers to the learner model again: the
        // first take seeds each skill, and resending the same "diag:" cards
        // on every retake piled up misses as lapses (ROADMAP 155).
        _isRetake = hasTaken();
        _currentTierIdx = 0;
        _currentQuestionIdx = 0;
        _answers = {};
        _shuffledOptions = {};
        _tierResults = [];
        _phase = PHASE.TESTING;
        _render();
    }

    function _renderTesting(host) {
        const tiers = (_testData && _testData.tiers) ? _testData.tiers : [];
        const tier = tiers[_currentTierIdx];
        if (!tier) {
            _finishDebrief();
            return;
        }

        const questions = tier.questions || [];
        const hasReadingSection = !!(tier.readingSection && tier.readingSection.questions && tier.readingSection.questions.length);

        // Past the last question is the reading section, when the tier has one
        const q = questions[_currentQuestionIdx];
        if (!q && !(hasReadingSection && _currentQuestionIdx === questions.length)) {
            _evaluateCurrentTier();
            return;
        }

        if (_currentQuestionIdx < questions.length) {
            const isTextInput = q.type === 'text-input';
            let canAdvance = false;
            let questionBodyHtml = '';

            if (isTextInput) {
                const typedVal = (typeof _answers[q.id] === 'string') ? _answers[q.id] : '';
                canAdvance = typedVal.trim().length > 0;
                questionBodyHtml = `
                    <div class="diag-production-box">
                        <div class="diag-text-input-wrap">
                            <input type="text"
                                   class="diag-text-input"
                                   id="diag-input-${_esc(q.id)}"
                                   autocomplete="off"
                                   autocapitalize="off"
                                   spellcheck="false"
                                   placeholder="Type the missing word or phrase..."
                                   value="${_esc(typedVal)}"
                                   aria-label="Your answer">
                        </div>
                        ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.diag-text-input') : ''}
                        <div class="diag-production-hint">
                            Type the missing word or phrase. Accents count; use the letter keys above if your keyboard lacks them. Press Enter to go on.
                        </div>
                    </div>
                `;
            } else {
                if (!_shuffledOptions[q.id]) {
                    const raw = (q.options || []).map((text, idx) => ({ text, originalIdx: idx }));
                    _shuffledOptions[q.id] = _shuffle(raw);
                }
                const optionsList = _shuffledOptions[q.id];
                const selectedOrigIdx = _answers[q.id];
                canAdvance = selectedOrigIdx !== undefined;

                const tLang = _esc(_targetLangCode());
                questionBodyHtml = `
                    <div class="diag-options-grid" role="radiogroup" aria-label="Answer options" lang="${tLang}">
                        ${optionsList.map((opt, i) => {
                            const isSelected = selectedOrigIdx === opt.originalIdx;
                            return `
                                <button type="button"
                                        class="diag-opt-btn ${isSelected ? 'selected' : ''}"
                                        data-option-idx="${opt.originalIdx}"
                                        role="radio"
                                        aria-checked="${isSelected}">
                                    <span class="diag-opt-letter">${String.fromCharCode(65 + i)}</span>
                                    <span class="diag-opt-text">${_esc(opt.text)}</span>
                                    ${isSelected ? '<span class="diag-opt-check"><svg class="sp-icon-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></span>' : ''}
                                </button>
                            `;
                        }).join('')}
                    </div>
                `;
            }

            const isLastQuestionInTier = _currentQuestionIdx === questions.length - 1;
            const promptHtml = q.prompt ? `
                <div class="diag-situational-prompt">
                    <span class="diag-situational-label">Situational Context</span>
                    <div>${_esc(q.prompt)}</div>
                </div>
            ` : '';

            host.innerHTML = `
                <div class="diag-wrap">
                    <div class="diag-header-bar">
                        <button type="button" class="dk-back" data-action="close-diag">← Quit</button>
                        <div class="diag-tier-status">
                            <span class="diag-tier-pill">Tier ${_currentTierIdx + 1} of ${tiers.length}: ${_esc(tier.level)}</span>
                            <span class="diag-q-counter">Question ${_currentQuestionIdx + 1} of ${questions.length}</span>
                        </div>
                    </div>

                    <div class="diag-question-card">
                        <div class="diag-tier-info">
                            <h3 class="diag-tier-name">${_esc(tier.name || tier.level)}</h3>
                            <p class="diag-tier-sub">${_esc(tier.description || '')}</p>
                        </div>

                        ${promptHtml}

                        <div class="diag-prompt-box">
                            <div class="diag-sentence" lang="${_esc(_targetLangCode())}">${_esc(q.sentence || '').replace(/_____/g, '<span class="diag-blank">_____</span>')}</div>
                        </div>

                        ${questionBodyHtml}

                        <div class="diag-nav-bar">
                            ${_currentQuestionIdx > 0 ? `
                                <button type="button" class="wk-secondary-btn" data-action="prev-q">← Previous</button>
                            ` : '<div></div>'}

                            <button type="button" class="wk-primary-btn" data-action="next-q" ${canAdvance ? '' : 'disabled'}>
                                ${isLastQuestionInTier ? (hasReadingSection ? 'Reading Section →' : 'Complete Tier →') : 'Next Question →'}
                            </button>
                        </div>
                    </div>
                </div>
            `;

            const closeBtn = host.querySelector('[data-action="close-diag"]');
            if (closeBtn) closeBtn.addEventListener('click', _quitTest);

            if (isTextInput) {
                const inputEl = host.querySelector('.diag-text-input');
                if (inputEl) {
                    setTimeout(() => {
                        try { inputEl.focus(); } catch (e) {}
                    }, 40);

                    inputEl.addEventListener('input', () => {
                        _answers[q.id] = inputEl.value;
                        const nextBtn = host.querySelector('[data-action="next-q"]');
                        if (nextBtn) {
                            nextBtn.disabled = !inputEl.value.trim();
                        }
                    });

                    inputEl.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            if (inputEl.value.trim()) {
                                _answers[q.id] = inputEl.value;
                                const nextBtn = host.querySelector('[data-action="next-q"]');
                                if (nextBtn && !nextBtn.disabled) {
                                    nextBtn.click();
                                }
                            }
                        }
                    });
                }
            } else {
                host.querySelectorAll('[data-option-idx]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const idx = parseInt(btn.getAttribute('data-option-idx'), 10);
                        _answers[q.id] = idx;
                        _render();
                    });
                });

                // The card is rebuilt on every choice, which drops focus:
                // put it back on the chosen option so the keyboard keeps
                // working after a click.
                const chosenBtn = host.querySelector('.diag-opt-btn.selected');
                if (chosenBtn) {
                    try { chosenBtn.focus({ preventScroll: true }); } catch (e) {}
                }
            }

            // Enter moves on only from the option already chosen (or from
            // outside the options). On any other option it selects that
            // option, as a button should. One handler per card, replaced
            // on each render, so handlers never pile up.
            host.onkeydown = isTextInput ? null : (e) => {
                if (e.key !== 'Enter') return;
                const onOption = e.target && e.target.closest ? e.target.closest('[data-option-idx]') : null;
                if (onOption && !onOption.classList.contains('selected')) return;
                if (e.target && e.target.closest && e.target.closest('[data-action]')) return;
                const nextBtn = host.querySelector('[data-action="next-q"]');
                if (nextBtn && !nextBtn.disabled) {
                    e.preventDefault();
                    nextBtn.click();
                }
            };

            const prevBtn = host.querySelector('[data-action="prev-q"]');
            if (prevBtn) {
                prevBtn.addEventListener('click', () => {
                    if (_currentQuestionIdx > 0) {
                        _currentQuestionIdx--;
                        _render();
                    }
                });
            }

            const nextBtn = host.querySelector('[data-action="next-q"]');
            if (nextBtn) {
                nextBtn.addEventListener('click', () => {
                    if (_currentQuestionIdx + 1 < questions.length) {
                        _currentQuestionIdx++;
                        _render();
                    } else if (hasReadingSection && _currentQuestionIdx + 1 === questions.length) {
                        _currentQuestionIdx++;
                        _render();
                    } else {
                        _evaluateCurrentTier();
                    }
                });
            }
        } else if (hasReadingSection && _currentQuestionIdx === questions.length) {
            _renderTierReading(host, tier);
        } else {
            _evaluateCurrentTier();
        }
    }

    function _renderTierReading(host, tier) {
        host.onkeydown = null;
        const tiers = (_testData && _testData.tiers) ? _testData.tiers : [];
        const rs = tier.readingSection;
        if (!rs || !rs.questions || !rs.questions.length) {
            _evaluateCurrentTier();
            return;
        }

        const lang = (typeof Lang !== 'undefined' && typeof Lang.current === 'function')
            ? Lang.current() : ((typeof Lang !== 'undefined' && typeof Lang.code === 'function') ? Lang.code() : 'es');

        const tfnsLabels = (typeof Lang !== 'undefined' && typeof Lang.examLabels === 'function' && Lang.examLabels(lang).trueFalseNotStated)
            ? Lang.examLabels(lang).trueFalseNotStated
            : (lang === 'hu'
                ? ['Igaz', 'Hamis', 'A szöveg nem tartalmaz ilyen információt']
                : ['Verdadero', 'Falso', 'No se menciona en el texto']);

        let allAnswered = true;
        rs.questions.forEach(rq => {
            if (_answers[rq.id] === undefined) allAnswered = false;
        });

        const tLang = _esc(_targetLangCode());
        const questionsHtml = rs.questions.map((rq, qIdx) => {
            const isTFNS = rq.type === 'true-false-not-stated';
            const userChoice = _answers[rq.id];

            let optionsHtml = '';
            if (isTFNS) {
                optionsHtml = `
                    <div class="diag-options-grid" role="radiogroup" aria-label="Answer options" lang="${tLang}">
                        ${tfnsLabels.map((lbl, idx) => {
                            const isSelected = userChoice === idx;
                            return `
                                <button type="button"
                                        class="diag-opt-btn ${isSelected ? 'selected' : ''}"
                                        data-rq-id="${_esc(rq.id)}"
                                        data-rq-idx="${idx}"
                                        role="radio"
                                        aria-checked="${isSelected}">
                                    <span class="diag-opt-letter">${String.fromCharCode(65 + idx)}</span>
                                    <span class="diag-opt-text">${_esc(lbl)}</span>
                                    ${isSelected ? '<span class="diag-opt-check"><svg class="sp-icon-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></span>' : ''}
                                </button>
                            `;
                        }).join('')}
                    </div>
                `;
            } else {
                if (!_shuffledOptions[rq.id]) {
                    const raw = (rq.options || []).map((text, idx) => ({ text, originalIdx: idx }));
                    _shuffledOptions[rq.id] = _shuffle(raw);
                }
                const optionsList = _shuffledOptions[rq.id];
                optionsHtml = `
                    <div class="diag-options-grid" role="radiogroup" aria-label="Answer options" lang="${tLang}">
                        ${optionsList.map((opt, i) => {
                            const isSelected = userChoice === opt.originalIdx;
                            return `
                                <button type="button"
                                        class="diag-opt-btn ${isSelected ? 'selected' : ''}"
                                        data-rq-id="${_esc(rq.id)}"
                                        data-rq-idx="${opt.originalIdx}"
                                        role="radio"
                                        aria-checked="${isSelected}">
                                    <span class="diag-opt-letter">${String.fromCharCode(65 + i)}</span>
                                    <span class="diag-opt-text">${_esc(opt.text)}</span>
                                    ${isSelected ? '<span class="diag-opt-check"><svg class="sp-icon-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></span>' : ''}
                                </button>
                            `;
                        }).join('')}
                    </div>
                `;
            }

            const promptText = isTFNS ? rq.statement : rq.question;

            return `
                <div class="diag-reading-item" style="margin-bottom: 24px;">
                    <p class="diag-reading-q" lang="${tLang}" style="font-weight: 600; font-size: 15px; margin: 0 0 10px; color: var(--text);">
                        <strong>${qIdx + 1}.</strong> ${_esc(promptText)}
                    </p>
                    ${optionsHtml}
                </div>
            `;
        }).join('');

        host.innerHTML = `
            <div class="diag-wrap">
                <div class="diag-header-bar">
                    <button type="button" class="dk-back" data-action="close-diag">← Quit</button>
                    <div class="diag-tier-status">
                        <span class="diag-tier-pill">Tier ${_currentTierIdx + 1} of ${tiers.length}: ${_esc(tier.level)} · Reading Comprehension</span>
                    </div>
                </div>

                <div class="diag-question-card">
                    <div class="diag-tier-info">
                        <h3 class="diag-tier-name">${_esc(tier.name || tier.level)}</h3>
                        <p class="diag-tier-sub">${_esc(rs.title || 'Reading Comprehension')}</p>
                    </div>

                    <div class="diag-passage" lang="${tLang}" style="font-family: var(--font-display, Georgia, serif); font-size: 16px; line-height: 1.6; color: var(--text); margin-bottom: 24px; padding: 16px 20px; background: var(--wash, #F5F1E8); border-radius: var(--radius-sm, 6px); border: 1px solid var(--border);">
                        ${_esc(rs.passage).replace(/\n/g, '<br>')}
                    </div>

                    ${questionsHtml}

                    <div class="diag-nav-bar" style="margin-top: 24px;">
                        <button type="button" class="wk-secondary-btn" data-action="prev-q">← Previous Question</button>
                        <button type="button" class="wk-primary-btn" data-action="complete-tier" ${allAnswered ? '' : 'disabled'}>
                            Complete Tier ${_esc(tier.level)} →
                        </button>
                    </div>
                </div>
            </div>
        `;

        const closeBtn = host.querySelector('[data-action="close-diag"]');
        if (closeBtn) closeBtn.addEventListener('click', _quitTest);

        host.querySelectorAll('[data-rq-id]').forEach(btn => {
            btn.addEventListener('click', () => {
                const qId = btn.getAttribute('data-rq-id');
                const idx = parseInt(btn.getAttribute('data-rq-idx'), 10);
                _answers[qId] = idx;
                _render();
            });
        });

        const prevBtn = host.querySelector('[data-action="prev-q"]');
        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                const questions = tier.questions || [];
                _currentQuestionIdx = Math.max(0, questions.length - 1);
                _render();
            });
        }

        const completeBtn = host.querySelector('[data-action="complete-tier"]');
        if (completeBtn) {
            completeBtn.addEventListener('click', () => {
                _evaluateCurrentTier();
            });
        }
    }

    function _evaluateCurrentTier() {
        const tiers = (_testData && _testData.tiers) ? _testData.tiers : [];
        const tier = tiers[_currentTierIdx];
        if (!tier) {
            _finishDebrief();
            return;
        }

        const questions = tier.questions || [];
        let coreCorrect = 0;
        let readingCorrect = 0;
        let readingTotal = 0;
        const evidence = [];
        const missedSkills = [];

        questions.forEach(q => {
            const userAns = _answers[q.id];
            const before = coreCorrect;
            if (q.type === 'text-input') {
                if (_isTypedCorrect(q, userAns)) coreCorrect++;
            } else {
                if (userAns === q.correct) coreCorrect++;
            }
            if (userAns !== undefined) {
                evidence.push({ id: 'diag:' + q.id, rating: coreCorrect > before ? 'good' : 'again' });
            }
            if (coreCorrect === before) {
                (q.teaches || []).slice(0, 1).forEach(slug => {
                    if (missedSkills.indexOf(slug) === -1) missedSkills.push(slug);
                });
            }
        });

        // Reading section scoring (saved inside diagnosticResult.tierResults;
        // do not write readingScores[level] so LevelTest owns that key cleanly).
        if (tier.readingSection && Array.isArray(tier.readingSection.questions)) {
            readingTotal = tier.readingSection.questions.length;
            tier.readingSection.questions.forEach(rq => {
                const userAns = _answers[rq.id];
                if (userAns !== undefined && userAns === rq.correct) {
                    readingCorrect++;
                }
            });
        }

        // Each answered question is one piece of evidence for the skill its
        // `teaches` tag names — LearnerModel joins "diag:" cards to skills.
        // One answer among a skill's many exercise cards: it counts from
        // day one and is outweighed as real practice builds up, unlike a
        // level-test miss, which lowers a skill a tier for good. Tiers
        // never reached send nothing.
        if (evidence.length && !_isRetake && typeof Recycle !== 'undefined' && Recycle.credit) {
            Recycle.credit(evidence);
        }

        const totalEarned = coreCorrect + readingCorrect;
        const totalPossible = questions.length + readingTotal;
        const ratio = totalPossible > 0 ? (totalEarned / totalPossible) : 0;
        const passed = ratio >= _passRatio();
        const borderline = !passed && ratio >= _borderlineRatio();

        _tierResults.push({
            level: tier.level,
            name: tier.name || tier.level,
            correct: totalEarned,
            total: totalPossible,
            coreCorrect,
            coreTotal: questions.length,
            readingCorrect,
            readingTotal,
            passed,
            borderline,
            missedSkills
        });

        if (passed && _currentTierIdx + 1 < tiers.length) {
            _currentTierIdx++;
            _currentQuestionIdx = 0;
            _phase = PHASE.TIER_TRANSITION;
            _render();
        } else {
            _finishDebrief();
        }
    }

    function _renderTierTransition(host) {
        host.onkeydown = null;
        const tiers = (_testData && _testData.tiers) ? _testData.tiers : [];
        const prevTier = tiers[_currentTierIdx - 1];
        const nextTier = tiers[_currentTierIdx];
        const lastResult = _tierResults[_tierResults.length - 1];

        const scoreDetail = (lastResult && lastResult.readingTotal)
            ? `You scored <strong>${lastResult.correct} of ${lastResult.total}</strong> (including ${lastResult.readingCorrect}/${lastResult.readingTotal} reading comprehension) on ${_esc(prevTier.level)}.`
            : `You scored <strong>${lastResult.correct} of ${lastResult.total}</strong> (${Math.round(_passRatio() * 100)}%+ required) on ${_esc(prevTier.level)}.`;

        host.innerHTML = `
            <div class="diag-wrap">
                <div class="diag-transition-card">
                    <span class="sp-level-pill">${_esc(prevTier.level)} Tier Cleared</span>
                    <h2 class="diag-title">${_esc(prevTier.level)} cleared</h2>
                    <p class="diag-transition-score">
                        ${scoreDetail}
                    </p>
                    <p class="diag-lead" style="margin-bottom: 24px;">
                        Next: <strong>${_esc(nextTier.name || nextTier.level)}</strong>.
                    </p>
                    <button type="button" class="wk-primary-btn diag-btn-start" data-action="continue-next-tier">
                        Continue to Tier ${_currentTierIdx + 1} (${_esc(nextTier.level)}) →
                    </button>
                </div>
            </div>
        `;

        const contBtn = host.querySelector('[data-action="continue-next-tier"]');
        if (contBtn) {
            contBtn.addEventListener('click', () => {
                _phase = PHASE.TESTING;
                _render();
            });
        }
    }

    function _finishDebrief() {
        _phase = PHASE.DEBRIEF;
        _render();
    }

    function _determinePlacement(results) {
        results = results || _tierResults;
        const tiers = (_testData && _testData.tiers) ? _testData.tiers : [];
        const levelsOrder = (typeof LEVEL_ORDER !== 'undefined') ? LEVEL_ORDER : ['A1', 'A2', 'B1', 'B2', 'C1'];

        if (results.length === 0) return 'A1';

        // Find the highest tier that was passed
        let highestPassedIdx = -1;
        for (let i = 0; i < results.length; i++) {
            if (results[i].passed) {
                highestPassedIdx = i;
            } else {
                break;
            }
        }

        // A "nearly there" score on the first missed tier counts as clearing
        // it for placement; the debrief offers that tier as the review option.
        const firstMiss = results[highestPassedIdx + 1];
        if (firstMiss && firstMiss.borderline) highestPassedIdx++;

        if (highestPassedIdx === -1) {
            return tiers[0] ? tiers[0].level : 'A1';
        }

        // If learner passed tier i, place them into tier i + 1
        const passedLevel = results[highestPassedIdx].level;
        const normPassed = passedLevel.toUpperCase();
        const orderIdx = levelsOrder.indexOf(normPassed);

        // Never place into a level the course has no units for (es-es B2):
        // the learner stays on the highest level cleared.
        if (orderIdx !== -1 && orderIdx + 1 < levelsOrder.length && _levelHasContent(levelsOrder[orderIdx + 1])) {
            return levelsOrder[orderIdx + 1];
        }

        return normPassed;
    }

    function _renderReviewBreakdown() {
        const tiers = (_testData && _testData.tiers) ? _testData.tiers : [];
        const checkSvg = '<svg class="sp-icon-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
        const crossSvg = '<svg class="sp-icon-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

        const lang = (typeof Lang !== 'undefined' && typeof Lang.current === 'function')
            ? Lang.current() : ((typeof Lang !== 'undefined' && typeof Lang.code === 'function') ? Lang.code() : 'es');

        const tfnsLabels = (typeof Lang !== 'undefined' && typeof Lang.examLabels === 'function' && Lang.examLabels(lang).trueFalseNotStated)
            ? Lang.examLabels(lang).trueFalseNotStated
            : (lang === 'hu'
                ? ['Igaz', 'Hamis', 'A szöveg nem tartalmaz ilyen információt']
                : ['Verdadero', 'Falso', 'No se menciona en el texto']);

        return _tierResults.map(tr => {
            const tierDef = tiers.find(t => t.level === tr.level) || {};
            const questions = tierDef.questions || [];
            const rs = tierDef.readingSection;
            const rsQuestions = (rs && rs.questions) || [];

            const coreHtml = questions.map((q, qi) => {
                const userAns = _answers[q.id];
                const isTextInput = q.type === 'text-input';
                let isRight = false;

                if (isTextInput) {
                    isRight = _isTypedCorrect(q, userAns);
                    const accentMiss = _isAccentOnlyMiss(q, userAns);

                    return `
                        <div class="diag-review-q-card">
                            <div class="diag-review-q-header">
                                <span class="diag-review-q-num">Question ${qi + 1}</span>
                                <span class="diag-review-badge ${isRight ? 'is-correct' : 'is-wrong'}">${isRight ? 'Correct' : 'Missed'}</span>
                            </div>
                            ${q.prompt ? `<div class="diag-review-prompt">${_esc(q.prompt)}</div>` : ''}
                            <div class="diag-review-sentence">${_esc(q.sentence || '').replace(/_____/g, '<span class="diag-blank">_____</span>')}</div>
                            <div class="diag-review-input-res ${isRight ? 'is-correct' : 'is-wrong'}">
                                <span class="diag-review-icon">${isRight ? checkSvg : crossSvg}</span>
                                ${isRight ? `
                                    <span>Your answer: <strong>${_esc(userAns)}</strong></span>
                                ` : `
                                    <span>Your answer: <span class="diag-review-wrong-val">${_esc(userAns || '—')}</span> · Correct answer: <strong>${_esc(q.answer)}</strong>${accentMiss ? ' · Right letters; the accents count.' : ''}</span>
                                `}
                            </div>
                        </div>
                    `;
                }

                // Multiple choice question
                isRight = userAns === q.correct;
                const optionsList = _shuffledOptions[q.id] || (q.options || []).map((text, idx) => ({ text, originalIdx: idx }));

                const optionsHtml = optionsList.map((opt, i) => {
                    const isCorrectOpt = opt.originalIdx === q.correct;
                    const isSelected = opt.originalIdx === userAns;
                    let optClass = 'diag-opt-btn';
                    let markHtml = '';

                    if (isCorrectOpt) {
                        optClass += ' is-correct-opt';
                        markHtml = `<span class="diag-opt-mark diag-opt-right">${checkSvg}</span>`;
                    } else if (isSelected) {
                        optClass += ' is-wrong-opt';
                        markHtml = `<span class="diag-opt-mark diag-opt-wrong">${crossSvg}</span>`;
                    } else {
                        optClass += ' is-dimmed';
                    }

                    return `
                        <div class="${optClass}" role="presentation">
                            <span class="diag-opt-letter">${String.fromCharCode(65 + i)}</span>
                            <span class="diag-opt-text">${_esc(opt.text)}</span>
                            ${markHtml}
                        </div>
                    `;
                }).join('');

                const correctText = (q.options && q.options[q.correct]) ? q.options[q.correct] : '';
                const userText = (userAns !== undefined && q.options) ? q.options[userAns] : '—';

                return `
                    <div class="diag-review-q-card">
                        <div class="diag-review-q-header">
                            <span class="diag-review-q-num">Question ${qi + 1}</span>
                            <span class="diag-review-badge ${isRight ? 'is-correct' : 'is-wrong'}">${isRight ? 'Correct' : 'Missed'}</span>
                        </div>
                        ${q.prompt ? `<div class="diag-review-prompt">${_esc(q.prompt)}</div>` : ''}
                        <div class="diag-review-sentence">${_esc(q.sentence || '').replace(/_____/g, '<span class="diag-blank">_____</span>')}</div>
                        <div class="diag-review-options-grid" aria-label="Question options">
                            ${optionsHtml}
                        </div>
                        <div class="diag-review-status ${isRight ? 'is-correct' : 'is-wrong'}">
                            <span class="diag-review-icon">${isRight ? checkSvg : crossSvg}</span>
                            ${isRight ? `
                                <span>Correct answer: <strong>${_esc(correctText)}</strong></span>
                            ` : `
                                <span>You chose <span class="diag-review-wrong-val">${_esc(userText)}</span> · Correct answer: <strong>${_esc(correctText)}</strong></span>
                            `}
                        </div>
                    </div>
                `;
            }).join('');

            const readingHtml = rsQuestions.map((rq, rqi) => {
                const userAns = _answers[rq.id];
                const isTFNS = rq.type === 'true-false-not-stated';
                const isRight = userAns === rq.correct;
                const promptText = rq.statement || rq.question || '';

                let optionsHtml = '';
                let correctText = '';
                let userText = '';

                if (isTFNS) {
                    correctText = tfnsLabels[rq.correct] || '';
                    userText = userAns !== undefined ? (tfnsLabels[userAns] || '—') : '—';

                    optionsHtml = tfnsLabels.map((lbl, idx) => {
                        const isCorrectOpt = idx === rq.correct;
                        const isSelected = idx === userAns;
                        let optClass = 'diag-opt-btn';
                        let markHtml = '';

                        if (isCorrectOpt) {
                            optClass += ' is-correct-opt';
                            markHtml = `<span class="diag-opt-mark diag-opt-right">${checkSvg}</span>`;
                        } else if (isSelected) {
                            optClass += ' is-wrong-opt';
                            markHtml = `<span class="diag-opt-mark diag-opt-wrong">${crossSvg}</span>`;
                        } else {
                            optClass += ' is-dimmed';
                        }

                        return `
                            <div class="${optClass}" role="presentation">
                                <span class="diag-opt-letter">${String.fromCharCode(65 + idx)}</span>
                                <span class="diag-opt-text">${_esc(lbl)}</span>
                                ${markHtml}
                            </div>
                        `;
                    }).join('');
                } else {
                    const optionsList = _shuffledOptions[rq.id] || (rq.options || []).map((text, idx) => ({ text, originalIdx: idx }));
                    correctText = (rq.options && rq.options[rq.correct]) ? rq.options[rq.correct] : '';
                    userText = (userAns !== undefined && rq.options) ? rq.options[userAns] : '—';

                    optionsHtml = optionsList.map((opt, i) => {
                        const isCorrectOpt = opt.originalIdx === rq.correct;
                        const isSelected = opt.originalIdx === userAns;
                        let optClass = 'diag-opt-btn';
                        let markHtml = '';

                        if (isCorrectOpt) {
                            optClass += ' is-correct-opt';
                            markHtml = `<span class="diag-opt-mark diag-opt-right">${checkSvg}</span>`;
                        } else if (isSelected) {
                            optClass += ' is-wrong-opt';
                            markHtml = `<span class="diag-opt-mark diag-opt-wrong">${crossSvg}</span>`;
                        } else {
                            optClass += ' is-dimmed';
                        }

                        return `
                            <div class="${optClass}" role="presentation">
                                <span class="diag-opt-letter">${String.fromCharCode(65 + i)}</span>
                                <span class="diag-opt-text">${_esc(opt.text)}</span>
                                ${markHtml}
                            </div>
                        `;
                    }).join('');
                }

                return `
                    <div class="diag-review-q-card">
                        <div class="diag-review-q-header">
                            <span class="diag-review-q-num">Reading Question ${rqi + 1}</span>
                            <span class="diag-review-badge ${isRight ? 'is-correct' : 'is-wrong'}">${isRight ? 'Correct' : 'Missed'}</span>
                        </div>
                        <div class="diag-review-sentence">${_esc(promptText)}</div>
                        <div class="diag-review-options-grid" aria-label="Question options">
                            ${optionsHtml}
                        </div>
                        <div class="diag-review-status ${isRight ? 'is-correct' : 'is-wrong'}">
                            <span class="diag-review-icon">${isRight ? checkSvg : crossSvg}</span>
                            ${isRight ? `
                                <span>Correct answer: <strong>${_esc(correctText)}</strong></span>
                            ` : `
                                <span>You chose <span class="diag-review-wrong-val">${_esc(userText)}</span> · Correct answer: <strong>${_esc(correctText)}</strong></span>
                            `}
                        </div>
                    </div>
                `;
            }).join('');

            return `
                <div class="diag-review-tier-card">
                    <h4 class="diag-review-tier-title">Tier ${_esc(tr.level)}: ${_esc(tr.name)} (${tr.correct}/${tr.total})</h4>
                    <div class="diag-review-q-list">
                        ${coreHtml}
                        ${readingHtml}
                    </div>
                </div>
            `;
        }).join('');
    }

    function _renderDebrief(host) {
        host.onkeydown = null;
        const placedLevel = _determinePlacement();
        const langName = (typeof Lang !== 'undefined') ? Lang.name() : 'the language';

        let coachSentence = '';
        if (placedLevel.toUpperCase() === 'A1') {
            coachSentence = `You are starting at Level A1 (Foundations), which is the perfect place to build solid roots in ${langName} pronunciation, essential grammar, and daily conversational formulas.`;
        } else if (placedLevel.toUpperCase() === 'A2') {
            coachSentence = `You demonstrated solid command of A1 fundamentals; your optimal starting place is Level A2 (Elementary) to master narrative past tenses, pronouns, and everyday communicative situations.`;
        } else if (placedLevel.toUpperCase() === 'B1') {
            coachSentence = `You demonstrated clear competence in basic communication and past narration; Level B1 (Intermediate) is your ideal starting stage to tackle the subjunctive mood, complex clauses, and independent expression.`;
        } else {
            coachSentence = `Outstanding proficiency! You demonstrated command of foundational and intermediate ${langName}; you are placed directly into ${placedLevel} for advanced communicative expression.`;
        }

        const nearly = _tierResults.find(r => r.borderline);
        const reviewSkills = _reviewSkills(_tierResults);
        // The highest tier cleared (passed, or nearly) when the course has
        // nothing above it: the learner stays on that level.
        const cleared = _tierResults.filter(r => r.passed || r.borderline).pop();
        const toppedOut = !!cleared && cleared.level.toUpperCase() === placedLevel.toUpperCase();

        if (nearly) {
            const need = _needed(_passRatio(), nearly.total);
            const where = toppedOut
                ? `This course has no level above ${nearly.level} yet, so stay in ${nearly.level}`
                : `Start at ${placedLevel}`;
            coachSentence = `You scored ${nearly.correct} of ${nearly.total} on ${nearly.level}; the pass mark is ${need}. That is close enough to move on. ${where} and go over the topics below. They will also come up in your practice suggestions.`;
        } else if (toppedOut) {
            coachSentence = `You cleared ${placedLevel}, the highest level this test covers, and this course has no level above it yet. ${placedLevel} stays open for review, and its Level Test can confirm the result.`;
        }

        const reviewListHtml = !nearly ? '' : `
                    <div class="diag-breakdown-section diag-review-topics" style="margin-bottom: 20px;">
                        <h4 style="margin: 0 0 10px; font-size: 0.9rem; color: var(--muted); text-transform: uppercase;">Topics to review from ${_esc(nearly.level)}</h4>
                        ${reviewSkills.length ? `
                            <ul class="diag-review-topic-list" style="margin: 0; padding-left: 20px; line-height: 1.7;">
                                ${reviewSkills.map(slug => `<li data-review-skill="${_esc(slug)}">${_esc(_skillTitle(slug))}</li>`).join('')}
                            </ul>
                        ` : `
                            <p style="margin: 0;">Your misses were in the reading section, not in a grammar topic.</p>
                        `}
                    </div>
        `;

        const levelsOrder = (typeof LEVEL_ORDER !== 'undefined') ? LEVEL_ORDER : ['A1', 'A2', 'B1', 'B2', 'C1'];
        const placedIdx = levelsOrder.indexOf(placedLevel.toUpperCase());
        const precedingLevels = placedIdx > 0 ? levelsOrder.slice(0, placedIdx) : [];
        const totalQuestions = _tierResults.reduce((acc, tr) => acc + tr.total, 0);

        host.innerHTML = `
            <div class="diag-wrap">
                <div class="diag-header-bar">
                    <button type="button" class="dk-back" data-action="close-diag">← Exit</button>
                    <span class="sp-level-pill">Placement Debrief</span>
                </div>

                <div class="diag-debrief-card">
                    <div class="diag-verdict-banner">
                        <span class="diag-verdict-eyebrow">Diagnostic Recommendation</span>
                        <h2 class="diag-verdict-title">Placed into Level ${_esc(placedLevel)}</h2>
                        <span class="diag-verdict-level-pill">${_esc(placedLevel)} · CEFR Recommended</span>
                    </div>

                    <div class="sp-coach-note-card" style="margin: 20px 0;">
                        <div class="sp-coach-note-header">
                            <span class="sp-coach-avatar">
                                <svg class="sp-icon-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                            </span>
                            <strong>Diagnostic Assessment Summary</strong>
                        </div>
                        <p class="sp-coach-note-body">${_esc(coachSentence)}</p>
                    </div>

                    ${reviewListHtml}

                    <div class="diag-breakdown-section">
                        <h4 style="margin: 0 0 10px; font-size: 0.9rem; color: var(--muted); text-transform: uppercase;">Tier Performance Breakdown</h4>
                        <div class="diag-tiers-summary">
                            ${_tierResults.map(r => `
                                <div class="diag-tier-summary-item ${r.passed ? 'passed' : 'developing'}">
                                    <div class="diag-ts-left">
                                        <strong>Tier ${_esc(r.level)}</strong>
                                        <span class="diag-ts-desc">${_esc(r.name)}${r.readingTotal ? ' (incl. ' + r.readingCorrect + '/' + r.readingTotal + ' reading)' : ''}</span>
                                    </div>
                                    <div class="diag-ts-right">
                                        <span class="diag-ts-score">${r.correct}/${r.total}</span>
                                        <span class="diag-ts-badge">${r.passed ? 'Mastered' : (r.borderline ? 'Nearly there' : 'Developing')}</span>
                                    </div>
                                </div>
                            `).join('')}
                        </div>

                        <div class="diag-review-toggle-wrap" style="margin-top: 14px;">
                            <button type="button" class="wk-secondary-btn diag-review-toggle-btn" data-action="toggle-review" aria-expanded="false" aria-controls="diag-review-drawer" style="width: 100%; justify-content: space-between;">
                                <span>Review questions and options (${totalQuestions} questions)</span>
                                <span class="diag-review-arrow" aria-hidden="true" style="display:inline-flex; align-items:center; transition: transform var(--dur-fast, 0.15s) ease;">
                                    <svg class="sp-icon-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                                </span>
                            </button>
                        </div>
                        <div class="diag-review-drawer hidden" id="diag-review-drawer">
                            ${_renderReviewBreakdown()}
                        </div>
                    </div>

                    <div class="diag-pedagogical-reminder" style="margin-top: 20px; padding: 14px; background: var(--wash, #f8f9fa); border-radius: var(--radius-sm, 4px); font-size: 0.85rem; color: var(--muted); line-height: 1.55;">
                        <p style="margin: 0 0 8px;"><strong>Placement Recommendation:</strong> Accepting placement unlocks your recommended starting level (${_esc(placedLevel)}), but all previous curriculum lessons remain open for practice and review at any time.</p>
                        <p style="margin: 0;"><strong>A screener, not a certificate:</strong> this test is short. Each level ends with a longer <strong>Level Test</strong>, with writing and speaking, that checks the level properly.</p>
                    </div>

                    <div class="diag-debrief-actions" style="margin-top: 24px; display: flex; flex-direction: column; gap: 10px;">
                        ${precedingLevels.length > 0 ? `
                            <button type="button" class="wk-primary-btn" data-action="accept-jump">
                                Accept Placement &amp; Jump to Level ${_esc(placedLevel)} →
                            </button>
                        ` : `
                            <button type="button" class="wk-primary-btn" data-action="accept-start">
                                Start Learning at Level A1 →
                            </button>
                        `}

                        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                            <button type="button" class="wk-secondary-btn" data-action="review-answers-bottom" style="flex: 1;">
                                Review Questions &amp; Options
                            </button>
                            ${nearly && !toppedOut ? `
                                <button type="button" class="wk-secondary-btn" data-action="review-nearly" style="flex: 1;">
                                    Start at ${_esc(nearly.level)} Instead
                                </button>
                            ` : ''}
                            ${!nearly || nearly.level.toUpperCase() !== 'A1' ? `
                                <button type="button" class="wk-secondary-btn" data-action="start-a1-anyway" style="flex: 1;">
                                    Start from Level A1 Anyway
                                </button>
                            ` : ''}
                            <button type="button" class="wk-secondary-btn" data-action="retake-diag" style="flex: 1;">
                                Retake Diagnostic
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const closeBtn = host.querySelector('[data-action="close-diag"]');
        if (closeBtn) closeBtn.addEventListener('click', close);

        const toggleReviewBtn = host.querySelector('[data-action="toggle-review"]');
        const reviewDrawer = host.querySelector('#diag-review-drawer');
        if (toggleReviewBtn && reviewDrawer) {
            toggleReviewBtn.addEventListener('click', () => {
                const isHidden = reviewDrawer.classList.contains('hidden');
                reviewDrawer.classList.toggle('hidden', !isHidden);
                toggleReviewBtn.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
                const arrow = toggleReviewBtn.querySelector('.diag-review-arrow');
                if (arrow) {
                    arrow.style.transform = isHidden ? 'rotate(180deg)' : 'none';
                }
            });
        }

        const reviewBottomBtn = host.querySelector('[data-action="review-answers-bottom"]');
        if (reviewBottomBtn && reviewDrawer) {
            reviewBottomBtn.addEventListener('click', () => {
                reviewDrawer.classList.remove('hidden');
                if (toggleReviewBtn) toggleReviewBtn.setAttribute('aria-expanded', 'true');
                const arrow = host.querySelector('.diag-review-arrow');
                if (arrow) {
                    arrow.style.transform = 'rotate(180deg)';
                }
                reviewDrawer.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        }

        const acceptJumpBtn = host.querySelector('[data-action="accept-jump"]');
        if (acceptJumpBtn) {
            acceptJumpBtn.addEventListener('click', () => {
                _executeJumpAhead(placedLevel);
            });
        }

        const acceptStartBtn = host.querySelector('[data-action="accept-start"]');
        if (acceptStartBtn) {
            acceptStartBtn.addEventListener('click', () => {
                _saveResult(placedLevel, _tierResults, false);
                close();
                if (typeof showTab === 'function') {
                    showTab('learn', document.querySelector('.nav button[data-tab="learn"]'));
                }
            });
        }

        const startA1Btn = host.querySelector('[data-action="start-a1-anyway"]');
        if (startA1Btn) {
            startA1Btn.addEventListener('click', () => {
                _saveResult(placedLevel, _tierResults, false);
                close();
                if (typeof showTab === 'function') {
                    showTab('learn', document.querySelector('.nav button[data-tab="learn"]'));
                }
            });
        }

        const reviewBtn = host.querySelector('[data-action="review-nearly"]');
        if (reviewBtn) {
            reviewBtn.addEventListener('click', () => {
                const reviewIdx = levelsOrder.indexOf(nearly.level.toUpperCase());
                if (reviewIdx > 0) {
                    _executeJumpAhead(nearly.level);
                    return;
                }
                _saveResult(nearly.level, _tierResults, false);
                close();
                if (typeof showTab === 'function') {
                    showTab('learn', document.querySelector('.nav button[data-tab="learn"]'));
                }
            });
        }

        const retakeBtn = host.querySelector('[data-action="retake-diag"]');
        if (retakeBtn) {
            retakeBtn.addEventListener('click', () => {
                _startTesting();
            });
        }
    }

    async function _executeJumpAhead(placedLevel) {
        if (!window._curriculumData && typeof loadCurriculumData === 'function') {
            try {
                window._curriculumData = await loadCurriculumData();
            } catch (e) {
                console.warn('DiagnosticTest: could not preload curriculum data:', e);
            }
        }

        const levelsOrder = (typeof LEVEL_ORDER !== 'undefined') ? LEVEL_ORDER : ['A1', 'A2', 'B1', 'B2', 'C1'];
        const placedIdx = levelsOrder.indexOf(placedLevel.toUpperCase());
        const precedingLevels = placedIdx > 0 ? levelsOrder.slice(0, placedIdx) : [];

        if (typeof markLevelComplete === 'function') {
            precedingLevels.forEach(lvl => {
                try {
                    markLevelComplete(lvl);
                } catch (e) {
                    console.warn('Could not mark level complete:', lvl, e);
                }
            });
        }

        _saveResult(placedLevel, _tierResults, true);

        if (typeof UI !== 'undefined' && UI.toast) {
            UI.toast(`Placed into Level ${placedLevel}! Preceding levels marked complete.`, 'success');
        }

        close();
        if (typeof showTab === 'function') {
            showTab('learn', document.querySelector('.nav button[data-tab="learn"]'));
        }
    }

    async function open(options = {}) {
        _exitCallback = (options && typeof options.onExit === 'function') ? options.onExit : null;
        try {
            const currentTab = document.querySelector('.tab:not(.hidden)');
            if (currentTab && currentTab.id && currentTab.id !== 'leveltest') {
                _openingTab = currentTab.id;
            }
        } catch (e) {}

        await _load();
        if (typeof window !== 'undefined' && !window._curriculumData && typeof loadCurriculumData === 'function') {
            try {
                window._curriculumData = await loadCurriculumData();
            } catch (e) {
                console.warn('DiagnosticTest: could not preload curriculum data:', e);
            }
        }
        if (!_testData) {
            if (typeof UI !== 'undefined' && UI.toast) {
                const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
                UI.toast(offline
                    ? 'Diagnostic test is not cached for offline use yet. Connect to the internet and try again.'
                    : 'Diagnostic test content not available for this course yet.', 'warning');
            }
            return;
        }

        _phase = (options && options.phase) ? options.phase : PHASE.PREFACE;

        if (typeof document !== 'undefined') {
            document.querySelectorAll('.tab').forEach(tab => tab.classList.add('hidden'));
            const hostTab = document.getElementById('leveltest');
            if (hostTab) hostTab.classList.remove('hidden');
            if (typeof pushNavState === 'function') pushNavState('diagnostic');

            if (typeof PageHeader !== 'undefined' && PageHeader.render) {
                PageHeader.render({
                    title: 'CEFR Diagnostic',
                    subtitle: 'Adaptive placement assessment.',
                    illustration: 'ascent'
                });
            }
        }

        _render();
    }

    function close(options) {
        stop();
        if (typeof document !== 'undefined') {
            const hostTab = document.getElementById('leveltest');
            if (hostTab) hostTab.classList.add('hidden');

            const targetTab = _openingTab || 'home';
            const btn = document.querySelector(`.nav button[data-tab="${targetTab}"]`);
            if (typeof showTab === 'function') {
                showTab(targetTab, btn, options && options.fromPopstate ? { fromPopstate: true } : undefined);
            }
        }
        if (typeof _exitCallback === 'function') {
            _exitCallback();
            _exitCallback = null;
        }
        if (hasTaken() && typeof Sync !== 'undefined' && typeof Sync.maybeShowFirstVisitPrompt === 'function') {
            Sync.maybeShowFirstVisitPrompt();
        }
    }

    function stop() {
        _phase = PHASE.PREFACE;
        const host = _host();
        if (host) host.innerHTML = '';
    }

    return {
        open,
        close,
        stop,
        result,
        hasTaken,
        isOnboardingDismissed,
        dismissOnboarding,
        _determinePlacement,
        _evaluateCurrentTier,
        _reviewSkills,
        _needed,
        _isTypedCorrect,
        _isAccentOnlyMiss
    };
})();

if (typeof window !== 'undefined') {
    window.DiagnosticTest = DiagnosticTest;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DiagnosticTest;
}
