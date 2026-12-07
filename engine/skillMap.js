// ============================================
// SKILL MAP (ROADMAP #131)
// ============================================
// Fine-grained mastery map across Grammar and Vocabulary skills, grouped by
// family × CEFR level and coloured by LearnerModel states (not-yet-seen,
// weak, developing, strong) plus "mislearned" from distractor_skills.
// Reuses existing Grammar Driller, grammar reference screens, and Decks.

const SkillMap = (function () {
    'use strict';

    const LEVEL_ORDER_FALLBACK = ['A1', 'A2', 'B1', 'B2', 'C1'];
    const STRONG_EASE = 2.3;
    const WEAK_EASE = 1.8;

    let _cache = null;
    let _cacheCourse = null;
    let _mode = 'grammar';       // 'grammar' | 'vocabulary'
    let _levelFilter = 'All';    // 'All' | 'A1'..'C1'
    let _stateFilter = 'all';    // 'all' | 'weak' | 'mislearned' | 'developing' | 'strong' | 'not-yet-seen'
    let _selectedId = null;
    let _ruleEscHandler = null;
    let _renderGen = 0;

    function esc(v) {
        if (typeof UI !== 'undefined' && typeof UI.escape === 'function') return UI.escape(v);
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function _activeCourse() {
        return (typeof Lang !== 'undefined' && typeof Lang.code === 'function') ? Lang.code() : 'es-latam';
    }

    function _levelOrder() {
        return (typeof LEVEL_ORDER !== 'undefined' && Array.isArray(LEVEL_ORDER)) ? LEVEL_ORDER : LEVEL_ORDER_FALLBACK;
    }

    function _humanize(slug) {
        return String(slug || '')
            .replace(/[-_]+/g, ' ')
            .replace(/\b\w/g, c => c.toUpperCase());
    }

    function _classifyEase(avgEase) {
        if (avgEase >= STRONG_EASE) return 'strong';
        if (avgEase < WEAK_EASE) return 'weak';
        return 'developing';
    }

    function _downgrade(state) {
        if (state === 'strong') return 'developing';
        return 'weak';
    }

    function _hasHistory(card) {
        return !!(card && ((card.reps || 0) > 0 || (card.lapses || 0) > 0 || (card.attempts || 0) > 0));
    }

    function _familyLookup(familiesData) {
        const gram = {};
        const vocab = {};
        if (familiesData && Array.isArray(familiesData.grammar)) {
            familiesData.grammar.forEach((f, idx) => {
                gram[f.slug] = { slug: f.slug, name: f.name, group: f.group || 'Grammar', order: idx };
            });
        }
        if (familiesData && Array.isArray(familiesData.vocabulary)) {
            familiesData.vocabulary.forEach((f, idx) => {
                vocab[f.slug] = { slug: f.slug, name: f.name, group: 'Vocabulary', order: idx };
            });
        }
        return { grammar: gram, vocabulary: vocab };
    }

    function _normWord(w) {
        return String(w || '').trim().toLowerCase();
    }

    /**
     * Pure model builder (also exported for deterministic Node tests).
     */
    function buildModel(input) {
        const regSkills = (input.registry && (input.registry.skills || input.registry)) || {};
        const bySkill = (input.grammarIndex && input.grammarIndex.bySkill) || {};
        const famMap = _familyLookup(input.families);
        const schedule = input.recycleSchedule || {};
        const flags = input.levelTestFlags instanceof Set ? input.levelTestFlags : new Set(input.levelTestFlags || []);
        const distractors = input.distractorStore || {};
        const productionFn = typeof input.productionState === 'function' ? input.productionState : null;
        const curriculum = input.curriculum || null;
        const decksList = (input.decksData && (Array.isArray(input.decksData) ? input.decksData : input.decksData.decks)) || [];
        const srsDeck = Array.isArray(input.srsDeck) ? input.srsDeck : [];
        const knownSet = new Set((Array.isArray(input.knownWords) ? input.knownWords : []).map(_normWord));

        // Index SRS cards by normalized target lemma for fast O(1) lookup.
        const srsByLemma = Object.create(null);
        srsDeck.forEach(c => {
            const key = _normWord((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(c) : (c.target || c.spanish || c.lemma));
            if (key && !srsByLemma[key]) srsByLemma[key] = c;
        });

        // Index curriculum units by level+slug and slug -> unit metadata.
        const unitByLevelSlug = Object.create(null);
        const unitBySlug = Object.create(null);
        if (curriculum && curriculum.levels) {
            Object.keys(curriculum.levels).forEach(lvl => {
                const units = (curriculum.levels[lvl] && curriculum.levels[lvl].units) || [];
                units.forEach(u => {
                    const info = { id: u.id, slug: u.slug, title: u.title, level: lvl, label: u.label };
                    if (u.slug) {
                        unitByLevelSlug[`${lvl}:${u.slug}`] = info;
                        if (!unitBySlug[u.slug]) unitBySlug[u.slug] = info;
                    }
                });
            });
        }

        // Index lesson decks by id (e.g. 'lesson:unit.a1.01').
        const deckById = Object.create(null);
        decksList.forEach(d => {
            if (d && d.id) deckById[d.id] = d;
        });

        const grammarCells = [];
        const vocabCells = [];
        const cellById = Object.create(null);

        Object.keys(regSkills).forEach(skillId => {
            const meta = regSkills[skillId];
            if (!meta || typeof meta !== 'object' || meta.retired || !meta.level) return;
            const level = String(meta.level).toUpperCase();

            if (meta.kind === 'grammar') {
                const refs = bySkill[skillId] || [];
                let totalEase = 0;
                let seen = 0;
                refs.forEach(entry => {
                    const card = schedule[entry.id];
                    if (_hasHistory(card)) {
                        seen++;
                        totalEase += Number(card.ease) || 2.5;
                    }
                });

                const recycle = seen > 0 ? { seen, avgEase: totalEase / seen } : null;
                const levelTestFlagged = flags.has(skillId);
                let state;
                if (!recycle) {
                    state = levelTestFlagged ? 'weak' : 'not-yet-seen';
                } else if (seen === 1) {
                    state = levelTestFlagged ? 'weak' : 'developing';
                } else {
                    const base = _classifyEase(recycle.avgEase);
                    state = levelTestFlagged ? _downgrade(base) : base;
                }

                const dEntry = distractors[skillId];
                let mislearned = null;
                if (dEntry && dEntry.count > 0) {
                    const dMap = dEntry.distractors || {};
                    let topSlug = null;
                    let topCount = 0;
                    Object.keys(dMap).forEach(k => {
                        if (dMap[k] > topCount) { topCount = dMap[k]; topSlug = k; }
                    });
                    const topMeta = topSlug && regSkills[topSlug];
                    mislearned = {
                        count: dEntry.count,
                        topDistractor: topSlug,
                        topDistractorTitle: (topMeta && topMeta.title) || (topSlug ? _humanize(topSlug) : null)
                    };
                }

                const prod = productionFn ? productionFn(skillId) : null;
                const famSlug = typeof meta.family === 'string' ? meta.family : (Array.isArray(meta.family) ? meta.family[0] : 'grammar');
                const famInfo = famMap.grammar[famSlug] || { slug: famSlug, name: _humanize(famSlug), group: 'Grammar', order: 999 };

                const cell = {
                    id: skillId,
                    kind: 'grammar',
                    title: meta.title || _humanize(skillId),
                    level,
                    family: famInfo.slug,
                    familyName: famInfo.name,
                    group: famInfo.group,
                    familyOrder: famInfo.order,
                    taught_in: meta.taught_in || null,
                    requires: Array.isArray(meta.requires) ? meta.requires.slice() : [],
                    state,
                    mislearned,
                    recycle,
                    levelTestFlagged,
                    production: prod,
                    exerciseCount: refs.length
                };
                grammarCells.push(cell);
                cellById[skillId] = cell;
            } else if (meta.kind === 'vocabulary') {
                const unitSlug = meta.unit || '';
                const unitInfo = unitByLevelSlug[`${level}:${unitSlug}`] || unitBySlug[unitSlug] || null;
                const deckId = unitInfo ? `lesson:${unitInfo.id}` : null;
                const deck = deckId ? deckById[deckId] : null;
                const lemmas = (deck && Array.isArray(deck.lemmas)) ? deck.lemmas : [];

                let mastered = 0;
                let learning = 0;
                let weakWords = 0;
                lemmas.forEach(raw => {
                    const key = _normWord(raw);
                    if (knownSet.has(key)) {
                        mastered++;
                        return;
                    }
                    const card = srsByLemma[key];
                    if (!card) return;
                    const isMature = (typeof wordState === 'function')
                        ? wordState(card) === 'mature'
                        : ((card.stability || 0) >= 21 || (card.reviews || 0) >= 3);
                    if (isMature) {
                        mastered++;
                    } else if ((card.reviews || 0) >= 1) {
                        learning++;
                        if ((card.lapses || 0) >= 2 || (typeof card.ease === 'number' && card.ease < 1.8)) {
                            weakWords++;
                        }
                    }
                });

                const total = lemmas.length;
                const seen = mastered + learning;
                let state = 'not-yet-seen';
                if (total > 0 && seen > 0) {
                    if ((mastered / total) >= 0.75 && weakWords === 0) state = 'strong';
                    else if (weakWords >= 2 || (seen >= 3 && (weakWords / seen) >= 0.4)) state = 'weak';
                    else state = 'developing';
                }

                const famSlug = Array.isArray(meta.family) ? (meta.family[0] || 'basics') : (meta.family || 'basics');
                const famInfo = famMap.vocabulary[famSlug] || { slug: famSlug, name: _humanize(famSlug), group: 'Vocabulary', order: 999 };

                const cell = {
                    id: skillId,
                    kind: 'vocabulary',
                    title: meta.title || (unitInfo && unitInfo.title) || _humanize(unitSlug || skillId),
                    level,
                    family: famInfo.slug,
                    familyName: famInfo.name,
                    group: famInfo.group,
                    familyOrder: famInfo.order,
                    unitSlug,
                    unitId: unitInfo ? unitInfo.id : null,
                    deckId,
                    state,
                    mislearned: null,
                    vocabStats: { total, seen, mastered, learning, weakWords }
                };
                vocabCells.push(cell);
                cellById[skillId] = cell;
            }
        });

        // Resolve prerequisite states & test-out eligibility for grammar cells.
        grammarCells.forEach(cell => {
            cell.prereqStates = cell.requires.map(reqId => {
                const target = cellById[reqId];
                const st = target ? target.state : 'not-yet-seen';
                return {
                    id: reqId,
                    title: target ? target.title : _humanize(reqId),
                    state: st,
                    met: st === 'strong' || st === 'developing'
                };
            });
            cell.canTestOut = cell.state === 'not-yet-seen' && (
                cell.prereqStates.length === 0 || cell.prereqStates.every(p => p.met)
            );
        });

        const order = _levelOrder();
        const levelRank = lvl => {
            const i = order.indexOf(lvl);
            return i === -1 ? 99 : i;
        };
        const sortCells = (a, b) =>
            (a.familyOrder - b.familyOrder) ||
            (levelRank(a.level) - levelRank(b.level)) ||
            a.title.localeCompare(b.title);
        grammarCells.sort(sortCells);
        vocabCells.sort(sortCells);

        function summarizeLevels(cells) {
            const byLvl = {};
            const presentLevels = [];
            order.forEach(lvl => {
                const list = cells.filter(c => c.level === lvl);
                if (!list.length) return;
                presentLevels.push(lvl);
                const strong = list.filter(c => c.state === 'strong').length;
                const developing = list.filter(c => c.state === 'developing').length;
                const weak = list.filter(c => c.state === 'weak').length;
                const mislearned = list.filter(c => !!c.mislearned).length;
                const unseen = list.filter(c => c.state === 'not-yet-seen').length;
                const scorePct = Math.round(((strong + developing * 0.5) / list.length) * 100);
                byLvl[lvl] = { level: lvl, total: list.length, strong, developing, weak, mislearned, unseen, scorePct };
            });
            const total = cells.length;
            const strong = cells.filter(c => c.state === 'strong').length;
            const developing = cells.filter(c => c.state === 'developing').length;
            const weak = cells.filter(c => c.state === 'weak').length;
            const mislearned = cells.filter(c => !!c.mislearned).length;
            const unseen = cells.filter(c => c.state === 'not-yet-seen').length;
            const scorePct = total ? Math.round(((strong + developing * 0.5) / total) * 100) : 0;
            return {
                levels: presentLevels,
                byLevel: byLvl,
                overall: { total, strong, developing, weak, mislearned, unseen, scorePct }
            };
        }

        const smartGrammar =
            grammarCells.find(c => c.mislearned && c.exerciseCount > 0) ||
            grammarCells.find(c => c.state === 'weak' && c.exerciseCount > 0) ||
            grammarCells.find(c => c.state === 'developing' && c.exerciseCount > 0) ||
            grammarCells.find(c => c.canTestOut && c.exerciseCount > 0) ||
            grammarCells[0] || null;

        const smartVocab =
            vocabCells.find(c => c.state === 'weak') ||
            vocabCells.find(c => c.state === 'developing') ||
            vocabCells.find(c => c.state === 'not-yet-seen' && c.deckId) ||
            vocabCells[0] || null;

        return {
            grammar: grammarCells,
            vocabulary: vocabCells,
            byId: cellById,
            summary: {
                grammar: summarizeLevels(grammarCells),
                vocabulary: summarizeLevels(vocabCells)
            },
            smartNext: {
                grammar: smartGrammar,
                vocabulary: smartVocab
            }
        };
    }

    function _collectLevelTestFlags() {
        const flags = new Set();
        if (typeof LevelTest === 'undefined' || typeof LevelTest.resultFor !== 'function') return flags;
        _levelOrder().forEach(lvl => {
            const res = LevelTest.resultFor(lvl);
            if (res && Array.isArray(res.weakest)) {
                res.weakest.forEach(s => { if (s) flags.add(s); });
            }
        });
        return flags;
    }

    function _collectDistractors() {
        if (typeof LearnerModel === 'undefined' || typeof LearnerModel.mislearnedSkills !== 'function') return {};
        const map = {};
        LearnerModel.mislearnedSkills().forEach(item => {
            map[item.skillId] = {
                count: item.count,
                distractors: item.distractors || (item.topDistractor ? { [item.topDistractor]: item.count } : {})
            };
        });
        return map;
    }

    async function _loadData() {
        const course = _activeCourse();
        if (_cache && _cacheCourse === course) return _cache;
        if (typeof Content === 'undefined' || typeof Content.json !== 'function' || typeof Lang === 'undefined') {
            throw new Error('Content loader unavailable');
        }

        const [registry, grammarIndex, families, decksData] = await Promise.all([
            Content.json(Lang.content('indexes/skill-registry.json')),
            Content.json(Lang.content('indexes/grammar-index.json')).catch(() => ({ bySkill: {} })),
            Content.json('skills/families.json').catch(() => null),
            Content.json(Lang.content('decks/decks.json')).catch(() => ({ decks: [] }))
        ]);

        if (_activeCourse() !== course) return null;
        _cache = { registry, grammarIndex, families, decksData };
        _cacheCourse = course;
        return _cache;
    }

    function clearCache() {
        _cache = null;
        _cacheCourse = null;
        _selectedId = null;
        closeRuleModal();
    }

    function _stateLabel(cell) {
        if (cell.mislearned) return 'Mislearned';
        if (cell.state === 'strong') return 'Strong';
        if (cell.state === 'weak') return 'Needs review';
        if (cell.state === 'developing') return 'Developing';
        return 'Not seen';
    }

    function _stateClass(cell) {
        if (cell.mislearned) return 'is-mislearned';
        if (cell.state === 'strong') return 'is-strong';
        if (cell.state === 'weak') return 'is-weak';
        if (cell.state === 'developing') return 'is-developing';
        return 'is-unseen';
    }

    function closeRuleModal() {
        if (_ruleEscHandler && typeof document !== 'undefined') {
            document.removeEventListener('keydown', _ruleEscHandler);
            _ruleEscHandler = null;
        }
        const existing = typeof document !== 'undefined' ? document.getElementById('sm-rule-overlay') : null;
        if (existing) existing.remove();
    }

    async function _openRuleModal(cell) {
        if (!cell || !cell.taught_in) return;
        closeRuleModal();

        const level = (cell.level || 'a1').toLowerCase();
        const ref = `grammar/${level}/${cell.taught_in}.json`;
        let ruleData = null;
        let failed = false;
        try {
            ruleData = await Content.json(Lang.content(ref));
        } catch (e) {
            failed = true;
            ruleData = null;
        }

        const overlay = document.createElement('div');
        overlay.id = 'sm-rule-overlay';
        overlay.className = 'wp-overlay gd-rule-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'sm-rule-title');

        let bodyHtml = '';
        if (ruleData && ruleData.sections) {
            if (typeof stepRenderers !== 'undefined' && typeof stepRenderers.grammar === 'function') {
                bodyHtml = stepRenderers.grammar({ title: ruleData.title || cell.title, parts: ruleData.sections });
            } else {
                bodyHtml = ruleData.sections.map(sec => {
                    const heading = sec.title ? `<h4>${esc(sec.title)}</h4>` : '';
                    const text = sec.text || sec.body || sec.explanation || '';
                    return `<div class="sm-rule-sec">${heading}${text ? `<p>${esc(text)}</p>` : ''}</div>`;
                }).join('');
            }
        } else {
            const isOffline = failed && typeof navigator !== 'undefined' && navigator.onLine === false;
            const msg = isOffline
                ? 'You are offline and this grammar reference is not cached yet. Reconnect to view it.'
                : 'No standalone reference card is cached for this topic. Practice exercises test it directly.';
            bodyHtml = `<p class="sm-rule-empty">${esc(msg)}</p>`;
        }

        overlay.innerHTML = `
            <div class="wp-sheet cando-portfolio-sheet">
                <div class="wp-header">
                    <div>
                        <span class="sm-level-tag">${esc(cell.level)}</span>
                        <h2 class="sync-prompt-title" id="sm-rule-title">${esc(cell.title)}</h2>
                    </div>
                    <button type="button" class="wp-close" data-sm-rule-close="1" aria-label="Close">&times;</button>
                </div>
                <div class="cando-scroll-body">${bodyHtml}</div>
                <div class="jr-account-actions jr-account-actions-end">
                    <button type="button" class="dk-primary" data-sm-rule-practice="${esc(cell.id)}">Practice skill →</button>
                </div>
            </div>
        `;

        _ruleEscHandler = (e) => { if (e.key === 'Escape') closeRuleModal(); };
        document.addEventListener('keydown', _ruleEscHandler);
        overlay.addEventListener('click', e => {
            if (e.target === overlay || e.target.closest('[data-sm-rule-close]')) {
                closeRuleModal();
                return;
            }
            const prac = e.target.closest('[data-sm-rule-practice]');
            if (prac) {
                const sid = prac.getAttribute('data-sm-rule-practice');
                closeRuleModal();
                _launchGrammarPractice(sid);
            }
        });
        document.body.appendChild(overlay);
    }

    function _launchGrammarPractice(skillId) {
        if (typeof showTab === 'function') {
            showTab('drills', document.querySelector('.nav button[data-tab="drills"]'));
        }
        if (typeof Workshop !== 'undefined' && typeof Workshop.open === 'function') {
            Workshop.open('grammar', { skill: skillId, autoStart: true });
        }
    }

    function _launchVocabDeck(deckId) {
        if (deckId && typeof Decks !== 'undefined' && typeof Decks.openDeckById === 'function') {
            Decks.openDeckById(deckId);
            if (typeof showTab === 'function') {
                showTab('review', document.querySelector('.nav button[data-tab="review"]'));
            }
            return;
        }
        if (typeof showTab === 'function') {
            showTab('drills', document.querySelector('.nav button[data-tab="drills"]'));
        }
        if (typeof Workshop !== 'undefined' && typeof Workshop.open === 'function') {
            Workshop.open('vocabulary');
        }
    }

    function _inspectorHtml(cell) {
        if (!cell) return '';
        const stateCls = _stateClass(cell);
        const stateTxt = _stateLabel(cell);

        let evidenceHtml = '';
        if (cell.kind === 'grammar') {
            const parts = [];
            if (cell.recycle) {
                parts.push(`${cell.recycle.seen} ${cell.recycle.seen === 1 ? 'exercise' : 'exercises'} practised · ease ${cell.recycle.avgEase.toFixed(2)}`);
            } else {
                parts.push('No exercise history yet');
            }
            if (cell.levelTestFlagged) parts.push('Flagged on level test');
            if (cell.production && cell.production.attempts) {
                parts.push(`Production: ${cell.production.avgAccuracy}% (${cell.production.attempts})`);
            }
            evidenceHtml = `<p class="sm-insp-evidence">${esc(parts.join(' · '))}</p>`;
        } else if (cell.vocabStats) {
            const vs = cell.vocabStats;
            evidenceHtml = `<p class="sm-insp-evidence">${vs.mastered} mastered · ${vs.learning} learning · ${vs.total} words in unit</p>`;
        }

        const mislearnedHtml = cell.mislearned
            ? `<p class="sm-insp-mislearned">Often confused with <strong>${esc(cell.mislearned.topDistractorTitle || 'another form')}</strong> (${cell.mislearned.count} ${cell.mislearned.count === 1 ? 'miss' : 'misses'}).</p>`
            : '';

        const prereqHtml = (cell.kind === 'grammar' && cell.prereqStates && cell.prereqStates.length)
            ? `
                <div class="sm-insp-prereqs">
                    <span class="sm-insp-label">Prerequisites</span>
                    <div class="sm-prereq-list">
                        ${cell.prereqStates.map(p => `
                            <button type="button" class="sm-prereq-chip ${p.met ? 'is-met' : 'is-unmet'}" data-sm-jump="${esc(p.id)}">
                                <span aria-hidden="true">${p.met ? '✓' : '○'}</span> ${esc(p.title)}
                            </button>
                        `).join('')}
                    </div>
                </div>
            `
            : '';

        let actionsHtml = '';
        if (cell.kind === 'grammar') {
            const pracLabel = cell.canTestOut ? 'Test out →' : 'Practice skill →';
            actionsHtml = `
                <div class="sm-insp-actions">
                    ${cell.exerciseCount > 0 ? `<button type="button" class="dk-primary" data-sm-practice="${esc(cell.id)}">${pracLabel}</button>` : ''}
                    ${cell.taught_in ? `<button type="button" class="dk-secondary" data-sm-rule="${esc(cell.id)}">Read rule</button>` : ''}
                </div>
            `;
        } else {
            actionsHtml = `
                <div class="sm-insp-actions">
                    ${cell.deckId ? `<button type="button" class="dk-primary" data-sm-open-deck="${esc(cell.deckId)}">Open unit deck →</button>` : ''}
                    <button type="button" class="dk-secondary" data-sm-vocab-drill="1">Practice vocabulary</button>
                </div>
            `;
        }

        return `
            <section class="sm-inspector" id="sm-inspector" aria-label="Selected skill details">
                <div class="sm-insp-head">
                    <div class="sm-insp-meta">
                        <span class="sm-level-tag">${esc(cell.level)}</span>
                        <span class="sm-family-tag">${esc(cell.familyName)}</span>
                        <span class="sm-state-tag ${stateCls}">${esc(stateTxt)}</span>
                    </div>
                    <button type="button" class="jr-link" data-sm-close-insp="1" aria-label="Close skill details">Close</button>
                </div>
                <h3 class="sm-insp-title">${esc(cell.title)}</h3>
                ${evidenceHtml}
                ${mislearnedHtml}
                ${prereqHtml}
                ${actionsHtml}
            </section>
        `;
    }

    function _renderModel(host, model) {
        const list = _mode === 'vocabulary' ? model.vocabulary : model.grammar;
        const sum = model.summary[_mode];
        const smart = model.smartNext[_mode];

        if (_levelFilter !== 'All' && !sum.byLevel[_levelFilter]) {
            _levelFilter = 'All';
        }
        if (_mode === 'vocabulary' && _stateFilter === 'mislearned') {
            _stateFilter = 'all';
        }

        const filtered = list.filter(cell => {
            if (_levelFilter !== 'All' && cell.level !== _levelFilter) return false;
            if (_stateFilter === 'weak') return cell.state === 'weak' || !!cell.mislearned;
            if (_stateFilter === 'mislearned') return !!cell.mislearned;
            if (_stateFilter === 'developing') return cell.state === 'developing';
            if (_stateFilter === 'strong') return cell.state === 'strong';
            if (_stateFilter === 'not-yet-seen') return cell.state === 'not-yet-seen';
            return true;
        });

        const activeCell = _selectedId && model.byId[_selectedId] && model.byId[_selectedId].kind === _mode
            ? model.byId[_selectedId]
            : null;

        // Group cells by group -> family.
        const groups = [];
        const groupMap = Object.create(null);
        filtered.forEach(cell => {
            if (!groupMap[cell.group]) {
                groupMap[cell.group] = { name: cell.group, families: [], famMap: Object.create(null) };
                groups.push(groupMap[cell.group]);
            }
            const g = groupMap[cell.group];
            if (!g.famMap[cell.family]) {
                g.famMap[cell.family] = { slug: cell.family, name: cell.familyName, cells: [] };
                g.families.push(g.famMap[cell.family]);
            }
            g.famMap[cell.family].cells.push(cell);
        });

        const levelsHtml = `
            <div class="sm-levels" role="group" aria-label="Filter by CEFR level">
                <button type="button" class="sm-level-card${_levelFilter === 'All' ? ' is-active' : ''}" data-sm-level="All">
                    <span class="sm-lvl-head">
                        <span class="sm-lvl-code">All</span>
                        <span class="sm-lvl-pct">${sum.overall.scorePct}%</span>
                    </span>
                    <span class="sm-lvl-sub">${sum.overall.strong}/${sum.overall.total} strong</span>
                    <span class="jr-track"><span class="jr-fill" style="width:${sum.overall.scorePct}%"></span></span>
                </button>
                ${sum.levels.map(lvl => {
                    const st = sum.byLevel[lvl];
                    return `
                        <button type="button" class="sm-level-card${_levelFilter === lvl ? ' is-active' : ''}" data-sm-level="${esc(lvl)}">
                            <span class="sm-lvl-head">
                                <span class="sm-lvl-code">${esc(lvl)}</span>
                                <span class="sm-lvl-pct">${st.scorePct}%</span>
                            </span>
                            <span class="sm-lvl-sub">${st.strong}/${st.total}</span>
                            <span class="jr-track"><span class="jr-fill" style="width:${st.scorePct}%"></span></span>
                        </button>
                    `;
                }).join('')}
            </div>
        `;

        const stateOptions = [
            { id: 'all', label: `All (${list.length})` },
            { id: 'weak', label: `Needs review (${sum.overall.weak})` },
            ...(_mode === 'grammar' ? [{ id: 'mislearned', label: `Mislearned (${sum.overall.mislearned})` }] : []),
            { id: 'developing', label: `Developing (${sum.overall.developing})` },
            { id: 'strong', label: `Strong (${sum.overall.strong})` },
            { id: 'not-yet-seen', label: `Not seen (${sum.overall.unseen})` }
        ];

        const matrixHtml = groups.length
            ? groups.map(g => `
                <section class="sm-group">
                    ${_mode === 'grammar' ? `<h3 class="sm-group-title">${esc(g.name)}</h3>` : ''}
                    ${g.families.map(f => `
                        <div class="sm-family">
                            <div class="sm-family-head">
                                <span class="sm-family-name">${esc(f.name)}</span>
                                <span class="sm-family-count">${f.cells.filter(c => c.state === 'strong').length}/${f.cells.length}</span>
                            </div>
                            <div class="sm-cells">
                                ${f.cells.map(cell => {
                                    const cls = _stateClass(cell);
                                    const isSel = activeCell && activeCell.id === cell.id;
                                    const mark = cell.state === 'strong' ? '✓' : (cell.mislearned ? '!' : '');
                                    return `
                                        <button type="button"
                                            class="sm-cell ${cls}${isSel ? ' is-selected' : ''}"
                                            data-sm-cell="${esc(cell.id)}"
                                            aria-pressed="${isSel ? 'true' : 'false'}"
                                            title="${esc(cell.level + ' · ' + cell.title + ' (' + _stateLabel(cell) + ')')}">
                                            <span class="sm-cell-top">
                                                <span class="sm-cell-lvl">${esc(cell.level)}</span>
                                                ${mark ? `<span class="sm-cell-mark" aria-hidden="true">${mark}</span>` : ''}
                                            </span>
                                            <span class="sm-cell-title">${esc(cell.title)}</span>
                                        </button>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    `).join('')}
                </section>
            `).join('')
            : '<p class="jr-empty">No skills match this filter.</p>';

        host.innerHTML = `
            <div class="sm-wrap">
                <div class="sm-topbar">
                    <div class="sm-tabs" role="tablist" aria-label="Skill map domain">
                        <button type="button" role="tab" aria-selected="${_mode === 'grammar'}"
                            class="sm-tab${_mode === 'grammar' ? ' is-active' : ''}" data-sm-mode="grammar">
                            Grammar (${model.grammar.length})
                        </button>
                        <button type="button" role="tab" aria-selected="${_mode === 'vocabulary'}"
                            class="sm-tab${_mode === 'vocabulary' ? ' is-active' : ''}" data-sm-mode="vocabulary">
                            Vocabulary (${model.vocabulary.length})
                        </button>
                    </div>
                    ${smart ? `
                        <button type="button" class="dk-primary sm-smart-btn" data-sm-smart="1">
                            Smart Practice →
                        </button>
                    ` : ''}
                </div>

                ${levelsHtml}

                <div class="sm-state-filters" role="group" aria-label="Filter by mastery state">
                    ${stateOptions.map(o => `
                        <button type="button" class="sm-filter-btn${_stateFilter === o.id ? ' is-active' : ''}"
                            data-sm-state="${esc(o.id)}">${esc(o.label)}</button>
                    `).join('')}
                </div>

                ${_inspectorHtml(activeCell)}

                <div class="sm-matrix">${matrixHtml}</div>

                <div class="sm-legend" aria-label="Skill state key">
                    <span class="sm-legend-item"><i class="sm-swatch is-unseen"></i> Not seen</span>
                    <span class="sm-legend-item"><i class="sm-swatch is-developing"></i> Developing</span>
                    <span class="sm-legend-item"><i class="sm-swatch is-strong"></i> Strong</span>
                    <span class="sm-legend-item"><i class="sm-swatch is-weak"></i> Needs review</span>
                    ${_mode === 'grammar' ? '<span class="sm-legend-item"><i class="sm-swatch is-mislearned"></i> Mislearned</span>' : ''}
                </div>
            </div>
        `;

        // Wire interactions via one listener on host.
        host.onclick = (e) => {
            const modeBtn = e.target.closest('[data-sm-mode]');
            if (modeBtn) {
                _mode = modeBtn.getAttribute('data-sm-mode');
                _selectedId = null;
                _renderModel(host, model);
                return;
            }
            const lvlBtn = e.target.closest('[data-sm-level]');
            if (lvlBtn) {
                _levelFilter = lvlBtn.getAttribute('data-sm-level');
                _renderModel(host, model);
                return;
            }
            const stateBtn = e.target.closest('[data-sm-state]');
            if (stateBtn) {
                _stateFilter = stateBtn.getAttribute('data-sm-state');
                _renderModel(host, model);
                return;
            }
            const cellBtn = e.target.closest('[data-sm-cell]');
            if (cellBtn) {
                const id = cellBtn.getAttribute('data-sm-cell');
                _selectedId = (_selectedId === id) ? null : id;
                _renderModel(host, model);
                const insp = host.querySelector('#sm-inspector');
                if (insp && typeof insp.scrollIntoView === 'function') {
                    insp.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
                return;
            }
            if (e.target.closest('[data-sm-close-insp]')) {
                _selectedId = null;
                _renderModel(host, model);
                return;
            }
            const jumpBtn = e.target.closest('[data-sm-jump]');
            if (jumpBtn) {
                const targetId = jumpBtn.getAttribute('data-sm-jump');
                if (model.byId[targetId]) {
                    _selectedId = targetId;
                    _levelFilter = 'All';
                    _stateFilter = 'all';
                    _renderModel(host, model);
                }
                return;
            }
            const pracBtn = e.target.closest('[data-sm-practice]');
            if (pracBtn) {
                _launchGrammarPractice(pracBtn.getAttribute('data-sm-practice'));
                return;
            }
            const ruleBtn = e.target.closest('[data-sm-rule]');
            if (ruleBtn) {
                const c = model.byId[ruleBtn.getAttribute('data-sm-rule')];
                if (c) _openRuleModal(c);
                return;
            }
            const deckBtn = e.target.closest('[data-sm-open-deck]');
            if (deckBtn) {
                _launchVocabDeck(deckBtn.getAttribute('data-sm-open-deck'));
                return;
            }
            if (e.target.closest('[data-sm-vocab-drill]')) {
                _launchVocabDeck(null);
                return;
            }
            if (e.target.closest('[data-sm-smart]')) {
                if (!smart) return;
                if (_mode === 'grammar') _launchGrammarPractice(smart.id);
                else _launchVocabDeck(smart.deckId);
            }
        };
    }

    async function render(host) {
        if (!host) return;
        const gen = ++_renderGen;
        host.innerHTML = '<p class="soc-note">Loading skill map…</p>';

        try {
            const data = await _loadData();
            if (gen !== _renderGen || !data) return;
            const model = buildModel({
                registry: data.registry,
                grammarIndex: data.grammarIndex,
                families: data.families,
                decksData: data.decksData,
                curriculum: typeof window !== 'undefined' ? window._curriculumData : null,
                recycleSchedule: (typeof loadRecycleSchedule === 'function') ? loadRecycleSchedule() : {},
                levelTestFlags: _collectLevelTestFlags(),
                distractorStore: _collectDistractors(),
                productionState: (typeof LearnerModel !== 'undefined' && typeof LearnerModel.productionState === 'function')
                    ? LearnerModel.productionState
                    : null,
                srsDeck: (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) ? srsDeck : [],
                knownWords: (typeof knownWords !== 'undefined' && Array.isArray(knownWords)) ? knownWords : []
            });
            _renderModel(host, model);
        } catch (err) {
            if (gen !== _renderGen) return;
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            host.innerHTML = `
                <section class="jr-card">
                    <div class="jr-card-head">
                        <h3>Skill Map unavailable</h3>
                        <p>${offline ? 'You are offline and this course\'s skill map is not cached yet.' : 'Could not load the skill registry right now.'}</p>
                    </div>
                    <button type="button" class="dk-secondary" data-sm-retry="1">Try again</button>
                </section>
            `;
            const retry = host.querySelector('[data-sm-retry]');
            if (retry) retry.addEventListener('click', () => render(host));
        }
    }

    if (typeof document !== 'undefined') {
        document.addEventListener('language-changed', clearCache);
    }

    const api = { render, buildModel, closeRuleModal, clearCache };
    if (typeof window !== 'undefined') window.SkillMap = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    return api;
})();
