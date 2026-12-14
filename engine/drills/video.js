// ============================================
// VIDEO STUDIO (Learn from Video)
// ============================================
// Authentic video listening comprehension driller inspired by
// Conjuguemos video listening.
//
// Tabs:
// 1. Comprehension Quiz: Multi-question comprehension assessment based on
//    the authentic reportage, arguments, facts, and figures.
// 2. Fill-in-the-Blank: Aural Cloze transcription with Easy (dropdown)
//    and Hard (typed input) options.
// 3. Transcript: Full unredacted authentic transcript with Reader word lookup,
//    optional line translations, and lexical footnotes.

const VideoDriller = (function () {
    'use strict';

    let _container = null;
    let _videos = [];
    let _currentVideoId = null;
    let _activeTab = 'quiz'; // 'quiz' | 'cloze' | 'transcript'
    let _clozeSubMode = 'easy'; // 'easy' | 'hard'
    let _showTranslations = false;
    let _quizAnswers = {}; // { [qId]: selectedIndex }
    let _quizOptionOrder = {}; // { [qId]: [origIdx0, origIdx1, ...] }
    let _clozeChecked = false; // tips/notes revealed only when user checks answers
    let _renderGen = 0;
    const _awardedVideos = new Set();
    const _awardedQuizVideos = new Set();

    function _esc(text) {
        if (typeof UI !== 'undefined' && UI.escape) return UI.escape(text);
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function _targetLangAttr() {
        const base = (typeof Lang !== 'undefined' && Lang.baseCode)
            ? Lang.baseCode()
            : String((typeof Lang !== 'undefined' && Lang.code) ? Lang.code() : 'es').toLowerCase().split('-')[0];
        return _esc(base || 'es');
    }

    function _isOffline() {
        return typeof navigator !== 'undefined' && navigator.onLine === false;
    }

    function _shuffledIndices(n) {
        const idx = Array.from({ length: n }, (_, i) => i);
        for (let i = idx.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [idx[i], idx[j]] = [idx[j], idx[i]];
        }
        return idx;
    }

    function _prepareQuizOptionOrder(video) {
        _quizOptionOrder = {};
        if (!video || !Array.isArray(video.questions)) return;
        video.questions.forEach(q => {
            if (q && Array.isArray(q.options) && q.options.length > 1) {
                _quizOptionOrder[q.id] = _shuffledIndices(q.options.length);
            }
        });
    }

    function _displayQuizOptions(q) {
        const opts = (q && Array.isArray(q.options)) ? q.options : [];
        const order = (_quizOptionOrder[q.id] && _quizOptionOrder[q.id].length === opts.length)
            ? _quizOptionOrder[q.id]
            : opts.map((_, i) => i);
        return order.map(origIdx => ({ origIdx, text: opts[origIdx] }));
    }

    if (typeof document !== 'undefined') {
        document.addEventListener('language-changed', () => {
            _renderGen++;
            _videos = [];
            _currentVideoId = null;
            _quizAnswers = {};
            _quizOptionOrder = {};
            _clozeChecked = false;
            stop();
        });
    }

    // Built-in fallback video collection in case of offline / test environments
    const _FALLBACK_VIDEOS = [
        {
            id: "espana-crisis-vivienda-bbc",
            title: "Cómo pasó España del boom inmobiliario a una crisis de vivienda",
            source: "BBC News Mundo",
            youtubeId: "wNJ0RT7enm4",
            level: "B1",
            duration: "6:27",
            topic: "Sociedad y Economía",
            origin: "Spain",
            description: "Reportaje de investigación de BBC News Mundo sobre las causas del déficit habitacional en España, el estallido de la burbuja inmobiliaria de 2008 y la situación del alquiler juvenil.",
            questions: [
                {
                    id: "q1",
                    question: "¿Por qué miles de personas protestaron acampando con carpas en la céntrica Puerta del Sol de Madrid?",
                    options: [
                        "Protestaban por la crisis de vivienda y la falta de un techo accesible",
                        "Reclamaban la rebaja de impuestos a los grandes inversores inmobiliarios",
                        "Celebraban la aprobación de nuevos créditos hipotecarios del Banco de España",
                        "Exigían la demolición de edificios antiguos en el centro histórico"
                    ],
                    answerIndex: 0,
                    explanation: "Miles de manifestantes instalaron carpas en la Puerta del Sol reclamando que 'tener un techo es un derecho' y denunciando que la vivienda se ha vuelto impagable para millones de familias."
                },
                {
                    id: "q2",
                    question: "¿Qué caracterizó al llamado «boom del ladrillo» en España entre 1997 y 2007?",
                    options: [
                        "Se construyó a un ritmo sin precedentes (hasta 5 millones de viviendas) con crédito descontrolado",
                        "El gobierno prohibió por completo la concesión de hipotecas a particulares",
                        "El Estado asumió la propiedad del 90% de las viviendas en alquiler",
                        "La construcción se detuvo totalmente debido a las altas tasas de interés del euro"
                    ],
                    answerIndex: 0,
                    explanation: "Durante el 'boom del ladrillo' se construyeron hasta 5 millones de viviendas impulsadas por tasas de interés bajas tras adoptar el euro y una gran especulación bancaria e inmobiliaria."
                },
                {
                    id: "q3",
                    question: "Según estimaciones del Banco de España y CaixaBank citadas en el video, ¿a cuánto asciende el déficit actual de viviendas?",
                    options: [
                        "Unas 750.000 viviendas",
                        "Aproximadamente 50.000 viviendas",
                        "Alrededor de 5 millones de viviendas",
                        "Menos de 10.000 viviendas"
                    ],
                    answerIndex: 0,
                    explanation: "El informe señala textualmente que el Banco de España y CaixaBank estiman un déficit de unas 750.000 viviendas debido a la falta de mano de obra, pocas empresas y altos costes de materiales."
                },
                {
                    id: "q4",
                    question: "¿Qué porcentaje del total representan las viviendas sociales en España en comparación con la media de la Unión Europea?",
                    options: [
                        "Apenas un 2%, frente al 7% de media en la Unión Europea",
                        "Un 15%, superando ampliamente la media europea",
                        "Un 30%, situándose como líder en vivienda protegida",
                        "No existen viviendas de protección social en España"
                    ],
                    answerIndex: 0,
                    explanation: "Las viviendas sociales en España representan tan solo el 2% del parque inmobiliario, una cifra muy reducida frente al promedio del 7% en los países de la Unión Europea."
                },
                {
                    id: "q5",
                    question: "¿Cuál es la consecuencia más grave de la subida del alquiler para los jóvenes españoles según el reportaje?",
                    options: [
                        "El alquiler medio alcanza el 98,7% del salario medio de un joven, retrasando la emancipación más allá de los 30 años",
                        "Los jóvenes solo necesitan destinar el 15% de sus ingresos al pago de un piso",
                        "La edad media de independencia juvenil ha bajado a los 18 años",
                        "El 85% de los menores de 30 años compra vivienda propia al terminar sus estudios"
                    ],
                    answerIndex: 0,
                    explanation: "El alquiler medio (1.176 euros mensuales) equivale al 98,7% del sueldo medio juvenil, lo que duplica el riesgo de pobreza y hace que la edad media para independizarse supere los 30 años."
                }
            ],
            cloze: [
                {
                    text: "Miles de personas protestan por una crisis que se ha convertido en una de las principales preocupaciones de los españoles: la [vivienda].",
                    english: "Thousands of people protest over a crisis that has become one of the main concerns of Spaniards: housing.",
                    options: ["vivienda", "salud", "justicia", "educación"]
                },
                {
                    text: "Hemos visto a muchas personas en las manifestaciones en Madrid repetir algo: tener un techo es un [derecho].",
                    english: "We have seen many people in the demonstrations in Madrid repeat something: having a roof over one's head is a right.",
                    options: ["derecho", "regalo", "negocio", "premio"],
                    note: "tener un techo es un derecho: Common Spanish social slogan highlighting shelter as a fundamental constitutional right."
                },
                {
                    text: "Alrededor de 3,4 millones de personas viven en condiciones de [hacinamiento] y otros 3 millones están en peligro de desalojo.",
                    english: "Around 3.4 million people live in overcrowded conditions and another 3 million are at risk of eviction.",
                    options: ["hacinamiento", "comodidad", "aislamiento", "privacidad"],
                    note: "hacinamiento: Overcrowding (excessive number of people residing in inadequate living space)."
                },
                {
                    text: "En España esta crisis se vivió como la explosión de la [burbuja] inmobiliaria que se había inflado en la década anterior.",
                    english: "In Spain this crisis was experienced as the burst of the real estate bubble that had inflated in the preceding decade.",
                    options: ["burbuja", "deuda", "bolsa", "rueda"],
                    note: "burbuja inmobiliaria: Housing / real estate bubble."
                },
                {
                    text: "En el caso español, evidentemente el crédito se salió de [madre], completamente.",
                    english: "In the Spanish case, credit obviously got completely out of hand.",
                    options: ["madre", "control", "rumbo", "foco"],
                    note: "salirse de madre: Idiomatic Spanish phrase meaning to get completely out of hand / out of control."
                },
                {
                    text: "Pero entonces llegó la crisis financiera, explotó esa burbuja y los precios se [desplomaron] hasta un 40%.",
                    english: "But then the financial crisis arrived, that bubble burst, and prices plummeted by up to 40%.",
                    options: ["desplomaron", "mantuvieron", "duplicaron", "elevaron"]
                },
                {
                    text: "Hoy, el Banco de España y CaixaBank estiman que existe un [déficit] de unas 750.000 viviendas.",
                    english: "Today, the Bank of Spain and CaixaBank estimate that there is a shortfall of around 750,000 homes.",
                    options: ["déficit", "exceso", "superávit", "aumento"]
                },
                {
                    text: "Hay pocas empresas, no hay [mano] de obra, los costes de materiales son muy caros.",
                    english: "There are few companies, there is no workforce, material costs are very expensive.",
                    options: ["mano", "falta", "tipo", "bolsa"],
                    note: "mano de obra: Manual workforce / labour supply."
                },
                {
                    text: "En 10 años el arriendo aumentó más de un 90%, es decir, hoy casi cuesta el [doble].",
                    english: "In 10 years rent increased by more than 90%, which means today it costs almost double.",
                    options: ["doble", "triple", "tercio", "mitad"]
                },
                {
                    text: "Para que te hagas una idea, el salario medio se ha incrementado en un 27,8% - las [cuentas] no dan.",
                    english: "To give you an idea, the average salary has increased by 27.8% - the numbers just don't add up.",
                    options: ["cuentas", "cifras", "tablas", "sumas"],
                    note: "las cuentas no dan: Spanish idiom meaning the math doesn't add up / expenses exceed income."
                },
                {
                    text: "La edad de [emancipación] en España ha roto récord histórico: la edad media para independizarse supera hoy los 30 años.",
                    english: "The age of emancipation in Spain has broken a historic record: the average age to become independent now exceeds 30.",
                    options: ["emancipación", "jubilación", "votación", "graduación"],
                    note: "emancipación: Moving out of the parental household into independent living."
                }
            ],
            paragraphs: [
                {
                    spanish: "¿Qué hacen estas cientos de carpas en la céntrica Puerta del Sol en Madrid? Miles de personas protestan por una crisis que se ha convertido en una de las principales preocupaciones de los españoles: la vivienda. Así que exigen al gobierno progresista de Pedro Sánchez una solución. Ojo: está claro que España no es el único país con problemas de vivienda en el mundo, pero aquí te cuento cómo pasó España del 'boom del ladrillo' a no tener suficiente vivienda accesible para su población.",
                    english: "What are these hundreds of tents doing in the central Puerta del Sol in Madrid? Thousands of people are protesting over a crisis that has become one of the main concerns of Spaniards: housing. So they demand a solution from the government. Be aware: Spain is certainly not the only country in the world facing housing issues, but here I'll tell you how Spain went from the 'construction boom' to not having enough affordable housing for its people."
                },
                {
                    spanish: "Hemos visto a muchas personas en las manifestaciones en Madrid repetir algo: tener un techo es un derecho. Y es algo que en España se ha vuelto impagable para millones de personas. Te muestro algunos datos. Una encuesta de la Fundación FOESSA, que estudia temas sociales en España, reveló que una de cada 4 personas en el país tenía dificultades para acceder y mantener una vivienda en 2024. Alrededor de 3,4 millones de personas viven en condiciones de hacinamiento y otros 3 millones están en peligro de desalojo.",
                    english: "We have seen many people at the demonstrations in Madrid repeating something: having a roof is a right. And that is something that in Spain has become unaffordable for millions. Here is some data: A survey by the FOESSA Foundation revealed that 1 in 4 people in the country had difficulties accessing and keeping housing in 2024. Around 3.4 million live in overcrowded conditions and another 3 million face the threat of eviction."
                },
                {
                    spanish: "Así como le pasó a Maricarmen, la anciana de 87 años que fue desalojada por la policía ante las cámaras del mundo y que se ha convertido en el rostro de esta crisis. El mismo estudio dice que una quinta parte de los hogares de menor renta en España dedica hoy más del 70% de sus ingresos al pago del alquiler. Y esto es un aumento del 50% de lo que tenía que pagar en 2007. Pero ¿entonces qué pasó desde ese año?",
                    english: "Just as happened to Maricarmen, the 87-year-old woman evicted by police before the world's cameras, who became the face of this crisis. The same study indicates that one-fifth of lower-income households in Spain today dedicate over 70% of their earnings to rent payments—a 50% jump compared to 2007. But what happened since then?"
                },
                {
                    spanish: "Recordemos que en 2008 el mundo se enfrentó a una de las peores crisis financieras. En España esta crisis se vivió como la explosión de la burbuja inmobiliaria que se había inflado en la década anterior. Durante el llamado 'boom del ladrillo' se construyó a un ritmo sin precedentes, hasta 5 millones de viviendas entre 1997 y 2007. Como el país había adoptado el euro, se beneficiaba de tasas de interés muy bajas y era muy fácil obtener una hipoteca, con mucha especulación. El crédito se salió de madre: superó el PIB. Pero entonces llegó la crisis, los precios se desplomaron hasta un 40% y sumió al país en una recesión hasta 2014.",
                    english: "Let's remember that in 2008 the world faced one of its worst financial crises. In Spain this was experienced as the bursting of the housing bubble inflated in the previous decade. During the 'construction boom' up to 5 million homes were built between 1997 and 2007. Having adopted the euro, Spain enjoyed low interest rates, easy mortgages, and massive speculation. Credit spiraled completely out of hand, exceeding GDP. Then the crash hit: prices plunged up to 40%, plunging Spain into recession until 2014."
                },
                {
                    spanish: "Desde entonces los niveles de construcción no han vuelto a esos números. Hoy el Banco de España y CaixaBank estiman que existe un déficit de unas 750.000 viviendas. Hay pocas empresas, falta mano de obra, los costes de materiales son muy caros y las licencias muy complejas. Además, hay casi 4 millones de viviendas vacías, muchas en pueblos y ciudades pequeñas, mientras la población creció en 1,2 millones de hogares. A esto se suma el auge de las viviendas de alquiler turístico en ciudades como Barcelona o Málaga, y que las viviendas sociales representan solo un 2%, frente al 7% de media europea.",
                    english: "Since then construction has never returned to those levels. Today the Bank of Spain and CaixaBank estimate a deficit of some 750,000 homes. There are few firms, labor shortages, high material costs, and bureaucratic licensing. Moreover, nearly 4 million homes sit vacant, many in small towns, while population growth added 1.2 million households. Tourist rentals boom in cities like Barcelona or Málaga, while social housing represents merely 2%, versus the 7% European average."
                },
                {
                    spanish: "En 10 años el arriendo aumentó más del 90%, casi el doble, mientras el salario medio solo creció un 27,8%: las cuentas no dan. El sector más afectado son los jóvenes: el precio medio del alquiler (1.176 euros) equivale al 98,7% del salario medio juvenil. Casi la mitad de los hogares jóvenes que alquilan están sobreendeudados. Por eso la edad media de emancipación ha roto récord histórico y supera hoy los 30 años.",
                    english: "Over 10 years rents surged over 90%—almost doubling—while average wages rose only 27.8%: the numbers don't add up. Young people bear the brunt: average rent (1,176 euros) equals 98.7% of the average young person's wage. Nearly half of young renting households are over-indebted. Consequently, the average emancipation age has broken records, now exceeding 30 years."
                }
            ]
        }
    ];

    async function _loadVideos() {
        let loaded = null;
        if (typeof Content !== 'undefined' && typeof Lang !== 'undefined' && Lang.content) {
            try {
                const data = await Content.json(Lang.content('videos.json'));
                if (data && Array.isArray(data.videos) && data.videos.length) {
                    loaded = data.videos;
                }
            } catch (e) {
                // fall through
            }
        }
        if (!loaded) {
            try {
                const lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es-es';
                const resp = await fetch(`content/${lang}/videos.json`);
                if (resp.ok) {
                    const data = await resp.json();
                    if (data && Array.isArray(data.videos) && data.videos.length) {
                        loaded = data.videos;
                    }
                }
            } catch (e) {
                // fall through
            }
        }
        if (!loaded) {
            const currentLang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
            loaded = currentLang.startsWith('es') ? _FALLBACK_VIDEOS : [];
        }
        return loaded.slice().sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' }));
    }

    function _normalize(str) {
        return String(str || '')
            .trim()
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[¿¡,.]/g, '')
            .replace(/\s+/g, ' ');
    }

    function _getCurrentVideo() {
        if (!_currentVideoId) return null;
        return _videos.find(v => v.id === _currentVideoId) || null;
    }

    function _renderBaseHtml() {
        if (!_videos || !_videos.length) {
            return `
                <div class="wk-music-root wk-video-root wk-music-root-empty">
                    <div class="sp-setup-head">
                        <h3 class="wk-music-empty-title">No videos available</h3>
                        <p class="sp-setup-desc wk-music-desc">There are no authentic video listening drills available for this language yet.</p>
                    </div>
                </div>
            `;
        }
        const current = _getCurrentVideo();
        const tLang = _targetLangAttr();
        const offline = _isOffline();

        if (!current) {
            return `
                <div class="wk-music-root wk-video-root">
                    <div class="sp-setup-head wk-music-intro">
                        <h2 class="sp-setup-title">Learn from Video</h2>
                        <p class="sp-setup-desc wk-music-desc">
                            Watch authentic news and interviews, answer comprehension questions, fill in the blanks, or read the transcript with word lookup.
                        </p>
                    </div>
                    <div class="ls-task-list">
                        ${_videos.map(v => `
                            <button type="button" class="ls-task-card" data-pick-video="${_esc(v.id)}">
                                <div class="ls-task-meta">
                                    <span class="sp-level-pill">${_esc(v.level || 'B1')}</span>
                                    ${v.origin ? `<span class="ls-format-tag">${_esc(v.origin)}</span>` : ''}
                                </div>
                                <div class="ls-task-title" lang="${tLang}">${_esc(v.title)}</div>
                                <div class="ls-task-context">${_esc(v.source || '')}</div>
                                <span class="ls-task-cta">Open →</span>
                            </button>
                        `).join('')}
                    </div>
                </div>
            `;
        }

        return `
            <div class="wk-music-root wk-video-root">
                <div class="wk-music-shelf">
                    <div class="wk-music-cluster">
                        <button type="button" class="sp-btn-link" data-action="back-to-videos">← All videos</button>
                    </div>

                    <div class="wk-music-cluster">
                        <button type="button" class="wk-music-toggle-btn ${_showTranslations ? 'is-on' : ''}" id="wk-video-toggle-trans" aria-pressed="${_showTranslations ? 'true' : 'false'}">
                            ${_showTranslations ? 'Translations: On' : 'Translations: Off'}
                        </button>
                    </div>
                </div>

                <div class="wk-music-header">
                    <h2 class="wk-music-title" lang="${tLang}">${_esc(current.title)}</h2>
                    <p class="wk-music-lede">${_esc(current.source || '')}${current.level ? ' · ' + _esc(current.level) : ''}${current.origin ? ' · ' + _esc(current.origin) : ''}</p>
                </div>

                <div class="wk-music-tabs" role="tablist" aria-label="Video practice mode">
                    <button type="button" class="wk-music-tab ${_activeTab === 'quiz' ? 'is-active' : ''}" data-video-tab="quiz" role="tab" aria-selected="${_activeTab === 'quiz' ? 'true' : 'false'}">Quiz</button>
                    <button type="button" class="wk-music-tab ${_activeTab === 'cloze' ? 'is-active' : ''}" data-video-tab="cloze" role="tab" aria-selected="${_activeTab === 'cloze' ? 'true' : 'false'}">Blanks</button>
                    <button type="button" class="wk-music-tab ${_activeTab === 'transcript' ? 'is-active' : ''}" data-video-tab="transcript" role="tab" aria-selected="${_activeTab === 'transcript' ? 'true' : 'false'}">Transcript</button>
                </div>

                <div class="wk-music-grid">
                    <aside class="wk-music-player-col">
                        <div class="wk-music-video-wrap">
                            ${offline ? `
                                <div class="wk-media-offline-notice" role="status">
                                    <strong>Offline</strong>
                                    <span>YouTube playback needs an internet connection. The quiz, transcript, word lookup, and fill-in-the-blank exercises still work offline.</span>
                                </div>
                            ` : `
                                <iframe id="wk-video-yt-iframe"
                                        title="${_esc(current.title)} — ${_esc(current.source)}"
                                        src="https://www.youtube-nocookie.com/embed/${_esc(current.youtubeId)}?enablejsapi=1&rel=0&modestbranding=1"
                                        allow="autoplay; encrypted-media"
                                        allowfullscreen></iframe>
                            `}
                        </div>

                        <div class="wk-music-yt-row">
                            <a id="wk-video-yt-link" href="https://www.youtube.com/watch?v=${_esc(current.youtubeId)}" target="_blank" rel="noopener noreferrer" class="wk-music-yt-link">
                                Open on YouTube ↗
                            </a>
                        </div>

                        <div class="wk-music-status-card">
                            <span id="wk-video-status-mode-label">Quiz</span>
                            <span class="wk-music-badge" id="wk-video-score-readout" aria-live="polite">0 answered</span>
                        </div>

                        <div class="wk-music-helper" id="wk-video-helper-text">
                            Watch the video and answer the comprehension questions below.
                        </div>

                        <div class="wk-video-cloze-submodes${_activeTab === 'cloze' ? '' : ' hidden'}" id="wk-video-cloze-submodes">
                            <button type="button" class="wk-music-btn wk-video-sub-btn ${_clozeSubMode === 'easy' ? 'is-active' : ''}" id="wk-video-sub-easy" aria-pressed="${_clozeSubMode === 'easy' ? 'true' : 'false'}">Easy (Choices)</button>
                            <button type="button" class="wk-music-btn wk-video-sub-btn ${_clozeSubMode === 'hard' ? 'is-active' : ''}" id="wk-video-sub-hard" aria-pressed="${_clozeSubMode === 'hard' ? 'true' : 'false'}">Hard (Typing)</button>
                        </div>
                    </aside>

                    <section class="wk-music-lyrics-col" aria-label="Video exercises and transcript">
                        <div class="wk-music-lyrics-sheet" id="wk-video-content-sheet" lang="${tLang}">
                            <!-- Rendered by _renderTabBody -->
                        </div>

                        <div class="wk-music-actions${_activeTab === 'cloze' ? '' : ' hidden'}" id="wk-video-exercise-actions">
                            <button type="button" class="wk-music-btn is-active" id="wk-video-btn-check">Check All</button>
                            <button type="button" class="wk-music-btn" id="wk-video-btn-reveal">Reveal Answers</button>
                            <button type="button" class="wk-music-btn" id="wk-video-btn-reset">Reset</button>
                        </div>
                    </section>
                </div>
            </div>
        `;
    }

    function _renderTabBody() {
        const sheetEl = document.getElementById('wk-video-content-sheet');
        const actionsEl = document.getElementById('wk-video-exercise-actions');
        const subModesEl = document.getElementById('wk-video-cloze-submodes');
        const modeLabel = document.getElementById('wk-video-status-mode-label');
        const helperText = document.getElementById('wk-video-helper-text');
        const current = _getCurrentVideo();
        if (!sheetEl || !current) return;

        sheetEl.innerHTML = '';

        if (_activeTab === 'quiz') {
            if (actionsEl) actionsEl.classList.add('hidden');
            if (subModesEl) subModesEl.classList.add('hidden');
            if (modeLabel) modeLabel.textContent = 'Quiz';
            if (helperText) helperText.textContent = 'Watch the video and answer the comprehension questions below.';
            _renderQuiz(sheetEl, current);
        } else if (_activeTab === 'cloze') {
            if (actionsEl) actionsEl.classList.remove('hidden');
            if (subModesEl) subModesEl.classList.remove('hidden');
            if (modeLabel) modeLabel.textContent = _clozeSubMode === 'easy' ? 'Fill in the Blanks (Easy)' : 'Fill in the Blanks (Hard)';
            if (helperText) {
                helperText.textContent = _clozeSubMode === 'easy'
                    ? 'Listen to the video and choose the missing word for each blank.'
                    : 'Listen to the video and type the exact missing word into each blank.';
            }
            _renderCloze(sheetEl, current);
        } else {
            if (actionsEl) actionsEl.classList.add('hidden');
            if (subModesEl) subModesEl.classList.add('hidden');
            if (modeLabel) modeLabel.textContent = 'Transcript';
            if (helperText) helperText.textContent = 'Follow along with the transcript. Tap any word for definitions and notes.';
            _renderTranscript(sheetEl, current);
        }

        _updateScoreReadout();
    }

    // ----------------------------------------
    // TAB 1: COMPREHENSION QUIZ
    // ----------------------------------------
    function _renderQuiz(sheetEl, video) {
        const questions = video.questions || [];
        if (!questions.length) {
            sheetEl.innerHTML = '<div class="gd-empty">No questions available for this video.</div>';
            return;
        }

        const tLang = _targetLangAttr();
        const wrap = document.createElement('div');
        wrap.className = 'wk-video-quiz-list';

        questions.forEach((q, qIdx) => {
            const card = document.createElement('div');
            card.className = 'wk-video-quiz-card';

            const answeredIndex = _quizAnswers[q.id];
            const isAnswered = typeof answeredIndex === 'number';

            const title = document.createElement('div');
            title.className = 'wk-video-quiz-q';
            title.setAttribute('lang', tLang);
            title.textContent = `${qIdx + 1}. ${q.question}`;
            card.appendChild(title);

            const optList = document.createElement('div');
            optList.className = 'wk-video-quiz-options';

            _displayQuizOptions(q).forEach(({ origIdx, text }) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'wk-video-quiz-opt';
                btn.setAttribute('lang', tLang);
                btn.textContent = text;

                if (isAnswered) {
                    btn.disabled = true;
                    if (origIdx === q.answerIndex) {
                        btn.classList.add('is-correct');
                    } else if (origIdx === answeredIndex) {
                        btn.classList.add('is-wrong');
                    } else {
                        btn.classList.add('is-dimmed');
                    }
                } else {
                    btn.dataset.origIdx = String(origIdx);
                    btn.addEventListener('click', () => {
                        if (typeof _quizAnswers[q.id] === 'number') return;
                        _quizAnswers[q.id] = origIdx;
                        // Update this card in-place so keyboard focus is preserved
                        optList.querySelectorAll('.wk-video-quiz-opt').forEach(optBtn => {
                            const oIdx = Number(optBtn.dataset.origIdx);
                            optBtn.disabled = true;
                            if (oIdx === q.answerIndex) {
                                optBtn.classList.add('is-correct');
                            } else if (oIdx === origIdx) {
                                optBtn.classList.add('is-wrong');
                            } else {
                                optBtn.classList.add('is-dimmed');
                            }
                        });
                        if (q.explanation) {
                            const expl = document.createElement('div');
                            expl.className = `wk-video-quiz-expl ${origIdx === q.answerIndex ? 'is-correct' : 'is-wrong'}`;
                            expl.textContent = q.explanation;
                            card.appendChild(expl);
                        }
                        const answeredCount = questions.filter(item => typeof _quizAnswers[item.id] === 'number').length;
                        if (answeredCount === questions.length) {
                            const correctCount = questions.filter(item => _quizAnswers[item.id] === item.answerIndex).length;
                            if (typeof DrillHistory !== 'undefined' && DrillHistory.record) {
                                DrillHistory.record('video', { correct: correctCount, wrong: questions.length - correctCount });
                            }
                            if (correctCount > 0 && video.id && !_awardedQuizVideos.has(video.id) && typeof XP !== 'undefined' && typeof XP.award === 'function') {
                                _awardedQuizVideos.add(video.id);
                                XP.award(Math.max(5, correctCount * 3), 'video-driller', 'Learn from Video');
                            }
                        }
                        _updateScoreReadout();
                    });
                }

                optList.appendChild(btn);
            });
            card.appendChild(optList);

            if (isAnswered && q.explanation) {
                const expl = document.createElement('div');
                expl.className = `wk-video-quiz-expl ${answeredIndex === q.answerIndex ? 'is-correct' : 'is-wrong'}`;
                expl.innerHTML = `<strong>${answeredIndex === q.answerIndex ? '✓ Correct:' : '✗ Explanation:'}</strong> <span lang="${tLang}">${_esc(q.explanation)}</span>`;
                card.appendChild(expl);
            }

            wrap.appendChild(card);
        });

        if (Object.keys(_quizAnswers).length > 0) {
            const resetRow = document.createElement('div');
            resetRow.className = 'wk-video-quiz-actions';
            const resetBtn = document.createElement('button');
            resetBtn.type = 'button';
            resetBtn.className = 'wk-music-btn';
            resetBtn.id = 'wk-video-quiz-reset';
            resetBtn.textContent = 'Reset Quiz';
            resetBtn.addEventListener('click', () => {
                _quizAnswers = {};
                _prepareQuizOptionOrder(video);
                _renderTabBody();
            });
            resetRow.appendChild(resetBtn);
            wrap.appendChild(resetRow);
        }

        sheetEl.appendChild(wrap);
    }

    // ----------------------------------------
    // TAB 2: FILL-IN-THE-BLANK (CLOZE)
    // ----------------------------------------
    function _renderCloze(sheetEl, video) {
        const clozeLines = video.cloze || [];
        if (!clozeLines.length) {
            sheetEl.innerHTML = '<div class="gd-empty">No fill-in-the-blank exercises available for this video.</div>';
            return;
        }

        const stanzaEl = document.createElement('div');
        stanzaEl.className = 'wk-music-stanza';

        clozeLines.forEach((line, lineIdx) => {
            const lineEl = document.createElement('div');
            lineEl.className = 'wk-music-line';

            // Cloze item number badge
            const numBadge = document.createElement('span');
            numBadge.className = 'wk-video-cloze-num';
            numBadge.textContent = `${lineIdx + 1}.`;
            lineEl.appendChild(numBadge);

            const regex = /\[(.*?)\]/g;
            const parts = line.text.split(regex);

            parts.forEach((part, idx) => {
                const isTargetBlank = (idx % 2 === 1);
                if (isTargetBlank) {
                    const targetWord = part;

                    if (_clozeSubMode === 'easy') {
                        const select = document.createElement('select');
                        select.className = 'wk-music-blank-select';
                        select.dataset.answer = targetWord;
                        select.setAttribute('aria-label', `Missing word for item ${lineIdx + 1}`);

                        const emptyOpt = document.createElement('option');
                        emptyOpt.value = '';
                        emptyOpt.textContent = '— ? —';
                        select.appendChild(emptyOpt);

                        const opts = Array.isArray(line.options) && line.options.length ? line.options.slice() : [targetWord];
                        if (!opts.includes(targetWord)) opts.push(targetWord);
                        const shuffled = opts.slice().sort(() => Math.random() - 0.5);

                        shuffled.forEach(opt => {
                            const o = document.createElement('option');
                            o.value = opt;
                            o.textContent = opt;
                            select.appendChild(o);
                        });

                        select.addEventListener('change', () => {
                            select.classList.remove('is-correct', 'is-wrong');
                            _updateScoreReadout();
                        });

                        lineEl.appendChild(select);
                    } else {
                        const input = document.createElement('input');
                        input.type = 'text';
                        input.className = 'wk-music-blank-input';
                        input.dataset.answer = targetWord;
                        input.placeholder = '____';
                        input.setAttribute('aria-label', `Missing word for item ${lineIdx + 1}`);
                        input.addEventListener('input', () => {
                            input.classList.remove('is-correct', 'is-wrong');
                            _updateScoreReadout();
                        });
                        input.addEventListener('keydown', (e) => {
                            if (e.key === 'Enter') _checkClozeAnswers();
                        });
                        lineEl.appendChild(input);
                    }
                } else {
                    if (typeof Reader !== 'undefined' && Reader.makeClickable) {
                        const partSpan = document.createElement('span');
                        partSpan.innerHTML = Reader.makeClickable(part);
                        lineEl.appendChild(partSpan);
                    } else {
                        const words = part.split(' ');
                        words.forEach((w, wIdx) => {
                            if (!w) return;
                            const span = document.createElement('span');
                            span.className = 'wk-music-word-tap word';
                            span.textContent = w;
                            const cleanWord = w.toLowerCase().replace(/[¿¡,.]/g, '');
                            span.addEventListener('click', (e) => _handleWordTap(cleanWord, e));
                            lineEl.appendChild(span);
                            if (wIdx < words.length - 1) {
                                lineEl.appendChild(document.createTextNode(' '));
                            }
                        });
                    }
                }
            });

            if (_showTranslations && line.english) {
                const transEl = document.createElement('div');
                transEl.className = 'wk-music-line-trans wk-video-line-trans';
                transEl.textContent = line.english;
                lineEl.appendChild(transEl);
            }

            if (line.note) {
                const noteEl = document.createElement('div');
                noteEl.className = `wk-music-line-note wk-video-line-note${_clozeChecked ? '' : ' hidden'}`;
                noteEl.innerHTML = `<span class="wk-note-tag">Tip</span> <span class="wk-note-body">${_esc(line.note)}</span>`;
                lineEl.appendChild(noteEl);
            }

            stanzaEl.appendChild(lineEl);
        });

        sheetEl.appendChild(stanzaEl);
    }

    // ----------------------------------------
    // TAB 3: TRANSCRIPT
    // ----------------------------------------
    function _renderTranscript(sheetEl, video) {
        const paragraphs = video.paragraphs || [];
        if (!paragraphs.length) {
            sheetEl.innerHTML = '<div class="gd-empty">No transcript available for this video.</div>';
            return;
        }

        const tLang = _targetLangAttr();
        const wrap = document.createElement('div');
        wrap.className = 'wk-video-transcript-wrap';

        paragraphs.forEach((p, idx) => {
            const pBox = document.createElement('div');
            pBox.className = 'wk-video-p-box';

            const targetText = p.target || p.hungarian || p.spanish || p.text || '';
            const textEl = document.createElement('div');
            textEl.className = 'wk-video-spanish-text wk-video-target-text';
            textEl.setAttribute('lang', tLang);

            if (typeof Reader !== 'undefined' && Reader.makeClickable) {
                textEl.innerHTML = Reader.makeClickable(targetText);
            } else {
                textEl.textContent = targetText;
            }
            pBox.appendChild(textEl);

            if (_showTranslations && p.english) {
                const engP = document.createElement('div');
                engP.className = 'wk-video-eng-text';
                engP.textContent = p.english;
                pBox.appendChild(engP);
            }

            wrap.appendChild(pBox);
        });

        sheetEl.appendChild(wrap);
    }

    // ----------------------------------------
    // CLOZE CHECKING & SCORE
    // ----------------------------------------
    function _checkClozeAnswers() {
        const root = _container;
        if (!root) return;
        const blanks = root.querySelectorAll('.wk-music-blank-select, .wk-music-blank-input');
        let correctCount = 0;

        blanks.forEach(el => {
            const answer = _normalize(el.dataset.answer);
            const val = _normalize(el.value);
            if (val && val === answer) {
                el.classList.add('is-correct');
                el.classList.remove('is-wrong');
                correctCount++;
            } else if (val) {
                el.classList.add('is-wrong');
                el.classList.remove('is-correct');
            } else {
                el.classList.remove('is-correct', 'is-wrong');
            }
        });

        // Reveal tips/notes upon checking answers
        _clozeChecked = true;
        root.querySelectorAll('.wk-video-line-note').forEach(note => {
            note.classList.remove('hidden');
        });

        _updateScoreReadout(`${correctCount} of ${blanks.length} correct`);
        if (blanks.length > 0 && typeof DrillHistory !== 'undefined' && DrillHistory.record) {
            DrillHistory.record('video', { correct: correctCount, wrong: blanks.length - correctCount });
        }
        if (correctCount > 0 && _currentVideoId && !_awardedVideos.has(_currentVideoId) && typeof XP !== 'undefined' && typeof XP.award === 'function') {
            _awardedVideos.add(_currentVideoId);
            XP.award(correctCount * 3, 'video-driller', 'Learn from Video');
        }
        _showToast(`${correctCount} of ${blanks.length} correct`);
    }

    function _revealClozeAnswers() {
        const root = _container;
        if (!root) return;
        const blanks = root.querySelectorAll('.wk-music-blank-select, .wk-music-blank-input');
        blanks.forEach(el => {
            el.value = el.dataset.answer;
            el.classList.add('is-correct');
            el.classList.remove('is-wrong');
        });

        // Reveal tips/notes upon revealing answers
        _clozeChecked = true;
        root.querySelectorAll('.wk-video-line-note').forEach(note => {
            note.classList.remove('hidden');
        });

        _updateScoreReadout(`${blanks.length} of ${blanks.length} correct`);
    }

    function _resetClozeExercises() {
        const root = _container;
        if (!root) return;
        const blanks = root.querySelectorAll('.wk-music-blank-select, .wk-music-blank-input');
        blanks.forEach(el => {
            el.value = '';
            el.classList.remove('is-correct', 'is-wrong');
        });

        // Hide tips/notes upon reset
        _clozeChecked = false;
        root.querySelectorAll('.wk-video-line-note').forEach(note => {
            note.classList.add('hidden');
        });

        _updateScoreReadout();
    }

    function _updateScoreReadout(overrideText) {
        const readout = document.getElementById('wk-video-score-readout');
        if (!readout) return;

        if (overrideText) {
            readout.textContent = overrideText;
            return;
        }

        const current = _getCurrentVideo();
        if (_activeTab === 'quiz') {
            const questions = current.questions || [];
            const answered = Object.keys(_quizAnswers).length;
            let correct = 0;
            questions.forEach(q => {
                if (_quizAnswers[q.id] === q.answerIndex) correct++;
            });
            readout.textContent = answered === 0 ? `0 of ${questions.length} answered` : `${correct} of ${questions.length} correct`;
        } else if (_activeTab === 'cloze') {
            const root = _container;
            if (!root) return;
            const blanks = root.querySelectorAll('.wk-music-blank-select, .wk-music-blank-input');
            let answered = 0;
            blanks.forEach(b => { if (b.value && b.value.trim()) answered++; });
            readout.textContent = `${answered} of ${blanks.length} answered`;
        } else {
            readout.textContent = 'Reading mode';
        }
    }

    function _showToast(msg) {
        if (typeof UI !== 'undefined' && typeof UI.toast === 'function') {
            UI.toast(msg);
            return;
        }
        const t = document.createElement('div');
        t.style.position = 'fixed';
        t.style.bottom = '24px';
        t.style.left = '50%';
        t.style.transform = 'translateX(-50%)';
        t.style.background = 'var(--ink, #102a47)';
        t.style.color = '#fff';
        t.style.padding = '8px 16px';
        t.style.borderRadius = '2px';
        t.style.fontSize = '13px';
        t.style.zIndex = '9999';
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(() => t.remove(), 2200);
    }

    async function _handleWordTap(cleanWord, event) {
        if (event && event.stopPropagation) event.stopPropagation();
        if (typeof showWord === 'function') {
            showWord(cleanWord, [cleanWord], 0, false, cleanWord);
            return;
        }
        if (typeof Reader !== 'undefined' && typeof Reader.showWord === 'function') {
            Reader.showWord(cleanWord, [cleanWord], 0, false, cleanWord);
        }
    }

    // ----------------------------------------
    // EVENT BINDINGS
    // ----------------------------------------
    function _attachEvents() {
        if (!_container) return;

        // Open-row catalog picker
        _container.querySelectorAll('[data-pick-video]').forEach(btn => {
            btn.addEventListener('click', () => {
                _currentVideoId = btn.getAttribute('data-pick-video');
                _quizAnswers = {};
                _clozeChecked = false;
                _prepareQuizOptionOrder(_getCurrentVideo());
                _renderShell();
            });
        });

        // Back to videos catalog
        const backBtn = _container.querySelector('[data-action="back-to-videos"]');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                const iframe = document.getElementById('wk-video-yt-iframe');
                if (iframe) iframe.src = 'about:blank';
                _currentVideoId = null;
                _container.innerHTML = _renderBaseHtml();
                _attachEvents();
            });
        }

        // Translation toggle
        const toggleBtn = document.getElementById('wk-video-toggle-trans');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                _showTranslations = !_showTranslations;
                toggleBtn.textContent = _showTranslations ? 'Translations: On' : 'Translations: Off';
                toggleBtn.classList.toggle('is-on', _showTranslations);
                toggleBtn.setAttribute('aria-pressed', _showTranslations ? 'true' : 'false');
                _renderTabBody();
            });
        }

        // Tab buttons (toggle submodes visibility without recreating YouTube iframe)
        _container.querySelectorAll('[data-video-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-video-tab');
                if (target === _activeTab) return;
                _activeTab = target;

                _container.querySelectorAll('[data-video-tab]').forEach(b => {
                    const active = b.getAttribute('data-video-tab') === _activeTab;
                    b.classList.toggle('is-active', active);
                    b.setAttribute('aria-selected', active ? 'true' : 'false');
                });

                _renderTabBody();
            });
        });

        // Cloze sub-mode buttons
        const subEasy = document.getElementById('wk-video-sub-easy');
        const subHard = document.getElementById('wk-video-sub-hard');
        if (subEasy) {
            subEasy.addEventListener('click', () => {
                if (_clozeSubMode === 'easy') return;
                _clozeSubMode = 'easy';
                _clozeChecked = false;
                subEasy.classList.add('is-active');
                subEasy.setAttribute('aria-pressed', 'true');
                if (subHard) { subHard.classList.remove('is-active'); subHard.setAttribute('aria-pressed', 'false'); }
                _renderTabBody();
            });
        }
        if (subHard) {
            subHard.addEventListener('click', () => {
                if (_clozeSubMode === 'hard') return;
                _clozeSubMode = 'hard';
                _clozeChecked = false;
                subHard.classList.add('is-active');
                subHard.setAttribute('aria-pressed', 'true');
                if (subEasy) { subEasy.classList.remove('is-active'); subEasy.setAttribute('aria-pressed', 'false'); }
                _renderTabBody();
            });
        }

        // Cloze action buttons
        const btnCheck = document.getElementById('wk-video-btn-check');
        if (btnCheck) btnCheck.addEventListener('click', _checkClozeAnswers);

        const btnReveal = document.getElementById('wk-video-btn-reveal');
        if (btnReveal) btnReveal.addEventListener('click', _revealClozeAnswers);

        const btnReset = document.getElementById('wk-video-btn-reset');
        if (btnReset) btnReset.addEventListener('click', _resetClozeExercises);
    }

    function _renderShell() {
        if (!_container) return;
        _container.innerHTML = _renderBaseHtml();
        _attachEvents();
        _renderTabBody();
    }

    // ----------------------------------------
    // PUBLIC INTERFACE
    // ----------------------------------------
    async function render(container, options) {
        const gen = ++_renderGen;
        _container = container;
        if (!_container) return;

        _container.innerHTML = '<div class="gd-loading">Loading authentic video library…</div>';

        _videos = await _loadVideos();
        if (gen !== _renderGen) return;
        if (!_videos || !_videos.length) {
            _container.innerHTML = '<div class="gd-empty">No authentic video drills found for this language.</div>';
            return;
        }

        if (options && options.videoId && _videos.some(v => v.id === options.videoId)) {
            _currentVideoId = options.videoId;
            _quizAnswers = {};
            _clozeChecked = false;
            _prepareQuizOptionOrder(_getCurrentVideo());
            _renderShell();
        } else {
            _currentVideoId = null;
            _quizAnswers = {};
            _clozeChecked = false;
            _container.innerHTML = _renderBaseHtml();
            _attachEvents();
        }
    }

    function stop() {
        _renderGen++;
        const iframe = document.getElementById('wk-video-yt-iframe');
        if (iframe) {
            iframe.src = 'about:blank';
        }
    }

    return {
        render,
        stop
    };
})();

if (typeof window !== 'undefined') {
    window.VideoDriller = VideoDriller;
}
