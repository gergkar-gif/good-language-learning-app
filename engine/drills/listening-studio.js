// ============================================
// LISTENING STUDIO
// ============================================
// Complete CEFR aural hub for Parlour:
//
// 1. Listening Comprehension (CEFR Passage Exam Lab):
//    - Multi-speaker dialogues, announcements, and narrative passages.
//    - Authentic CEFR two-pass protocol (Pass 1 -> 15s intermission pause -> Pass 2).
//    - Real-time turn highlighting and speech synthesis via ParlourTTS with character voices.
//    - Single-choice (listening-mc) and True/False/Not Stated (true-false-not-stated).
//    - Interactive full audio transcript with per-turn audio replay & translation toggle.
//    - Deep pedagogical review with highlighted evidence quotes and explanations.
//
// 2. Decoding Drills (Sentence Drills):
//    - Rapid aural decoding drills embedded from ListeningDriller:
//      Listen -> Meaning, Listen -> Spanish, Listen -> Type, Listen -> Missing word.
//    - Timed and count modes, level filters, dual-track support.

const ListeningStudio = (function () {
    'use strict';

    const STUDIO_TAB = {
        COMPREHENSION: 'comprehension',
        DECODING: 'decoding',
        MUSIC: 'music',
        VIDEO: 'video'
    };

    const PHASE = {
        PICKER: 'picker',
        PREVIEW: 'preview',
        SESSION: 'session',
        RESULTS: 'results'
    };

    let _container = null;
    let _activeStudioTab = STUDIO_TAB.COMPREHENSION;
    let _subOptions = null;

    // ---- Comprehension State ----
    let _phase = PHASE.PICKER;
    let _tasksData = null;
    let _loadedLang = null;
    let _levelFilter = 'all';
    let _selectedTask = null;
    let _userAnswers = {};

    // Audio Playback State
    let _currentPass = 1; // 1 or 2
    let _isPlaying = false;
    let _currentTurnIndex = -1;
    let _turnTimer = null;
    let _intermissionTimer = null;
    let _countdownSeconds = 0;
    let _playbackSpeed = 1.0;
    let _showTranscriptInResults = true;
    let _showEnglishTranslations = false;
    let _renderGen = 0;
    let _optionOrder = {};

    function _esc(text) {
        if (typeof UI !== 'undefined' && UI.escape) return UI.escape(text);
        const d = document.createElement('div');
        d.textContent = String(text == null ? '' : text);
        return d.innerHTML;
    }

    function _targetLangAttr() {
        const base = (typeof Lang !== 'undefined' && Lang.baseCode)
            ? Lang.baseCode()
            : String((typeof Lang !== 'undefined' && Lang.code) ? Lang.code() : 'es').toLowerCase().split('-')[0];
        return _esc(base || 'es');
    }

    function _shuffledIndices(n) {
        const idx = Array.from({ length: n }, (_, i) => i);
        for (let i = idx.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [idx[i], idx[j]] = [idx[j], idx[i]];
        }
        return idx;
    }

    function _prepareTaskOptionOrder(task) {
        _optionOrder = {};
        if (!task || !Array.isArray(task.questions)) return;
        task.questions.forEach(q => {
            if (q && q.type === 'listening-mc' && Array.isArray(q.options) && q.options.length > 1) {
                _optionOrder[q.id] = _shuffledIndices(q.options.length);
            }
        });
    }

    function _displayOptions(q) {
        const opts = (q && Array.isArray(q.options)) ? q.options : [];
        const order = (_optionOrder[q.id] && _optionOrder[q.id].length === opts.length)
            ? _optionOrder[q.id]
            : opts.map((_, i) => i);
        return order.map(origIdx => ({ origIdx, text: opts[origIdx] }));
    }

    function _audioUnavailableNoticeHtml() {
        if (typeof ParlourTTS === 'undefined' || typeof ParlourTTS.available !== 'function' || ParlourTTS.available()) {
            return '';
        }
        const courseName = (typeof Lang !== 'undefined' && Lang.name) ? Lang.name() : 'course';
        return `<div class="ls-offline-audio-notice" role="alert">Audio is unavailable right now — you are offline and this device has no ${_esc(courseName)} voice installed. Reconnect to play the recording.</div>`;
    }

    function _getTfnsLabels(lang) {
        if (typeof Lang !== 'undefined' && Lang.examLabels) {
            const labels = Lang.examLabels(lang);
            if (labels && labels.trueFalseNotStated) return labels.trueFalseNotStated;
        }
        return ['Verdadero', 'Falso', 'No se menciona'];
    }

    // ----------------------------------------
    // DATA LOADING
    // ----------------------------------------
    async function _loadTasks() {
        const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        if (_tasksData && _loadedLang === lang) return _tasksData;

        let tasks = [];

        // 1. Try loading from content/<lang>/listening-tasks.json
        if (typeof Content !== 'undefined' && typeof Lang !== 'undefined' && Lang.content) {
            try {
                const data = await Content.json(Lang.content('listening-tasks.json'));
                if (data && Array.isArray(data.tasks)) {
                    tasks = tasks.concat(data.tasks);
                }
            } catch (e) {
                // Ignore missing file
            }
        }

        // 2. Scan level tests for listeningSection (a1, a2, b1, b2, c1)
        const testLevels = ['a1', 'a2', 'b1', 'b2', 'c1'];
        if (typeof Content !== 'undefined' && typeof Lang !== 'undefined' && Lang.content) {
            for (const lvl of testLevels) {
                try {
                    const testData = await Content.json(Lang.content(`tests/${lvl}-test.json`));
                    if (testData && testData.listeningSection) {
                        const ls = testData.listeningSection;
                        const taskId = ls.id || `test-${lvl}`;
                        if (!tasks.some(t => t.id === taskId)) {
                            tasks.push({
                                id: taskId,
                                level: (testData.level || lvl).toUpperCase(),
                                title: ls.title || `${(testData.level || lvl).toUpperCase()} Level Test Passage`,
                                topic: ls.topic || 'Official Assessment',
                                format: (ls.audio && ls.audio.turns && ls.audio.turns.length > 2) ? 'dialogue' : 'announcement',
                                context: ls.context || '',
                                previewSeconds: ls.previewSeconds || 30,
                                audio: ls.audio,
                                questions: ls.questions || [],
                                source: `Level Test ${(testData.level || lvl).toUpperCase()}`
                            });
                        }
                    }
                } catch (e) {
                    // Ignore missing test file
                }
            }
        }

        // 3. Fallback built-in tasks if none loaded
        if (tasks.length === 0) {
            tasks = _getFallbackTasks(lang);
        }

        _tasksData = tasks;
        _loadedLang = lang;
        return _tasksData;
    }

    function _getFallbackTasks(lang) {
        const base = String(lang || 'es').toLowerCase().split('-')[0];
        if (base === 'hu') {
            return [
                {
                    id: 'ls-hu-fallback-01',
                    level: 'A1',
                    title: 'A kávézóban',
                    topic: 'Rendelés és mindennapi helyzetek',
                    format: 'dialogue',
                    context: 'Egy budapesti kávézóban Anna rendel a pincértől.',
                    previewSeconds: 30,
                    audio: {
                        turns: [
                            { speaker: 'Pincér', gender: 'male', text: 'Jó napot kívánok! Mit hozhatok Önnek?', textEn: 'Good day! What can I bring you?' },
                            { speaker: 'Anna', gender: 'female', text: 'Jó napot! Egy kapucsínót és egy szénsavmentes ásványvizet kérek szépen.', textEn: 'Good day! A cappuccino and a still mineral water, please.' },
                            { speaker: 'Pincér', gender: 'male', text: 'Rendben van. Cukorral kéri a kávét?', textEn: 'All right. Would you like the coffee with sugar?' },
                            { speaker: 'Anna', gender: 'female', text: 'Cukor nélkül, köszönöm. És egy szelet túrós rétest is kérek.', textEn: 'Without sugar, thank you. And a slice of strudel please.' },
                            { speaker: 'Pincér', gender: 'male', text: 'Összesen kétezer-négyszáz forint lesz. Kártyával vagy készpénzzel fizet?', textEn: 'Total will be 2400 forints. Card or cash?' },
                            { speaker: 'Anna', gender: 'female', text: 'Kártyával fizetek, köszönöm.', textEn: 'I pay by card, thank you.' }
                        ]
                    },
                    questions: [
                        {
                            id: 'q1',
                            type: 'listening-mc',
                            question: 'Mit rendel Anna inni?',
                            options: ['Egy kapucsínót és szénsavmentes ásványvizet', 'Egy fekete teát', 'Egy pohár bort'],
                            correct: 0,
                            evidence: 'Egy kapucsínót és egy szénsavmentes ásványvizet kérek szépen.',
                            explanation: 'Anna egy kapucsínót és szénsavmentes vizet rendel.'
                        },
                        {
                            id: 'q2',
                            type: 'listening-mc',
                            question: 'Hogyan kéri Anna a kávét?',
                            options: ['Cukor nélkül', 'Sok cukorral', 'Tejszínnel'],
                            correct: 0,
                            evidence: 'Cukor nélkül, köszönöm.',
                            explanation: 'Anna egyértelműen kijelenti, hogy cukor nélkül kéri.'
                        },
                        {
                            id: 'q3',
                            type: 'listening-mc',
                            question: 'Milyen süteményt kér a vendég?',
                            options: ['Egy szelet túrós rétest', 'Egy almás pitét', 'Egy csokitortát'],
                            correct: 0,
                            evidence: 'És egy szelet túrós rétest is kérek.',
                            explanation: 'Anna túrós rétest választ.'
                        }
                    ]
                }
            ];
        }

        if (base === 'fr') {
            return [
                {
                    id: 'ls-fr-fallback-01',
                    level: 'A1',
                    title: 'À la boulangerie',
                    topic: 'Commander son petit-déjeuner',
                    format: 'dialogue',
                    context: 'Dans une boulangerie parisienne, Marc commande du pain et des viennoiseries.',
                    previewSeconds: 30,
                    audio: {
                        turns: [
                            { speaker: 'Boulangère', gender: 'female', text: 'Bonjour monsieur ! Qu\'est-ce qui vous ferait plaisir aujourd\'hui ?', textEn: 'Good morning sir! What would you like today?' },
                            { speaker: 'Marc', gender: 'male', text: 'Bonjour madame. Une baguette tradition et deux croissants, s\'il vous plaît.', textEn: 'Good morning ma\'am. One tradition baguette and two croissants, please.' },
                            { speaker: 'Boulangère', gender: 'female', text: 'Très bien. Et avec ceci ? Nos tartes aux pommes sortent du four.', textEn: 'Very well. And with that? Our apple tarts are coming out of the oven.' },
                            { speaker: 'Marc', gender: 'male', text: 'Une part de tarte aux pommes, s\'il vous plaît. Combien cela fait-il ?', textEn: 'A slice of apple tart, please. How much is that?' },
                            { speaker: 'Boulangère', gender: 'female', text: 'Cela vous fera six euros et quatre-vingts centimes.', textEn: 'That will be six euros and eighty cents.' },
                            { speaker: 'Marc', gender: 'male', text: 'Voilà un billet de dix euros. Gardez la monnaie !', textEn: 'Here is a ten euro note. Keep the change!' },
                            { speaker: 'Boulangère', gender: 'female', text: 'Merci beaucoup monsieur, bonne journée !', textEn: 'Thank you very much sir, have a good day!' }
                        ]
                    },
                    questions: [
                        {
                            id: 'q1',
                            type: 'listening-mc',
                            question: 'Que commande Marc comme pain ?',
                            options: ['Une baguette tradition', 'Un pain complet', 'Un pain de mie'],
                            correct: 0,
                            evidence: 'Une baguette tradition et deux croissants, s\'il vous plaît.',
                            explanation: 'Marc demande une baguette tradition.'
                        },
                        {
                            id: 'q2',
                            type: 'listening-mc',
                            question: 'Quelle pâtisserie Marc choisit-il ?',
                            options: ['Une part de tarte aux pommes', 'Un éclair au chocolat', 'Un chausson aux pommes'],
                            correct: 0,
                            evidence: 'Une part de tarte aux pommes, s\'il vous plaît.',
                            explanation: 'Marc accepte la suggestion de tarte aux pommes de la boulangère.'
                        },
                        {
                            id: 'q3',
                            type: 'listening-mc',
                            question: 'Comment Marc paie-t-il ?',
                            options: ['Avec un billet de dix euros', 'Par carte sans contact', 'Par chèque'],
                            correct: 0,
                            evidence: 'Voilà un billet de dix euros. Gardez la monnaie !',
                            explanation: 'Marc remet un billet de dix euros et laisse la monnaie.'
                        }
                    ]
                }
            ];
        }

        if (base === 'es') {
            const isLatam = String(lang || '').toLowerCase() === 'es-latam';
            const server = isLatam ? 'Mesero' : 'Camarero';
            const city = isLatam ? 'Ciudad de México' : 'Madrid';
            const juice = isLatam ? 'jugo' : 'zumo';
            return [
            {
                id: 'ls-es-fallback-01',
                level: 'A1',
                title: 'En la cafetería',
                topic: 'Pedir comida y bebida',
                format: 'dialogue',
                context: `Vas a escuchar una conversación entre una clienta (Elena) y un ${server.toLowerCase()} en una cafetería en ${city}.`,
                previewSeconds: 30,
                audio: {
                    turns: [
                        { speaker: server, gender: 'male', text: isLatam ? '¡Hola! Buenas tardes. ¿Qué le sirvo?' : '¡Hola! Buenas tardes. ¿Qué le pongo?', textEn: 'Hello! Good afternoon. What can I get you?' },
                        { speaker: 'Elena', gender: 'female', text: 'Hola. Para mí un café con leche y una tostada con aceite y tomate, por favor.', textEn: 'Hello. For me, a white coffee and toast with olive oil and tomato, please.' },
                        { speaker: server, gender: 'male', text: 'Muy bien. ¿El café con azúcar o sin azúcar?', textEn: 'Very well. Coffee with sugar or without sugar?' },
                        { speaker: 'Elena', gender: 'female', text: 'Con azúcar, gracias. ¿Y cuánto cuesta todo?', textEn: 'With sugar, thank you. And how much is everything?' },
                        { speaker: server, gender: 'male', text: isLatam ? 'Son tres dólares con cincuenta centavos.' : 'Son tres euros con cincuenta céntimos.', textEn: isLatam ? 'It is three dollars and fifty cents.' : 'It is three euros and fifty cents.' },
                        { speaker: 'Elena', gender: 'female', text: isLatam ? 'Aquí tiene cuatro dólares. Quédese con el cambio.' : 'Aquí tiene cuatro euros. Quédese con el cambio.', textEn: isLatam ? 'Here is four dollars. Keep the change.' : 'Here is four euros. Keep the change.' },
                        { speaker: server, gender: 'male', text: 'Muchas gracias. Ahora mismo se lo traigo a la mesa tres.', textEn: 'Thank you very much. I will bring it right away to table three.' }
                    ]
                },
                questions: [
                    {
                        id: 'q1',
                        type: 'listening-mc',
                        question: '¿Qué pide Elena para desayunar?',
                        options: ['Un café con leche y una tostada', 'Un té verde y un cruasán', `Un ${juice} y un sándwich`],
                        correct: 0,
                        evidence: 'Para mí un café con leche y una tostada con aceite y tomate, por favor.',
                        explanation: 'Elena pide directamente un café con leche y una tostada.'
                    },
                    {
                        id: 'q2',
                        type: 'listening-mc',
                        question: '¿Cómo prefiere el café Elena?',
                        options: ['Con azúcar', 'Sin azúcar', 'Con hielo'],
                        correct: 0,
                        evidence: 'Con azúcar, gracias.',
                        explanation: `Elena contesta afirmativamente cuando el ${server.toLowerCase()} pregunta si desea azúcar.`
                    },
                    {
                        id: 'q3',
                        type: 'listening-mc',
                        question: '¿Cuánto cuesta el desayuno en total?',
                        options: isLatam
                            ? ['Tres dólares con cincuenta', 'Cuatro dólares', 'Dos dólares con cincuenta']
                            : ['Tres euros con cincuenta', 'Cuatro euros', 'Dos euros con cincuenta'],
                        correct: 0,
                        evidence: isLatam ? 'Son tres dólares con cincuenta centavos.' : 'Son tres euros con cincuenta céntimos.',
                        explanation: `El ${server.toLowerCase()} confirma el total de la cuenta.`
                    },
                    {
                        id: 'q4',
                        type: 'listening-mc',
                        question: '¿Dónde se sentará la clienta?',
                        options: ['En la mesa tres', 'En la barra', 'En la terraza'],
                        correct: 0,
                        evidence: 'Ahora mismo se lo traigo a la mesa tres.',
                        explanation: `El ${server.toLowerCase()} indica que le servirá el pedido en la mesa número tres.`
                    }
                ]
            }
        ];
        }

        return [];
    }

    if (typeof document !== 'undefined') {
        document.addEventListener('language-changed', () => {
            _renderGen++;
            _tasksData = null;
            _loadedLang = null;
            _selectedTask = null;
            _levelFilter = 'all';
            _phase = PHASE.PICKER;
            _userAnswers = {};
            _optionOrder = {};
            _stopAudio();
        });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && (_isPlaying || _intermissionTimer)) {
                _stopAudio();
                _updateAudioConsole();
            }
        });
    }

    // ----------------------------------------
    // AUDIO ENGINE (CEFR TWO-PASS PROTOCOL)
    // ----------------------------------------
    function _stopAudio() {
        _isPlaying = false;
        _currentTurnIndex = -1;
        if (_turnTimer) { clearTimeout(_turnTimer); _turnTimer = null; }
        if (_intermissionTimer) { clearInterval(_intermissionTimer); _intermissionTimer = null; }
        if (typeof ParlourTTS !== 'undefined' && ParlourTTS.stop) {
            ParlourTTS.stop();
        }
    }

    // TTS options for one turn. Only `gender` picks the voice: ParlourTTS's
    // `character` is a Chirp3-HD voice name (e.g. 'Charon'), not a speaker
    // name, and passing 'Camarero' there asks Google for a voice that
    // doesn't exist, so every turn failed.
    function _turnTtsOptions(turn) {
        return {
            text: turn.text,
            type: 'listening',
            gender: turn.gender || 'male'
        };
    }

    function _preloadTurns() {
        if (!_selectedTask || !_selectedTask.audio || !_selectedTask.audio.turns) return;
        if (typeof ParlourTTS === 'undefined' || !ParlourTTS.preload) return;
        _selectedTask.audio.turns.forEach(turn => ParlourTTS.preload(_turnTtsOptions(turn)));
    }

    function _startPass(passNumber) {
        if (!_selectedTask || !_selectedTask.audio || !_selectedTask.audio.turns) return;
        _stopAudio();
        _currentPass = passNumber;
        _isPlaying = true;
        _currentTurnIndex = 0;
        _preloadTurns();
        _playTurnSequence();
    }

    let _turnToken = 0;

    function _playTurnSequence() {
        if (!_isPlaying || !_selectedTask || !_selectedTask.audio || !_selectedTask.audio.turns) return;
        const turns = _selectedTask.audio.turns;

        if (_currentTurnIndex >= turns.length) {
            // End of pass
            _isPlaying = false;
            _currentTurnIndex = -1;
            if (_currentPass === 1) {
                _startIntermission();
            } else {
                _updateAudioConsole();
            }
            return;
        }

        const turn = turns[_currentTurnIndex];
        _updateAudioConsole();

        if (typeof ParlourTTS !== 'undefined' && ParlourTTS.speak) {
            const token = ++_turnToken;
            const isCurrent = () => token === _turnToken && _isPlaying;
            const advance = () => {
                if (!isCurrent()) return;
                _turnToken++; // any late callback for this turn is now stale
                if (_turnTimer) { clearTimeout(_turnTimer); _turnTimer = null; }
                _currentTurnIndex++;
                _turnTimer = setTimeout(_playTurnSequence, 450); // natural conversational pause
            };

            const started = ParlourTTS.speak(Object.assign(_turnTtsOptions(turn), {
                speed: _playbackSpeed,
                onEnded: advance
            }));

            // speak() resolves once audio has started (true) or nothing could
            // play (false). Arm the safety net only after that, so a slow
            // network fetch can't cut a turn off before it's even begun.
            Promise.resolve(started).then(ok => {
                if (!isCurrent()) return;
                if (!ok) { advance(); return; }
                const estMs = Math.max(2500, turn.text.length * 110) / _playbackSpeed;
                _turnTimer = setTimeout(advance, estMs + 4000);
            }, () => advance());
        } else {
            // Fallback if no TTS
            _turnTimer = setTimeout(() => {
                _currentTurnIndex++;
                _playTurnSequence();
            }, 3000);
        }
    }

    function _startIntermission() {
        _countdownSeconds = 15;
        _updateAudioConsole();

        _intermissionTimer = setInterval(() => {
            _countdownSeconds--;
            if (_countdownSeconds <= 0) {
                clearInterval(_intermissionTimer);
                _intermissionTimer = null;
                _startPass(2);
            } else {
                _updateAudioConsole();
            }
        }, 1000);
    }

    function _skipIntermission() {
        if (_intermissionTimer) {
            clearInterval(_intermissionTimer);
            _intermissionTimer = null;
        }
        _startPass(2);
    }

    function _playSingleTurn(turnIndex) {
        if (!_selectedTask || !_selectedTask.audio || !_selectedTask.audio.turns) return;
        const turn = _selectedTask.audio.turns[turnIndex];
        if (!turn) return;

        if (typeof ParlourTTS !== 'undefined' && ParlourTTS.speak) {
            ParlourTTS.speak(Object.assign(_turnTtsOptions(turn), { speed: _playbackSpeed }));
        }
    }

    // ----------------------------------------
    // STUDIO SHELL RENDERER
    // ----------------------------------------
    function _renderStudioShell() {
        if (!_container) return;

        _container.innerHTML = `
            <div class="sp-studio-wrap ls-studio-wrap">
                <div class="sp-studio-nav ls-studio-nav" role="tablist" aria-label="Listening Studio modes">
                    <button type="button" class="sp-studio-tab ${_activeStudioTab === STUDIO_TAB.COMPREHENSION ? 'active' : ''}" data-studio-tab="comprehension" role="tab" aria-selected="${_activeStudioTab === STUDIO_TAB.COMPREHENSION}">
                        <span class="sp-tab-full">Exam</span><span class="sp-tab-short">Exam</span>
                    </button>
                    <button type="button" class="sp-studio-tab ${_activeStudioTab === STUDIO_TAB.DECODING ? 'active' : ''}" data-studio-tab="decoding" role="tab" aria-selected="${_activeStudioTab === STUDIO_TAB.DECODING}">
                        <span class="sp-tab-full">Ear Training</span><span class="sp-tab-short">Ear</span>
                    </button>
                    <button type="button" class="sp-studio-tab ${_activeStudioTab === STUDIO_TAB.MUSIC ? 'active' : ''}" data-studio-tab="music" role="tab" aria-selected="${_activeStudioTab === STUDIO_TAB.MUSIC}">
                        <span class="sp-tab-full">Music</span><span class="sp-tab-short">Music</span>
                    </button>
                    <button type="button" class="sp-studio-tab ${_activeStudioTab === STUDIO_TAB.VIDEO ? 'active' : ''}" data-studio-tab="video" role="tab" aria-selected="${_activeStudioTab === STUDIO_TAB.VIDEO}">
                        <span class="sp-tab-full">Video</span><span class="sp-tab-short">Video</span>
                    </button>
                </div>
                <div class="sp-studio-body ls-studio-body" id="ls-studio-mount"></div>
            </div>
        `;

        _container.querySelectorAll('[data-studio-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-studio-tab');
                if (target === _activeStudioTab) return;
                stop();
                _activeStudioTab = target;
                _subOptions = null;
                _renderStudioShell();
            });
        });

        _renderActiveTab();
    }

    function _renderActiveTab() {
        const mount = document.getElementById('ls-studio-mount');
        if (!mount) return;

        if (_activeStudioTab === STUDIO_TAB.VIDEO) {
            if (typeof VideoDriller !== 'undefined') {
                VideoDriller.render(mount, _subOptions);
            } else {
                mount.innerHTML = '<div class="gd-loading">Loading Video Studio…</div>';
            }
        } else if (_activeStudioTab === STUDIO_TAB.MUSIC) {
            if (typeof MusicDriller !== 'undefined') {
                MusicDriller.render(mount, _subOptions);
            } else {
                mount.innerHTML = '<div class="gd-loading">Loading Music Studio…</div>';
            }
        } else if (_activeStudioTab === STUDIO_TAB.DECODING) {
            if (typeof ListeningDriller !== 'undefined') {
                ListeningDriller.render(mount, _subOptions);
            } else {
                mount.innerHTML = '<div class="gd-loading">Loading Train Your Ear…</div>';
            }
        } else {
            _renderComprehension(mount);
        }
    }

    // ----------------------------------------
    // COMPREHENSION VIEWS
    // ----------------------------------------
    async function _renderComprehension(mount) {
        if (_phase === PHASE.PICKER) {
            await _renderTaskPicker(mount);
        } else if (_phase === PHASE.PREVIEW) {
            _renderTaskPreview(mount);
        } else if (_phase === PHASE.SESSION) {
            _renderActiveSession(mount);
        } else if (_phase === PHASE.RESULTS) {
            _renderResults(mount);
        }
    }

    // 1. Task Picker Screen
    async function _renderTaskPicker(mount) {
        const gen = ++_renderGen;
        mount.innerHTML = '<div class="gd-loading">Loading listening passages…</div>';
        const tasks = await _loadTasks();
        if (gen !== _renderGen) return;

        const tLang = _targetLangAttr();
        const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
        const availableLevels = Array.from(new Set(tasks.map(t => t.level).filter(Boolean)))
            .sort((a, b) => CEFR_ORDER.indexOf(a) - CEFR_ORDER.indexOf(b));

        const filteredTasks = _levelFilter === 'all'
            ? tasks
            : tasks.filter(t => t.level === _levelFilter);

        mount.innerHTML = `
            <div class="sp-driller-wrap sp-studio-body">
                <div class="sp-setup-head">
                    <h2 class="sp-setup-title">Exam-Style Listening Studio</h2>
                    <p class="sp-setup-desc">
                        Simulate CEFR exam listening tasks. Listen to authentic multi-speaker dialogues and announcements, answer comprehension questions, and inspect detailed evidence quotes.
                    </p>
                </div>

                ${_audioUnavailableNoticeHtml()}

                ${availableLevels.length > 1 ? `
                    <div class="wk-config-group">
                        <label class="wk-config-label">Level</label>
                        <div class="wk-pill-row">
                            <button type="button" class="wk-pill ${_levelFilter === 'all' ? 'active' : ''}" data-ls-level="all">All</button>
                            ${availableLevels.map(lvl => `
                                <button type="button" class="wk-pill ${_levelFilter === lvl ? 'active' : ''}" data-ls-level="${_esc(lvl)}">${_esc(lvl)}</button>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}

                <div class="sp-scenarios-grid ls-tasks-grid">
                    ${filteredTasks.length === 0 ? `
                        <div class="sp-empty-state ls-empty-state">
                            No listening tasks available yet for this course.
                        </div>
                    ` : filteredTasks.map(task => {
                        const turnsCount = (task.audio && task.audio.turns) ? task.audio.turns.length : 0;
                        const questionsCount = (task.questions) ? task.questions.length : 0;
                        return `
                            <button type="button" class="sp-scenario-card ls-task-card" data-select-task="${_esc(task.id)}">
                                <div class="sp-scenario-card-header">
                                    <span class="sp-level-pill">${_esc(task.level)}</span>
                                    <span class="sp-turns-pill">${turnsCount} turns · ${questionsCount} questions</span>
                                </div>
                                <h3 class="wk-card-title" lang="${tLang}">${_esc(task.title)}</h3>
                                <p class="wk-card-sub" lang="${tLang}">${_esc(task.context || task.topic || 'Audio comprehension task')}</p>
                                <div class="ls-task-card-footer">
                                    <span class="ls-format-badge">${_esc(task.format || 'dialogue')}</span>
                                    <span class="ls-task-arrow">Start task →</span>
                                </div>
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>
        `;

        mount.querySelectorAll('[data-ls-level]').forEach(btn => {
            btn.addEventListener('click', () => {
                _levelFilter = btn.getAttribute('data-ls-level');
                _renderTaskPicker(mount);
            });
        });

        mount.querySelectorAll('[data-select-task]').forEach(card => {
            card.addEventListener('click', () => {
                const id = card.getAttribute('data-select-task');
                _selectedTask = tasks.find(t => t.id === id);
                if (_selectedTask) {
                    _userAnswers = {};
                    _prepareTaskOptionOrder(_selectedTask);
                    _phase = PHASE.PREVIEW;
                    _renderComprehension(mount);
                }
            });
        });
    }

    // 2. Task Preview (Pre-listening preparation)
    function _renderTaskPreview(mount) {
        if (!_selectedTask) { _phase = PHASE.PICKER; return _renderComprehension(mount); }

        const tLang = _targetLangAttr();
        const questions = _selectedTask.questions || [];

        mount.innerHTML = `
            <div class="sp-driller-wrap">
                <button type="button" class="wk-back" data-action="back-to-picker" aria-label="All Passages">
                    <svg class="art icon wk-back-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline points="15 18 9 12 15 6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                    <span>All Passages</span>
                </button>

                <div class="sp-setup-head">
                    <div class="sp-prompt-card-head ls-preview-head-row">
                        <span class="sp-level-pill">${_esc(_selectedTask.level)}</span>
                        <span class="sp-words-target">${_esc(_selectedTask.format || 'Dialogue')}</span>
                    </div>
                    <h2 class="sp-setup-title" lang="${tLang}">${_esc(_selectedTask.title)}</h2>
                    <p class="sp-setup-desc" lang="${tLang}">${_esc(_selectedTask.context)}</p>
                </div>

                ${_audioUnavailableNoticeHtml()}

                <div class="ls-exam-protocol-banner">
                    <div class="ls-protocol-badge">Two-Pass Listening</div>
                    <p>
                        You will hear the recording <strong>twice</strong>, with a short pause in between.
                        Read the questions below first so you know what to listen for.
                    </p>
                </div>

                <div class="ls-preview-questions-card">
                    <h3 class="ls-preview-header">Questions Preview (${questions.length} questions)</h3>
                    <div class="ls-preview-list">
                        ${questions.map((q, idx) => `
                            <div class="ls-preview-q-item">
                                <span class="ls-preview-num">${idx + 1}.</span>
                                <div class="ls-preview-text">
                                    <div class="ls-q-title" lang="${tLang}">${_esc(q.question || q.statement)}</div>
                                    ${q.options ? `
                                        <div class="ls-preview-options-row">
                                            ${_displayOptions(q).map(opt => `<span class="ls-preview-opt-chip" lang="${tLang}">${_esc(opt.text)}</span>`).join('')}
                                        </div>
                                    ` : ''}
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="sp-action-row ls-action-row-top">
                    <button type="button" class="btn btn-primary ls-start-btn" data-action="start-listening" ${(typeof ParlourTTS !== 'undefined' && typeof ParlourTTS.available === 'function' && !ParlourTTS.available()) ? 'disabled' : ''}>
                        Begin Listening (Pass 1 of 2)
                    </button>
                </div>
            </div>
        `;

        const backBtn = mount.querySelector('[data-action="back-to-picker"]');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                _stopAudio();
                _phase = PHASE.PICKER;
                _renderComprehension(mount);
            });
        }

        const startBtn = mount.querySelector('[data-action="start-listening"]');
        if (startBtn) {
            startBtn.addEventListener('click', () => {
                _phase = PHASE.SESSION;
                _renderComprehension(mount);
                _startPass(1);
            });
        }
    }

    // 3. Active Session Screen (Two-pass playback + questions answering)
    function _renderActiveSession(mount) {
        if (!_selectedTask) { _phase = PHASE.PICKER; return _renderComprehension(mount); }

        mount.innerHTML = `
            <div class="sp-driller-wrap">
                <div class="ls-session-header">
                    <button type="button" class="wk-back" data-action="abandon-session" aria-label="Exit Task">
                        <svg class="art icon wk-back-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline points="15 18 9 12 15 6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                        <span>Exit Task</span>
                    </button>
                    <div class="ls-session-badge">${_esc(_selectedTask.level)} · ${_esc(_selectedTask.title)}</div>
                </div>

                <!-- Audio Console Box -->
                ${_audioUnavailableNoticeHtml()}
                <div class="lt-audio-console" id="ls-audio-console"></div>

                <!-- Questions List -->
                <div class="ls-questions-container" id="ls-questions-list"></div>

                <!-- Submission Controls -->
                <div class="sp-action-row ls-action-row-top ls-submit-row">
                    <span class="ls-answered-count" id="ls-answered-count" aria-live="polite">${(_selectedTask.questions || []).filter(q => _userAnswers[q.id] !== undefined).length} of ${(_selectedTask.questions || []).length} answered</span>
                    <button type="button" class="btn btn-primary" id="ls-submit-answers-btn" data-action="submit-answers">
                        Check Answers &amp; Review
                    </button>
                </div>
            </div>
        `;

        const exitBtn = mount.querySelector('[data-action="abandon-session"]');
        if (exitBtn) {
            exitBtn.addEventListener('click', () => {
                _stopAudio();
                _phase = PHASE.PREVIEW;
                _renderComprehension(mount);
            });
        }

        const submitBtn = mount.querySelector('[data-action="submit-answers"]');
        if (submitBtn) {
            submitBtn.addEventListener('click', () => {
                const questions = (_selectedTask && _selectedTask.questions) || [];
                const answeredCount = questions.filter(q => _userAnswers[q.id] !== undefined).length;
                if (questions.length > 0 && answeredCount < questions.length && typeof window !== 'undefined' && typeof window.confirm === 'function') {
                    if (!window.confirm(`You have answered ${answeredCount} of ${questions.length} questions. Submit anyway?`)) return;
                }
                _stopAudio();
                if (_selectedTask) {
                    const correct = questions.filter(q => _userAnswers[q.id] === q.correct).length;
                    if (questions.length > 0 && typeof DrillHistory !== 'undefined' && DrillHistory.record) {
                        DrillHistory.record('listening', { correct, wrong: questions.length - correct });
                    }
                    if (questions.length > 0 && typeof XP !== 'undefined' && typeof XP.award === 'function') {
                        XP.award(Math.max(5, correct * 5), 'listening-studio', 'Listening Comprehension');
                    }
                }
                _phase = PHASE.RESULTS;
                _renderComprehension(mount);
            });
        }

        _updateAudioConsole();
        _renderQuestionsList();
    }

    function _updateAudioConsole() {
        const consoleEl = document.getElementById('ls-audio-console');
        if (!consoleEl || !_selectedTask) return;

        let statusTitle = '';
        let statusSub = '';
        let discAction = 'audio-play';
        let discLabel = `Play Pass ${_currentPass}`;
        let extraControlsHtml = '';

        if (_isPlaying) {
            const turn = (_selectedTask.audio && _selectedTask.audio.turns && _currentTurnIndex >= 0)
                ? _selectedTask.audio.turns[_currentTurnIndex]
                : null;

            statusTitle = `Pass ${_currentPass} of 2 · Playing`;
            statusSub = turn ? `Speaking: ${turn.speaker}` : 'Listening…';
            discAction = 'audio-pause';
            discLabel = 'Stop audio';
            extraControlsHtml = `<button type="button" class="lt-audio-btn-sm" data-action="toggle-speed">${_playbackSpeed}x Speed</button>`;
        } else if (_intermissionTimer) {
            statusTitle = 'Pause between listenings';
            statusSub = `Pass 2 begins in ${_countdownSeconds}s — review your answers.`;
            discAction = 'skip-pause';
            discLabel = 'Start Pass 2 now';
            extraControlsHtml = `<button type="button" class="lt-audio-btn-sm" data-action="skip-pause">Skip pause</button>`;
        } else if (_currentPass === 2 && !_isPlaying) {
            statusTitle = 'Both listenings complete';
            statusSub = 'Tap the disc to replay Pass 2, or check your answers below.';
            discAction = 'replay-pass-2';
            discLabel = 'Replay Pass 2';
            extraControlsHtml = `<button type="button" class="lt-audio-btn-sm" data-action="toggle-speed">${_playbackSpeed}x Speed</button>`;
        } else {
            statusTitle = `Pass ${_currentPass} of 2 ready`;
            statusSub = 'Tap the disc to begin listening.';
            discAction = 'audio-play';
            discLabel = `Play Pass ${_currentPass}`;
            extraControlsHtml = `<button type="button" class="lt-audio-btn-sm" data-action="toggle-speed">${_playbackSpeed}x Speed</button>`;
        }

        consoleEl.innerHTML = `
            <div class="lt-audio-console-stage">
                <button type="button" class="ls-listen-disc ${_isPlaying ? 'is-playing' : ''}" data-action="${discAction}" aria-label="${_esc(discLabel)}">
                    <span class="ls-listen-disc-inner" aria-hidden="true"></span>
                </button>
                <div class="lt-audio-status-wrap" role="status" aria-live="polite">
                    <span class="lt-audio-status-label">${_esc(statusTitle)}</span>
                    <span class="lt-audio-status-detail">${_esc(statusSub)}</span>
                </div>
                <div class="lt-audio-controls">
                    ${extraControlsHtml}
                </div>
            </div>
        `;

        const playBtn = consoleEl.querySelector('[data-action="audio-play"]');
        if (playBtn) playBtn.addEventListener('click', () => _startPass(_currentPass));

        const pauseBtn = consoleEl.querySelector('[data-action="audio-pause"]');
        if (pauseBtn) pauseBtn.addEventListener('click', () => { _stopAudio(); _updateAudioConsole(); });

        const skipBtn = consoleEl.querySelector('[data-action="skip-pause"]');
        if (skipBtn) skipBtn.addEventListener('click', () => _skipIntermission());

        const replayBtn = consoleEl.querySelector('[data-action="replay-pass-2"]');
        if (replayBtn) replayBtn.addEventListener('click', () => _startPass(2));

        const speedBtn = consoleEl.querySelector('[data-action="toggle-speed"]');
        if (speedBtn) {
            speedBtn.addEventListener('click', () => {
                _playbackSpeed = (_playbackSpeed === 1.0) ? 0.85 : 1.0;
                _updateAudioConsole();
            });
        }
    }

    function _renderQuestionsList() {
        const listEl = document.getElementById('ls-questions-list');
        if (!listEl || !_selectedTask) return;

        const tLang = _targetLangAttr();
        const questions = _selectedTask.questions || [];

        listEl.innerHTML = questions.map((q, qIndex) => {
            const userAns = _userAnswers[q.id];

            if (q.type === 'true-false-not-stated') {
                const labels = _getTfnsLabels(_loadedLang);

                return `
                    <div class="lt-question-card" data-qid="${_esc(q.id)}">
                        <div class="lt-q-num">Question ${qIndex + 1}</div>
                        <div class="lt-q-text" lang="${tLang}">${_esc(q.statement)}</div>
                        <div class="lt-options-row" role="radiogroup" aria-label="Question ${qIndex + 1} choices">
                            ${labels.map((lbl, idx) => `
                                <button type="button" class="lt-opt-btn ${userAns === idx ? 'selected' : ''}" role="radio" aria-checked="${userAns === idx ? 'true' : 'false'}" data-ans="${idx}" lang="${tLang}">
                                    ${_esc(lbl)}
                                </button>
                            `).join('')}
                        </div>
                    </div>
                `;
            }

            // listening-mc (shuffled per task start)
            const displayOpts = _displayOptions(q);
            return `
                <div class="lt-question-card" data-qid="${_esc(q.id)}">
                    <div class="lt-q-num">Question ${qIndex + 1}</div>
                    <div class="lt-q-text" lang="${tLang}">${_esc(q.question)}</div>
                    <div class="lt-options-col" role="radiogroup" aria-label="Question ${qIndex + 1} choices">
                        ${displayOpts.map((opt, dispIdx) => `
                            <button type="button" class="lt-opt-btn ${userAns === opt.origIdx ? 'selected' : ''}" role="radio" aria-checked="${userAns === opt.origIdx ? 'true' : 'false'}" data-ans="${opt.origIdx}">
                                <span class="lt-opt-bullet">${String.fromCharCode(65 + dispIdx)}.</span>
                                <span class="lt-opt-label" lang="${tLang}">${_esc(opt.text)}</span>
                            </button>
                        `).join('')}
                    </div>
                </div>
            `;
        }).join('');

        // Attach option selection events (update in-place to preserve keyboard focus)
        listEl.querySelectorAll('.lt-opt-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const card = btn.closest('.lt-question-card');
                const qid = card.getAttribute('data-qid');
                const ansIdx = parseInt(btn.getAttribute('data-ans'), 10);
                _userAnswers[qid] = ansIdx;
                card.querySelectorAll('.lt-opt-btn').forEach(sibling => {
                    const isSelected = sibling === btn;
                    sibling.classList.toggle('selected', isSelected);
                    sibling.setAttribute('aria-checked', isSelected ? 'true' : 'false');
                });
                const countEl = document.getElementById('ls-answered-count');
                if (countEl) {
                    const answered = questions.filter(q => _userAnswers[q.id] !== undefined).length;
                    countEl.textContent = `${answered} of ${questions.length} answered`;
                }
            });
        });
    }

    // 4. Results & Pedagogical Review Screen
    function _renderResults(mount) {
        if (!_selectedTask) { _phase = PHASE.PICKER; return _renderComprehension(mount); }

        const tLang = _targetLangAttr();
        const questions = _selectedTask.questions || [];
        let score = 0;
        questions.forEach(q => {
            if (_userAnswers[q.id] === q.correct) score++;
        });

        const pct = Math.round((score / Math.max(1, questions.length)) * 100);
        const passed = pct >= 75;

        mount.innerHTML = `
            <div class="sp-driller-wrap">
                <div class="sp-setup-head">
                    <h2 class="sp-setup-title">Task Results</h2>
                    <p class="sp-setup-desc">${_esc(_selectedTask.level)} · <span lang="${tLang}">${_esc(_selectedTask.title)}</span></p>
                </div>

                <div class="ls-results-banner ${passed ? 'ls-banner-pass' : 'ls-banner-retry'}">
                    <div class="ls-results-score">${score} / ${questions.length}</div>
                    <div class="ls-results-pct">${pct}% Correct</div>
                    <div class="ls-results-desc">
                        ${passed
                            ? 'Well done — you caught the key details in the recording.'
                            : 'Good effort. Review the transcript and evidence quotes below to see what you missed.'}
                    </div>
                </div>

                <div class="sp-action-row ls-action-row-bottom">
                    <button type="button" class="btn btn-secondary" data-action="toggle-transcript">
                        ${_showTranscriptInResults ? 'Hide Transcript' : 'Show Full Audio Transcript'}
                    </button>
                    <button type="button" class="btn btn-secondary" data-action="toggle-translations">
                        ${_showEnglishTranslations ? 'Hide Translations' : 'Show Translations'}
                    </button>
                </div>

                <!-- Transcript Card -->
                <div class="lt-transcript-card ${_showTranscriptInResults ? '' : 'hidden'}" id="ls-results-transcript">
                    <div class="lt-transcript-head">Full Audio Recording Transcript</div>
                    <div class="lt-transcript-turns">
                        ${(_selectedTask.audio && _selectedTask.audio.turns || []).map((t, idx) => `
                            <div class="lt-turn-row">
                                <div class="lt-turn-header">
                                    <span class="lt-turn-speaker">${_esc(t.speaker)}:</span>
                                    <button type="button" class="lt-audio-btn-sm" data-play-turn="${idx}">▶ Replay</button>
                                </div>
                                <span class="lt-turn-text" lang="${tLang}">${_esc(t.text)}</span>
                                ${_showEnglishTranslations && t.textEn ? `
                                    <div class="lt-turn-translation">${_esc(t.textEn)}</div>
                                ` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>

                <!-- Questions Deep Dive Review -->
                <div class="ls-review-section">
                    <h3 class="ls-review-header">Detailed Question Breakdown</h3>
                    ${questions.map((q, idx) => {
                        const userAns = _userAnswers[q.id];
                        const isCorrect = userAns === q.correct;
                        const tfns = _getTfnsLabels(_loadedLang);
                        const correctLabel = q.options ? q.options[q.correct] : tfns[q.correct];
                        const userLabel = userAns != null
                            ? (q.options ? q.options[userAns] : tfns[userAns])
                            : 'No answer';

                        return `
                            <div class="lt-question-card ${isCorrect ? 'lt-card-correct' : 'lt-card-wrong'}">
                                <div class="lt-review-card-head">
                                    <span class="lt-q-num">Question ${idx + 1}</span>
                                    <span class="lt-badge ${isCorrect ? 'lt-badge-correct' : 'lt-badge-wrong'}">
                                        ${isCorrect ? '✓ Correct' : '✗ Incorrect'}
                                    </span>
                                </div>
                                <div class="lt-q-text" lang="${tLang}">${_esc(q.question || q.statement)}</div>

                                <div class="lt-review-answers-box">
                                    <div class="lt-ans-row">
                                        <span class="lt-ans-lbl">Your Answer:</span>
                                        <span class="lt-ans-val ${isCorrect ? 'lt-ans-correct' : 'lt-ans-wrong'}"${userAns != null ? ` lang="${tLang}"` : ''}>${_esc(userLabel)}</span>
                                    </div>
                                    ${!isCorrect ? `
                                        <div class="lt-ans-row">
                                            <span class="lt-ans-lbl">Correct Answer:</span>
                                            <span class="lt-ans-val lt-ans-correct" lang="${tLang}">${_esc(correctLabel)}</span>
                                        </div>
                                    ` : ''}
                                </div>

                                ${q.evidence ? `
                                    <div class="lt-evidence-box">
                                        <span class="lt-evidence-title">Spoken Evidence in Audio:</span>
                                        <blockquote class="lt-evidence-quote" lang="${tLang}">“${_esc(q.evidence)}”</blockquote>
                                    </div>
                                ` : ''}

                                ${q.explanation ? `
                                    <div class="lt-explanation-box">
                                        <strong>Why this is correct:</strong> <span lang="${tLang}">${_esc(q.explanation)}</span>
                                    </div>
                                ` : ''}
                            </div>
                        `;
                    }).join('')}
                </div>

                <div class="sp-action-row ls-action-row-top-lg">
                    <button type="button" class="btn btn-secondary" data-action="retake-task">↺ Retake Passage</button>
                    <button type="button" class="btn btn-primary" data-action="all-tasks">Choose Another Passage →</button>
                </div>
            </div>
        `;

        mount.querySelector('[data-action="toggle-transcript"]').addEventListener('click', () => {
            _showTranscriptInResults = !_showTranscriptInResults;
            _renderResults(mount);
        });

        mount.querySelector('[data-action="toggle-translations"]').addEventListener('click', () => {
            _showEnglishTranslations = !_showEnglishTranslations;
            _renderResults(mount);
        });

        mount.querySelectorAll('[data-play-turn]').forEach(btn => {
            btn.addEventListener('click', () => {
                const turnIdx = parseInt(btn.getAttribute('data-play-turn'), 10);
                _playSingleTurn(turnIdx);
            });
        });

        mount.querySelector('[data-action="retake-task"]').addEventListener('click', () => {
            _userAnswers = {};
            _prepareTaskOptionOrder(_selectedTask);
            _phase = PHASE.PREVIEW;
            _renderComprehension(mount);
        });

        mount.querySelector('[data-action="all-tasks"]').addEventListener('click', () => {
            _userAnswers = {};
            _selectedTask = null;
            _phase = PHASE.PICKER;
            _renderComprehension(mount);
        });

        if (typeof RecommendationEngine !== 'undefined' && RecommendationEngine.mountNextAction) {
            RecommendationEngine.mountNextAction(mount, { excludeDrillerId: 'listening' });
        }
    }

    // ----------------------------------------
    // PUBLIC API
    // ----------------------------------------
    function stop() {
        _renderGen++;
        _stopAudio();
        if (typeof ListeningDriller !== 'undefined' && typeof ListeningDriller.stop === 'function') {
            try { ListeningDriller.stop(); } catch (e) {}
        }
        if (typeof MusicDriller !== 'undefined' && typeof MusicDriller.stop === 'function') {
            try { MusicDriller.stop(); } catch (e) {}
        }
        if (typeof VideoDriller !== 'undefined' && typeof VideoDriller.stop === 'function') {
            try { VideoDriller.stop(); } catch (e) {}
        }
    }

    async function render(container, options = {}) {
        _container = container;

        if (options && (options.activeTab === 'video' || options.activeTab === 'videos')) {
            _activeStudioTab = STUDIO_TAB.VIDEO;
            _subOptions = options;
        } else if (options && (options.activeTab === 'music' || options.activeTab === 'songs')) {
            _activeStudioTab = STUDIO_TAB.MUSIC;
            _subOptions = options;
        } else if (options && (options.autoStart || options.count)) {
            _activeStudioTab = STUDIO_TAB.DECODING;
            _subOptions = options;
        } else if (options && options.activeTab) {
            _activeStudioTab = (options.activeTab === 'decoding' || options.activeTab === 'drills')
                ? STUDIO_TAB.DECODING
                : STUDIO_TAB.COMPREHENSION;
            _subOptions = options;
        }

        _renderStudioShell();
    }

    return {
        render,
        stop,
        _loadTasks,
        _getFallbackTasks,
        STUDIO_TAB,
        PHASE
    };
})();

if (typeof window !== 'undefined') {
    window.ListeningStudio = ListeningStudio;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ListeningStudio;
}
