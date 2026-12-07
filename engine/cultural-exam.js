// ============================================
// HUNGARIAN CULTURAL KNOWLEDGE EXAM (Magyar kulturális ismereti vizsga)
// ============================================
// Exam-preparation layer sitting on top of the B1 Hungarian Citizenship track.
// Covers:
//   1. 6 official categories
//   2. Compact list of required facts & explained cultural artifacts
//   3. Exam-specific vocabulary
//   4. Targeted MCQs (filterable by category)
//   5. Name -> Work matching
//   6. Person -> Field matching
//   7. Date -> Event matching
//   8. Symbol -> Meaning matching
//   9. 3 full 30-point Mock Exams (pass mark: 16/30)

const HuCulturalExam = (function () {
    'use strict';

    const STORAGE_KEY = 'parlour_hu_cultural_exam_v1';
    let _data = null;
    let _container = null;
    let _options = null;
    let _visHandler = null;
    let _pausedByVisibility = false;
    let _wrongMatchTimer = null;
    let _state = {
        // Navigation: the exam opens on a hub of five sections. A section opens
        // its own screen, and most of those open one item at a time.
        tab: null,                // null (hub) | 'categories' | 'vocab' | 'mcq' | 'matching' | 'mocks'
        selectedCategory: null,   // null (list of categories) or category.id
        showEnglishAll: true,
        mcqOpen: false,           // false: list of question sets; true: the questions
        mcqCategory: 'all',
        mcqAnswers: {},           // { [mcqId]: selectedOptionIdx }
        matchOpen: false,         // false: list of modes; true: the board
        matchMode: 'nameToWork',  // 'nameToWork' | 'personToField' | 'dateToEvent' | 'symbolToMeaning'
        matchRoundPairs: [],      // array of { id, left, right }
        matchLeftOrder: [],
        matchRightOrder: [],
        matchSelectedLeft: null,
        matchSolvedIds: {},
        matchWrongId: null,
        mockOpen: false,          // false: list of mock exams; true: the exam
        activeMockId: 'mock-1',
        mockAnswers: {},          // { [qIndex]: optionIdx }
        mockSubmitted: false,
        timerEnabled: true,
        timerRemaining: 60 * 60,  // 60 minutes (official BFKH duration)
        timerInterval: null
    };

    function _loadSavedProgress() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        } catch (e) {
            return {};
        }
    }

    function _saveMockScore(mockId, points, maxPoints, passed) {
        try {
            const saved = _loadSavedProgress();
            saved.mocks = saved.mocks || {};
            const prev = saved.mocks[mockId];
            if (!prev || points >= prev.points) {
                saved.mocks[mockId] = { points, maxPoints, passed, date: new Date().toISOString() };
            }
            localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
            if (typeof Sync !== 'undefined' && typeof Sync.scheduleAutoSave === 'function') {
                Sync.scheduleAutoSave();
            }
        } catch (e) {}
        if (maxPoints > 0 && typeof XP !== 'undefined') {
            const earned = Math.max(15, Math.round((points / maxPoints) * 40));
            if (typeof XP.recordExam === 'function') XP.recordExam(earned, 'Hungarian Cultural Exam');
            else if (typeof XP.award === 'function') XP.award(earned, 'exam', 'Hungarian Cultural Exam');
        }
    }

    function _esc(str) {
        if (typeof UI !== 'undefined' && UI.escape) return UI.escape(String(str || ''));
        const d = document.createElement('div');
        d.textContent = String(str || '');
        return d.innerHTML;
    }

    function _shuffle(arr) {
        const copy = arr.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = copy[i];
            copy[i] = copy[j];
            copy[j] = tmp;
        }
        return copy;
    }

    function _shuffleQuestionOptions(q) {
        if (!q || !Array.isArray(q.options) || q.options.length < 2) return;
        const tagged = q.options.map((text, idx) => ({
            text,
            isCorrect: idx === q.correct
        }));
        const shuffled = _shuffle(tagged);
        q.options = shuffled.map(item => item.text);
        q.correct = shuffled.findIndex(item => item.isCorrect);
    }

    function _shuffleAllMcqs() {
        if (!_data) return;
        (_data.mcqs || []).forEach(_shuffleQuestionOptions);
    }

    function _shuffleMockExam(mockId) {
        if (!_data || !_data.mockExams) return;
        const exam = _data.mockExams.find(m => m.id === mockId);
        if (exam && Array.isArray(exam.questions)) {
            exam.questions.forEach(_shuffleQuestionOptions);
        }
    }

    async function _loadData() {
        if (_data) return _data;
        const path = (typeof Lang !== 'undefined' && Lang.content)
            ? Lang.content('cultural-exam.json')
            : 'content/hu/cultural-exam.json';
        const res = await fetch(path);
        if (!res.ok) throw new Error('Failed to load cultural-exam.json');
        _data = await res.json();
        _shuffleAllMcqs();
        (_data.mockExams || []).forEach(m => _shuffleMockExam(m.id));
        _initMatchRound();
        return _data;
    }

    function _initMatchRound() {
        if (!_data || !_data.matchingSets) return;
        const set = _data.matchingSets[_state.matchMode] || _data.matchingSets.nameToWork;
        const pool = (set.pairs || []).map((p, idx) => ({
            id: 'pair-' + idx,
            left: p[0],
            right: p[1]
        }));
        const picked = _shuffle(pool).slice(0, 6);
        _state.matchRoundPairs = picked;
        _state.matchLeftOrder = _shuffle(picked.slice());
        _state.matchRightOrder = _shuffle(picked.slice());
        _state.matchSelectedLeft = null;
        _state.matchSolvedIds = {};
    }

    function _categoryBadge(catId) {
        if (!_data) return '';
        const cat = (_data.categories || []).find(c => c.id === catId);
        if (!cat) return '';
        return `<span class="hce-cat-pill">Témakör ${cat.num} · ${_esc(cat.titleHu)}</span>`;
    }

    const SECTIONS = [
        { id: 'categories', hu: 'Témakörök és művek',    en: 'Facts and artifacts' },
        { id: 'vocab',      hu: 'Vizsgaszókincs',        en: 'Exam vocabulary' },
        { id: 'mcq',        hu: 'Tesztkérdések',         en: 'Targeted questions' },
        { id: 'matching',   hu: 'Párosító gyakorlatok',  en: 'Matching practice' },
        { id: 'mocks',      hu: 'Mintavizsgák',          en: 'Mock exams' }
    ];

    const MATCH_MODES = [
        { id: 'nameToWork',      hu: 'Alkotó → Mű',        en: 'Name to work' },
        { id: 'personToField',   hu: 'Személy → Szerep',   en: 'Person to field' },
        { id: 'dateToEvent',     hu: 'Évszám → Esemény',   en: 'Date to event' },
        { id: 'symbolToMeaning', hu: 'Jelkép → Jelentés',  en: 'Symbol to meaning' }
    ];

    function _section(id) { return SECTIONS.find(x => x.id === id) || null; }
    function _category(id) { return (_data.categories || []).find(c => c.id === id) || null; }

    // Is an item (one category, one question set, one mode, one exam) open
    // inside the current section?
    function _itemOpen() {
        switch (_state.tab) {
            case 'categories': return !!_state.selectedCategory;
            case 'mcq': return _state.mcqOpen;
            case 'matching': return _state.matchOpen;
            case 'mocks': return _state.mockOpen;
            default: return false;
        }
    }

    function _backBtn(kind, label) {
        return `<button type="button" class="level-back" data-hce-back="${kind}">← ${_esc(label)}</button>`;
    }

    // One row: name in serif, a muted gloss beneath, an optional figure and a
    // drawn chevron. The same row is used at every level of the exam.
    function _row(attrs, name, gloss, value) {
        // The figure is drawn twice and CSS shows one: at the end of the gloss
        // line on a phone, in its own column at the right of the row on a wide
        // screen, so the row has something on its right besides the chevron.
        return `
            <button type="button" class="hce-row" ${attrs}>
                <span class="hce-row-text">
                    <span class="hce-row-name">${_esc(name)}</span>
                    ${(gloss || value) ? `<span class="hce-row-en" lang="en">${_esc(gloss || '')}${value ? `<span class="hce-row-inline">${gloss ? ' · ' : ''}${_esc(value)}</span>` : ''}</span>` : ''}
                </span>
                ${value ? `<span class="hce-row-value">${_esc(value)}</span>` : ''}
                <span class="hce-row-chev" aria-hidden="true"></span>
            </button>
        `;
    }

    function _rows(html) { return `<div class="hce-rows">${html}</div>`; }

    function _renderHeader(options) {
        const sec = _section(_state.tab);
        const exitLabel = options && options.onBackLabel;

        // The hub.
        if (!sec) {
            return `
                ${exitLabel ? _backBtn('exit', exitLabel) : ''}
                <header class="hce-header">
                    <div class="hce-eyebrow">Magyar kulturális ismereti vizsga</div>
                    <h2 class="hce-title">${_esc(_data.title)}</h2>
                    <p class="hce-subtitle">Preparation for the Hungarian citizenship culture exam: six official categories, from national symbols to everyday Hungary.</p>
                </header>
            `;
        }

        // A section's own list.
        if (!_itemOpen()) {
            return `
                ${_backBtn('hub', 'Cultural exam')}
                <header class="hce-header">
                    <h2 class="hce-title">${_esc(sec.hu)}</h2>
                    <p class="hce-subtitle">${_esc(sec.en)}</p>
                </header>
            `;
        }

        // One item inside a section.
        let title = sec.hu, sub = sec.en;
        if (_state.tab === 'categories') {
            const c = _category(_state.selectedCategory);
            if (c) { title = `${c.num}. ${c.titleHu}`; sub = c.titleEn; }
        } else if (_state.tab === 'mcq') {
            const c = _category(_state.mcqCategory);
            title = c ? `${c.num}. ${c.titleHu}` : 'Összes témakör';
            sub = c ? c.titleEn : 'All categories';
        } else if (_state.tab === 'matching') {
            const set = (_data.matchingSets && _data.matchingSets[_state.matchMode]) || {};
            title = set.title || sec.hu;
            sub = set.subtitle || sec.en;
        } else if (_state.tab === 'mocks') {
            const exam = (_data.mockExams || []).find(m => m.id === _state.activeMockId) || (_data.mockExams || [])[0];
            if (exam) { title = exam.title; sub = exam.description; }
        }
        return `
            ${_backBtn('section', sec.hu)}
            <header class="hce-header">
                <h2 class="hce-title">${_esc(title)}</h2>
                ${sub ? `<p class="hce-subtitle">${_esc(sub)}</p>` : ''}
            </header>
        `;
    }

    function _renderHub() {
        const cats = _data.categories || [];
        const factCount = cats.reduce((n, c) => n + (c.facts || []).length, 0);
        const mocks = _data.mockExams || [];
        const saved = (_loadSavedProgress().mocks) || {};
        const passed = mocks.filter(m => saved[m.id] && saved[m.id].passed).length;
        const values = {
            categories: `${cats.length} témakör · ${factCount} facts`,
            vocab: `${(_data.vocabulary || []).length} terms`,
            mcq: `${(_data.mcqs || []).length} questions`,
            matching: `${MATCH_MODES.length} modes`,
            mocks: mocks.length ? `${passed} of ${mocks.length} passed` : ''
        };
        return `<div class="hce-section">${_rows(SECTIONS.map(x =>
            _row(`data-hce-tab="${x.id}"`, x.hu, x.en, values[x.id])).join(''))}</div>`;
    }

    function _renderCategoriesTab() {
        const cats = _data.categories || [];

        // The six categories, one row each.
        if (!_state.selectedCategory) {
            return `<div class="hce-section">${_rows(cats.map(c =>
                _row(`data-hce-cat="${_esc(c.id)}"`, `${c.num}. ${c.titleHu}`, c.titleEn,
                     `${(c.facts || []).length} facts`)).join(''))}</div>`;
        }

        // One category: its facts, and a way to practise it.
        const c = _category(_state.selectedCategory) || cats[0];
        if (!c) return '';
        return `
            <div class="hce-section">
                <p class="hce-cat-block-sub">${_esc(c.summary)}</p>
                <div class="hce-toolbar hce-actions">
                    <button type="button" class="hce-secondary-btn" data-hce-practice-cat="${_esc(c.id)}">Practise these questions →</button>
                    <button type="button" class="hce-link-btn" data-hce-toggle-en="1">
                        ${_state.showEnglishAll ? 'Hide English' : 'Show English'}
                    </button>
                </div>
                <div class="hce-facts-list">
                    ${(c.facts || []).map(f => `
                        <article class="hce-fact-card">
                            <div class="hce-fact-head">
                                <h4 class="hce-fact-title">${_esc(f.title)}</h4>
                                <span class="hce-fact-sub">${_esc(f.subtitle)}</span>
                            </div>
                            <p class="hce-fact-hu" lang="hu">${_esc(f.explanationHu)}</p>
                            ${_state.showEnglishAll ? `
                                <p class="hce-fact-en">${_esc(f.explanationEn)}</p>
                            ` : ''}
                            <div class="hce-fact-clue" lang="hu">
                                <strong>Vizsgakulcs:</strong> ${_esc(f.examClue)}
                            </div>
                        </article>
                    `).join('')}
                </div>
            </div>
        `;
    }

    function _renderVocabTab() {
        const vocab = _data.vocabulary || [];
        return `
            <div class="hce-section">
                <p class="hce-section-desc">Key official terms and sentence patterns used in the written exam.</p>
                <div class="hce-vocab-grid">
                    ${vocab.map(v => `
                        <div class="hce-vocab-card">
                            <div class="hce-vocab-top">
                                <strong class="hce-vocab-term" lang="hu">${_esc(v.term)}</strong>
                                ${_categoryBadge(v.category)}
                            </div>
                            <div class="hce-vocab-en">${_esc(v.english)}</div>
                            <div class="hce-vocab-ctx" lang="hu">„${_esc(v.examContext)}”</div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }

    function _mcqProgress(list) {
        let answered = 0, correct = 0;
        list.forEach(q => {
            if (_state.mcqAnswers[q.id] !== undefined) {
                answered++;
                if (_state.mcqAnswers[q.id] === q.correct) correct++;
            }
        });
        return { answered, correct };
    }

    function _renderMcqTab() {
        const cats = _data.categories || [];
        const allMcqs = _data.mcqs || [];

        // Pick a set of questions: all of them, or one category's.
        if (!_state.mcqOpen) {
            const value = list => {
                const p = _mcqProgress(list);
                return p.answered ? `${p.correct} / ${p.answered} right` : `${list.length} questions`;
            };
            return `<div class="hce-section">${_rows(
                _row('data-hce-mcq-cat="all"', 'Összes témakör', 'All categories', value(allMcqs)) +
                cats.map(c => _row(`data-hce-mcq-cat="${_esc(c.id)}"`, `${c.num}. ${c.titleHu}`, c.titleEn,
                    value(allMcqs.filter(q => q.category === c.id)))).join('')
            )}</div>`;
        }

        const filtered = _state.mcqCategory === 'all'
            ? allMcqs
            : allMcqs.filter(q => q.category === _state.mcqCategory);
        const prog = _mcqProgress(filtered);

        return `
            <div class="hce-section">
                <div class="hce-mcq-stats">
                    <span>${prog.answered ? `${prog.correct} / ${prog.answered} right · ` : ''}${filtered.length} questions</span>
                    <button type="button" class="hce-link-btn" data-hce-mcq-reset="1">Reset answers</button>
                </div>

                <div class="hce-mcq-list">
                    ${filtered.map((q, idx) => {
                        const chosen = _state.mcqAnswers[q.id];
                        const isAnswered = chosen !== undefined;
                        return `
                            <div class="hce-mcq-card${isAnswered ? (chosen === q.correct ? ' is-correct' : ' is-wrong') : ''}">
                                <div class="hce-mcq-meta">
                                    <span class="hce-mcq-num">Question ${idx + 1}</span>
                                    ${_state.mcqCategory === 'all' ? _categoryBadge(q.category) : ''}
                                </div>
                                <p class="hce-mcq-q" lang="hu">${_esc(q.question)}</p>
                                <div class="hce-mcq-options" lang="hu">
                                    ${(q.options || []).map((opt, oi) => {
                                        let cls = 'hce-mcq-opt';
                                        if (isAnswered) {
                                            if (oi === q.correct) cls += ' is-right-opt';
                                            else if (oi === chosen) cls += ' is-wrong-opt';
                                        }
                                        return `
                                            <button type="button"
                                                    class="${cls}"
                                                    data-hce-mcq-id="${_esc(q.id)}"
                                                    data-hce-mcq-opt="${oi}"
                                                    ${isAnswered ? 'disabled' : ''}>
                                                ${_esc(opt)}
                                            </button>
                                        `;
                                    }).join('')}
                                </div>
                                ${isAnswered && q.explanation ? `
                                    <div class="hce-mcq-exp">
                                        <strong>Magyarázat:</strong> ${_esc(q.explanation)}
                                    </div>
                                ` : ''}
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    function _renderMatchingTab() {
        // Pick a mode.
        if (!_state.matchOpen) {
            return `<div class="hce-section">${_rows(MATCH_MODES.map(m => {
                const set = (_data.matchingSets && _data.matchingSets[m.id]) || {};
                return _row(`data-hce-match-mode="${m.id}"`, m.hu, set.title || m.en, '');
            }).join(''))}</div>`;
        }

        const totalInRound = _state.matchRoundPairs.length;
        const solvedCount = Object.keys(_state.matchSolvedIds).length;

        return `
            <div class="hce-section">
                <div class="hce-match-head">
                    <span class="hce-match-progress">${solvedCount} / ${totalInRound} matched</span>
                    <button type="button" class="hce-link-btn" data-hce-match-shuffle="1">New round ↻</button>
                </div>

                ${solvedCount === totalInRound && totalInRound > 0 ? `
                    <div class="hce-match-banner">
                        All ${totalInRound} pairs matched. Start a new round to practise another batch.
                    </div>
                ` : ''}

                <div class="hce-match-board">
                    <div class="hce-match-col">
                        <div class="hce-match-col-title">Select an item</div>
                        ${_state.matchLeftOrder.map(item => {
                            const solved = !!_state.matchSolvedIds[item.id];
                            const selected = _state.matchSelectedLeft === item.id;
                            return `
                                <button type="button"
                                        class="hce-match-tile${solved ? ' is-solved' : ''}${selected ? ' is-selected' : ''}"
                                        data-hce-left="${item.id}"
                                        ${solved ? 'disabled' : ''}>
                                    ${_esc(item.left)}
                                </button>
                            `;
                        }).join('')}
                    </div>
                    <div class="hce-match-col">
                        <div class="hce-match-col-title">Then its pair</div>
                        ${_state.matchRightOrder.map(item => {
                            const solved = !!_state.matchSolvedIds[item.id];
                            const wrong = _state.matchWrongId === item.id;
                            return `
                                <button type="button"
                                        class="hce-match-tile${solved ? ' is-solved' : ''}${wrong ? ' is-wrong' : ''}"
                                        lang="hu"
                                        data-hce-right="${item.id}"
                                        ${solved ? 'disabled' : ''}>
                                    ${_esc(item.right)}
                                </button>
                            `;
                        }).join('')}
                    </div>
                </div>
            </div>
        `;
    }

    function _stopTimer() {
        if (_state.timerInterval) {
            clearInterval(_state.timerInterval);
            _state.timerInterval = null;
        }
    }

    function _ensureVisibilityHandler() {
        if (_visHandler || typeof document === 'undefined' || !document.addEventListener) return;
        _visHandler = () => {
            if (document.hidden) {
                if (_state.timerInterval) {
                    _stopTimer();
                    _pausedByVisibility = true;
                }
            } else if (_pausedByVisibility && _state.mockOpen && !_state.mockSubmitted && _state.timerEnabled && _state.timerRemaining > 0) {
                _pausedByVisibility = false;
                _resumeTimer(_container, _options);
            }
        };
        document.addEventListener('visibilitychange', _visHandler);
    }

    function _detachVisibilityHandler() {
        if (_visHandler && typeof document !== 'undefined' && document.removeEventListener) {
            document.removeEventListener('visibilitychange', _visHandler);
            _visHandler = null;
        }
        _pausedByVisibility = false;
    }

    function _formatTime(sec) {
        const s = Math.max(0, sec | 0);
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }

    function _updateTimerDisplay(container) {
        const badge = container.querySelector('#hce-timer-display');
        if (badge) {
            badge.textContent = _formatTime(_state.timerRemaining);
            if (_state.timerRemaining < 300) {
                badge.classList.add('is-warning');
            } else {
                badge.classList.remove('is-warning');
            }
        }
    }

    function _normAnswer(str) {
        return String(str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function _isMockQuestionCorrect(q, ans) {
        if (!q) return false;
        if (q.type === 'short-answer') {
            const norm = _normAnswer(ans);
            if (!norm) return false;
            const req = Array.isArray(q.requiredKeywords) ? q.requiredKeywords : [];
            if (req.length > 0) {
                return req.every(kw => norm.includes(_normAnswer(kw)));
            }
            const acc = Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [];
            return acc.some(a => norm === _normAnswer(a));
        }
        return ans === q.correct;
    }

    function _recordMockResult() {
        const exam = (_data && _data.mockExams || []).find(m => m.id === _state.activeMockId) || (_data && _data.mockExams || [])[0];
        if (!exam) return;
        let pts = 0;
        (exam.questions || []).forEach((q, idx) => {
            if (_isMockQuestionCorrect(q, _state.mockAnswers[idx])) pts += (q.points || 2);
        });
        _saveMockScore(exam.id, pts, _data.maxPoints || 30, pts >= (_data.passThresholdPoints || 16));
    }

    function _resumeTimer(container, options) {
        _stopTimer();
        _ensureVisibilityHandler();
        _state.timerInterval = setInterval(() => {
            _state.timerRemaining--;
            if (_state.timerRemaining <= 0) {
                _stopTimer();
                _state.mockSubmitted = true;
                _recordMockResult();
                _paint(container, options);
            } else {
                _updateTimerDisplay(container);
            }
        }, 1000);
    }

    function _startTimer(container, options) {
        _stopTimer();
        _pausedByVisibility = false;
        const mins = (_data && _data.officialDurationMinutes) || 60;
        _state.timerRemaining = mins * 60;
        _resumeTimer(container, options);
    }

    function _renderMocksTab() {
        const mocks = _data.mockExams || [];
        const saved = (_loadSavedProgress().mocks) || {};
        const maxPoints = _data.maxPoints || 30;
        const passMark = _data.passThresholdPoints || 16;
        const durationMins = _data.officialDurationMinutes || 60;

        // Pick a mock exam.
        if (!_state.mockOpen) {
            return `<div class="hce-section">
                <p class="hce-section-desc">Each mock has 12 questions (MCQ + short written answers, ${maxPoints} points, ${durationMins} min official limit); the pass mark is ${passMark}.</p>
                ${_rows(mocks.map(m => {
                    const prev = saved[m.id];
                    return _row(`data-hce-mock-id="${_esc(m.id)}"`, m.title,
                        `${(m.questions || []).length} questions · ${maxPoints} points · ${durationMins} min`,
                        prev ? `Best ${prev.points}${prev.passed ? ', passed' : ''}` : 'Not taken');
                }).join(''))}
            </div>`;
        }

        const exam = mocks.find(m => m.id === _state.activeMockId) || mocks[0];
        if (!exam) return '';
        const questions = exam.questions || [];
        let earnedPoints = 0;
        if (_state.mockSubmitted) {
            questions.forEach((q, idx) => {
                if (_isMockQuestionCorrect(q, _state.mockAnswers[idx])) earnedPoints += (q.points || 2);
            });
        }
        const passed = earnedPoints >= passMark;
        const answeredCount = questions.filter((q, idx) => {
            const v = _state.mockAnswers[idx];
            return q.type === 'short-answer' ? Boolean(String(v || '').trim()) : v !== undefined;
        }).length;

        const hasShortAnswer = questions.some(q => q.type === 'short-answer');
        const diacriticsHtml = (!_state.mockSubmitted && hasShortAnswer && typeof UI !== 'undefined' && typeof UI.diacriticsBarHtml === 'function')
            ? UI.diacriticsBarHtml('.hce-short-input')
            : '';

        return `
            <div class="hce-section">
                ${!_state.mockSubmitted ? `
                    <div class="hce-section-controls">
                        <span class="hce-section-desc hce-section-desc--inline">Answered: ${answeredCount} / ${questions.length} · Official limit: ${durationMins} min</span>
                        <div class="hce-timer-wrap">
                            ${_state.timerEnabled ? `
                                <span class="hce-points-badge"><span id="hce-timer-display">${_formatTime(_state.timerRemaining)}</span></span>
                                <button type="button" class="hce-link-btn" data-hce-timer-toggle="0">Hide timer</button>
                            ` : `
                                <button type="button" class="hce-secondary-btn hce-timer-btn" data-hce-timer-toggle="1">Start ${durationMins}m timer</button>
                            `}
                        </div>
                    </div>
                    ${diacriticsHtml}
                ` : ''}
                ${_state.mockSubmitted ? `
                    <div class="hce-mock-result ${passed ? 'is-pass' : 'is-fail'}">
                        <h4 class="hce-mock-result-title">
                            ${passed ? 'Sikeres vizsga' : 'Ismétlés javasolt'}
                            — ${earnedPoints} / ${maxPoints} pont
                        </h4>
                        <p>${passed ? 'You passed.' : `Below the ${passMark}-point pass mark.`} The official requirement is at least ${passMark} of ${maxPoints} points across the six categories within ${durationMins} minutes.</p>
                        <button type="button" class="hce-secondary-btn" data-hce-mock-retry="1">Retake this mock exam</button>
                    </div>
                ` : ''}

                <div class="hce-mcq-list">
                    ${questions.map((q, idx) => {
                        const chosen = _state.mockAnswers[idx];
                        const isRight = _state.mockSubmitted && _isMockQuestionCorrect(q, chosen);
                        if (q.type === 'short-answer') {
                            return `
                                <div class="hce-mcq-card${_state.mockSubmitted ? (isRight ? ' is-correct' : ' is-wrong') : ''}">
                                    <div class="hce-mcq-meta">
                                        ${_categoryBadge(q.category)}
                                        <span class="hce-points-badge">${q.points || 2} pont · Rövid írásos válasz</span>
                                    </div>
                                    <p class="hce-mcq-q" lang="hu">${_esc(q.question)}</p>
                                    <input type="text"
                                           class="hce-short-input"
                                           lang="hu"
                                           aria-label="${_esc(q.question)}"
                                           data-hce-mock-input="${idx}"
                                           value="${_esc(typeof chosen === 'string' ? chosen : '')}"
                                           placeholder="${_esc(q.placeholder || 'Írja be a választ magyarul...')}"
                                           ${_state.mockSubmitted ? 'disabled' : ''}>
                                    ${_state.mockSubmitted ? `
                                        <div class="hce-expected-answer" lang="hu">
                                            <strong>Elvárt válasz:</strong> ${_esc(q.modelAnswer || (q.requiredKeywords || []).join(', '))}
                                        </div>
                                    ` : ''}
                                </div>
                            `;
                        }
                        return `
                            <div class="hce-mcq-card${_state.mockSubmitted ? (isRight ? ' is-correct' : ' is-wrong') : ''}">
                                <div class="hce-mcq-meta">
                                    ${_categoryBadge(q.category)}
                                    <span class="hce-points-badge">${q.points || 2} pont</span>
                                </div>
                                <p class="hce-mcq-q" lang="hu">${_esc(q.question)}</p>
                                <div class="hce-mcq-options" lang="hu">
                                    ${(q.options || []).map((opt, oi) => {
                                        let cls = 'hce-mcq-opt';
                                        if (!_state.mockSubmitted && chosen === oi) cls += ' is-selected-opt';
                                        if (_state.mockSubmitted) {
                                            if (oi === q.correct) cls += ' is-right-opt';
                                            else if (oi === chosen) cls += ' is-wrong-opt';
                                        }
                                        return `
                                            <button type="button"
                                                    class="${cls}"
                                                    data-hce-mock-q="${idx}"
                                                    data-hce-mock-opt="${oi}"
                                                    ${_state.mockSubmitted ? 'disabled' : ''}>
                                                ${_esc(opt)}
                                            </button>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>

                ${!_state.mockSubmitted ? `
                    <div class="hce-mock-submit-bar">
                        <button type="button" class="hce-primary-btn" data-hce-mock-submit="1">
                            Submit and see my score
                        </button>
                    </div>
                ` : ''}
            </div>
        `;
    }

    function _renderBody() {
        switch (_state.tab) {
            case 'categories': return _renderCategoriesTab();
            case 'vocab': return _renderVocabTab();
            case 'mcq': return _renderMcqTab();
            case 'matching': return _renderMatchingTab();
            case 'mocks': return _renderMocksTab();
            default: return _renderHub();
        }
    }

    // Closes whatever item is open in the current section, back to its list.
    function _closeItem() {
        _stopTimer();
        _state.selectedCategory = null;
        _state.mcqOpen = false;
        _state.matchOpen = false;
        _state.mockOpen = false;
    }

    // Repaint after moving between screens, and start at the top.
    function _go(container, options) {
        _paint(container, options);
        if (typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, 0);
    }

    function _wireEvents(container, options) {
        if (container.dataset.hceWired) return;
        container.dataset.hceWired = '1';

        container.addEventListener('input', e => {
            const inp = e.target.closest('[data-hce-mock-input]');
            if (inp && !_state.mockSubmitted) {
                const qIdx = Number(inp.getAttribute('data-hce-mock-input'));
                _state.mockAnswers[qIdx] = inp.value;
            }
        });

        container.addEventListener('click', e => {
            const backBtn = e.target.closest('[data-hce-back]');
            if (backBtn) {
                const kind = backBtn.getAttribute('data-hce-back');
                if (kind === 'exit') {
                    _stopTimer();
                    if (options && typeof options.onBack === 'function') options.onBack();
                    return;
                }
                if (kind === 'hub') {
                    _stopTimer();
                    _state.tab = null;
                } else {
                    _closeItem();
                }
                _go(container, options);
                return;
            }

            const tabBtn = e.target.closest('[data-hce-tab]');
            if (tabBtn) {
                _state.tab = tabBtn.getAttribute('data-hce-tab');
                _closeItem();
                _go(container, options);
                return;
            }

            const catBtn = e.target.closest('[data-hce-cat]');
            if (catBtn) {
                _state.selectedCategory = catBtn.getAttribute('data-hce-cat');
                _go(container, options);
                return;
            }

            if (e.target.closest('[data-hce-toggle-en]')) {
                _state.showEnglishAll = !_state.showEnglishAll;
                _paint(container, options);
                return;
            }

            const practiceCatBtn = e.target.closest('[data-hce-practice-cat]');
            if (practiceCatBtn) {
                _state.mcqCategory = practiceCatBtn.getAttribute('data-hce-practice-cat');
                _state.mcqOpen = true;
                _state.tab = 'mcq';
                _go(container, options);
                return;
            }

            const mcqCatBtn = e.target.closest('[data-hce-mcq-cat]');
            if (mcqCatBtn) {
                _state.mcqCategory = mcqCatBtn.getAttribute('data-hce-mcq-cat');
                _state.mcqOpen = true;
                _go(container, options);
                return;
            }

            if (e.target.closest('[data-hce-mcq-reset]')) {
                _state.mcqAnswers = {};
                _shuffleAllMcqs();
                _paint(container, options);
                return;
            }

            const mcqOptBtn = e.target.closest('[data-hce-mcq-opt]');
            if (mcqOptBtn) {
                const qId = mcqOptBtn.getAttribute('data-hce-mcq-id');
                const optIdx = Number(mcqOptBtn.getAttribute('data-hce-mcq-opt'));
                _state.mcqAnswers[qId] = optIdx;
                _paint(container, options);
                return;
            }

            const matchModeBtn = e.target.closest('[data-hce-match-mode]');
            if (matchModeBtn) {
                _state.matchMode = matchModeBtn.getAttribute('data-hce-match-mode');
                _state.matchOpen = true;
                _initMatchRound();
                _go(container, options);
                return;
            }

            if (e.target.closest('[data-hce-match-shuffle]')) {
                _initMatchRound();
                _paint(container, options);
                return;
            }

            const leftTile = e.target.closest('[data-hce-left]');
            if (leftTile) {
                const id = leftTile.getAttribute('data-hce-left');
                _state.matchSelectedLeft = (_state.matchSelectedLeft === id) ? null : id;
                _paint(container, options);
                return;
            }

            const rightTile = e.target.closest('[data-hce-right]');
            if (rightTile && _state.matchSelectedLeft) {
                const rightId = rightTile.getAttribute('data-hce-right');
                if (rightId === _state.matchSelectedLeft) {
                    _state.matchSolvedIds[rightId] = true;
                    _state.matchSelectedLeft = null;
                    _state.matchWrongId = null;
                } else {
                    _state.matchSelectedLeft = null;
                    _state.matchWrongId = rightId;
                    if (_wrongMatchTimer) clearTimeout(_wrongMatchTimer);
                    _wrongMatchTimer = setTimeout(() => {
                        _wrongMatchTimer = null;
                        _state.matchWrongId = null;
                        if (_container && _state.tab === 'matching' && _state.matchOpen) _paint(_container, _options);
                    }, 500);
                }
                _paint(container, options);
                return;
            }

            const mockPickBtn = e.target.closest('[data-hce-mock-id]');
            if (mockPickBtn) {
                _state.activeMockId = mockPickBtn.getAttribute('data-hce-mock-id');
                _state.mockAnswers = {};
                _state.mockSubmitted = false;
                _state.mockOpen = true;
                _shuffleMockExam(_state.activeMockId);
                if (_state.timerEnabled) {
                    _startTimer(container, options);
                } else {
                    _stopTimer();
                    _state.timerRemaining = ((_data && _data.officialDurationMinutes) || 60) * 60;
                }
                _go(container, options);
                return;
            }

            const timerToggleBtn = e.target.closest('[data-hce-timer-toggle]');
            if (timerToggleBtn) {
                const enable = timerToggleBtn.getAttribute('data-hce-timer-toggle') === '1';
                _state.timerEnabled = enable;
                if (enable) {
                    _startTimer(container, options);
                } else {
                    _stopTimer();
                }
                _paint(container, options);
                return;
            }

            const mockOptBtn = e.target.closest('[data-hce-mock-opt]');
            if (mockOptBtn && !_state.mockSubmitted) {
                const qIdx = Number(mockOptBtn.getAttribute('data-hce-mock-q'));
                const optIdx = Number(mockOptBtn.getAttribute('data-hce-mock-opt'));
                _state.mockAnswers[qIdx] = optIdx;
                _paint(container, options);
                return;
            }

            if (e.target.closest('[data-hce-mock-submit]')) {
                _stopTimer();
                _state.mockSubmitted = true;
                _recordMockResult();
                _paint(container, options);
                return;
            }

            if (e.target.closest('[data-hce-mock-retry]')) {
                _state.mockAnswers = {};
                _state.mockSubmitted = false;
                _shuffleMockExam(_state.activeMockId);
                if (_state.timerEnabled) {
                    _startTimer(container, options);
                } else {
                    _stopTimer();
                }
                _paint(container, options);
            }
        });
    }

    function _paint(container, options) {
        if (!_data) return;
        container.innerHTML = `
            <div class="hce-root">
                ${_renderHeader(options)}
                ${_renderBody()}
            </div>
        `;
    }

    async function render(container, options) {
        if (!container) return;
        _container = container;
        _options = options || null;
        container.innerHTML = '<p class="text-muted level-empty">Loading Hungarian Cultural Exam…</p>';
        try {
            await _loadData();
            _state.tab = null;
            _closeItem();
            _wireEvents(container, options);
            _paint(container, options);
        } catch (err) {
            console.error('HuCulturalExam render failed:', err);
            const offlineMsg = (typeof navigator !== 'undefined' && navigator.onLine === false)
                ? 'Offline. The Hungarian Cultural Exam is not cached yet.'
                : 'Could not load the Hungarian Cultural Exam module.';
            container.innerHTML = `
                <div class="cefr-offline-box" role="status">
                    <p>${_esc(offlineMsg)}</p>
                    <button type="button" class="hce-primary-btn" data-hce-retry="1">Retry</button>
                </div>
            `;
            const retryBtn = container.querySelector('[data-hce-retry]');
            if (retryBtn) retryBtn.addEventListener('click', () => render(container, options));
        }
    }

    function handleBack() {
        if (!_container) return false;
        if (_itemOpen()) {
            _closeItem();
            _go(_container, _options);
            return true;
        }
        if (_state.tab) {
            _stopTimer();
            _state.tab = null;
            _go(_container, _options);
            return true;
        }
        return false;
    }

    function stop() {
        _stopTimer();
        _detachVisibilityHandler();
        if (_wrongMatchTimer) {
            clearTimeout(_wrongMatchTimer);
            _wrongMatchTimer = null;
        }
    }

    return {
        render,
        stop,
        handleBack
    };
})();
