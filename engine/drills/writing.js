// ============================================
// WRITING STUDIO DRILLER
// ============================================
// Complete written production hub for Parlour:
//
// 1. Written Production:
//    - Longer-form open-ended production driller with CEFR formative assessment.
//    - Evaluates writing against curriculum standards, provides multi-dimensional
//      feedback, and feeds production evidence into the Learner Model.
//
// 2. Sentence Translation:
//    - Bidirectional sentence translation practice drawn from curriculum pairs.
//    - Timed and count modes, level filters, dual-track support.

const WritingDriller = (function () {
    'use strict';

    const STUDIO_TAB = { COMPOSITION: 'composition', EXCHANGES: 'exchanges', TRANSLATION: 'translation' };
    let _activeStudioTab = STUDIO_TAB.COMPOSITION;
    let _subOptions = null;

    const PHASE = { PROMPT_SELECT: 1, WRITING: 2, ASSESSING: 3, RESULTS: 4, CUSTOM_TASK: 5 };
    const CUSTOM_WORD_OPTIONS = [30, 50, 100, 150, 250];

    // ---- Written Exchanges State ----
    const EXCHANGE_PHASE = { SELECT: 1, BRIEFING: 2, CHATTING: 3, ASSESSING: 4, DEBRIEF: 5 };
    const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
    let _exchanges = null;
    let _exchangesLoadedLang = null;
    let _exchangePhase = EXCHANGE_PHASE.SELECT;
    let _selectedExchange = null;
    let _currentTurnIndex = 0;
    let _completedTurns = [];
    let _exchangeLevelFilter = 'all';
    let _exchangeDraftText = '';
    let _exchangeAssessmentResult = null;

    let _container = null;
    let _phase = PHASE.PROMPT_SELECT;
    let _promptsData = null;
    let _loadedLang = null;
    let _promptsLoadError = false;
    let _exchangesLoadError = false;
    let _selectedPrompt = null;
    // 'all' or a CEFR code -- filters the topic cards below without
    // touching them individually (still full title+description cards, per
    // the "unless it becomes too busy" caveat: today's handful of prompts
    // isn't a wall of buttons yet, so this filter is the scalable part).
    let _promptLevelFilter = 'all';
    let _draftText = '';
    let _assessmentResult = null;
    let _engine = null;
    let _renderGen = 0;
    let _gradeGen = 0;
    let _gradeAbort = null;

    function _targetLangCode() {
        if (typeof Lang !== 'undefined') {
            if (typeof Lang.baseCode === 'function') return Lang.baseCode();
            if (typeof Lang.code === 'function') return String(Lang.code()).split('-')[0];
        }
        return 'es';
    }

    function _abortGrading() {
        _gradeGen++;
        if (_gradeAbort) {
            try { _gradeAbort.abort(); } catch (e) {}
            _gradeAbort = null;
        }
    }

    function _offlineNoticeHtml(result) {
        if (!result || (result.aiEvaluated !== false && !result.offline)) return '';
        return '<div class="sp-offline-notice" role="status">Graded offline with basic local checks — reconnect for full AI feedback.</div>';
    }

    function _esc(text) {
        if (typeof UI !== 'undefined' && UI.escape) return UI.escape(text);
        const d = document.createElement('div');
        d.textContent = String(text == null ? '' : text);
        return d.innerHTML;
    }

    function _truncatePreview(text, max) {
        const s = String(text || '').trim();
        if (s.length <= max) return s;
        const cut = s.slice(0, max).replace(/\s+\S*$/, '');
        return (cut || s.slice(0, max)) + '…';
    }

    function _formatSkillTitle(skillId) {
        if (!skillId) return '';
        if (typeof SkillMap !== 'undefined' && typeof SkillMap.title === 'function') {
            const t = SkillMap.title(skillId);
            if (t && t !== skillId) return t;
        }
        return '';
    }

    function _draftKey(promptId) {
        const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        return `parlour_writing_draft_${lang}_${promptId || 'custom'}`;
    }

    async function _loadPrompts() {
        const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        if (_promptsData && _promptsData.length > 0 && !_promptsLoadError && _loadedLang === lang) return;
        try {
            const data = await Content.json(Lang.content('writing-prompts.json'));
            if (typeof Lang !== 'undefined' && Lang.code() !== lang) return;
            _promptsData = data && data.prompts ? data.prompts : [];
            _loadedLang = lang;
            _promptsLoadError = false;
        } catch (e) {
            if (typeof Lang !== 'undefined' && Lang.code() !== lang) return;
            _promptsData = null;
            _loadedLang = null;
            _promptsLoadError = true;
        }
    }

    async function _loadExchanges() {
        const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        if (typeof TaughtWords !== 'undefined' && TaughtWords.load) {
            await TaughtWords.load().catch(() => {});
        }
        if (typeof Lang !== 'undefined' && Lang.code() !== lang) return;
        if (_exchanges && _exchanges.length > 0 && !_exchangesLoadError && _exchangesLoadedLang === lang) return;
        try {
            const data = await Content.json(Lang.content('writing-exchanges.json'));
            if (typeof Lang !== 'undefined' && Lang.code() !== lang) return;
            _exchanges = (data && data.scenarios) ? data.scenarios : [];
            _exchangesLoadedLang = lang;
            _exchangesLoadError = false;
        } catch (e) {
            if (typeof Lang !== 'undefined' && Lang.code() !== lang) return;
            _exchanges = null;
            _exchangesLoadedLang = null;
            _exchangesLoadError = true;
        }
    }

    function _scenarioText(obj, field, scenarioContext) {
        if (!obj) return '';
        const sc = scenarioContext || _selectedExchange;
        const level = (sc && sc.cefrLevel) || '';
        if ((level === 'A1' || level === 'A2') && obj[field + 'En']) {
            return obj[field + 'En'];
        }
        return obj[field] || '';
    }

    function _clickableText(text) {
        if (!text) return '';
        if (typeof Reader !== 'undefined' && Reader.makeClickable) return Reader.makeClickable(text);
        return _esc(text);
    }

    function _getDiacritics(langCode) {
        if (typeof Lang !== 'undefined' && typeof Lang.diacritics === 'function') {
            const accents = [].concat(...Object.values(Lang.diacritics(langCode)));
            const openers = Object.values(Lang.openers(langCode));
            return accents.concat(openers);
        }
        return ['á', 'é', 'í', 'ó', 'ú', 'ñ'];
    }

    if (typeof document !== 'undefined') {
        document.addEventListener('language-changed', () => {
            _abortGrading();
            _renderGen++;
            _promptsData = null;
            _loadedLang = null;
            _promptsLoadError = false;
            _exchanges = null;
            _exchangesLoadedLang = null;
            _exchangesLoadError = false;
            _phase = PHASE.PROMPT_SELECT;
            _exchangePhase = EXCHANGE_PHASE.SELECT;
            _selectedPrompt = null;
            _selectedExchange = null;
            _promptLevelFilter = 'all';
            _exchangeLevelFilter = 'all';
            _completedTurns = [];
            _currentTurnIndex = 0;
            _draftText = '';
            _exchangeDraftText = '';
            _assessmentResult = null;
            _exchangeAssessmentResult = null;
        });
    }

    function _getEngine() {
        if (!_engine) {
            if (typeof GraderEngine !== 'undefined') {
                _engine = new GraderEngine();
            } else if (typeof ParlourGrader !== 'undefined' && ParlourGrader.GraderEngine) {
                _engine = new ParlourGrader.GraderEngine();
            }
        }
        return _engine;
    }

    // ----------------------------------------
    // STUDIO SHELL & SWITCHER
    // ----------------------------------------

    function _renderStudioShell() {
        if (!_container) return;

        const activeTabId = _activeStudioTab === STUDIO_TAB.EXCHANGES
            ? 'wr-tab-exchanges'
            : (_activeStudioTab === STUDIO_TAB.TRANSLATION ? 'wr-tab-translation' : 'wr-tab-composition');

        _container.innerHTML = `
            <div class="sp-studio-wrap">
                <div class="sp-studio-nav" role="tablist" aria-label="Writing Studio sections">
                    <button type="button" id="wr-tab-composition" class="sp-studio-tab ${_activeStudioTab === STUDIO_TAB.COMPOSITION ? 'active' : ''}" data-studio-tab="composition" role="tab" aria-selected="${_activeStudioTab === STUDIO_TAB.COMPOSITION}" aria-controls="wr-studio-body">
                        <span class="sp-tab-full">Written Production</span><span class="sp-tab-short">Compose</span>
                    </button>
                    <button type="button" id="wr-tab-exchanges" class="sp-studio-tab ${_activeStudioTab === STUDIO_TAB.EXCHANGES ? 'active' : ''}" data-studio-tab="exchanges" role="tab" aria-selected="${_activeStudioTab === STUDIO_TAB.EXCHANGES}" aria-controls="wr-studio-body">
                        <span class="sp-tab-full">Written Exchanges</span><span class="sp-tab-short">Exchanges</span>
                    </button>
                    <button type="button" id="wr-tab-translation" class="sp-studio-tab ${_activeStudioTab === STUDIO_TAB.TRANSLATION ? 'active' : ''}" data-studio-tab="translation" role="tab" aria-selected="${_activeStudioTab === STUDIO_TAB.TRANSLATION}" aria-controls="wr-studio-body">
                        <span class="sp-tab-full">Sentence Translation</span><span class="sp-tab-short">Translate</span>
                    </button>
                </div>
                <div class="sp-studio-body" id="wr-studio-body" role="tabpanel" aria-labelledby="${activeTabId}"></div>
            </div>
        `;

        if (typeof Guide !== 'undefined') {
            Guide.clearNote();
            if (_activeStudioTab === STUDIO_TAB.COMPOSITION || _activeStudioTab === STUDIO_TAB.EXCHANGES) {
                Guide.note('production', _container.querySelector('.sp-studio-nav'),
                    'There\'s no single right answer here. You\'ll get notes on what worked and what to adjust.');
            }
        }

        const tabs = Array.from(_container.querySelectorAll('[data-studio-tab]'));
        let pendingSwitchTarget = null;
        let pendingSwitchTimer = null;
        const clearPendingSwitch = () => {
            pendingSwitchTarget = null;
            if (pendingSwitchTimer) { clearTimeout(pendingSwitchTimer); pendingSwitchTimer = null; }
            tabs.forEach(t => {
                t.removeAttribute('data-confirm-leave');
                if (t._origHtml) {
                    t.innerHTML = t._origHtml;
                    delete t._origHtml;
                }
            });
        };

        const switchToTab = (target) => {
            clearPendingSwitch();
            const isGrading = (_activeStudioTab === STUDIO_TAB.COMPOSITION && _phase === PHASE.ASSESSING) ||
                (_activeStudioTab === STUDIO_TAB.EXCHANGES && _exchangePhase === EXCHANGE_PHASE.ASSESSING);
            if (isGrading) {
                _abortGrading();
                if (_phase === PHASE.ASSESSING) _phase = PHASE.WRITING;
                if (_exchangePhase === EXCHANGE_PHASE.ASSESSING) _exchangePhase = EXCHANGE_PHASE.CHATTING;
            }
            if (_activeStudioTab === STUDIO_TAB.TRANSLATION && typeof TranslationDriller !== 'undefined' && typeof TranslationDriller.stop === 'function') {
                try { TranslationDriller.stop(); } catch (e) {}
            }
            _renderGen++;
            _activeStudioTab = target;
            _subOptions = null;
            _renderStudioShell();
        };

        tabs.forEach((btn, idx) => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-studio-tab');
                if (target === _activeStudioTab) return;
                const isGrading = (_activeStudioTab === STUDIO_TAB.COMPOSITION && _phase === PHASE.ASSESSING) ||
                    (_activeStudioTab === STUDIO_TAB.EXCHANGES && _exchangePhase === EXCHANGE_PHASE.ASSESSING);
                if (isGrading && pendingSwitchTarget !== target) {
                    clearPendingSwitch();
                    pendingSwitchTarget = target;
                    btn._origHtml = btn.innerHTML;
                    btn.setAttribute('data-confirm-leave', '1');
                    btn.textContent = 'Cancel grading?';
                    pendingSwitchTimer = setTimeout(clearPendingSwitch, 4000);
                    return;
                }
                switchToTab(target);
            });

            btn.addEventListener('keydown', (e) => {
                let nextIdx = -1;
                if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
                else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = tabs.length - 1;
                if (nextIdx >= 0) {
                    e.preventDefault();
                    tabs[nextIdx].focus();
                    tabs[nextIdx].click();
                }
            });
        });

        _renderActiveTab();
    }

    function _renderActiveTab() {
        const body = (_container && _container.querySelector('#wr-studio-body')) || document.getElementById('wr-studio-body');
        if (!body) return;

        if (_activeStudioTab === STUDIO_TAB.TRANSLATION) {
            if (typeof TranslationDriller !== 'undefined') {
                TranslationDriller.render(body, _subOptions);
            } else {
                body.innerHTML = '<div class="gd-loading">Loading Translation Driller…</div>';
            }
        } else if (_activeStudioTab === STUDIO_TAB.EXCHANGES) {
            _renderWrittenExchanges(body);
        } else {
            if (_phase === PHASE.PROMPT_SELECT) _renderPromptSelect(body);
            else if (_phase === PHASE.CUSTOM_TASK) _renderCustomTask(body);
            else if (_phase === PHASE.WRITING) _renderWriting(body);
            else if (_phase === PHASE.ASSESSING) _renderAssessing(body);
            else if (_phase === PHASE.RESULTS) _renderResults(body);
        }
    }

    // ----------------------------------------
    // RENDER SCREENS (COMPOSITION)
    // ----------------------------------------

    async function _renderPromptSelect(body) {
        const gen = _renderGen;
        const langName = (typeof Lang !== 'undefined') ? Lang.name() : 'the target language';
        const prompts = _promptsData || [];

        let unverifiedList = [];
        if (typeof LearnerModel !== 'undefined' && typeof LearnerModel.unverifiedCompetencies === 'function') {
            try {
                unverifiedList = await LearnerModel.unverifiedCompetencies();
            } catch (e) { unverifiedList = []; }
        }
        if (gen !== _renderGen || _activeStudioTab !== STUDIO_TAB.COMPOSITION || _phase !== PHASE.PROMPT_SELECT) return;

        if (_promptsLoadError && prompts.length === 0) {
            body.innerHTML = `
                <div class="sp-driller-wrap">
                    <div class="sp-setup-head">
                        <h2 class="sp-setup-title">Written Production</h2>
                        <p class="sp-setup-sub">Could not load writing prompts right now. Check your connection and try again.</p>
                    </div>
                    <button type="button" class="vbtn vbtn-primary" data-action="retry-prompts">Retry</button>
                </div>
            `;
            const retryBtn = body.querySelector('[data-action="retry-prompts"]');
            if (retryBtn) {
                retryBtn.addEventListener('click', async () => {
                    await _loadPrompts();
                    _renderActiveTab();
                });
            }
            return;
        }

        const availableLevels = Array.from(new Set(prompts.map(p => p.cefrLevel).filter(Boolean)))
            .sort((a, b) => CEFR_ORDER.indexOf(a) - CEFR_ORDER.indexOf(b));
        const filteredPrompts = _promptLevelFilter === 'all'
            ? prompts
            : prompts.filter(p => p.cefrLevel === _promptLevelFilter);

        const levelFilterHtml = availableLevels.length > 1 ? `
            <div class="wk-config-group">
                <label class="wk-config-label">Level</label>
                <div class="wk-pill-row" role="group" aria-label="Filter prompts by level">
                    <button type="button" class="wk-pill ${_promptLevelFilter === 'all' ? 'active' : ''}" data-prompt-level-filter="all" aria-pressed="${_promptLevelFilter === 'all'}">All</button>
                    ${availableLevels.map(lvl => `
                        <button type="button" class="wk-pill ${_promptLevelFilter === lvl ? 'active' : ''}" data-prompt-level-filter="${_esc(lvl)}" aria-pressed="${_promptLevelFilter === lvl}">${_esc(lvl)}</button>
                    `).join('')}
                </div>
            </div>
        ` : '';

        let promptsHtml = '';
        if (filteredPrompts.length > 0) {
            promptsHtml = filteredPrompts.map(p => `
                <div class="wk-card sp-card-clickable" data-select-prompt="${_esc(p.id)}" role="button" tabindex="0">
                    <div class="sp-prompt-card-head">
                        <span class="sp-level-pill">${_esc(p.cefrLevel)}</span>
                        <span class="sp-words-target">${_esc(p.targetWords)} words</span>
                    </div>
                    <h3 class="wk-card-title">${_esc(p.title)}</h3>
                    <p class="wk-card-sub">${_esc(_truncatePreview(p.prompt, 110))}</p>
                </div>
            `).join('');
        }

        body.innerHTML = `
            <div class="sp-driller-wrap">
                <div class="sp-setup-head">
                    <h2 class="sp-setup-title">Written Production</h2>
                    ${typeof DrillInfo !== 'undefined' ? DrillInfo.buttonHtml('writing') : ''}
                    <p class="sp-setup-sub">Write open-ended texts in ${langName} and get CEFR feedback.</p>
                </div>

                ${unverifiedList.length > 0 ? `
                    <div class="sp-unverified-section wr-unverified-section">
                        <h3 class="sp-section-heading wr-unverified-heading">
                            Target Unverified Goals (${unverifiedList.length})
                        </h3>
                        <div class="sp-prompt-grid">
                            ${unverifiedList.slice(0, 3).map(c => `
                                <div class="wk-card sp-card-clickable sp-card-competency" data-select-comp="${_esc(c.text)}" role="button" tabindex="0">
                                    <div class="sp-prompt-card-head">
                                        <span class="sp-level-pill">${_esc(c.level || 'A1')}</span>
                                        <span class="sp-words-target">Can-Do Goal</span>
                                    </div>
                                    <h3 class="wk-card-title">${_esc(c.text)}</h3>
                                    <p class="wk-card-sub">${_esc(c.reason || 'Practice and demonstrate this capability in writing.')}</p>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}

                ${levelFilterHtml}

                <div class="sp-prompt-grid">
                    ${promptsHtml}
                    <div class="wk-card sp-card-clickable sp-card-custom" data-select-custom="1" role="button" tabindex="0">
                        <div class="sp-prompt-card-head">
                            <span class="sp-level-pill">Free Topic</span>
                        </div>
                        <h3 class="wk-card-title">Set Your Own Task</h3>
                        <p class="wk-card-sub">Write your own one-line task and word limit (e.g. "describe your hobbies in 100 words"), then get feedback against exactly that.</p>
                    </div>
                </div>
            </div>
        `;

        if (typeof DrillInfo !== 'undefined') DrillInfo.attach(body);

        const _bindCardActivation = (el, fn) => {
            el.addEventListener('click', fn);
            el.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fn();
                }
            });
        };

        body.querySelectorAll('[data-prompt-level-filter]').forEach(el => {
            el.addEventListener('click', () => {
                _promptLevelFilter = el.getAttribute('data-prompt-level-filter');
                _renderActiveTab();
            });
        });

        body.querySelectorAll('[data-select-comp]').forEach(el => {
            _bindCardActivation(el, () => {
                const text = el.getAttribute('data-select-comp');
                const found = unverifiedList.find(c => c.text === text);
                const langName = (typeof Lang !== 'undefined') ? Lang.name() : 'the language';
                const langCode = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
                const formatted = (typeof CanDoPrompt !== 'undefined')
                    ? CanDoPrompt.formatPrompt(text, {
                        language: langName,
                        langCode: langCode,
                        modality: 'written',
                        level: (found && found.level) || 'A1'
                    })
                    : null;
                _selectedPrompt = {
                    id: 'comp_' + Date.now(),
                    title: formatted ? formatted.title : (text.length > 35 ? text.slice(0, 32) + '...' : text),
                    scenario: formatted ? formatted.scenario : '',
                    cefrLevel: (found && found.level) || 'A1',
                    targetWords: 35,
                    prompt: formatted ? formatted.prompt : `Demonstrate this ability in writing: "${text}". Write clearly and naturally — however much the task itself calls for.`,
                    cues: formatted ? formatted.cues : [],
                    targetCompetency: text,
                    taskCompletionPrimary: true
                };
                _draftText = '';
                _phase = PHASE.WRITING;
                _renderActiveTab();
            });
        });

        body.querySelectorAll('[data-select-prompt]').forEach(el => {
            _bindCardActivation(el, () => {
                const id = el.getAttribute('data-select-prompt');
                const found = (_promptsData || []).find(p => p.id === id);
                if (found) {
                    _selectedPrompt = found;
                    try { _draftText = localStorage.getItem(_draftKey(found.id)) || ''; } catch (e) { _draftText = ''; }
                    _phase = PHASE.WRITING;
                    _renderActiveTab();
                }
            });
        });

        const customBtn = body.querySelector('[data-select-custom]');
        if (customBtn) {
            _bindCardActivation(customBtn, () => {
                _phase = PHASE.CUSTOM_TASK;
                _renderActiveTab();
            });
        }
    }

    // A learner-authored task ("describe your hobbies in 100 words") plus
    // an explicit word-count target, in front of the exact same writing
    // screen / GraderEngine.grade() pipeline every other prompt already
    // uses -- taskInstructions in _submitForGrading() is just p.prompt,
    // so grading the learner's own task needs no change there at all.
    let _customTaskWords = CUSTOM_WORD_OPTIONS[2];

    function _renderCustomTask(body) {
        body.innerHTML = `
            <div class="sp-driller-wrap">
                <button type="button" class="vbtn vbtn-secondary sp-back-btn" data-action="back-to-prompts">← Back</button>
                <div class="sp-setup-head">
                    <h2 class="sp-setup-title">Set Your Own Task</h2>
                    <p class="sp-setup-sub">Describe what you want to write about, and how much. You'll be graded against exactly this.</p>
                </div>

                <div class="wk-config-group">
                    <label class="wk-config-label" for="wr-custom-task-input">Task</label>
                    <input type="text" id="wr-custom-task-input" class="review-input wr-custom-task-input"
                        placeholder="e.g. Describe your hobbies" maxlength="200">
                </div>

                <div class="wk-config-group">
                    <label class="wk-config-label">Word Limit</label>
                    <div class="wk-pill-row" role="group" aria-label="Target word count">
                        ${CUSTOM_WORD_OPTIONS.map(n => `
                            <button type="button" class="wk-pill ${_customTaskWords === n ? 'active' : ''}" data-custom-words="${n}" aria-pressed="${_customTaskWords === n}">${n}</button>
                        `).join('')}
                    </div>
                </div>

                <div class="sp-settings-start">
                    <button type="button" class="sp-start-btn" data-action="start-custom-task" disabled>
                        Start Writing
                    </button>
                </div>
            </div>
        `;

        const backBtn = body.querySelector('[data-action="back-to-prompts"]');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                _phase = PHASE.PROMPT_SELECT;
                _renderActiveTab();
            });
        }

        const input = body.querySelector('#wr-custom-task-input');
        const startBtn = body.querySelector('[data-action="start-custom-task"]');
        input.addEventListener('input', () => {
            startBtn.disabled = !input.value.trim();
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !startBtn.disabled) {
                e.preventDefault();
                startBtn.click();
            }
        });
        input.focus();

        body.querySelectorAll('[data-custom-words]').forEach(el => {
            el.addEventListener('click', () => {
                _customTaskWords = Number(el.getAttribute('data-custom-words'));
                body.querySelectorAll('[data-custom-words]').forEach(p => {
                    const active = Number(p.getAttribute('data-custom-words')) === _customTaskWords;
                    p.classList.toggle('active', active);
                    p.setAttribute('aria-pressed', String(active));
                });
            });
        });

        startBtn.addEventListener('click', () => {
            const task = input.value.trim();
            if (!task) return;
            _selectedPrompt = {
                id: 'custom-task-' + Date.now(),
                cefrLevel: (typeof LearnerPath !== 'undefined' && LearnerPath.currentLevel) ? LearnerPath.currentLevel() : 'B2',
                taskType: 'free_writing',
                title: task.length > 40 ? task.slice(0, 37) + '...' : task,
                prompt: task,
                minWords: Math.round(_customTaskWords * 0.5),
                targetWords: _customTaskWords,
                maxWords: Math.round(_customTaskWords * 2),
                targetSkills: []
            };
            _draftText = '';
            _phase = PHASE.WRITING;
            _renderActiveTab();
        });
    }

    function _renderWriting(body) {
        if (!_selectedPrompt) return;
        const p = _selectedPrompt;
        const targetLang = _targetLangCode();

        const skillsPills = (p.targetSkills || []).map(s => {
            const label = typeof s === 'string' ? s : (s.description || s.id);
            return `<span class="sp-skill-pill">${_esc(label)}</span>`;
        }).join('');

        body.innerHTML = `
            <div class="sp-driller-wrap sp-writing-wrap">
                <div class="sp-writing-header">
                    <button type="button" class="vbtn vbtn-secondary sp-back-btn" data-action="back-prompts">← Back</button>
                    <div class="sp-header-info">
                        <span class="sp-level-pill">${_esc(p.cefrLevel)}</span>
                        <span class="sp-words-target">Target: ~${_esc(p.targetWords)} words</span>
                    </div>
                </div>

                <div class="sp-prompt-detail-card">
                    <h3 class="sp-prompt-detail-title">${_esc(p.title)}</h3>
                    ${p.scenario ? `<p class="sp-prompt-detail-scenario wr-prompt-scenario">${_esc(p.scenario)}</p>` : ''}
                    <p class="sp-prompt-detail-desc">${_esc(p.prompt)}</p>
                    ${p.cues && p.cues.length ? `
                        <div class="sp-prompt-cues wr-prompt-cues">
                            <span class="wr-cues-label">Points to include:</span>
                            <ul class="wr-cues-list">
                                ${p.cues.map(c => `<li>${_esc(c)}</li>`).join('')}
                            </ul>
                        </div>
                    ` : ''}
                    ${skillsPills ? `<div class="sp-prompt-skills">${skillsPills}</div>` : ''}
                </div>

                <div class="sp-editor-area">
                    ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.sp-writing-textarea') : ''}
                    <textarea class="sp-writing-textarea" lang="${_esc(targetLang)}" aria-label="Your written response" placeholder="Start writing here..." rows="12">${_esc(_draftText)}</textarea>
                    <div class="sp-editor-footer">
                        <div class="sp-counter-box">
                            <span class="sp-word-count">0 words</span>
                            <span class="sp-sentence-count">· 0 sentences</span>
                        </div>
                        <div class="sp-editor-actions">
                            <button type="button" class="vbtn vbtn-secondary" data-action="clear-draft">Clear</button>
                            <button type="button" class="vbtn vbtn-primary" data-action="submit-grade">Submit for Evaluation</button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const textarea = body.querySelector('.sp-writing-textarea');
        const countEl = body.querySelector('.sp-word-count');
        const sentEl = body.querySelector('.sp-sentence-count');

        function _updateCounts() {
            const val = textarea.value.trim();
            const words = val ? val.split(/\s+/).length : 0;
            const sentences = val ? (val.match(/[.!?]+(?:\s+|$)/g) || []).length : 0;
            countEl.textContent = `${words} words`;
            sentEl.textContent = `· ${sentences} sentence${sentences === 1 ? '' : 's'}`;

            // Save draft
            _draftText = textarea.value;
            try {
                localStorage.setItem(_draftKey(p.id), _draftText);
            } catch (e) {}
        }

        textarea.addEventListener('input', _updateCounts);
        _updateCounts();

        const backBtn = body.querySelector('[data-action="back-prompts"]');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                _phase = PHASE.PROMPT_SELECT;
                _renderActiveTab();
            });
        }

        const clearBtn = body.querySelector('[data-action="clear-draft"]');
        if (clearBtn) {
            let confirmPending = false;
            let confirmTimer = null;
            const resetClearBtn = () => {
                confirmPending = false;
                if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = null; }
                clearBtn.textContent = 'Clear';
                clearBtn.removeAttribute('data-confirm');
            };
            clearBtn.addEventListener('click', () => {
                if (!textarea.value.trim()) return;
                if (!confirmPending) {
                    confirmPending = true;
                    clearBtn.textContent = 'Confirm clear?';
                    clearBtn.setAttribute('data-confirm', '1');
                    confirmTimer = setTimeout(resetClearBtn, 4000);
                    return;
                }
                resetClearBtn();
                textarea.value = '';
                _updateCounts();
                textarea.focus();
            });
            clearBtn.addEventListener('blur', resetClearBtn);
        }

        const submitBtn = body.querySelector('[data-action="submit-grade"]');
        if (submitBtn) {
            submitBtn.addEventListener('click', () => {
                const text = textarea.value.trim();
                if (!text) {
                    if (typeof UI !== 'undefined' && UI.toast) UI.toast('Please write something before submitting.', 'warning');
                    textarea.focus();
                    return;
                }
                _submitForGrading(text);
            });
        }
    }

    function _renderAssessing(body) {
        body.innerHTML = `
            <div class="sp-driller-wrap sp-assessing-wrap">
                <div class="sp-assessing-card" role="status" aria-live="polite">
                    <div class="sp-spinner" aria-hidden="true"></div>
                    <h3 class="sp-assessing-title">Grading Your Submission</h3>
                    <p class="sp-assessing-sub">Evaluating CEFR level, grammar, vocabulary precision, and structural coherence…</p>
                    <button type="button" class="vbtn vbtn-secondary sp-cancel-assess-btn" data-action="cancel-writing-assess">Cancel</button>
                </div>
            </div>
        `;
        const cancelBtn = body.querySelector('[data-action="cancel-writing-assess"]');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => {
                _abortGrading();
                _phase = PHASE.WRITING;
                _renderActiveTab();
            });
        }
    }

    async function _submitForGrading(text) {
        _abortGrading();
        const gen = _gradeGen;
        const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        _gradeAbort = controller;

        _phase = PHASE.ASSESSING;
        _renderActiveTab();

        const engine = _getEngine();
        const p = _selectedPrompt || {};
        const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';

        const context = {
            cefrLevel: p.cefrLevel || 'B2',
            taskType: p.taskType || 'written_production',
            taskInstructions: p.prompt || '',
            targetSkills: p.targetSkills || [],
            taskCompletionPrimary: !!p.taskCompletionPrimary,
            language: lang,
            modality: 'written-production',
            title: p.title || 'Writing Production'
        };

        let result = null;
        try {
            if (engine) {
                result = await engine.grade(text, context, controller ? { signal: controller.signal } : undefined);
            } else if (typeof LocalGrader !== 'undefined' && LocalGrader.grade) {
                result = LocalGrader.grade(text, context);
                result.aiEvaluated = false;
                result.offline = true;
            }
        } catch (error) {
            if (gen !== _gradeGen || (controller && controller.signal && controller.signal.aborted)) return;
            console.warn('Writing assessment failed, falling back to LocalGrader:', error);
            if (typeof LocalGrader !== 'undefined' && LocalGrader.grade) {
                result = LocalGrader.grade(text, context);
                result.aiEvaluated = false;
                result.offline = true;
            } else {
                if (typeof UI !== 'undefined' && UI.toast) UI.toast('Could not complete evaluation: ' + error.message, 'error');
                _phase = PHASE.WRITING;
                _renderActiveTab();
                return;
            }
        } finally {
            if (_gradeAbort === controller) _gradeAbort = null;
        }

        if (gen !== _gradeGen || _activeStudioTab !== STUDIO_TAB.COMPOSITION) return;
        if (!result) {
            _phase = PHASE.WRITING;
            _renderActiveTab();
            return;
        }

        _assessmentResult = result;

        // Ingest into LearnerModel
        if (typeof LearnerModel !== 'undefined' && LearnerModel.recordAssessment) {
            LearnerModel.recordAssessment(result, context);
        }
        if (p.targetCompetency && (result.overallScore || 0) >= 75) {
            if (typeof LearnerModel !== 'undefined' && typeof LearnerModel.verifyCompetency === 'function') {
                LearnerModel.verifyCompetency(p.targetCompetency, result.overallScore, 'writing-studio');
            }
        }

        // Award XP
        if (typeof XP !== 'undefined' && typeof XP.award === 'function') {
            const earnedXP = Math.max(10, Math.round((result.overallScore || 0) / 5));
            XP.award(earnedXP, 'writing-driller');
        }
        if (typeof DrillHistory !== 'undefined' && DrillHistory.record) {
            const passed = (result.overallScore || 0) >= 65;
            DrillHistory.record('writing', { correct: passed ? 1 : 0, wrong: passed ? 0 : 1 });
        }

        // Clear draft
        try { localStorage.removeItem(_draftKey(p.id)); } catch (e) {}

        _phase = PHASE.RESULTS;
        _renderActiveTab();
    }

    function _cleanFragment(str) {
        if (!str || typeof str !== 'string') return '';
        let s = str.trim();
        if ((s.startsWith('"') && s.endsWith('"')) || 
            (s.startsWith('“') && s.endsWith('”')) || 
            (s.startsWith("'") && s.endsWith("'") && !s.slice(1, -1).includes("'"))) {
            s = s.slice(1, -1).trim();
        }
        s = s.replace(/[.;,:!]+$/, '').trim();
        return s;
    }

    function _lowerFirstChar(str) {
        if (!str) return '';
        if (/^[A-Z]{2,}\b/.test(str)) return str;
        if (/^(Spanish|Hungarian|English|Castilian)\b/i.test(str)) return str;
        return str.charAt(0).toLowerCase() + str.slice(1);
    }

    function _formatCoachingClause(raw) {
        let text = _cleanFragment(raw);
        if (!text) return '';

        // Strip meta prefixes like "Remember to...", "Be sure to...", "Try to..."
        text = text.replace(/^(please\s+)?(remember\s+to|be\s+sure\s+to|make\s+sure\s+to|ensure\s+you|try\s+to)\s+/i, '');
        text = _cleanFragment(text);

        // Standard action verbs (practice, review, use, conjugate, keep, watch, avoid, pay attention to, focus on, etc.)
        const actionVerbPattern = /^(practice|review|use|conjugate|keep|watch|avoid|pay\s+attention|focus\s+on|apply|distinguish|work\s+on|include|add)\b/i;
        if (actionVerbPattern.test(text)) {
            return _lowerFirstChar(text);
        }

        // Grammar error explanations ("The verb 'tener' should be used...", "Gender agreement...")
        if (/^the\s+(verb|noun|adjective|article|pronoun|preposition|phrase|word)\b/i.test(text) ||
            /^(in\s+spanish|in\s+hungarian|gender\s+agreement|subject-verb\s+agreement|verb\s+tense)\b/i.test(text)) {
            return 'note that ' + _lowerFirstChar(text);
        }

        return 'focus on ' + _lowerFirstChar(text);
    }

    // Composes a single, naturally flowing extended sentence for short task coaching:
    // an opening completion appraisal connected smoothly to actionable coaching advice.
    function _shortTaskTip(result, prompt) {
        const score = result.overallScore || 0;
        const completion = typeof result.taskCompletion === 'number' ? result.taskCompletion : (score / 100);
        const priorities = ((result.feedback && result.feedback.priorities) || []).filter(Boolean);
        const errors = (result.errors || []).map(e => e.explanation).filter(Boolean);
        const strengths = ((result.feedback && result.feedback.strengths) || []).filter(Boolean);

        let opener;
        if (completion >= 0.75 || score >= 75) {
            opener = 'Well done — you got your message across';
        } else if (completion >= 0.4 || score >= 50) {
            opener = 'Good effort — you got most of it across';
        } else {
            opener = 'Good start, but you didn\'t quite cover the prompt';
        }

        // Gather up to 2 actionable priorities or error explanations
        const SPURIOUS_COMPLEXITY_RE = /\b(complex|complexity|longer\s+sentence|connectors?|subordinat|varying\s+sentence\s+structure|expand.*sentence)\b/i;
        const isHighOrAccurate = score >= 75 || completion >= 0.75 || errors.length === 0;

        const rawSuggestions = [];
        for (const p of priorities) {
            if (isHighOrAccurate && SPURIOUS_COMPLEXITY_RE.test(p)) continue;
            if (rawSuggestions.length < 2 && p) rawSuggestions.push(p);
        }
        if (rawSuggestions.length < 2) {
            for (const e of errors) {
                if (rawSuggestions.length < 2 && e && !rawSuggestions.includes(e)) {
                    rawSuggestions.push(e);
                }
            }
        }

        // If no suggestions, celebrate success with strength or clear delivery
        if (rawSuggestions.length === 0) {
            if (strengths.length) {
                const cleanStrength = _cleanFragment(strengths[0]);
                return `${opener} with ${_lowerFirstChar(cleanStrength)}!`;
            }
            return `${opener} with clear and accurate phrasing!`;
        }

        const clause1 = _formatCoachingClause(rawSuggestions[0]);
        let combinedCoaching = clause1;

        if (rawSuggestions.length > 1) {
            let clause2 = _formatCoachingClause(rawSuggestions[1]);
            if (clause2.startsWith('focus on ') && clause1.startsWith('focus on ')) {
                clause2 = clause2.slice(9);
            }
            if (clause2.startsWith('note that ') && clause1.startsWith('note that ')) {
                clause2 = clause2.slice(10);
            }
            combinedCoaching = `${clause1} and ${clause2}`;
        }

        if (combinedCoaching.startsWith('note that ')) {
            return `${opener}, but ${combinedCoaching}.`;
        }

        return `${opener}; for next time, ${combinedCoaching}.`;
    }

    function _renderResults(body) {
        if (!_assessmentResult) return;
        const res = _assessmentResult;
        const p = _selectedPrompt || {};
        const score = res.overallScore || 0;
        const dims = res.dimensions || {};
        const errors = res.errors || [];
        const strengths = (res.feedback && res.feedback.strengths) || [];
        const priorities = (res.feedback && res.feedback.priorities) || [];
        const stats = res.localStats || {};

        let scoreColor = 'var(--success)';
        if (score < 60) scoreColor = 'var(--danger)';
        else if (score < 80) scoreColor = 'var(--ochre-text)';

        const targetLang = _targetLangCode();
        const isShortProd = !!p.taskCompletionPrimary;
        if (isShortProd) {
            const tip = _shortTaskTip(res, p);

            body.innerHTML = `
                <div class="sp-driller-wrap sp-results-wrap">
                    <div class="sp-results-score-card">
                        <div class="sp-score-circle" style="border-color: ${scoreColor}">
                            <span class="sp-score-num">${score}</span>
                            <span class="sp-score-max">/100</span>
                        </div>
                        <div class="sp-score-meta">
                            <h3 class="sp-score-title">${p.targetCompetency && score >= 75 ? 'Competency Verified' : (score >= 60 ? 'Competent Written Production' : 'Developing Practice')}</h3>
                            <p class="sp-score-sub">${_esc(p.title || 'Writing Production')} · CEFR ${_esc(p.cefrLevel || 'A1')}</p>
                        </div>
                    </div>

                    ${_offlineNoticeHtml(res)}

                    ${p.targetCompetency && score >= 75 ? `
                        <div class="sp-competency-verified-banner">
                            <span class="sp-verified-check"><svg class="sp-verified-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg></span>
                            <span>Demonstrated &amp; Verified: "${_esc(p.targetCompetency)}"</span>
                        </div>
                    ` : ''}

                    <div class="sp-challenge-feedback-card wr-coach-card">
                        <div class="wr-coach-card-head">
                            <span class="wr-coach-card-title">Writing Coach</span>
                            <span class="cando-badge wr-coach-badge ${score >= 60 ? 'cando-badge-verified' : 'cando-badge-gap'}">${score}%</span>
                        </div>
                        <p class="wr-coach-card-tip">${_esc(tip)}</p>
                    </div>

                    ${_draftText && _draftText.trim() ? `
                        <div class="sp-prod-transcript-preview wr-transcript-preview">
                            <span class="wr-transcript-label">What you wrote:</span>
                            <p class="wr-transcript-body" lang="${_esc(targetLang)}">“${_esc(_draftText.trim())}”</p>
                        </div>
                    ` : ''}

                    <div class="sp-local-metrics wr-local-metrics-spaced">
                        <span><strong>${stats.wordCount || 0}</strong> words</span>
                        <span><strong>${stats.sentenceCount || 0}</strong> sentences</span>
                        <span><strong>CEFR ${_esc(p.cefrLevel || 'A1')}</strong> target</span>
                    </div>

                    <div class="vspeed-results-actions wr-results-actions">
                        <button type="button" class="vbtn vbtn-primary" data-action="practice-again">Revise &amp; Try Again</button>
                        <button type="button" class="vbtn vbtn-secondary" data-action="write-another">Choose Another Topic</button>
                    </div>
                </div>
            `;

            const againBtn = body.querySelector('[data-action="practice-again"]') || body.querySelector('[data-action="write-again"]');
            if (againBtn) {
                againBtn.addEventListener('click', () => {
                    _phase = PHASE.WRITING;
                    _assessmentResult = null;
                    _renderActiveTab();
                });
            }

            const anotherBtn = body.querySelector('[data-action="write-another"]');
            if (anotherBtn) {
                anotherBtn.addEventListener('click', () => {
                    _phase = PHASE.PROMPT_SELECT;
                    _selectedPrompt = null;
                    _assessmentResult = null;
                    _renderActiveTab();
                });
            }

            if (typeof RecommendationEngine !== 'undefined') {
                const actionsEl = body.querySelector('.vspeed-results-actions');
                if (actionsEl) {
                    RecommendationEngine.mountNextAction(actionsEl, { excludeDrillerId: 'writing' });
                }
            }
            return;
        }

        const catLabels = {
            grammar: 'Grammar',
            vocabulary: 'Vocabulary',
            syntax: 'Syntax & Sentence Structure',
            spelling: 'Spelling',
            punctuation: 'Punctuation',
            register: 'Register & Tone',
            expression: 'Expression & Flow'
        };

        const groupedErrors = {};
        for (const err of errors) {
            const cat = (err.category || 'grammar').toLowerCase();
            if (!groupedErrors[cat]) groupedErrors[cat] = [];
            groupedErrors[cat].push(err);
        }

        const errorsHtml = errors.length ? `
            <div class="sp-results-section">
                <h4 class="sp-section-heading">Detailed Observations & Errors (${errors.length})</h4>
                <div class="sp-error-groups">
                    ${Object.entries(groupedErrors).map(([catKey, catErrors]) => `
                        <div class="sp-error-group">
                            <div class="sp-error-group-header">
                                <span class="sp-error-group-title">${_esc(catLabels[catKey] || catKey.charAt(0).toUpperCase() + catKey.slice(1))}</span>
                                <span class="sp-error-group-badge">${catErrors.length} ${catErrors.length === 1 ? 'observation' : 'observations'}</span>
                            </div>
                            <div class="sp-errors-list">
                                ${catErrors.map(err => {
                                    const skillTitle = _formatSkillTitle(err.skillId);
                                    return `
                                    <div class="sp-error-card sp-severity-${_esc(err.severity)}">
                                        <div class="sp-error-head">
                                            <span class="sp-severity-tag sp-severity-${_esc(err.severity)}">${_esc(err.severity)}</span>
                                            ${skillTitle ? `<span class="sp-skill-tag">${_esc(skillTitle)}</span>` : ''}
                                        </div>
                                        <p class="sp-error-quote" lang="${_esc(targetLang)}">${_esc(err.text)}</p>
                                        ${err.correction ? `<p class="sp-error-correction" lang="${_esc(targetLang)}">${_esc(err.correction)}</p>` : ''}
                                        <p class="sp-error-expl">${_esc(err.explanation)}</p>
                                    </div>
                                `;
                                }).join('')}
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        ` : '';


        body.innerHTML = `
            <div class="sp-driller-wrap sp-results-wrap">
                <div class="sp-results-score-card">
                    <div class="sp-score-circle" style="border-color: ${scoreColor}">
                        <span class="sp-score-num">${score}</span>
                        <span class="sp-score-max">/100</span>
                    </div>
                    <div class="sp-score-meta">
                        <h3 class="sp-score-title">${score >= 80 ? 'Strong Performance' : (score >= 60 ? 'Developing Competence' : 'Needs Practice')}</h3>
                        <p class="sp-score-sub">${_esc(p.title || 'Writing Production')} · CEFR ${_esc(p.cefrLevel || 'B2')}</p>
                    </div>
                </div>

                ${_offlineNoticeHtml(res)}

                ${p.targetCompetency && score >= 75 ? `
                    <div class="sp-competency-verified-banner">
                        <span class="sp-verified-check"><svg class="sp-verified-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg></span>
                        <span>Demonstrated &amp; Verified: "${_esc(p.targetCompetency)}"</span>
                    </div>
                ` : ''}

                <div class="sp-dimensions-grid">
                    ${Object.entries(dims).map(([dim, val]) => `
                        <div class="sp-dim-card">
                            <span class="sp-dim-name">${_esc(dim.charAt(0).toUpperCase() + dim.slice(1))}</span>
                            <div class="sp-dim-bar"><div class="sp-dim-fill" style="width: ${Math.round(val * 100)}%"></div></div>
                            <span class="sp-dim-val">${Math.round(val * 100)}%</span>
                        </div>
                    `).join('')}
                </div>

                <div class="sp-feedback-cols">
                    <div class="sp-feedback-col sp-strengths">
                        <h4>Strengths</h4>
                        <ul>${strengths.map(s => `<li>${_esc(s)}</li>`).join('')}</ul>
                    </div>
                    <div class="sp-feedback-col sp-priorities">
                        <h4>Focus Priorities</h4>
                        <ul>${priorities.map(pr => `<li>${_esc(pr)}</li>`).join('')}</ul>
                    </div>
                </div>

                ${_draftText && _draftText.trim() ? `
                    <details class="wr-submitted-text">
                        <summary class="wr-submitted-summary">Your submitted text</summary>
                        <p class="wr-transcript-body" lang="${_esc(targetLang)}">${_esc(_draftText.trim())}</p>
                    </details>
                ` : ''}

                ${errorsHtml}

                <div class="sp-local-metrics">
                    <span><strong>${stats.wordCount || 0}</strong> words</span>
                    <span><strong>${stats.sentenceCount || 0}</strong> sentences</span>
                    <span><strong>${stats.avgSentenceLength || 0}</strong> avg words/sentence</span>
                </div>

                <div class="vspeed-results-actions wr-results-actions">
                    <button type="button" class="vbtn vbtn-primary" data-action="practice-again">Revise &amp; Try Again</button>
                    <button type="button" class="vbtn vbtn-secondary" data-action="write-another">Choose Another Topic</button>
                </div>
            </div>
        `;

        const againBtn = body.querySelector('[data-action="practice-again"]');
        if (againBtn) {
            againBtn.addEventListener('click', () => {
                _phase = PHASE.WRITING;
                _assessmentResult = null;
                _renderActiveTab();
            });
        }

        const anotherBtn = body.querySelector('[data-action="write-another"]') || body.querySelector('[data-action="write-again"]');
        if (anotherBtn) {
            anotherBtn.addEventListener('click', () => {
                _phase = PHASE.PROMPT_SELECT;
                _selectedPrompt = null;
                _assessmentResult = null;
                _renderActiveTab();
            });
        }

        // Mount RecommendationEngine Next Action
        if (typeof RecommendationEngine !== 'undefined') {
            const actionsEl = body.querySelector('.vspeed-results-actions');
            if (actionsEl) {
                RecommendationEngine.mountNextAction(actionsEl, { excludeDrillerId: 'writing' });
            }
        }
    }

    // ============================================
    // PART 3: WRITTEN EXCHANGES (INTERACTIVE SITUATIONAL CORRESPONDENCE)
    // ============================================

    function _renderWrittenExchanges(body) {
        if (_exchangePhase === EXCHANGE_PHASE.SELECT) {
            _renderExchangeSelect(body);
        } else if (_exchangePhase === EXCHANGE_PHASE.BRIEFING) {
            _renderExchangeBriefing(body);
        } else if (_exchangePhase === EXCHANGE_PHASE.CHATTING) {
            _renderExchangeChat(body);
        } else if (_exchangePhase === EXCHANGE_PHASE.ASSESSING) {
            _renderExchangeAssessing(body);
        } else if (_exchangePhase === EXCHANGE_PHASE.DEBRIEF) {
            _renderExchangeDebrief(body);
        }
    }

    function _renderExchangeSelect(body) {
        const langName = (typeof Lang !== 'undefined') ? Lang.name() : 'the language';
        const exchanges = _exchanges || [];

        if (_exchangesLoadError && exchanges.length === 0) {
            body.innerHTML = `
                <div class="sp-driller-wrap">
                    <div class="sp-setup-head">
                        <h2 class="sp-setup-title">Written Exchanges</h2>
                        <p class="sp-setup-sub">Could not load written exchanges right now. Check your connection and try again.</p>
                    </div>
                    <button type="button" class="vbtn vbtn-primary" data-action="retry-exchanges">Retry</button>
                </div>
            `;
            const retryBtn = body.querySelector('[data-action="retry-exchanges"]');
            if (retryBtn) {
                retryBtn.addEventListener('click', async () => {
                    await _loadExchanges();
                    _renderActiveTab();
                });
            }
            return;
        }

        const availableLevels = Array.from(new Set(exchanges.map(s => s.cefrLevel || 'A1')))
            .sort((a, b) => CEFR_ORDER.indexOf(a) - CEFR_ORDER.indexOf(b));
        const filteredExchanges = _exchangeLevelFilter === 'all'
            ? exchanges
            : exchanges.filter(s => (s.cefrLevel || 'A1') === _exchangeLevelFilter);

        const levelFilterHtml = availableLevels.length > 1 ? `
            <div class="wk-config-group">
                <label class="wk-config-label">Level</label>
                <div class="wk-pill-row" role="group" aria-label="Filter exchanges by level">
                    <button type="button" class="wk-pill ${_exchangeLevelFilter === 'all' ? 'active' : ''}" data-exchange-level-filter="all" aria-pressed="${_exchangeLevelFilter === 'all'}">All</button>
                    ${availableLevels.map(lvl => `
                        <button type="button" class="wk-pill ${_exchangeLevelFilter === lvl ? 'active' : ''}" data-exchange-level-filter="${_esc(lvl)}" aria-pressed="${_exchangeLevelFilter === lvl}">${_esc(lvl)}</button>
                    `).join('')}
                </div>
            </div>
        ` : '';

        const exchangesHtml = filteredExchanges.length ? filteredExchanges.map(s => {
            const readiness = (typeof RecommendationEngine !== 'undefined' && RecommendationEngine.scenarioReadinessSync)
                ? RecommendationEngine.scenarioReadinessSync(s)
                : { percentage: 100, isReady: true };
            const readinessClass = readiness.isReady ? 'is-ready' : 'is-developing';
            const readinessPill = `<span class="sp-readiness-pill ${readinessClass}">${readiness.percentage}% words learned</span>`;

            return `
            <div class="wk-card sp-scenario-card wr-exchange-card" data-select-exchange="${_esc(s.id)}" role="button" tabindex="0">
                <div class="wr-exchange-card-header">
                    <span class="sp-level-pill">${_esc(s.cefrLevel || 'A1')}</span>
                    <span class="sp-turns-pill">${(s.turns || []).length} messages</span>
                    ${readinessPill}
                </div>
                <h3 class="wk-card-title">${_esc(_scenarioText(s, 'title', s) || 'Written Exchange')}</h3>
                <p class="wr-exchange-roleplay-tag">
                    <strong>Exchange:</strong> ${_esc(s.roleplay ? _scenarioText(s.roleplay, 'interlocutorRole', s) : 'Partner')} ↔ ${_esc(s.roleplay ? _scenarioText(s.roleplay, 'learnerRole', s) : 'You')}
                </p>
                <p class="wk-card-sub">${_esc(_scenarioText(s, 'situation', s) || '')}</p>
                ${s.targetCompetency ? `<div class="wr-exchange-comp-tag"><svg class="sp-icon-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg> <span>${_esc(s.targetCompetency)}</span></div>` : ''}
            </div>
            `;
        }).join('') : `
            <div class="sp-empty-state">
                <p>No written exchanges found for this level yet.</p>
            </div>
        `;

        body.innerHTML = `
            <div class="sp-driller-wrap">
                <div class="sp-setup-head">
                    <h2 class="sp-setup-title">Written Exchanges</h2>
                    <p class="sp-setup-sub">Practise everyday messages and short correspondence in ${langName} with CEFR feedback.</p>
                    ${(typeof Lang !== 'undefined' && typeof Lang.profile === 'function' && Lang.profile().informalTextingNote) ? `
                        <p class="gd-hint">${Lang.profile().informalTextingNote}</p>
                    ` : ''}
                </div>

                ${levelFilterHtml}

                <div class="sp-scenarios-grid wr-scenarios-grid">
                    ${exchangesHtml}
                </div>
            </div>
        `;

        body.querySelectorAll('[data-exchange-level-filter]').forEach(el => {
            el.addEventListener('click', () => {
                _exchangeLevelFilter = el.getAttribute('data-exchange-level-filter');
                _renderActiveTab();
            });
        });

        body.querySelectorAll('[data-select-exchange]').forEach(el => {
            const id = el.getAttribute('data-select-exchange');
            const handler = () => {
                const found = (_exchanges || []).find(s => s.id === id);
                if (found) {
                    _selectedExchange = found;
                    _exchangePhase = EXCHANGE_PHASE.BRIEFING;
                    _renderActiveTab();
                }
            };
            el.addEventListener('click', handler);
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handler();
                }
            });
        });
    }

    function _renderExchangeBriefing(body) {
        const s = _selectedExchange || {};
        const title = _scenarioText(s, 'title', s) || 'Written Exchange';
        const situation = _scenarioText(s, 'situation', s) || '';
        const interlocutor = s.roleplay ? _scenarioText(s.roleplay, 'interlocutorRole', s) : 'Partner';
        const learner = s.roleplay ? _scenarioText(s.roleplay, 'learnerRole', s) : 'You';
        const turnsCount = (s.turns || []).length;

        body.innerHTML = `
            <div class="sp-driller-wrap sp-scenario-briefing-wrap">
                <div class="sp-prod-header">
                    <button type="button" class="sp-btn-link" data-action="back-exchanges">← All Written Exchanges</button>
                    <span class="sp-level-pill">${_esc(s.cefrLevel || 'A1')}</span>
                </div>

                <div class="sp-briefing-card">
                    <h2 class="sp-briefing-title">${_esc(title)}</h2>
                    <p class="sp-briefing-situation">${_esc(situation)}</p>

                    <div class="sp-briefing-roles-box">
                        <div class="sp-role-row">
                            <span class="sp-role-badge learner">Your Role</span>
                            <strong>${_esc(learner)}</strong>
                        </div>
                        <div class="sp-role-row">
                            <span class="sp-role-badge partner">Correspondent</span>
                            <strong>${_esc(interlocutor)}</strong>
                        </div>
                    </div>

                    <div class="sp-briefing-flow-box">
                        <h4 class="wr-briefing-flow-title">Message Outline (${turnsCount} Messages)</h4>
                        <ol class="wr-briefing-flow-list">
                            ${(s.turns || []).map(t => `
                                <li>${_esc(_scenarioText(t, 'learnerCue', s) || '')}</li>
                            `).join('')}
                        </ol>
                    </div>

                    ${s.targetCompetency ? `
                        <div class="sp-briefing-goal">
                            <strong>Can-Do Goal:</strong> ${_esc(s.targetCompetency)}
                        </div>
                    ` : ''}

                    <div class="wr-briefing-cta">
                        <button type="button" class="wk-primary-btn sp-start-scenario-btn wr-start-exchange-btn" data-action="start-exchange">
                            Start Written Exchange →
                        </button>
                    </div>
                </div>
            </div>
        `;

        const backBtn = body.querySelector('[data-action="back-exchanges"]');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                _exchangePhase = EXCHANGE_PHASE.SELECT;
                _selectedExchange = null;
                _renderActiveTab();
            });
        }

        const startBtn = body.querySelector('[data-action="start-exchange"]');
        if (startBtn) {
            startBtn.addEventListener('click', () => {
                _startExchangeSession();
            });
        }
    }

    function _startExchangeSession() {
        _currentTurnIndex = 0;
        _completedTurns = [];
        _exchangeDraftText = '';
        _exchangeAssessmentResult = null;
        _exchangePhase = EXCHANGE_PHASE.CHATTING;
        _renderActiveTab();
    }

    function _renderExchangeChat(body) {
        const s = _selectedExchange || {};
        const turns = s.turns || [];
        const currentTurn = turns[_currentTurnIndex] || {};
        const langCode = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        const targetLang = _targetLangCode();
        const langName = (typeof Lang !== 'undefined') ? Lang.name() : 'the language';
        const interlocutorName = s.roleplay ? _scenarioText(s.roleplay, 'interlocutorRole', s) : 'Partner';
        const learnerName = s.roleplay ? _scenarioText(s.roleplay, 'learnerRole', s) : 'You';
        const diacritics = _getDiacritics(langCode);

        const minWords = (currentTurn.validationCriteria && currentTurn.validationCriteria.minWords) || 3;
        const currentWords = _exchangeDraftText.trim() ? _exchangeDraftText.trim().split(/\s+/).length : 0;
        const isMet = currentWords >= minWords;

        body.innerHTML = `
            <div class="sp-driller-wrap sp-scenario-chat-wrap">
                <div class="sp-prod-header">
                    <button type="button" class="sp-btn-link" data-action="back-exchanges-select">← Written Exchanges</button>
                    <div class="wr-exchange-progress">
                        Message ${_currentTurnIndex + 1} of ${turns.length}
                    </div>
                </div>

                <div class="sp-scenario-banner wr-exchange-banner">
                    <span class="wr-exchange-banner-title">${_esc(_scenarioText(s, 'title', s) || 'Written Exchange')}</span>
                    <span class="sp-level-pill">${_esc(s.cefrLevel || 'A1')}</span>
                </div>

                <div class="sp-chat-timeline" id="wr-chat-timeline">
                    ${_completedTurns.map((t, idx) => `
                        <div class="sp-chat-turn-group">
                            <div class="sp-chat-bubble partner">
                                <div class="sp-chat-header">
                                    <strong>${_esc(interlocutorName)}</strong>
                                </div>
                                <div class="sp-chat-body" lang="${_esc(targetLang)}">${_clickableText(t.interlocutorPrompt)}</div>
                            </div>
                            <div class="sp-chat-bubble learner">
                                <div class="sp-chat-header">
                                    <strong>${_esc(learnerName)}</strong>
                                    ${t.validation && t.validation.valid ? `<span class="sp-chat-check"><svg class="sp-icon-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></span>` : ''}
                                </div>
                                <div class="sp-chat-body" lang="${_esc(targetLang)}">${_esc(t.learnerTranscript)}</div>
                            </div>
                        </div>
                    `).join('')}

                    <div class="sp-chat-turn-group active">
                        <div class="sp-chat-bubble partner current">
                            <div class="sp-chat-header">
                                <strong>${_esc(interlocutorName)}</strong>
                            </div>
                            <div class="sp-chat-body wr-chat-body-current" lang="${_esc(targetLang)}">
                                ${_clickableText(currentTurn.interlocutorPrompt || '')}
                            </div>
                            ${currentTurn.interlocutorTranslation ? `
                                <details class="sp-chat-trans-toggle wr-chat-trans-toggle">
                                    <summary>Translate</summary>
                                    <p>${_esc(currentTurn.interlocutorTranslation)}</p>
                                </details>
                            ` : ''}
                        </div>
                    </div>
                </div>

                <div class="wr-exchange-dock">
                    <div class="sp-turn-objective-card wr-objective-card">
                        <div class="wr-objective-label">Your Goal</div>
                        <div class="wr-objective-text">${_esc(_scenarioText(currentTurn, 'learnerCue', s) || '')}</div>

                        ${((currentTurn.vocabularyHints && currentTurn.vocabularyHints.length) || (currentTurn.suggestedPhrases && currentTurn.suggestedPhrases.length)) ? `
                            <details class="sp-phrases-drawer wr-phrases-drawer">
                                <summary class="sp-phrases-summary">
                                    <svg class="sp-icon-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                                    <span>Useful phrasing</span>
                                </summary>
                                <ul class="wr-phrases-list">
                                    ${(currentTurn.vocabularyHints || currentTurn.suggestedPhrases).map(item => `<li lang="${_esc(targetLang)}">${_esc(item)}</li>`).join('')}
                                </ul>
                            </details>
                        ` : ''}
                    </div>

                    <div class="wr-exchange-input-container">
                        ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('#wr-exchange-input') : `
                            <div class="wr-diacritics-bar" role="toolbar" aria-label="Character accents">
                                ${diacritics.map(char => `
                                    <button type="button" class="wr-diacritic-btn" data-insert-char="${_esc(char)}" aria-label="Insert ${_esc(char)}">${_esc(char)}</button>
                                `).join('')}
                            </div>
                        `}

                        <textarea class="wr-exchange-textarea" id="wr-exchange-input" lang="${_esc(targetLang)}" placeholder="Write your reply in ${_esc(langName)}… (Ctrl+Enter to send)" aria-label="Your response">${_esc(_exchangeDraftText)}</textarea>

                        <p class="wr-minwords-warn hidden" id="wr-minwords-warn" role="status" aria-live="polite"></p>

                        <div class="wr-exchange-dock-footer">
                            <div class="wr-exchange-counter ${isMet ? 'met' : ''}" id="wr-word-counter">
                                ${currentWords} words ${minWords ? `(min ${minWords})` : ''}
                            </div>
                            <button type="button" class="vbtn vbtn-primary wr-send-btn" data-action="submit-exchange-turn">
                                <span class="wr-send-label">Send Reply</span>
                                <svg class="sp-icon-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const timelineEl = body.querySelector('#wr-chat-timeline');
        if (timelineEl) {
            timelineEl.scrollTop = timelineEl.scrollHeight;
        }

        const backBtn = body.querySelector('[data-action="back-exchanges-select"]');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                _exchangePhase = EXCHANGE_PHASE.SELECT;
                _selectedExchange = null;
                _renderActiveTab();
            });
        }

        const textarea = body.querySelector('#wr-exchange-input');
        const counterEl = body.querySelector('#wr-word-counter');
        const warnEl = body.querySelector('#wr-minwords-warn');
        const submitBtn = body.querySelector('[data-action="submit-exchange-turn"]');
        const sendLabel = submitBtn ? submitBtn.querySelector('.wr-send-label') : null;
        let shortConfirmed = false;

        const clearShortWarn = () => {
            shortConfirmed = false;
            if (warnEl) {
                warnEl.textContent = '';
                warnEl.classList.add('hidden');
            }
            if (sendLabel) sendLabel.textContent = 'Send Reply';
        };

        const syncWordCount = () => {
            if (!textarea) return 0;
            _exchangeDraftText = textarea.value;
            const words = _exchangeDraftText.trim() ? _exchangeDraftText.trim().split(/\s+/).length : 0;
            if (counterEl) {
                counterEl.textContent = `${words} words ${minWords ? `(min ${minWords})` : ''}`;
                counterEl.classList.toggle('met', words >= minWords);
            }
            if (words >= minWords || !words) clearShortWarn();
            return words;
        };

        const attemptSend = () => {
            const text = textarea ? textarea.value.trim() : _exchangeDraftText.trim();
            if (!text) {
                if (typeof UI !== 'undefined' && UI.toast) UI.toast('Please write a response first', 'warning');
                if (textarea) textarea.focus();
                return;
            }
            const words = text.split(/\s+/).length;
            if (minWords && words < minWords && !shortConfirmed) {
                shortConfirmed = true;
                if (warnEl) {
                    warnEl.textContent = `Short reply (${words} of ${minWords} words). Add a little more, or press Send Anyway.`;
                    warnEl.classList.remove('hidden');
                }
                if (sendLabel) sendLabel.textContent = 'Send Anyway';
                return;
            }
            clearShortWarn();
            _submitExchangeTurn(text);
        };

        if (textarea) {
            textarea.focus();
            textarea.addEventListener('input', syncWordCount);

            textarea.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    attemptSend();
                }
            });
        }

        body.querySelectorAll('[data-insert-char]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const char = btn.getAttribute('data-insert-char');
                if (textarea && char) {
                    const start = textarea.selectionStart || 0;
                    const end = textarea.selectionEnd || 0;
                    const val = textarea.value;
                    textarea.value = val.substring(0, start) + char + val.substring(end);
                    textarea.selectionStart = textarea.selectionEnd = start + char.length;
                    textarea.focus();
                    syncWordCount();
                }
            });
        });

        if (submitBtn) {
            submitBtn.addEventListener('click', attemptSend);
        }
    }

    function _submitExchangeTurn(text) {
        const s = _selectedExchange || {};
        const turns = s.turns || [];
        const currentTurn = turns[_currentTurnIndex];
        if (!currentTurn) return;

        const valResult = (typeof LocalGrader !== 'undefined' && LocalGrader.validateTurn)
            ? LocalGrader.validateTurn(text, currentTurn.validationCriteria)
            : { valid: true, feedback: 'Turn completed.' };

        _completedTurns.push({
            turnIndex: currentTurn.turnIndex,
            interlocutorPrompt: currentTurn.interlocutorPrompt,
            learnerCue: currentTurn.learnerCue,
            learnerTranscript: text,
            validation: valResult
        });

        _exchangeDraftText = '';

        if (_currentTurnIndex + 1 < turns.length) {
            _currentTurnIndex++;
            _renderActiveTab();
        } else {
            _finishExchangeAndDebrief();
        }
    }

    function _renderExchangeAssessing(body) {
        body.innerHTML = `
            <div class="sp-driller-wrap sp-assessing-wrap">
                <div class="sp-assessing-card" role="status" aria-live="polite">
                    <div class="sp-spinner" aria-hidden="true"></div>
                    <h3 class="sp-assessing-title">Evaluating Written Exchange</h3>
                    <p class="sp-assessing-sub">Analyzing communicative task achievement, situational register, and written interaction against CEFR standards…</p>
                    <button type="button" class="vbtn vbtn-secondary sp-cancel-assess-btn" data-action="cancel-exchange-assess">Cancel</button>
                </div>
            </div>
        `;
        const cancelBtn = body.querySelector('[data-action="cancel-exchange-assess"]');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => {
                _abortGrading();
                _exchangePhase = EXCHANGE_PHASE.CHATTING;
                _renderActiveTab();
            });
        }
    }

    function _recordExchangeResult(result, sc, context) {
        if (!result) return;
        if (typeof LearnerModel !== 'undefined' && LearnerModel.recordAssessment) {
            LearnerModel.recordAssessment(result, context);
        }
        if (sc.targetSkills && typeof LearnerModel !== 'undefined' && LearnerModel.recordProduction) {
            const isPass = (result.overallScore || 0) >= 60;
            LearnerModel.recordProduction(sc.targetSkills, isPass, result.overallScore || 0, 'written');
        }
        if (sc.targetCompetency && (result.overallScore || 0) >= 75) {
            if (typeof LearnerModel !== 'undefined' && typeof LearnerModel.verifyCompetency === 'function') {
                LearnerModel.verifyCompetency(sc.targetCompetency, result.overallScore, 'writing-studio');
            }
        }
        if (typeof XP !== 'undefined' && XP.award) {
            const earnedXP = Math.max(15, Math.round((result.overallScore || 75) / 3));
            XP.award(earnedXP, 'writing-studio');
        }
        if (typeof DrillHistory !== 'undefined' && DrillHistory.record) {
            const passed = (result.overallScore || 0) >= 65;
            DrillHistory.record('writing', { correct: passed ? 1 : 0, wrong: passed ? 0 : 1 });
        }
    }

    async function _finishExchangeAndDebrief() {
        _abortGrading();
        const gen = _gradeGen;
        const controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        _gradeAbort = controller;

        _exchangePhase = EXCHANGE_PHASE.ASSESSING;
        _renderActiveTab();

        const sc = _selectedExchange || {};
        const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';

        const engine = _getEngine();

        const dialogueTranscript = _completedTurns.map((t, idx) =>
            `Message ${idx + 1}:\n${sc.roleplay ? sc.roleplay.interlocutorRole : 'Interlocutor'}: ${t.interlocutorPrompt}\n${sc.roleplay ? sc.roleplay.learnerRole : 'Learner'}: ${t.learnerTranscript}`
        ).join('\n\n');

        const context = {
            cefrLevel: sc.cefrLevel || 'A1',
            taskType: 'written_exchange',
            taskInstructions: `Written Exchange: ${sc.title || ''}\nSituation: ${sc.situation || ''}\nRoles: ${sc.roleplay ? sc.roleplay.learnerRole : 'Learner'} communicating with ${sc.roleplay ? sc.roleplay.interlocutorRole : 'Interlocutor'}.`,
            targetSkills: sc.targetSkills || ['written_interaction', 'social_exchange'],
            language: lang,
            modality: 'written',
            title: sc.title || 'Written Exchange'
        };

        let result = null;
        try {
            if (engine) {
                result = await engine.grade(dialogueTranscript, context, controller ? { signal: controller.signal } : undefined);
                if (result && result.aiEvaluated === false && typeof LocalGrader !== 'undefined' && LocalGrader.gradeConversation) {
                    const localResult = LocalGrader.gradeConversation(_completedTurns, sc, { modality: 'written', taskType: 'written_exchange' });
                    localResult.aiEvaluated = false;
                    localResult.offline = true;
                    localResult.warning = result.warning;
                    result = localResult;
                }
            } else if (typeof LocalGrader !== 'undefined' && LocalGrader.gradeConversation) {
                result = LocalGrader.gradeConversation(_completedTurns, sc, { modality: 'written', taskType: 'written_exchange' });
                result.aiEvaluated = false;
                result.offline = true;
            }
        } catch (error) {
            if (gen !== _gradeGen || (controller && controller.signal && controller.signal.aborted)) return;
            console.warn('AI Written Exchange evaluation failed, falling back to LocalGrader:', error);
            if (typeof LocalGrader !== 'undefined' && LocalGrader.gradeConversation) {
                result = LocalGrader.gradeConversation(_completedTurns, sc, { modality: 'written', taskType: 'written_exchange' });
                result.aiEvaluated = false;
                result.offline = true;
            }
        } finally {
            if (_gradeAbort === controller) _gradeAbort = null;
        }

        if (gen !== _gradeGen || _activeStudioTab !== STUDIO_TAB.EXCHANGES) return;

        _exchangeAssessmentResult = result;
        _recordExchangeResult(result, sc, context);

        _exchangePhase = EXCHANGE_PHASE.DEBRIEF;
        _renderActiveTab();
    }

    function _renderExchangeDebrief(body) {
        const sc = _selectedExchange || {};
        const result = _exchangeAssessmentResult || {};
        const targetLang = _targetLangCode();
        const hasScore = typeof result.overallScore === 'number';
        const score = hasScore ? result.overallScore : null;
        const isPass = !hasScore || score >= 60;
        const verified = hasScore && score >= 75 && sc.targetCompetency;
        const coachSentence = result.examinerFeedback ||
            result._prodOneLineTip ||
            (result.feedback && result.feedback.strengths && result.feedback.strengths[0]) ||
            (result.strengths && result.strengths[0]) ||
            'Well done practicing this written situational correspondence!';
        const _errorsByTurn = (typeof LocalGrader !== 'undefined' && LocalGrader.attributeErrorsToTurns)
            ? LocalGrader.attributeErrorsToTurns(_completedTurns, result.errors).byTurn
            : [];

        body.innerHTML = `
            <div class="sp-driller-wrap sp-scenario-debrief-wrap">
                <div class="sp-prod-header">
                    <button type="button" class="sp-btn-link" data-action="exchanges-list">← Choose another exchange</button>
                    <span class="sp-level-pill">${_esc(sc.cefrLevel || 'A1')}</span>
                </div>

                <div class="sp-prod-results-card">
                    <div class="sp-prod-results-score-row">
                        <div class="sp-prod-score-badge ${isPass ? 'pass' : 'needs-work'}">
                            <span class="sp-prod-score-num">${hasScore ? score : '—'}</span>
                            ${hasScore ? '<span class="sp-prod-score-max">/100</span>' : ''}
                        </div>
                        <div class="sp-prod-score-meta">
                            <div class="sp-prod-score-title">${isPass ? 'Exchange Completed' : 'Needs Practice'}</div>
                            <div class="sp-prod-score-sub">${_esc(coachSentence)}</div>
                        </div>
                    </div>

                    ${_offlineNoticeHtml(result)}

                    ${verified ? `
                        <div class="sp-verified-badge wr-verified-badge">
                            <svg class="sp-icon-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--success)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
                            <div>
                                <strong class="wr-verified-title">CEFR Competency Demonstrated:</strong>
                                <div class="wr-verified-text">${_esc(sc.targetCompetency)}</div>
                            </div>
                        </div>
                    ` : ''}

                    <div class="sp-chat-review-wrap wr-chat-review-wrap">
                        <h4 class="wr-chat-review-title">Exchange Transcript</h4>
                        <div class="sp-chat-timeline">
                            ${_completedTurns.map((t, idx) => {
                                const note = (typeof LocalGrader !== 'undefined' && LocalGrader.turnFeedbackNote)
                                    ? LocalGrader.turnFeedbackNote(t, _errorsByTurn[idx])
                                    : null;
                                return `
                                <div class="sp-chat-turn-group">
                                    <div class="sp-chat-bubble partner">
                                        <div class="sp-chat-header">
                                            <strong>${_esc(sc.roleplay ? _scenarioText(sc.roleplay, 'interlocutorRole', sc) : 'Partner')}</strong>
                                        </div>
                                        <div class="sp-chat-body" lang="${_esc(targetLang)}">${_clickableText(t.interlocutorPrompt)}</div>
                                    </div>
                                    <div class="sp-chat-bubble learner">
                                        <div class="sp-chat-header">
                                            <strong>You (${_esc(sc.roleplay ? _scenarioText(sc.roleplay, 'learnerRole', sc) : 'You')})</strong>
                                            ${t.validation && t.validation.valid ? `<span class="sp-chat-check"><svg class="sp-icon-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></span>` : ''}
                                        </div>
                                        <div class="sp-chat-body" lang="${_esc(targetLang)}">${_esc(t.learnerTranscript)}</div>
                                        ${note ? `
                                            <div class="sp-turn-note wr-turn-note">
                                                ${_esc(note.text)}
                                            </div>
                                        ` : ''}
                                    </div>
                                </div>
                            `;
                            }).join('')}
                        </div>
                    </div>

                    ${(result.feedback && ((result.feedback.strengths && result.feedback.strengths.length) || (result.feedback.priorities && result.feedback.priorities.length))) ? `
                        <div class="sp-feedback-cols wr-debrief-feedback">
                            ${(result.feedback.strengths && result.feedback.strengths.length) ? `
                                <div class="sp-feedback-col sp-strengths">
                                    <h4>Strengths</h4>
                                    <ul>
                                        ${result.feedback.strengths.map(s => `<li>${_esc(s)}</li>`).join('')}
                                    </ul>
                                </div>
                            ` : ''}
                            ${(result.feedback.priorities && result.feedback.priorities.length) ? `
                                <div class="sp-feedback-col sp-priorities">
                                    <h4>Focus Areas</h4>
                                    <ul>
                                        ${result.feedback.priorities.map(p => `<li>${_esc(p)}</li>`).join('')}
                                    </ul>
                                </div>
                            ` : ''}
                        </div>
                    ` : ''}

                    <div class="wr-debrief-actions">
                        <button type="button" class="wk-secondary-btn" data-action="retry-exchange">Retry Exchange</button>
                        <button type="button" class="wk-primary-btn" data-action="exchanges-list">Choose Another Exchange →</button>
                    </div>

                    <div class="vspeed-results-actions wr-results-actions"></div>
                </div>
            </div>
        `;

        const retryBtn = body.querySelector('[data-action="retry-exchange"]');
        if (retryBtn) {
            retryBtn.addEventListener('click', () => {
                _startExchangeSession();
            });
        }

        body.querySelectorAll('[data-action="exchanges-list"]').forEach(btn => {
            btn.addEventListener('click', () => {
                _exchangePhase = EXCHANGE_PHASE.SELECT;
                _selectedExchange = null;
                _exchangeAssessmentResult = null;
                _renderActiveTab();
            });
        });

        if (typeof RecommendationEngine !== 'undefined') {
            const actionsEl = body.querySelector('.vspeed-results-actions');
            if (actionsEl) {
                RecommendationEngine.mountNextAction(actionsEl, { excludeDrillerId: 'writing' });
            }
        }
    }

    // ----------------------------------------
    // PUBLIC API
    // ----------------------------------------

    async function render(container, options = {}) {
        _container = container;
        const gen = ++_renderGen;
        await _loadPrompts();
        await _loadExchanges();
        if (gen !== _renderGen || _container !== container) return;

        if (options && options.scenarioId) {
            _activeStudioTab = STUDIO_TAB.EXCHANGES;
            const target = (_exchanges || []).find(s => s.id === options.scenarioId);
            if (target) {
                _selectedExchange = target;
                _exchangePhase = EXCHANGE_PHASE.BRIEFING;
                _renderStudioShell();
                return;
            }
        }

        if (options && options.targetCompetency) {
            _activeStudioTab = STUDIO_TAB.COMPOSITION;
            const langName = (typeof Lang !== 'undefined') ? Lang.name() : 'the language';
            const langCode = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
            const formatted = (typeof CanDoPrompt !== 'undefined')
                ? CanDoPrompt.formatPrompt(options.targetCompetency, {
                    language: langName,
                    langCode: langCode,
                    modality: 'written',
                    level: options.level || 'A1'
                })
                : null;
            _selectedPrompt = {
                id: 'comp_' + Date.now(),
                title: formatted ? formatted.title : (options.targetCompetency.length > 35 ? options.targetCompetency.slice(0, 32) + '...' : options.targetCompetency),
                scenario: formatted ? formatted.scenario : '',
                cefrLevel: options.level || 'A1',
                targetWords: 35,
                prompt: formatted ? formatted.prompt : `Demonstrate this ability in writing: "${options.targetCompetency}". Write clearly and naturally — however much the task itself calls for.`,
                cues: formatted ? formatted.cues : [],
                targetCompetency: options.targetCompetency,
                taskCompletionPrimary: true
            };
            _draftText = '';
            _phase = PHASE.WRITING;
            _renderStudioShell();
            return;
        }

        if (options && options.activeTab) {
            const tab = String(options.activeTab).toLowerCase();
            if (tab === 'translation' || tab === 'translate') {
                _activeStudioTab = STUDIO_TAB.TRANSLATION;
            } else if (tab === 'exchanges' || tab === 'exchange' || tab === 'texting' || tab === 'scenarios') {
                _activeStudioTab = STUDIO_TAB.EXCHANGES;
            } else {
                _activeStudioTab = STUDIO_TAB.COMPOSITION;
            }
        }
        _subOptions = options;

        _phase = PHASE.PROMPT_SELECT;
        _renderStudioShell();
    }

    function handleBack() {
        if (_activeStudioTab === STUDIO_TAB.TRANSLATION) {
            if (typeof TranslationDriller !== 'undefined' && typeof TranslationDriller.handleBack === 'function') {
                return TranslationDriller.handleBack();
            }
            return false;
        }
        if (_activeStudioTab === STUDIO_TAB.EXCHANGES) {
            if (_exchangePhase !== EXCHANGE_PHASE.SELECT) {
                _abortGrading();
                _exchangePhase = EXCHANGE_PHASE.SELECT;
                _selectedExchange = null;
                _exchangeAssessmentResult = null;
                _renderActiveTab();
                return true;
            }
            return false;
        }
        if (_phase !== PHASE.PROMPT_SELECT) {
            _abortGrading();
            _phase = PHASE.PROMPT_SELECT;
            _selectedPrompt = null;
            _assessmentResult = null;
            _renderActiveTab();
            return true;
        }
        return false;
    }

    function stop() {
        _abortGrading();
        if (_phase === PHASE.ASSESSING) _phase = PHASE.WRITING;
        if (_exchangePhase === EXCHANGE_PHASE.ASSESSING) _exchangePhase = EXCHANGE_PHASE.CHATTING;
        _renderGen++;
        if (typeof TranslationDriller !== 'undefined' && typeof TranslationDriller.stop === 'function') {
            try { TranslationDriller.stop(); } catch (e) {}
        }
    }

    return {
        render,
        stop,
        handleBack,
        _shortTaskTip
    };
})();

if (typeof window !== 'undefined') {
    window.WritingDriller = WritingDriller;
    window.WritingStudio = WritingDriller; // alias for clarity
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = WritingDriller;
}

