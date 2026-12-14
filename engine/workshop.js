// ============================================
// WORKSHOP
// ============================================
// Workshop is a hub, not a driller itself: it owns #drills-root and hands off
// to whichever driller the learner picks. Each driller (Verbs, GrammarDriller,
// ...) renders into its own container and knows nothing about the others —
// Workshop just remembers which one is open and draws the "back" chrome
// around it.

const Workshop = (function () {
    'use strict';

    // Hidden pre-launch; flip to true after post-launch Exam Prep review (ROADMAP 165).
    const SHOW_EXAMS = false;

    // `langs` is omitted where a driller is genuinely language-agnostic
    // (drawn from generated indexes that, once HUNGARIAN_READER_IMPLEMENTATION_BRIEF.md's
    // language-scoping fix lands, resolve per course) — those fail gracefully
    // to an honest empty pool today, which is a fine state to show. `verbs`
    // is the one exception: imports/verbs/verb-list.js is a plain global
    // script with no language scoping at all, so without a gate here a
    // Hungarian learner would silently drill *Spanish* conjugation under a
    // Hungarian course — wrong content, not just missing content — until
    // engine/verbs/ gets the rewrite multi-language-plan already calls for.
    const DRILLERS = [
        {
            id: 'speaking',
            icon: 'speaking',
            title: 'Speaking Practice',
            sub: () => `Practise pronunciation, shadowing, and open-ended oral production.`,
            containerId: 'speaking-driller-root',
            category: 'studios'
        },
        {
            id: 'writing',
            icon: 'writing',
            title: 'Writing Practice',
            sub: () => `Sentence translation and open-ended written production with CEFR grading.`,
            containerId: 'writing-driller-root',
            category: 'studios'
        },
        {
            id: 'hu-verb-studio',
            icon: 'hu-morphology',
            title: 'Verb & Morphology Practice',
            sub: 'Conjugation, verbal prefixes, suffixes, and word decomposition.',
            containerId: 'hu-verb-studio-root',
            langs: ['hu'],
            category: 'studios'
        },
        {
            id: 'fr-grammar-studio',
            icon: 'grammar-studio',
            title: 'French Grammar Studio',
            sub: 'Contrastive topics: passé composé vs imparfait, partitives, clitic pronouns, agreement & subjunctive.',
            containerId: 'fr-grammar-studio-root',
            langs: ['fr'],
            category: 'studios'
        },
        {
            id: 'it-grammar-studio',
            icon: 'grammar-studio',
            title: 'Italian Grammar Studio',
            sub: 'Contrastive topics: preposizioni articolate, essere vs avere, pronomi combinati, ci & ne & congiuntivo.',
            containerId: 'it-grammar-studio-root',
            langs: ['it'],
            category: 'studios'
        },
        {
            id: 'pl-grammar-studio',
            icon: 'grammar-studio',
            title: 'Polish Grammar Studio',
            sub: 'Contrastive topics: Biernik vs Dopełniacz, Narzędnik & Miejscownik, aspect pairs, virile plurals & clitics.',
            containerId: 'pl-grammar-studio-root',
            langs: ['pl'],
            category: 'studios'
        },
        {
            id: 'cs-grammar-studio',
            icon: 'grammar-studio',
            title: 'Czech Grammar Studio',
            sub: 'Contrastive topics: 7 cases & Vocative, verbal aspect, motion prefixes, past clitics & spoken Czech.',
            containerId: 'cs-grammar-studio-root',
            langs: ['cs'],
            category: 'studios'
        },
        {
            id: 'sk-grammar-studio',
            icon: 'grammar-studio',
            title: 'Slovak Grammar Studio',
            sub: 'Contrastive topics: 6 cases, rhythmic law & diphthongs, aspect pairs, motion prefixes & past clitics.',
            containerId: 'sk-grammar-studio-root',
            langs: ['sk'],
            category: 'studios'
        },
        {
            id: 'es-grammar-studio',
            icon: 'grammar-studio',
            title: 'Spanish Grammar Studio',
            sub: 'Contrastive topics: ser vs estar, por vs para, preterite vs imperfect, clitic pronouns & subjunctive.',
            containerId: 'es-grammar-studio-root',
            langs: ['es', 'es-latam', 'es-es'],
            category: 'studios'
        },
        {
            id: 'hu-cultural-exam',
            icon: 'hu-cultural-exam',
            title: 'Hungarian Cultural Exam',
            sub: 'Magyar kulturális ismereti vizsga · 6 official categories, explained artifacts, matching & 3 mock exams.',
            containerId: 'hu-cultural-exam-root',
            langs: ['hu'],
            category: 'exams',
            level: 'B1'
        },
        {
            id: 'es-ccse-exam',
            icon: 'es-ccse-exam',
            title: 'Spanish CCSE Exam',
            sub: 'Prueba CCSE · Conocimientos Constitucionales y Socioculturales de España (Instituto Cervantes). 5 tareas, 25 preguntas y simulacros.',
            containerId: 'es-ccse-exam-root',
            langs: ['es', 'es-es', 'es-latam'],
            category: 'exams',
            level: 'A2'
        },
        {
            id: 'es-dele-a1-exam',
            icon: 'es-dele-exam',
            title: 'DELE A1 Exam Prep',
            sub: 'Prueba DELE A1 · Instituto Cervantes. Entrenamiento por tareas oficiales: lectura, audición, escritura y conversación.',
            containerId: 'es-dele-a1-exam-root',
            langs: ['es', 'es-latam', 'es-es'],
            category: 'exams',
            level: 'A1'
        },
        {
            id: 'es-dele-a2-exam',
            icon: 'es-dele-exam',
            title: 'DELE A2 Exam Prep',
            sub: 'Prueba DELE A2 · Instituto Cervantes. Entrenamiento por tareas oficiales: lectura, audición, escritura y conversación.',
            containerId: 'es-dele-a2-exam-root',
            langs: ['es', 'es-latam', 'es-es'],
            category: 'exams',
            level: 'A2'
        },
        {
            id: 'es-dele-b1-exam',
            icon: 'es-dele-exam',
            title: 'DELE B1 Exam Prep',
            sub: 'Prueba DELE B1 · Instituto Cervantes. Entrenamiento por tareas oficiales: lectura, audición, escritura y conversación.',
            containerId: 'es-dele-b1-exam-root',
            langs: ['es', 'es-latam', 'es-es'],
            category: 'exams',
            level: 'B1'
        },
        {
            id: 'es-dele-b2-exam',
            icon: 'es-dele-exam',
            title: 'DELE B2 Exam Prep',
            sub: 'Prueba DELE B2 · Instituto Cervantes. Entrenamiento por tareas oficiales: lectura, audición, escritura y conversación.',
            containerId: 'es-dele-b2-exam-root',
            langs: ['es', 'es-latam', 'es-es'],
            category: 'exams',
            level: 'B2'
        },
        {
            id: 'es-dele-c1-exam',
            icon: 'es-dele-exam',
            title: 'DELE C1 Exam Prep',
            sub: 'Prueba DELE C1 · Instituto Cervantes. Entrenamiento por tareas oficiales: lectura, audición, escritura y conversación.',
            containerId: 'es-dele-c1-exam-root',
            langs: ['es', 'es-latam', 'es-es'],
            category: 'exams',
            level: 'C1'
        },
        {
            id: 'hu-ecl-a1-exam',
            icon: 'hu-ecl-exam',
            title: 'A1 Pre-ECL Exam Prep',
            sub: 'A1 szintű gyakorlóvizsga (a hivatalos ECL nyelvvizsga A2 szinttől indul). Olvasásértés, hallásértés, írásbeli és szóbeli készségek.',
            containerId: 'hu-ecl-a1-exam-root',
            langs: ['hu'],
            category: 'exams',
            level: 'A1'
        },
        {
            id: 'hu-ecl-a2-exam',
            icon: 'hu-ecl-exam',
            title: 'ECL A2 Exam Prep',
            sub: 'ECL A2 nyelvvizsga · Pécsi Tudományegyetem. Olvasásértés, hallásértés, írásbeli és szóbeli készségek feladatonként.',
            containerId: 'hu-ecl-a2-exam-root',
            langs: ['hu'],
            category: 'exams',
            level: 'A2'
        },
        {
            id: 'hu-ecl-b1-exam',
            icon: 'hu-ecl-exam',
            title: 'ECL B1 Exam Prep',
            sub: 'ECL B1 nyelvvizsga · Pécsi Tudományegyetem. Olvasásértés, hallásértés, írásbeli és szóbeli készségek feladatonként.',
            containerId: 'hu-ecl-b1-exam-root',
            langs: ['hu'],
            category: 'exams',
            level: 'B1'
        },
        {
            id: 'hu-ecl-b2-exam',
            icon: 'hu-ecl-exam',
            title: 'ECL B2 Exam Prep',
            sub: 'ECL B2 nyelvvizsga · Pécsi Tudományegyetem. Olvasásértés, hallásértés, írásbeli és szóbeli készségek feladatonként.',
            containerId: 'hu-ecl-b2-exam-root',
            langs: ['hu'],
            category: 'exams',
            level: 'B2'
        },
        {
            id: 'hu-ecl-c1-exam',
            icon: 'hu-ecl-exam',
            title: 'ECL C1 Exam Prep',
            sub: 'ECL C1 nyelvvizsga · Pécsi Tudományegyetem. Olvasásértés, hallásértés, írásbeli és szóbeli készségek feladatonként.',
            containerId: 'hu-ecl-c1-exam-root',
            langs: ['hu'],
            category: 'exams',
            level: 'C1'
        },
        {
            id: 'it-cils-exam',
            icon: 'es-dele-exam',
            title: 'CILS B1 Exam Prep',
            sub: 'Certificazione di Italiano come Lingua Straniera · Università per Stranieri di Siena. Ascolto, lettura, produzione scritta e orale.',
            containerId: 'it-cils-exam-root',
            langs: ['it'],
            category: 'exams',
            level: 'B1'
        },
        {
            id: 'fr-delf-exam',
            icon: 'es-dele-exam',
            title: 'DELF B1 Exam Prep',
            sub: "Diplôme d'études en langue française · France Éducation international. Compréhension des écrits, écoute, production écrite et orale.",
            containerId: 'fr-delf-exam-root',
            langs: ['fr'],
            category: 'exams',
            level: 'B1'
        },
        {
            id: 'pl-certyfikat-b1-exam',
            icon: 'es-dele-exam',
            title: 'Certyfikat Polski B1 Exam Prep',
            sub: 'Państwowa Komisja do spraw Poświadczania Znajomości Języka Polskiego. Rozumienie ze słuchu, czytanie, pisanie i mówienie.',
            containerId: 'pl-certyfikat-b1-exam-root',
            langs: ['pl'],
            category: 'exams',
            level: 'B1'
        },
        {
            id: 'cs-cce-b1-exam',
            icon: 'es-dele-exam',
            title: 'CCE-B1 Czech Exam Prep',
            sub: 'Certifikovaná zkouška z češtiny pro cizince · ÚJOP UK. Čtení, poslech, gramatika, psaní a mluvení.',
            containerId: 'cs-cce-b1-exam-root',
            langs: ['cs'],
            category: 'exams',
            level: 'B1'
        },
        {
            id: 'sk-ecl-b1-exam',
            icon: 'es-dele-exam',
            title: 'ECL Slovak B1 Exam Prep',
            sub: 'Skúška ECL zo slovenského jazyka · Univerzita Komenského (SAS). Čítanie, počúvanie, písanie a ústna časť.',
            containerId: 'sk-ecl-b1-exam-root',
            langs: ['sk'],
            category: 'exams',
            level: 'B1'
        },
        {
            id: 'verbs',
            icon: 'verbs',
            title: 'Verb Practice',
            sub: 'Conjugation tables and speed drills.',
            containerId: 'verb-driller-root',
            langs: ['es', 'es-latam', 'es-es', 'fr', 'it', 'pl', 'cs', 'sk'],
            category: 'foundations'
        },

        {
            id: 'listening',
            icon: 'listening',
            title: 'Listening Practice',
            sub: () => `Decoding drills, song lyrics, authentic video journalism, and CEFR listening comprehension.`,
            containerId: 'listening-studio-root',
            category: 'studios'
        },
        {
            id: 'grammar',
            icon: 'grammar',
            title: 'Grammar Practice',
            sub: 'Skill-by-skill drills linked directly to your lessons.',
            containerId: 'grammar-driller-root',
            langs: ['es', 'es-latam', 'es-es', 'hu'],
            category: 'foundations'
        },
        {
            id: 'vocabulary',
            icon: 'vocabulary',
            title: 'Vocabulary Practice',
            sub: 'Meaning and context, drawn from every word taught.',
            containerId: 'vocabulary-driller-root',
            category: 'foundations',
            // Every exercise here infers a word from a real sentence context
            // (see PARLOUR_VOCABULARY_DRILLER_SPEC.md) — below B1 the
            // learner doesn't yet know enough surrounding vocabulary/grammar
            // for that inference to work, so it reads as a bare guessing
            // game rather than a useful drill. Gated the same way a
            // language-unavailable driller is: hidden from the picker, and
            // render() below bounces back to the picker if something still
            // tries to open it directly.
            minLevel: 'B1'
        }
    ];

    function _available(driller) {
        if (!SHOW_EXAMS && _isExam(driller)) return false;
        if (driller.langs) {
            const currentLang = typeof Lang !== 'undefined' ? Lang.code() : 'es-latam';
            if (!driller.langs.some(l => l === currentLang || currentLang.startsWith(l + '-'))) return false;
        }
        if (driller.minLevel) {
            const order = (typeof LEVEL_ORDER !== 'undefined') ? LEVEL_ORDER : ['A1', 'A2', 'B1', 'B2', 'C1'];
            const level = (typeof LearnerPath !== 'undefined' && LearnerPath.currentLevel) ? LearnerPath.currentLevel() : 'A1';
            if (order.indexOf(level) < order.indexOf(driller.minLevel)) return false;
        }
        return true;
    }

    // Each driller's own mark, two-tone in the same --wash/--ink/--accent
    // formula as the Lessons path art (PATH_SHAPES in engine/curriculum.js)
    // — the visual language the user asked to keep for future work. These
    // used to borrow icons from unrelated sections (Translation wore the
    // Library icon, Vocabulary wore the Decks icon); each is now its own.
    const DRILLER_ICONS = {
        // a table corner — rows and columns, the conjugation grid
        verbs: '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 50 50 8A42 42 0 0 1 92 50Z" class="ps-ink"/><rect x="20" y="60" width="16" height="16" class="ps-accent"/>',
        // a rule bracketing a peak — structure, the shape of a sentence
        grammar: '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 10 84 70 16 70Z" class="ps-ink"/><circle cx="50" cy="10" r="7" class="ps-accent"/>',
        // a disc split in two and rejoined at the centre — meaning crossing between languages
        translation: '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 8A42 42 0 0 1 50 92Z" class="ps-ink"/><circle cx="50" cy="50" r="7" class="ps-accent"/>',
        // a card standing on the disc — one word, given room
        vocabulary: '<circle cx="50" cy="50" r="42" class="ps-wash"/><rect x="30" y="22" width="30" height="42" rx="2" class="ps-ink"/><rect x="38" y="70" width="14" height="10" class="ps-accent"/>',
        // a waveform — sound decoded into bars
        listening: '<circle cx="50" cy="50" r="42" class="ps-wash"/><rect x="28" y="40" width="8" height="20" class="ps-ink"/><rect x="46" y="26" width="8" height="48" class="ps-ink"/><rect x="64" y="40" width="8" height="20" class="ps-accent"/>',
        // a microphone capsule with a projection beacon — oral production
        speaking: '<circle cx="50" cy="50" r="42" class="ps-wash"/><rect x="42" y="22" width="16" height="28" rx="8" class="ps-ink"/><path d="M34 40a16 16 0 0 0 32 0" class="ps-ink" fill="none" stroke="currentColor" stroke-width="4"/><line x1="50" y1="56" x2="50" y2="72" class="ps-ink" stroke="currentColor" stroke-width="4"/><line x1="38" y1="72" x2="62" y2="72" class="ps-ink" stroke="currentColor" stroke-width="4"/><circle cx="72" cy="28" r="6" class="ps-accent"/>',
        // a quill and manuscript — written production
        writing: '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M30 70 L65 35 L75 45 L40 80 L25 85 Z" class="ps-ink"/><line x1="60" y1="40" x2="70" y2="50" class="ps-wash" stroke="currentColor" stroke-width="2"/><circle cx="75" cy="25" r="5" class="ps-accent"/>',
        // beamed eighth notes — music, rhythm and lyrics
        music: '<circle cx="50" cy="50" r="42" class="ps-wash"/><circle cx="38" cy="65" r="9" class="ps-ink"/><circle cx="68" cy="53" r="9" class="ps-accent"/><path d="M47 65V24l30-6v35" class="ps-ink" fill="none" stroke="currentColor" stroke-width="4"/><polygon points="45,24 77,18 77,28 45,34" class="ps-ink"/>',
        // a root block with a smaller piece attached at its edge — a
        // suffix/case ending joining onto a stem
        'hu-suffix': '<circle cx="50" cy="50" r="42" class="ps-wash"/><rect x="20" y="34" width="36" height="32" class="ps-ink"/><rect x="56" y="42" width="20" height="16" class="ps-accent"/>',
        // the same join, mirrored — a prefix attaching ahead of the stem
        'hu-prefix': '<circle cx="50" cy="50" r="42" class="ps-wash"/><rect x="44" y="34" width="36" height="32" class="ps-ink"/><rect x="24" y="42" width="20" height="16" class="ps-accent"/>',
        // a word split into stacked segments — decomposition
        'hu-morphology': '<circle cx="50" cy="50" r="42" class="ps-wash"/><rect x="26" y="26" width="48" height="12" class="ps-ink"/><rect x="26" y="44" width="48" height="12" class="ps-accent"/><rect x="26" y="62" width="30" height="12" class="ps-ink"/>',
        // the table-corner mark again, distinct fill order from the
        // Spanish Verb Driller's since only one of the two ever shows
        'hu-verb': '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M50 92 50 8A42 42 0 0 1 50 92Z" class="ps-ink"/><rect x="60" y="60" width="16" height="16" class="ps-accent"/>',
        // a dome/arch crowned with an accent jewel — Hungarian Cultural Exam
        'hu-cultural-exam': '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M26 70V48a24 24 0 0 1 48 0v22Z" class="ps-ink"/><circle cx="50" cy="20" r="7" class="ps-accent"/>',
        // classical pillars supporting an arch with a royal crown jewel — Spanish CCSE Exam
        'es-ccse-exam': '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M25 72h50v-5H25v5Zm6-9h6V34h-6v29Zm16 0h6V34h-6v29Zm16 0h6V34h-6v29ZM22 30h56l-28-13-28 13Z" class="ps-ink"/><circle cx="50" cy="21" r="5" class="ps-accent"/>',
        // diploma parchment with ribbon seal — Spanish DELE Exam
        'es-dele-exam': '<circle cx="50" cy="50" r="42" class="ps-wash"/><path d="M28 26h44v48H28z" class="ps-ink"/><line x1="36" y1="36" x2="64" y2="36" class="ps-wash" stroke="currentColor" stroke-width="2.5"/><line x1="36" y1="44" x2="64" y2="44" class="ps-wash" stroke="currentColor" stroke-width="2.5"/><circle cx="50" cy="62" r="7" class="ps-accent"/><polygon points="46,67 43,77 50,73 57,77 54,67" class="ps-accent"/>',
        // geometric academic laurel seal — Hungarian ECL Exam
        'hu-ecl-exam': '<circle cx="50" cy="50" r="42" class="ps-wash"/><polygon points="50,22 58,36 74,38 62,50 65,66 50,58 35,66 38,50 26,38 42,36" class="ps-ink"/><circle cx="50" cy="45" r="7" class="ps-accent"/>'
    };

    function _drillerIcon(id) {
        // Row thumbnails come from the art registry (a grey accent; the
        // Workshop has nothing due, so none turns ochre).
        if (typeof Art !== 'undefined' && Art.thumb) {
            const t = Art.thumb(id);
            if (t) return t;
        }
        return `<svg class="wk-card-icon" viewBox="0 0 100 100" aria-hidden="true">${DRILLER_ICONS[id] || ''}</svg>`;
    }

    const RECENT_KEY = 'parlour.workshop.recent';

    function _getRecent() {
        try {
            const raw = localStorage.getItem(RECENT_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function _recordRecent(id) {
        if (!id) return;
        try {
            const list = _getRecent().filter(item => item !== id);
            list.unshift(id);
            localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 20)));
        } catch (_) {}
    }

    let _active = null; // null | 'verbs' | 'grammar'
    let _activeOptions = null; // passed through to the open driller's render(), e.g. { skill }
    let _activeTab = 'practice'; // 'practice' | 'exams'

    function _esc(text) {
        const d = document.createElement('div');
        d.textContent = text;
        return d.innerHTML;
    }

    function _renderCards(items) {
        return items.map(d => `
            <button type="button" class="wk-card" data-driller="${d.id}">
                ${_drillerIcon(d.icon)}
                <span class="wk-card-body">
                    <span class="wk-card-title">${d.level ? `<span class="wk-badge">${_esc(d.level)}</span>` : ''}${_esc(d.title)}</span>
                    <span class="wk-card-sub">${_esc(typeof d.sub === 'function' ? d.sub() : d.sub)}</span>
                </span>
            </button>
        `).join('');
    }

    function _isExam(d) {
        return d.category === 'exams' || (d.id && (d.id.includes('exam') || d.id.includes('ccse')));
    }

    function _pickerHtml() {
        const available = DRILLERS.filter(_available);
        const recent = _getRecent();
        const catRank = { studios: 0, foundations: 1 };
        const practiceItems = available
            .filter(d => !_isExam(d))
            .sort((a, b) => {
                const aRec = recent.indexOf(a.id);
                const bRec = recent.indexOf(b.id);
                if (aRec !== -1 || bRec !== -1) {
                    if (aRec === -1) return 1;
                    if (bRec === -1) return -1;
                    return aRec - bRec;
                }
                const aCat = catRank[a.category] ?? 2;
                const bCat = catRank[b.category] ?? 2;
                if (aCat !== bCat) return aCat - bCat;
                return DRILLERS.indexOf(a) - DRILLERS.indexOf(b);
            });
        const examItems = available.filter(d => _isExam(d)).sort((a, b) => {
            const levelOrder = ['a1', 'a2', 'b1', 'b2', 'c1'];
            const aIdx = a.level ? levelOrder.indexOf(a.level.toLowerCase()) : 99;
            const bIdx = b.level ? levelOrder.indexOf(b.level.toLowerCase()) : 99;
            if (aIdx !== bIdx) return aIdx - bIdx;
            return a.title.localeCompare(b.title);
        });

        if (!SHOW_EXAMS) {
            return `
                <div class="wk-picker">
                    <div class="wk-tab-content">
                        <div class="wk-cards-list">
                            ${_renderCards(practiceItems)}
                        </div>
                    </div>
                </div>
            `;
        }

        let contentHtml = '';
        if (_activeTab === 'exams') {
            if (examItems.length > 0) {
                contentHtml = `<div class="wk-cards-list">${_renderCards(examItems)}</div>`;
            } else {
                contentHtml = `
                    <div class="wk-empty-level">
                        <h4>Official Exam Preparation</h4>
                        <p>Official exam models and training modules for this language are currently in development.</p>
                    </div>
                `;
            }
        } else {
            contentHtml = `
                <div class="wk-cards-list">
                    ${_renderCards(practiceItems)}
                </div>
            `;
        }

        return `
            <div class="wk-picker">
                <div class="wk-tabs-bar" role="tablist">
                    <button type="button" class="wk-tab ${_activeTab === 'practice' ? 'is-active' : ''}" data-wk-tab="practice" role="tab" aria-selected="${_activeTab === 'practice'}">
                        Practice
                    </button>
                    <button type="button" class="wk-tab ${_activeTab === 'exams' ? 'is-active' : ''}" data-wk-tab="exams" role="tab" aria-selected="${_activeTab === 'exams'}">
                        Exam Preparation
                    </button>
                </div>
                <div class="wk-tab-content">
                    ${contentHtml}
                </div>
            </div>
        `;
    }

    function _activeHtml(driller) {
        return `
            <button type="button" class="wk-back" data-action="back" aria-label="Back to Workshop">
                <svg class="art icon wk-back-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline points="15 18 9 12 15 6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
                <span>Workshop</span>
            </button>
            <div id="${driller.containerId}"></div>
        `;
    }

    function _attachPickerEvents(root) {
        root.querySelectorAll('[data-driller]').forEach(btn => {
            btn.addEventListener('click', () => open(btn.dataset.driller));
        });

        root.querySelectorAll('[data-wk-tab]').forEach(tabBtn => {
            tabBtn.addEventListener('click', () => {
                _activeTab = tabBtn.dataset.wkTab;
                render();
            });
        });
    }

    function _attachActiveEvents(root) {
        const back = root.querySelector('[data-action="back"]');
        if (back) back.addEventListener('click', close);
    }

    // Every driller except Verbs (which predates this shape and manages its
    // own container directly) shares one render(container, options) shape —
    // shared with _stopActiveDriller() below, so the id-to-module mapping
    // lives in exactly one place.
    function _moduleFor(id) {
        const DRILLER_MODULES = {
            grammar: typeof GrammarDriller !== 'undefined' ? GrammarDriller : null,
            translation: typeof TranslationDriller !== 'undefined' ? TranslationDriller : null,
            vocabulary: typeof VocabularyDriller !== 'undefined' ? VocabularyDriller : null,
            listening: typeof ListeningStudio !== 'undefined' ? ListeningStudio : (typeof ListeningDriller !== 'undefined' ? ListeningDriller : null),
            'listening-studio': typeof ListeningStudio !== 'undefined' ? ListeningStudio : null,
            'listening-driller': typeof ListeningDriller !== 'undefined' ? ListeningDriller : null,
            speaking: typeof SpeakingDriller !== 'undefined' ? SpeakingDriller : null,
            writing: typeof WritingDriller !== 'undefined' ? WritingDriller : null,
            music: typeof MusicDriller !== 'undefined' ? MusicDriller : null,
            video: typeof VideoDriller !== 'undefined' ? VideoDriller : null,
            'hu-verb-studio': typeof HuVerbStudio !== 'undefined' ? HuVerbStudio : null,
            'fr-grammar-studio': typeof FrGrammarStudio !== 'undefined' ? FrGrammarStudio : null,
            'it-grammar-studio': typeof ItGrammarStudio !== 'undefined' ? ItGrammarStudio : null,
            'pl-grammar-studio': typeof PlGrammarStudio !== 'undefined' ? PlGrammarStudio : null,
            'cs-grammar-studio': typeof CsGrammarStudio !== 'undefined' ? CsGrammarStudio : null,
            'sk-grammar-studio': typeof SkGrammarStudio !== 'undefined' ? SkGrammarStudio : null,
            'es-grammar-studio': typeof EsGrammarStudio !== 'undefined' ? EsGrammarStudio : null,
            'it-cils-exam': typeof CilsB1Exam !== 'undefined' ? CilsB1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.CilsB1Exam : null),
            'fr-delf-exam': typeof DelfB1Exam !== 'undefined' ? DelfB1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.DelfB1Exam : null),
            'pl-certyfikat-b1-exam': typeof PlCertyfikatB1Exam !== 'undefined' ? PlCertyfikatB1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.PlCertyfikatB1Exam : null),
            'cs-cce-b1-exam': typeof CsCceB1Exam !== 'undefined' ? CsCceB1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.CsCceB1Exam : null),
            'sk-ecl-b1-exam': typeof SkEclB1Exam !== 'undefined' ? SkEclB1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.SkEclB1Exam : null),
            'hu-cultural-exam': typeof HuCulturalExam !== 'undefined' ? HuCulturalExam : null,
            'es-ccse-exam': typeof CcseExam !== 'undefined' ? CcseExam : null,
            'es-dele-a1-exam': typeof DeleA1Exam !== 'undefined' ? DeleA1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.DeleA1Exam : null),
            'es-dele-a2-exam': typeof DeleA2Exam !== 'undefined' ? DeleA2Exam : (typeof CefrExam !== 'undefined' ? CefrExam.DeleA2Exam : null),
            'es-dele-b1-exam': typeof DeleB1Exam !== 'undefined' ? DeleB1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.DeleB1Exam : null),
            'es-dele-b2-exam': typeof DeleB2Exam !== 'undefined' ? DeleB2Exam : (typeof CefrExam !== 'undefined' ? CefrExam.DeleB2Exam : null),
            'es-dele-c1-exam': typeof DeleC1Exam !== 'undefined' ? DeleC1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.DeleC1Exam : null),
            'hu-ecl-a1-exam': typeof EclA1Exam !== 'undefined' ? EclA1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.EclA1Exam : null),
            'hu-ecl-a2-exam': typeof EclA2Exam !== 'undefined' ? EclA2Exam : (typeof CefrExam !== 'undefined' ? CefrExam.EclA2Exam : null),
            'hu-ecl-b1-exam': typeof EclB1Exam !== 'undefined' ? EclB1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.EclB1Exam : null),
            'hu-ecl-b2-exam': typeof EclB2Exam !== 'undefined' ? EclB2Exam : (typeof CefrExam !== 'undefined' ? CefrExam.EclB2Exam : null),
            'hu-ecl-c1-exam': typeof EclC1Exam !== 'undefined' ? EclC1Exam : (typeof CefrExam !== 'undefined' ? CefrExam.EclC1Exam : null),
            'hu-verb': typeof HuVerbDriller !== 'undefined' ? HuVerbDriller : null,
            'hu-suffix': typeof HuSuffixDriller !== 'undefined' ? HuSuffixDriller : null,
            'hu-prefix': typeof HuPrefixDriller !== 'undefined' ? HuPrefixDriller : null,
            'hu-morphology': typeof HuMorphologyDriller !== 'undefined' ? HuMorphologyDriller : null
        };
        return DRILLER_MODULES[id] || null;
    }

    function _renderDriller(driller) {
        if (driller.id === 'verbs' && typeof Verbs !== 'undefined') {
            return Verbs.render(_activeOptions);
        } else if (_moduleFor(driller.id)) {
            const container = document.getElementById(driller.containerId);
            if (container) return _moduleFor(driller.id).render(container, _activeOptions);
        }
    }

    // Stops whatever the currently-open driller is doing (chiefly: a
    // Timed-mode setInterval) before Workshop switches away from it —
    // closing a driller, whether via its own back button or by leaving the
    // Workshop tab entirely, used to only swap out the DOM, leaving that
    // timer running forever against a container that no longer exists.
    function _stopActiveDriller() {
        if (!_active) return;
        if (_active === 'verbs') {
            if (typeof VerbsSpeed !== 'undefined') VerbsSpeed.reset();
            return;
        }
        const mod = _moduleFor(_active);
        if (mod && typeof mod.stop === 'function') mod.stop();
    }

    function render() {
        const root = document.getElementById('drills-root');
        if (!root) return;

        if (!_active) {
            root.innerHTML = _pickerHtml();
            _attachPickerEvents(root);
            return;
        }

        const driller = DRILLERS.find(d => d.id === _active);
        if (!driller || !_available(driller)) { _active = null; return render(); }

        root.innerHTML = _activeHtml(driller);
        _attachActiveEvents(root);
        return _renderDriller(driller);
    }

    // `options` is opaque here — Workshop just carries it to whichever
    // driller opens (e.g. `{ skill: 'location-with-ban-ben' }` for
    // GrammarDriller, from Home's post-unit practice nudge). A driller that
    // doesn't understand `options` just ignores the second render() arg.
    // Several drillers fetch content in their own render() before they can
    // draw anything, so open() shows a loading overlay across the gap
    // (see UI.showLoading) rather than leaving the old screen tappable.
    function _renderAndHideLoader(drillerTitle) {
        if (_active && typeof pushNavState === 'function') pushNavState('workshop');
        const label = drillerTitle ? `Loading ${drillerTitle}…` : 'Loading…';
        if (typeof UI !== 'undefined') UI.showLoading(label);
        return Promise.resolve(render()).finally(() => {
            if (typeof UI !== 'undefined') UI.hideLoading();
        });
    }

    function open(id, options) {
        _stopActiveDriller();
        // Transparent routing for Hungarian sub-drillers into the unified Verb & Morphology Studio
        if (id === 'hu-verb' || id === 'hu-suffix' || id === 'hu-prefix' || id === 'hu-morphology') {
            if (typeof Lang !== 'undefined' && Lang.code() !== 'hu') {
                Lang.set('hu');
            }
            _active = 'hu-verb-studio';
            _activeOptions = Object.assign({ activeTab: id }, options);
            _recordRecent(_active);
            return _renderAndHideLoader('Verb & Morphology Practice');
        }

        // Transparent routing for Translation driller into Writing Studio
        if (id === 'translation') {
            _active = 'writing';
            _activeOptions = Object.assign({ activeTab: 'translation' }, options);
            _recordRecent(_active);
            return _renderAndHideLoader('Writing Practice');
        }

        // Transparent routing for listening sub-drillers into Listening Studio
        if (id === 'listening-driller' || id === 'listening-decoding') {
            _active = 'listening';
            _activeOptions = Object.assign({ activeTab: 'decoding' }, options);
            _recordRecent(_active);
            return _renderAndHideLoader('Listening Practice');
        }
        if (id === 'listening-comprehension' || id === 'listening-studio') {
            _active = 'listening';
            _activeOptions = Object.assign({ activeTab: 'comprehension' }, options);
            _recordRecent(_active);
            return _renderAndHideLoader('Listening Practice');
        }


        if (id === 'exam-prep' || id === 'exams') {
            _active = null;
            _activeTab = SHOW_EXAMS ? 'exams' : 'practice';
            render();
            return;
        }

        const driller = DRILLERS.find(d => d.id === id);
        if (driller) {
            _activeTab = _isExam(driller) ? 'exams' : 'practice';
        }

        if (driller && driller.langs && typeof Lang !== 'undefined' && !driller.langs.includes(Lang.code())) {
            Lang.set(driller.langs[0]);
        }
        _active = id;
        _activeOptions = options || null;
        if (driller) _recordRecent(id);
        return _renderAndHideLoader(driller ? driller.title : null);
    }

    function close() {
        _stopActiveDriller();
        _active = null;
        _activeOptions = null;
        render();
    }

    function handleBack() {
        if (!_active) return false;
        const mod = _moduleFor(_active);
        if (mod && typeof mod.handleBack === 'function' && mod.handleBack()) {
            return true;
        }
        close();
        return true;
    }

    // Exposed for the bug-report button — it can only tell context apart at
    // the tab level (`#drills`) otherwise, so a flag filed from inside a
    // specific driller (Verb, Grammar, ...) would report the same generic
    // "drills" location as one filed from the driller picker itself.
    function activeDriller() {
        if (!_active) return null;
        const driller = DRILLERS.find(d => d.id === _active);
        return driller ? { id: driller.id, title: driller.title } : null;
    }

    document.addEventListener('language-changed', () => {
        const drillsTab = document.getElementById('drills');
        const isHidden = drillsTab && drillsTab.classList.contains('hidden');
        if (!_active) {
            if (!isHidden) render();
            return;
        }
        _stopActiveDriller();
        const driller = DRILLERS.find(d => d.id === _active);
        if (!driller || !_available(driller)) {
            _active = null;
            _activeOptions = null;
        }
        if (!isHidden) render();
    });

    // Whether a driller can be opened right now (language, minimum level) —
    // for buttons elsewhere that open one directly, so they don't offer a
    // driller that open() would only bounce back to the picker.
    function isAvailable(id) {
        const driller = DRILLERS.find(d => d.id === id);
        return driller ? _available(driller) : false;
    }

    function getDriller(id) {
        return DRILLERS.find(d => d.id === id) || null;
    }

    function drillers() {
        return DRILLERS.slice();
    }

    function registerDriller(def) {
        if (!def || !def.id) return;
        const idx = DRILLERS.findIndex(d => d.id === def.id);
        if (idx >= 0) DRILLERS[idx] = def;
        else DRILLERS.push(def);
    }

    function setTab(tab) {
        if (tab === 'exams' && !SHOW_EXAMS) return;
        if (tab === 'practice' || tab === 'exams') {
            _activeTab = tab;
            if (!_active) render();
        }
    }

    return { render, open, close, handleBack, activeDriller, isAvailable, setTab, getDriller, drillers, registerDriller };
})();

if (typeof window !== 'undefined') {
    window.Workshop = Workshop;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Workshop;
}
