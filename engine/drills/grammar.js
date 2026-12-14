// ============================================
// GRAMMAR DRILLER
// ============================================
// Rebuilt around the frozen skill registry (skills/<lang>.json) and
// LearnerModel (weakSkills / troubleSkills).
//
// Two focused modes:
//   1. Fix weak areas (default) — targeted practice on concepts the
//      learner has recently missed or is struggling with.
//   2. Practise a skill — deliberate drilling of any canonical grammar skill,
//      with progressive ordering (recognise -> manipulate -> produce),
//      rule reviews, and un-taught skills collapsed at the bottom.
//
// Both tabs are count-based (5, 10, 15, 20 questions). Timed mode is removed.

const GrammarDriller = (function () {
    'use strict';

    const PHASE = { SETTINGS: 1, SESSION: 2, RESULTS: 3 };
    const TAB = { WEAK: 'weak', SKILL: 'skill' };
    const COUNT_OPTIONS = [5, 10, 15, 20];
    const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1'];

    let _phase = PHASE.SETTINGS;
    let _activeTab = TAB.WEAK;
    let _questionCount = 10;
    let _selectedSkill = null;
    let _container = null;

    let _registry = null; // content/<lang>/indexes/skill-registry.json
    let _index = null;    // content/<lang>/indexes/grammar-index.json -> { bySkill, titles }
    let _bank = null;     // content/<lang>/drills/grammar/a1-bank.json
    let _aliasMap = {};   // old-slug -> canonical-slug
    let _loadedLang = null;
    let _loadFailed = false;
    let _sessionFetchFailed = false;

    // Tab 1 state
    let _weakCandidates = [];
    let _checkedWeakSkills = new Set();
    let _isCleanState = false;

    // Tab 2 state
    let _searchQuery = '';

    // Session state
    let _queue = [];
    let _queueIndex = 0;
    let _seen = 0;
    let _correct = 0;
    let _missedDetails = [];
    let _skillStats = {}; // skillId -> { correct: 0, seen: 0, title: '', level: '', distractors: [] }
    let _outcomes = new Map(); // recycleId -> 'again' | 'good'

    // Active modal cleanup
    let _activeRuleModal = null;
    let _ruleModalGen = 0;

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

    // **x** is bold here; a bold run may hold italic terms (**Rule: *si bien* …**), which then
    // render as italics inside the bold instead of leaving stray "*" (2026-11-24, as escMd in
    // lessons.js); backticks dropped, ~~x~~ struck through.
    function _escMd(value) {
        return _escapeHtml(value)
            .replace(/`([^`]+)`/g, '$1')
            .replace(/~~([^~]+)~~/g, '<s>$1</s>')
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>');
    }

    function _shuffled(list) {
        const copy = list.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    function _canonicalSkill(skillId) {
        if (!skillId) return skillId;
        const normalized = String(skillId).trim().replace(/_/g, '-');
        if (_aliasMap && _aliasMap[normalized]) return _aliasMap[normalized];
        return normalized;
    }

    function _formatFallbackTitle(skillId) {
        if (!skillId) return '';
        const text = skillId
            .replace(/-isn-t\b/g, " isn't")
            .replace(/-aren-t\b/g, " aren't")
            .replace(/-don-t\b/g, " don't")
            .replace(/-doesn-t\b/g, " doesn't")
            .replace(/-won-t\b/g, " won't")
            .replace(/-can-t\b/g, " can't")
            .replace(/-s-([a-z])/g, "'s $1")
            .replace(/-s\b/g, "'s");
        const minorWords = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'so', 'the', 'to', 'up', 'vs', 'yet', 'with']);
        return text.split('-').map((w, i) => {
            const wLower = w.toLowerCase();
            if (i > 0 && minorWords.has(wLower)) return wLower;
            return w.charAt(0).toUpperCase() + w.slice(1);
        }).join(' ');
    }

    function _skillTitle(skillId) {
        const canonical = _canonicalSkill(skillId);
        const regSkill = _registry && _registry.skills && _registry.skills[canonical];
        const raw = (regSkill && regSkill.title)
            || (_index && _index.titles && _index.titles[canonical])
            || _formatFallbackTitle(canonical);
        return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : canonical;
    }

    function _skillInfo(skillId) {
        const canonical = _canonicalSkill(skillId);
        const reg = (_registry && _registry.skills && _registry.skills[canonical]) || {};
        return {
            id: canonical,
            title: _skillTitle(canonical),
            level: reg.level || 'A1',
            family: reg.family || 'grammar',
            taught_in: reg.taught_in || null,
            requires: reg.requires || []
        };
    }

    // ---- Data Loading ----
    async function _load() {
        const course = Lang.code();
        if (_registry && _index && _loadedLang === course && !_loadFailed) return;

        let regOk = true;
        let idxOk = true;
        const [regData, indexData, bankData] = await Promise.all([
            Content.json(Lang.content('indexes/skill-registry.json')).catch(() => { regOk = false; return null; }),
            Content.json(Lang.content('indexes/grammar-index.json')).catch(() => { idxOk = false; return null; }),
            Content.json(Lang.content('drills/grammar/a1-bank.json')).catch(() => ({ modules: [], items: [] }))
        ]);

        if (Lang.code() !== course) return;

        if (!regOk && !idxOk) {
            _loadFailed = true;
            _registry = null;
            _index = null;
            _bank = null;
            _loadedLang = null;
            return;
        }

        _loadFailed = false;
        _registry = regData || { skills: {} };
        _index = indexData || { bySkill: {}, titles: {} };
        _bank = bankData || { modules: [], items: [] };
        _loadedLang = course;

        _aliasMap = {};
        const skObj = (_registry && _registry.skills) || {};
        Object.keys(skObj).forEach(id => {
            const skill = skObj[id];
            if (skill && Array.isArray(skill.aliases)) {
                skill.aliases.forEach(al => { _aliasMap[al] = id; });
            }
        });
    }

    document.addEventListener('language-changed', () => {
        _registry = null;
        _index = null;
        _bank = null;
        _aliasMap = {};
        _loadedLang = null;
        _loadFailed = false;
        _sessionFetchFailed = false;
        _selectedSkill = null;
        _weakCandidates = [];
        _checkedWeakSkills.clear();
        _activeTab = TAB.WEAK;
        _searchQuery = '';
        _phase = PHASE.SETTINGS;
        _closeRuleModal();
    });

    // ---- Reached & Taught Skills ----
    function _reachedOnly(entries) {
        const reached = (typeof LearnerPath !== 'undefined' && LearnerPath.reachedExerciseRefs)
            ? LearnerPath.reachedExerciseRefs() : null;
        if (!reached) return entries;
        const kept = entries.filter(e => reached.has(e.ref));
        return kept.length ? kept : entries;
    }

    const SUPPORTED_TYPES = new Set(['multiple-choice', 'fill-blank', 'fill-in-blank', 'dialogue-complete', 'error-correction']);

    function _lessonPoolSize(skillId) {
        const canonical = _canonicalSkill(skillId);
        const entries = (_index && _index.bySkill && (_index.bySkill[canonical] || _index.bySkill[skillId])) || [];
        const valid = entries.filter(e => !e.type || SUPPORTED_TYPES.has(e.type));
        const reached = _reachedOnly(valid);
        return reached ? reached.length : 0;
    }

    function _totalLessonPoolSize(skillId) {
        const canonical = _canonicalSkill(skillId);
        const entries = (_index && _index.bySkill && (_index.bySkill[canonical] || _index.bySkill[skillId])) || [];
        const valid = entries.filter(e => !e.type || SUPPORTED_TYPES.has(e.type));
        return valid.length;
    }

    function _bankPoolSize(skillId) {
        const canonical = _canonicalSkill(skillId);
        return ((_bank && _bank.items) || [])
            .filter(i => _canonicalSkill(i.module) === canonical)
            .length;
    }

    function _effectivePoolSize(skillId, isLearned) {
        const canonical = _canonicalSkill(skillId);
        const bankCount = _bankPoolSize(canonical);
        const lessonCount = _lessonPoolSize(canonical);
        const totalLesson = _totalLessonPoolSize(canonical);
        if (isLearned) {
            return lessonCount + bankCount;
        }
        return (lessonCount || totalLesson) + bankCount;
    }

    function _getLearnedSkillIds() {
        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        const completedLessonIds = Object.keys(progress).filter(id => progress[id]);
        const learned = new Set();

        const reached = (typeof LearnerPath !== 'undefined' && LearnerPath.reachedExerciseRefs)
            ? LearnerPath.reachedExerciseRefs() : null;

        if (_index && _index.bySkill) {
            Object.keys(_index.bySkill).forEach(skill => {
                const canonical = _canonicalSkill(skill);
                const entries = _index.bySkill[skill] || [];
                if (reached) {
                    if (entries.some(e => reached.has(e.ref))) learned.add(canonical);
                } else if (completedLessonIds.length) {
                    learned.add(canonical);
                }
            });
        }

        return learned;
    }

    function _competenceBadgeHtml(skillId, isLearned) {
        const canonical = _canonicalSkill(skillId);
        if (typeof DrillHistory !== 'undefined') {
            const cls = DrillHistory.classify('grammar:' + canonical);
            if (cls && cls.state === 'strong') {
                const icon = (typeof Art !== 'undefined') ? Art.icon('check') : '✓';
                return `<span class="gd-badge-status gd-status-practiced" title="Practiced">${icon} practiced</span>`;
            }
            if (cls && cls.state === 'weak') {
                const icon = (typeof Art !== 'undefined') ? Art.icon('alert') : '!';
                return `<span class="gd-badge-status gd-status-review" title="Needs review">${icon} needs review</span>`;
            }
            if (cls && cls.state === 'developing') {
                return '<span class="gd-badge-status gd-status-developing">developing</span>';
            }
        }

        if (typeof LearnerModel !== 'undefined' && LearnerModel.skillState) {
            // Synchronous fallback check if already in cache or simple state
            if (isLearned) return '<span class="gd-badge-new"><i>new</i></span>';
        }

        if (isLearned) {
            return '<span class="gd-badge-new"><i>new</i></span>';
        }
        return '<span class="gd-badge-status gd-status-untaught">not taught yet</span>';
    }

    // ---- Normalisation & Progression ----
    function _exerciseProgressionRank(kind) {
        switch (kind) {
            case 'multiple-choice':
            case 'dialogue-complete':
                return 1; // Recognise
            case 'fill-blank':
            case 'error-correction':
                return 2; // Produce / Retrieve
            default:
                return 3;
        }
    }

    function _normaliseBankItem(item, skillId) {
        const canonical = _canonicalSkill(skillId);
        return {
            kind: 'multiple-choice',
            question: item.prompt,
            options: item.options,
            correct: item.options.indexOf(item.answer),
            explanation: item.explanation,
            recycleId: 'bank:' + item.id,
            skillId: canonical,
            skillTitle: _skillTitle(canonical),
            distractor_skills: null
        };
    }

    function _normaliseLessonExercise(ex, skillId) {
        const canonical = _canonicalSkill(skillId);
        const title = _skillTitle(canonical);

        switch (ex.type) {
            case 'multiple-choice':
                return {
                    kind: 'multiple-choice',
                    question: ex.question,
                    options: ex.options,
                    correct: ex.correct,
                    explanation: ex.explanation,
                    distractor_skills: ex.distractor_skills || null,
                    skillId: canonical,
                    skillTitle: title
                };
            case 'dialogue-complete':
                return {
                    kind: 'dialogue-complete',
                    prompt: ex.prompt,
                    options: ex.options,
                    correct: ex.correct,
                    explanation: ex.explanation,
                    distractor_skills: ex.distractor_skills || null,
                    skillId: canonical,
                    skillTitle: title
                };
            case 'fill-blank':
                return {
                    kind: 'fill-blank',
                    sentence: ex.sentence,
                    hint: ex.hint,
                    english: ex.english || '',
                    answer: ex.answer || (ex.answers && ex.answers[0]),
                    acceptable: Array.isArray(ex.answers)
                        ? ex.answers
                        : [ex.answer].concat(Array.isArray(ex.altAnswers) ? ex.altAnswers : []).filter(Boolean),
                    explanation: ex.explanation,
                    distractor_skills: ex.distractor_skills || null,
                    skillId: canonical,
                    skillTitle: title
                };
            case 'error-correction':
                return {
                    kind: 'error-correction',
                    sentence: ex.sentence,
                    solution: ex.solution,
                    explanation: ex.explanation,
                    distractor_skills: null,
                    skillId: canonical,
                    skillTitle: title
                };
            case 'fill-in-blank':
                return {
                    kind: 'multiple-choice',
                    question: ex.sentence,
                    options: ex.options,
                    correct: (ex.options || []).indexOf(ex.answer),
                    explanation: ex.explanation,
                    distractor_skills: ex.distractor_skills || null,
                    skillId: canonical,
                    skillTitle: title
                };
            case 'sentence-builder':
            case 'sentence-order':
            case 'matching':
            default:
                // Dropped: sentence-builder and sentence-order test word/tile ordering
                // rather than targeted grammar selection; matching converts vocab to MCQ.
                return null;
        }
    }

    async function _resolveLessonEntries(entries, skillId) {
        const canonical = _canonicalSkill(skillId);
        const refs = [...new Set(entries.map(e => e.ref))];
        const files = await Promise.all(refs.map(ref =>
            Content.json(Lang.content(ref)).catch(() => {
                _sessionFetchFailed = true;
                return { exercises: [] };
            })
        ));
        const byRef = {};
        refs.forEach((ref, i) => { byRef[ref] = files[i]; });

        const resolved = [];
        const seenIds = new Set();
        for (const entry of entries) {
            if (seenIds.has(entry.id)) continue;
            const file = byRef[entry.ref];
            const ex = (file && file.exercises || []).find(e => e.id === entry.id);
            if (!ex) continue;
            const norm = _normaliseLessonExercise(ex, canonical);
            if (norm) {
                norm.recycleId = entry.id;
                resolved.push(norm);
                seenIds.add(entry.id);
            }
        }
        return resolved;
    }

    // Resolves all available exercises for a single skill, combining lesson exercises
    // and matching bank items, with progressive ordering (rank 1 -> 2 -> 3).
    async function _resolveSkillPool(skillId) {
        const canonical = _canonicalSkill(skillId);
        const rawEntries = (_index && _index.bySkill && (_index.bySkill[canonical] || _index.bySkill[skillId])) || [];
        const valid = rawEntries.filter(e => !e.type || SUPPORTED_TYPES.has(e.type));
        const entries = _reachedOnly(valid);

        const lessonItems = await _resolveLessonEntries(entries, canonical);

        // Opportunistic bank items matching this canonical slug
        const bankItems = ((_bank && _bank.items) || [])
            .filter(i => _canonicalSkill(i.module) === canonical)
            .map(i => _normaliseBankItem(i, canonical));

        const combined = lessonItems.concat(bankItems);

        // Sort into progression buckets: recognise (MCQ/dialogue) -> retrieve/produce (fill-blank/error-correction)
        const rank1 = [];
        const rank2 = [];

        combined.forEach(item => {
            const rank = _exerciseProgressionRank(item.kind);
            if (rank === 1) rank1.push(item);
            else rank2.push(item);
        });

        return [
            ..._shuffled(rank1),
            ..._shuffled(rank2)
        ];
    }

    // ---- Queue Builders ----
    async function _buildSkillQueue(skillId, count) {
        const pool = await _resolveSkillPool(skillId);
        if (!pool.length) return [];
        // Take unique items up to count — avoid repeating questions
        return pool.slice(0, count);
    }

    async function _buildWeakQueue(skillIds, totalCount) {
        if (!skillIds.length) return [];

        const schedule = (typeof loadRecycleSchedule === 'function') ? loadRecycleSchedule() : {};
        const poolsBySkill = {};

        // Resolve pool for each active skill
        for (const sid of skillIds) {
            poolsBySkill[sid] = await _resolveSkillPool(sid);
        }

        // Divide quota among skills (worst first)
        const baseQuota = Math.floor(totalCount / skillIds.length);
        let remainder = totalCount % skillIds.length;
        const quotas = {};
        skillIds.forEach((sid, idx) => {
            quotas[sid] = baseQuota + (idx < remainder ? 1 : 0);
        });

        // For each skill, select items prioritizing missed ones from recycle schedule
        const selectedBySkill = {};
        for (const sid of skillIds) {
            const pool = poolsBySkill[sid];
            const missedPriority = [];
            const freshOrGeneral = [];

            pool.forEach(item => {
                const card = schedule[item.recycleId];
                if (card && card.lapses > 0 && (card.reviews === 0 || card.ease < 2.3)) {
                    missedPriority.push(item);
                } else {
                    freshOrGeneral.push(item);
                }
            });

            // Missed questions first, followed by fresh questions, preserving rank order within
            const combinedSkillQueue = [...missedPriority, ...freshOrGeneral];
            selectedBySkill[sid] = combinedSkillQueue.slice(0, quotas[sid]);
        }

        // Interleave the questions across the skills so consecutive questions target different skills
        const interleaved = [];
        let added = true;
        let round = 0;
        while (added) {
            added = false;
            for (const sid of skillIds) {
                const list = selectedBySkill[sid];
                if (list && round < list.length) {
                    interleaved.push(list[round]);
                    added = true;
                }
            }
            round++;
        }

        return interleaved.slice(0, totalCount);
    }

    // ---- Tab 1: Load Weak Areas ----
    async function _loadWeakAreas() {
        const trouble = (typeof LearnerModel !== 'undefined' && LearnerModel.troubleSkills)
            ? await LearnerModel.troubleSkills() : [];
        const weak = (typeof LearnerModel !== 'undefined' && LearnerModel.weakSkills)
            ? await LearnerModel.weakSkills() : [];

        const seenSkills = new Set();
        const candidates = [];

        // Trouble skills first (recent unresolved misses)
        for (const t of trouble) {
            const sid = _canonicalSkill(t.skillId);
            if (seenSkills.has(sid)) continue;
            if (_effectivePoolSize(sid, true) > 0) {
                seenSkills.add(sid);
                const info = _skillInfo(sid);
                candidates.push({
                    skillId: sid,
                    title: info.title,
                    level: info.level,
                    family: info.family,
                    taught_in: info.taught_in,
                    reason: t.missed > 0 ? `${t.missed} recent ${t.missed === 1 ? 'miss' : 'misses'}` : (t.levelTest ? `Level test (${t.levelTest})` : 'Recent trouble'),
                    badgeType: 'trouble'
                });
            }
            if (candidates.length >= 4) break;
        }

        // Weak / developing skills next
        if (candidates.length < 4) {
            for (const w of weak) {
                const sid = _canonicalSkill(w.skillId);
                if (seenSkills.has(sid)) continue;
                if (_effectivePoolSize(sid, true) > 0) {
                    seenSkills.add(sid);
                    const info = _skillInfo(sid);
                    const isWeak = w.state === 'weak';
                    candidates.push({
                        skillId: sid,
                        title: info.title,
                        level: info.level,
                        family: info.family,
                        taught_in: info.taught_in,
                        reason: isWeak ? 'Needs review' : 'Developing',
                        badgeType: isWeak ? 'weak' : 'developing'
                    });
                }
                if (candidates.length >= 4) break;
            }
        }

        // If no trouble/weak spots detected, offer recently reached skills
        if (!candidates.length) {
            _isCleanState = true;
            const learnedIds = Array.from(_getLearnedSkillIds()).reverse();
            for (const sid of learnedIds) {
                if (_effectivePoolSize(sid, true) > 0) {
                    const info = _skillInfo(sid);
                    candidates.push({
                        skillId: sid,
                        title: info.title,
                        level: info.level,
                        family: info.family,
                        taught_in: info.taught_in,
                        reason: 'Recently studied',
                        badgeType: 'recent'
                    });
                }
                if (candidates.length >= 3) break;
            }
        } else {
            _isCleanState = false;
        }

        _weakCandidates = candidates;
        _checkedWeakSkills = new Set(candidates.map(c => c.skillId));
    }

    // ---- Catalogue Collection ----
    function _getCatalogue() {
        const skillsDict = (_registry && _registry.skills) || {};
        const learnedSet = _getLearnedSkillIds();

        // Include skills from registry with kind === 'grammar' and NOT retired, or fallback from index
        let skillIds = Object.keys(skillsDict).filter(id => skillsDict[id].kind === 'grammar' && !skillsDict[id].retired);
        if (!skillIds.length && _index && _index.bySkill) {
            skillIds = Object.keys(_index.bySkill);
        }

        const taught = [];
        const untaught = [];

        skillIds.forEach(id => {
            const canonical = _canonicalSkill(id);
            const totalSize = _totalLessonPoolSize(canonical) + _bankPoolSize(canonical);
            // Hide skills that have 0 exercises available in this course
            if (totalSize === 0) return;

            const info = _skillInfo(canonical);
            const isLearned = learnedSet.has(canonical);
            const poolSize = _effectivePoolSize(canonical, isLearned);

            const item = {
                id: canonical,
                title: info.title,
                level: info.level,
                family: info.family,
                taught_in: info.taught_in,
                poolSize: poolSize,
                totalSize: totalSize,
                isLearned: isLearned,
                badgeHtml: _competenceBadgeHtml(canonical, isLearned)
            };

            if (isLearned) taught.push(item);
            else untaught.push(item);
        });

        // Sort by level order then title
        const sortFn = (a, b) => {
            const la = LEVEL_ORDER.indexOf(a.level);
            const lb = LEVEL_ORDER.indexOf(b.level);
            const ra = la === -1 ? LEVEL_ORDER.length : la;
            const rb = lb === -1 ? LEVEL_ORDER.length : lb;
            if (ra !== rb) return ra - rb;
            return a.title.localeCompare(b.title);
        };

        taught.sort(sortFn);
        untaught.sort(sortFn);

        return { taught, untaught, all: [...taught, ...untaught] };
    }

    // ---- Rule Modal ----
    function _renderRuleSectionsFallback(sections) {
        if (!Array.isArray(sections)) return '';
        return sections.map(part => {
            if (part.type === 'text') {
                return `<p class="lsn-text">${_escMd(part.content || '')}</p>`;
            }
            if (part.type === 'tip') {
                return `<div class="lsn-tip"><strong>Tip</strong><p>${_escMd(part.content || '')}</p></div>`;
            }
            if (part.type === 'table') {
                const rows = (part.rows || []).map(r =>
                    `<tr>${r.map(cell => `<td>${_escapeHtml(cell)}</td>`).join('')}</tr>`
                ).join('');
                return `<table class="lsn-table"><tbody>${rows}</tbody></table>`;
            }
            if (part.type === 'examples') {
                const targetLang = (typeof Lang !== 'undefined' && Lang.baseCode) ? Lang.baseCode() : '';
                const langAttr = targetLang ? ` lang="${targetLang}"` : '';
                const items = (part.items || []).map(it => `
                    <div class="lsn-example gd-rule-example">
                        <span class="lsn-example-target gd-rule-example-target"${langAttr}>${_escapeHtml(it.spanish || it.target || it.hu || '')}</span>
                        <span class="lsn-example-en gd-rule-example-en">— ${_escapeHtml(it.english || it.en || '')}</span>
                    </div>
                `).join('');
                return `<div class="lsn-examples gd-rule-examples">${items}</div>`;
            }
            return '';
        }).join('');
    }

    async function _openRuleModal(skillId) {
        _closeRuleModal();
        const gen = ++_ruleModalGen;
        const opener = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement : null;

        const info = _skillInfo(skillId);
        if (!info.taught_in) return;

        const level = (info.level || 'a1').toLowerCase();
        const ref = `grammar/${level}/${info.taught_in}.json`;

        let ruleData = null;
        let fetchFailed = false;
        try {
            ruleData = await Content.json(Lang.content(ref));
        } catch (e) {
            fetchFailed = true;
            ruleData = null;
        }
        if (gen !== _ruleModalGen) return;

        const overlay = document.createElement('div');
        overlay.className = 'wp-overlay gd-rule-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'gd-rule-title');

        let bodyHtml = '';
        if (ruleData && ruleData.sections) {
            if (typeof stepRenderers !== 'undefined' && stepRenderers.grammar) {
                bodyHtml = stepRenderers.grammar({ title: ruleData.title, parts: ruleData.sections });
            } else {
                bodyHtml = _renderRuleSectionsFallback(ruleData.sections);
            }
        } else {
            const isOffline = fetchFailed && typeof navigator !== 'undefined' && navigator.onLine === false;
            const fallbackNote = isOffline
                ? 'You are offline and this grammar reference card is not cached yet. Reconnect to view it.'
                : 'A standalone reference card is not yet authored for this topic. Practice exercises test this structure directly.';
            bodyHtml = `
                <div class="gd-rule-empty">
                    <p class="lsn-text"><strong>${_escapeHtml(info.title)}</strong></p>
                    <p class="lsn-text text-muted gd-rule-empty-meta">Level ${_escapeHtml(info.level)}</p>
                    <p class="lsn-text gd-rule-empty-note">${fallbackNote}</p>
                </div>
            `;
        }

        overlay.innerHTML = `
            <div class="gd-rule-modal">
                <div class="gd-rule-header">
                    <div class="gd-rule-header-text">
                        <h3 id="gd-rule-title">${_escapeHtml((ruleData && ruleData.title) || info.title)}</h3>
                        <p class="gd-rule-meta">Level ${_escapeHtml(info.level)} · Grammar Reference</p>
                    </div>
                    <button type="button" class="wp-close" data-close-rule="1" aria-label="Close grammar reference">&times;</button>
                </div>
                <div class="gd-rule-body">
                    ${bodyHtml}
                </div>
                <div class="gd-rule-footer">
                    <button type="button" class="gd-results-link" data-close-rule="1">Close</button>
                </div>
            </div>
        `;

        const closeModal = () => _closeRuleModal();
        overlay.addEventListener('click', e => {
            if (e.target === overlay || (e.target && e.target.closest && e.target.closest('[data-close-rule]'))) {
                closeModal();
            }
        });

        const onKeyDown = e => { if (e.key === 'Escape') closeModal(); };
        document.addEventListener('keydown', onKeyDown);

        _activeRuleModal = { overlay, onKeyDown, opener };
        document.body.appendChild(overlay);
        const closeBtn = overlay.querySelector && overlay.querySelector('.wp-close');
        if (closeBtn && typeof closeBtn.focus === 'function') {
            try { closeBtn.focus(); } catch (e) {}
        }
    }

    function _closeRuleModal() {
        _ruleModalGen++;
        if (_activeRuleModal) {
            const { overlay, onKeyDown, opener } = _activeRuleModal;
            document.removeEventListener('keydown', onKeyDown);
            if (overlay) {
                overlay.remove();
            }
            _activeRuleModal = null;
            if (opener && typeof opener.focus === 'function' && (!document.body || !document.body.contains || document.body.contains(opener))) {
                try { opener.focus(); } catch (e) {}
            }
        }
    }

    // ================================================================
    //  RENDERING — Settings
    // ================================================================
    async function _renderSettings() {
        _closeRuleModal();

        if (_loadFailed) {
            _container.innerHTML = `
                <div class="gd-settings">
                    <h2 class="gd-title">Grammar Practice</h2>
                    <div class="gd-clean-state">
                        <h3 class="gd-clean-title">Grammar index unavailable offline</h3>
                        <p class="gd-clean-desc">Could not load grammar skills for this course. Check your connection and try again.</p>
                        <div class="gd-clean-actions">
                            <button type="button" class="vbtn vbtn-primary" data-action="retry-load">Retry</button>
                        </div>
                    </div>
                </div>
            `;
            const retryBtn = _container.querySelector('[data-action="retry-load"]');
            if (retryBtn) {
                retryBtn.addEventListener('click', () => render(_container));
            }
            return;
        }

        const catalogue = _getCatalogue();

        // Default selected skill for Tab 2
        if (!_selectedSkill || !catalogue.all.some(s => s.id === _selectedSkill)) {
            if (catalogue.taught.length) _selectedSkill = catalogue.taught[0].id;
            else if (catalogue.all.length) _selectedSkill = catalogue.all[0].id;
        }

        // Render Tab Switcher
        const switcherHtml = `
            <div class="gd-tab-switcher" role="tablist" aria-label="Grammar practice modes">
                <button type="button" id="gd-tab-weak" class="gd-tab-btn${_activeTab === TAB.WEAK ? ' active' : ''}"
                    data-tab="${TAB.WEAK}" role="tab" aria-selected="${_activeTab === TAB.WEAK}" aria-controls="gd-tab-panel">Fix weak areas</button>
                <button type="button" id="gd-tab-skill" class="gd-tab-btn${_activeTab === TAB.SKILL ? ' active' : ''}"
                    data-tab="${TAB.SKILL}" role="tab" aria-selected="${_activeTab === TAB.SKILL}" aria-controls="gd-tab-panel">Practise a skill</button>
            </div>
        `;

        // Render Question Count selector chips
        const countSelectorHtml = `
            <div class="gd-setting">
                <span class="gd-setting-label" id="gd-count-label">Number of questions</span>
                <div class="gd-count-chips" role="group" aria-labelledby="gd-count-label">
                    ${COUNT_OPTIONS.map(n => `
                        <button type="button" class="gd-chip${n === _questionCount ? ' active' : ''}" data-count="${n}" aria-pressed="${n === _questionCount}">${n}</button>
                    `).join('')}
                </div>
            </div>
        `;

        let tabContentHtml = '';

        if (_activeTab === TAB.WEAK) {
            // Tab 1: Fix weak areas
            if (_weakCandidates.length === 0) {
                tabContentHtml = `
                    <div class="gd-clean-state">
                        <div class="gd-clean-icon">${(typeof Art !== 'undefined') ? Art.icon('sparkles') : '✦'}</div>
                        <h3 class="gd-clean-title">No practice history yet!</h3>
                        <p class="gd-clean-desc">Complete lessons to track concepts you find challenging, or pick any grammar skill to practice directly.</p>
                        <div class="gd-clean-actions">
                            <button type="button" class="vbtn vbtn-primary" data-action="switch-to-skill-tab">Browse All Skills</button>
                        </div>
                    </div>
                `;
            } else if (_isCleanState && _weakCandidates.length > 0) {
                tabContentHtml = `
                    <div class="gd-clean-state">
                        <div class="gd-clean-icon">${(typeof Art !== 'undefined') ? Art.icon('check') : ''}</div>
                        <h3 class="gd-clean-title">No weak areas detected!</h3>
                        <p class="gd-clean-desc">Your grammar accuracy has been solid across completed lessons. Reinforce recently learned concepts or pick any skill to drill deliberately.</p>
                        <div class="gd-clean-actions">
                            <button type="button" class="vbtn vbtn-primary" data-action="start-recent">Reinforce Recent Topics</button>
                            <button type="button" class="vbtn vbtn-secondary" data-action="switch-to-skill-tab">Browse All Skills</button>
                        </div>
                    </div>
                `;
            } else {
                tabContentHtml = `
                    <div class="gd-focus-card">
                        <div class="gd-focus-header">
                            <h3 class="gd-focus-title">Focus Concepts</h3>
                            <span class="gd-focus-sub">${_checkedWeakSkills.size} of ${_weakCandidates.length} selected</span>
                        </div>
                        <div class="gd-weak-list">
                            ${_weakCandidates.map(c => `
                                <div class="gd-weak-item${_checkedWeakSkills.has(c.skillId) ? ' is-checked' : ''}">
                                    <div class="gd-weak-item-left">
                                        <input type="checkbox" id="weak-chk-${c.skillId}" class="gd-weak-checkbox"
                                            data-skill="${c.skillId}" ${_checkedWeakSkills.has(c.skillId) ? 'checked' : ''}>
                                        <label for="weak-chk-${c.skillId}" class="gd-weak-label">
                                            <span class="gd-weak-skill-title">${_escapeHtml(c.title)}</span>
                                            <span class="gd-weak-reason is-${c.badgeType}">${_escapeHtml(c.reason)}</span>
                                        </label>
                                    </div>
                                    ${c.taught_in ? `
                                        <button type="button" class="gd-rule-link-btn" data-rule-skill="${c.skillId}" title="Review rule">Review rule</button>
                                    ` : ''}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                    ${countSelectorHtml}
                    <button type="button" class="vbtn vbtn-primary vbtn-block" data-action="start-weak"
                        ${_checkedWeakSkills.size === 0 ? 'disabled' : ''}>Start Practice</button>
                `;
            }
        } else {
            // Tab 2: Practise a skill
            const selectedInfo = catalogue.all.find(s => s.id === _selectedSkill) || catalogue.all[0];

            const renderSkillGroup = (skills) => {
                const byLevel = {};
                skills.forEach(s => {
                    byLevel[s.level] = byLevel[s.level] || [];
                    byLevel[s.level].push(s);
                });

                return LEVEL_ORDER.map(lvl => {
                    const group = byLevel[lvl];
                    if (!group || !group.length) return '';
                    return `
                        <div class="gd-level-header">Level ${lvl}</div>
                        ${group.map(s => `
                            <button type="button" class="gd-skill-row${s.id === _selectedSkill ? ' is-selected' : ''}"
                                data-skill-id="${s.id}" aria-pressed="${s.id === _selectedSkill}">
                                <div class="gd-skill-row-main">
                                    <span class="gd-skill-row-title">${_escapeHtml(s.title)}</span>
                                    <div class="gd-skill-row-meta">
                                        <span class="gd-exercise-count">${s.poolSize} ${s.poolSize === 1 ? 'exercise' : 'exercises'}</span>
                                    </div>
                                </div>
                                <div class="gd-skill-row-badges">
                                    ${s.badgeHtml}
                                </div>
                            </button>
                        `).join('')}
                    `;
                }).join('');
            };

            const renderBrowserInner = () => {
                const q = _searchQuery.toLowerCase().trim();
                const filterFn = s => !q || s.title.toLowerCase().includes(q) || s.family.toLowerCase().includes(q) || s.level.toLowerCase().includes(q);
                const filteredTaught = catalogue.taught.filter(filterFn);
                const filteredUntaught = catalogue.untaught.filter(filterFn);
                const isNewLearner = catalogue.taught.length === 0;

                const taughtListHtml = filteredTaught.length
                    ? renderSkillGroup(filteredTaught)
                    : (isNewLearner ? '' : '<div class="gd-skill-empty">No matching taught skills.</div>');

                const untaughtListHtml = filteredUntaught.length
                    ? renderSkillGroup(filteredUntaught)
                    : '<div class="gd-skill-empty">No matching skills found.</div>';

                const untaughtOpen = q || isNewLearner;
                const untaughtTitle = isNewLearner
                    ? `All skills (${catalogue.untaught.length} skills)`
                    : `Not taught yet (${catalogue.untaught.length} skills)`;

                return `
                    ${taughtListHtml}
                    ${catalogue.untaught.length ? `
                        <details class="gd-untaught-section" ${untaughtOpen ? 'open' : ''}>
                            <summary class="gd-untaught-summary">${untaughtTitle}</summary>
                            <div class="gd-untaught-list">
                                ${untaughtListHtml}
                            </div>
                        </details>
                    ` : ''}
                `;
            };

            const renderSelectedSummary = (info) => info ? `
                <div class="gd-selected-summary">
                    <div class="gd-selected-summary-left">
                        <div class="gd-selected-skill-name">${_escapeHtml(info.title)}</div>
                        <div class="gd-selected-skill-info">
                            Level ${info.level} · ${info.poolSize} ${info.poolSize === 1 ? 'exercise' : 'exercises'} available
                        </div>
                    </div>
                    ${info.taught_in ? `
                        <button type="button" class="gd-rule-link-btn" data-rule-skill="${info.id}">Review rule</button>
                    ` : ''}
                </div>
            ` : '';

            tabContentHtml = `
                <div class="gd-skill-browser-wrap">
                    <div class="gd-search-wrap">
                        <input type="search" id="gd-skill-search" class="gd-skill-filter"
                            aria-label="Search grammar skills"
                            placeholder="Search skills by name or level…" value="${_escapeHtml(_searchQuery)}" autocomplete="off" />
                    </div>

                    <div class="gd-skill-browser" id="gd-skill-browser">
                        ${renderBrowserInner()}
                    </div>
                </div>

                <div id="gd-selected-summary-slot">
                    ${renderSelectedSummary(selectedInfo)}
                </div>

                ${countSelectorHtml}
                <button type="button" class="vbtn vbtn-primary vbtn-block" data-action="start-skill"
                    ${!_selectedSkill ? 'disabled' : ''}>Start Practice</button>
            `;

            _container._gdRenderBrowserInner = renderBrowserInner;
            _container._gdRenderSelectedSummary = renderSelectedSummary;
        }

        _container.innerHTML = `
            <div class="gd-settings">
                <div class="gd-settings-head">
                    <h2 class="gd-title">Grammar Practice</h2>
                    ${(typeof DrillInfo !== 'undefined') ? DrillInfo.buttonHtml('grammar') : ''}
                </div>
                ${switcherHtml}
                <div class="gd-tab-panel" id="gd-tab-panel" role="tabpanel" aria-labelledby="gd-tab-${_activeTab}">
                    ${tabContentHtml}
                </div>
            </div>
        `;

        if (typeof DrillInfo !== 'undefined') DrillInfo.attach(_container);

        // Attach Switcher Events (click on tabs + arrow-key navigation on tablist)
        const tabBtns = Array.from(_container.querySelectorAll('.gd-tab-btn'));
        tabBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                _activeTab = btn.dataset.tab;
                _renderSettings();
            });
        });
        const tabList = _container.querySelector('.gd-tab-switcher');
        if (tabList && tabBtns.length) {
            tabList.addEventListener('keydown', e => {
                if (!e) return;
                const idx = tabBtns.indexOf(e.target);
                if (idx < 0) return;
                let targetIdx = -1;
                if (e.key === 'ArrowRight') targetIdx = (idx + 1) % tabBtns.length;
                else if (e.key === 'ArrowLeft') targetIdx = (idx - 1 + tabBtns.length) % tabBtns.length;
                else if (e.key === 'Home') targetIdx = 0;
                else if (e.key === 'End') targetIdx = tabBtns.length - 1;
                if (targetIdx >= 0 && tabBtns[targetIdx]) {
                    e.preventDefault();
                    _activeTab = tabBtns[targetIdx].dataset.tab;
                    _renderSettings();
                    const focused = _container.querySelector(`#gd-tab-${_activeTab}`);
                    if (focused && typeof focused.focus === 'function') focused.focus();
                }
            });
        }

        // Attach Count Chips Events
        _container.querySelectorAll('.gd-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                _questionCount = Number(btn.dataset.count);
                _container.querySelectorAll('.gd-chip').forEach(b => {
                    const isActive = b === btn;
                    b.classList.toggle('active', isActive);
                    b.setAttribute('aria-pressed', String(isActive));
                });
            });
        });

        // Attach Review Rule Modal Buttons
        _container.querySelectorAll('[data-rule-skill]').forEach(btn => {
            btn.addEventListener('click', e => {
                e.stopPropagation();
                _openRuleModal(btn.dataset.ruleSkill);
            });
        });

        // Tab 1 Events
        if (_activeTab === TAB.WEAK) {
            _container.querySelectorAll('.gd-weak-checkbox').forEach(chk => {
                chk.addEventListener('change', () => {
                    const sid = chk.dataset.skill;
                    if (chk.checked) _checkedWeakSkills.add(sid);
                    else _checkedWeakSkills.delete(sid);

                    const item = chk.closest('.gd-weak-item');
                    if (item) item.classList.toggle('is-checked', chk.checked);

                    const sub = _container.querySelector('.gd-focus-sub');
                    if (sub) sub.textContent = `${_checkedWeakSkills.size} of ${_weakCandidates.length} selected`;

                    const startBtn = _container.querySelector('[data-action="start-weak"]');
                    if (startBtn) {
                        startBtn.disabled = _checkedWeakSkills.size === 0;
                    }
                });
            });

            const startWeakBtn = _container.querySelector('[data-action="start-weak"]');
            if (startWeakBtn) {
                startWeakBtn.addEventListener('click', () => {
                    if (_checkedWeakSkills.size > 0) _startSession();
                });
            }

            const startRecentBtn = _container.querySelector('[data-action="start-recent"]');
            if (startRecentBtn) {
                startRecentBtn.addEventListener('click', () => {
                    _checkedWeakSkills = new Set(_weakCandidates.map(c => c.skillId));
                    _startSession();
                });
            }

            const switchBtn = _container.querySelector('[data-action="switch-to-skill-tab"]');
            if (switchBtn) {
                switchBtn.addEventListener('click', () => {
                    _activeTab = TAB.SKILL;
                    _renderSettings();
                });
            }
        } else {
            // Tab 2 Events — update list and summary in place to preserve input focus & scroll position
            const bindSkillRowClicks = () => {
                _container.querySelectorAll('.gd-skill-row').forEach(row => {
                    row.addEventListener('click', () => {
                        _selectedSkill = row.dataset.skillId;
                        _container.querySelectorAll('.gd-skill-row').forEach(r => {
                            const sel = r.dataset.skillId === _selectedSkill;
                            r.classList.toggle('is-selected', sel);
                            r.setAttribute('aria-pressed', String(sel));
                        });
                        const summarySlot = _container.querySelector('#gd-selected-summary-slot');
                        if (summarySlot && _container._gdRenderSelectedSummary) {
                            const info = catalogue.all.find(s => s.id === _selectedSkill) || null;
                            summarySlot.innerHTML = _container._gdRenderSelectedSummary(info);
                            summarySlot.querySelectorAll('[data-rule-skill]').forEach(btn => {
                                btn.addEventListener('click', ev => {
                                    ev.stopPropagation();
                                    _openRuleModal(btn.dataset.ruleSkill);
                                });
                            });
                        }
                        const startBtn = _container.querySelector('[data-action="start-skill"]');
                        if (startBtn) startBtn.disabled = !_selectedSkill;
                    });
                });
            };

            const searchInput = _container.querySelector('#gd-skill-search');
            if (searchInput) {
                searchInput.addEventListener('input', e => {
                    _searchQuery = e.target.value;
                    const browser = _container.querySelector('#gd-skill-browser');
                    if (browser && _container._gdRenderBrowserInner) {
                        browser.innerHTML = _container._gdRenderBrowserInner();
                        bindSkillRowClicks();
                    } else {
                        _renderSettings();
                    }
                });
            }

            bindSkillRowClicks();

            const startSkillBtn = _container.querySelector('[data-action="start-skill"]');
            if (startSkillBtn) {
                startSkillBtn.addEventListener('click', () => {
                    if (_selectedSkill) _startSession();
                });
            }
        }
    }

    // ================================================================
    //  RENDERING — Session
    // ================================================================
    async function _startSession() {
        _closeRuleModal();
        _sessionFetchFailed = false;
        _container.innerHTML = `<div class="gd-loading">Building practice session…</div>`;

        let queue = [];
        if (_activeTab === TAB.WEAK) {
            const skillIds = Array.from(_checkedWeakSkills);
            queue = await _buildWeakQueue(skillIds, _questionCount);
        } else {
            queue = await _buildSkillQueue(_selectedSkill, _questionCount);
        }

        if (!queue.length) {
            _phase = PHASE.SETTINGS;
            const isOffline = _sessionFetchFailed || (typeof navigator !== 'undefined' && navigator.onLine === false);
            const emptyTitle = isOffline ? 'Exercises unavailable offline' : 'No exercises available';
            const emptyDesc = isOffline
                ? 'These exercises could not be loaded while offline. Reconnect and try again.'
                : 'No interactive exercises were found for this selection yet.';
            _container.innerHTML = `
                <div class="gd-settings">
                    <div class="gd-clean-state">
                        <h3 class="gd-clean-title">${emptyTitle}</h3>
                        <p class="gd-clean-desc">${emptyDesc}</p>
                        <button type="button" class="vbtn vbtn-primary" data-action="back-to-settings">Change Selection</button>
                    </div>
                </div>
            `;
            _container.querySelector('[data-action="back-to-settings"]').addEventListener('click', () => {
                _renderSettings();
            });
            return;
        }

        _queue = queue;
        _queueIndex = 0;
        _seen = 0;
        _correct = 0;
        _missedDetails = [];
        _skillStats = {};
        _outcomes = new Map();

        // Initialize skill stats for all skills in queue
        _queue.forEach(item => {
            if (!_skillStats[item.skillId]) {
                const info = _skillInfo(item.skillId);
                _skillStats[item.skillId] = {
                    title: item.skillTitle || info.title,
                    level: info.level,
                    taught_in: info.taught_in,
                    seen: 0,
                    correct: 0,
                    distractors: []
                };
            }
        });

        _phase = PHASE.SESSION;
        _renderSession();
    }

    function _progressPercent() {
        return Math.min(100, Math.round((_seen / Math.max(1, _queue.length)) * 100));
    }

    function _renderSession() {
        _closeRuleModal();

        const currentItem = _queue[_queueIndex];
        const currentInfo = _skillInfo(currentItem.skillId);

        _container.innerHTML = `
            <div class="driller-progress-track" aria-hidden="true">
                <div class="driller-progress-bar" style="width: ${_progressPercent()}%"></div>
            </div>
            <div class="gd-hud">
                <span class="gd-hud-score">Question ${_queueIndex + 1} of ${_queue.length}</span>
                <button type="button" class="gd-change-skill" data-action="exit-session">← Exit</button>
            </div>
            <div class="gd-hud-subline">
                <span class="gd-hud-skill-tag">${_escapeHtml(currentItem.skillTitle || currentInfo.title)}</span>
                ${currentInfo.taught_in ? `
                    <button type="button" class="gd-hud-rule-btn" data-rule-skill="${currentItem.skillId}">Review rule</button>
                ` : ''}
            </div>
            <div class="gd-exercise"></div>
        `;

        _container.querySelector('[data-action="exit-session"]').addEventListener('click', _abortSession);

        const ruleBtn = _container.querySelector('.gd-hud-rule-btn');
        if (ruleBtn) {
            ruleBtn.addEventListener('click', () => _openRuleModal(currentItem.skillId));
        }

        const exerciseRoot = _container.querySelector('.gd-exercise');
        GrammarRunner.render(exerciseRoot, {
            exercise: currentItem,
            onResult: (correct, details) => {
                _seen++;
                const sid = currentItem.skillId;
                if (_skillStats[sid]) {
                    _skillStats[sid].seen++;
                    if (correct) _skillStats[sid].correct++;
                }

                _noteOutcome(currentItem, correct);

                if (correct) {
                    _correct++;
                } else {
                    let distractorTitle = null;
                    if (currentItem.distractor_skills && details && details.user && currentItem.options) {
                        const userIdx = currentItem.options.indexOf(details.user);
                        const distractorSlug = userIdx >= 0 ? currentItem.distractor_skills[String(userIdx)] : null;
                        if (distractorSlug) {
                            distractorTitle = _skillTitle(distractorSlug);
                            if (_skillStats[sid]) {
                                _skillStats[sid].distractors.push(distractorTitle);
                            }
                            if (sid && typeof LearnerModel !== 'undefined' && typeof LearnerModel.recordDistractorError === 'function') {
                                LearnerModel.recordDistractorError(sid, distractorSlug);
                            }
                        }
                    }

                    _missedDetails.push({
                        question: (details && details.question) || 'Grammar question',
                        correct: (details && details.correct) || '',
                        user: (details && details.user) || '',
                        skillId: sid,
                        skillTitle: currentItem.skillTitle,
                        distractorTitle: distractorTitle
                    });
                }

                const score = _container.querySelector('.gd-hud-score');
                if (score) score.textContent = `Question ${_queueIndex + 1} of ${_queue.length}`;
                const bar = _container.querySelector('.driller-progress-bar');
                if (bar) bar.style.width = _progressPercent() + '%';
            },
            onNext: _nextExercise
        });
    }

    function _noteOutcome(exercise, correct) {
        if (!exercise || !exercise.recycleId) return;
        if (_outcomes.get(exercise.recycleId) === 'again') return;
        _outcomes.set(exercise.recycleId, correct ? 'good' : 'again');
    }

    function _creditRecycle() {
        if (!_outcomes.size || typeof Recycle === 'undefined' || !Recycle.credit) return;
        const results = [];
        _outcomes.forEach((rating, id) => results.push({ id, rating }));
        _outcomes = new Map();
        Recycle.credit(results);
    }

    function _nextExercise() {
        if (_queueIndex + 1 >= _queue.length) {
            _finishSession();
            return;
        }
        _queueIndex++;
        _renderSession();
    }

    async function _abortSession() {
        _creditRecycle();
        _closeRuleModal();
        _phase = PHASE.SETTINGS;
        await _loadWeakAreas();
        await _renderSettings();
    }

    // ================================================================
    //  RENDERING — Results
    // ================================================================
    function _finishSession() {
        _creditRecycle();
        _closeRuleModal();

        // Record history per tested skill
        if (typeof DrillHistory !== 'undefined' && _seen > 0) {
            Object.keys(_skillStats).forEach(sid => {
                const s = _skillStats[sid];
                if (s.seen > 0) {
                    DrillHistory.record('grammar:' + sid, {
                        correct: s.correct,
                        wrong: s.seen - s.correct
                    });
                }
            });
        }

        if (_correct > 0 && typeof XP !== 'undefined' && typeof XP.award === 'function') {
            XP.award(_correct * 2, 'grammar-driller', 'Grammar Practice');
        }

        _phase = PHASE.RESULTS;
        _renderResults();
    }

    function _renderResults() {
        const accuracy = _seen ? Math.round((_correct / _seen) * 100) : 0;
        const testedSkillIds = Object.keys(_skillStats);

        const skillBreakdownHtml = testedSkillIds.length ? `
            <div class="gd-skill-breakdown">
                <h4 class="gd-skill-breakdown-title">Performance by Skill</h4>
                <div class="gd-skill-breakdown-list">
                    ${testedSkillIds.map(sid => {
                        const stat = _skillStats[sid];
                        const pct = stat.seen ? Math.round((stat.correct / stat.seen) * 100) : 0;
                        const distractorNote = (stat.distractors && stat.distractors.length)
                            ? `<div class="gd-distractor-note">Tip: You selected a ${_escapeHtml(stat.distractors[0])} form on this skill.</div>`
                            : '';
                        return `
                            <div class="gd-skill-breakdown-card">
                                <div class="gd-skill-breakdown-left">
                                    <div class="gd-skill-breakdown-name">${_escapeHtml(stat.title)} <span class="gd-skill-breakdown-level">${_escapeHtml(stat.level)}</span></div>
                                    <div class="gd-skill-breakdown-score">${stat.correct}/${stat.seen} correct (${pct}%)</div>
                                    ${distractorNote}
                                </div>
                                ${stat.taught_in ? `
                                    <button type="button" class="gd-rule-link-btn" data-rule-skill="${sid}">Review rule</button>
                                ` : ''}
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        ` : '';

        const missedRecapHtml = _missedDetails.length ? `
            <div class="gd-missed-recap">
                <h4 class="gd-missed-title">Review Missed Questions</h4>
                <div class="gd-missed-list">
                    ${_missedDetails.map(item => `
                        <div class="gd-missed-card">
                            <div class="gd-missed-q">
                                <span class="gd-family-tag gd-missed-skill-tag">${_escapeHtml(item.skillTitle)}</span>
                                ${_escapeHtml(item.question)}
                            </div>
                            <div class="gd-missed-answers">
                                ${item.user ? `<div class="gd-missed-user"><span class="gd-badge-wrong">Your answer:</span> ${_escapeHtml(item.user)}</div>` : ''}
                                <div class="gd-missed-correct"><span class="gd-badge-correct">Correct:</span> <strong>${_escapeHtml(item.correct)}</strong></div>
                                ${item.distractorTitle ? `<div class="gd-missed-distractor">(Used a ${_escapeHtml(item.distractorTitle)} form)</div>` : ''}
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        ` : '';

        _container.innerHTML = `
            <div class="vspeed-results gd-results-shell">
                <h3 class="vspeed-results-title">Session Complete</h3>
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

                ${skillBreakdownHtml}
                ${missedRecapHtml}

                <div class="vspeed-results-actions gd-results-actions">
                    <button type="button" class="vbtn vbtn-primary" data-action="play-again">Practice Again</button>
                    ${_activeTab === TAB.SKILL ? `
                        <button type="button" class="vbtn vbtn-secondary" data-action="go-to-weak">Fix Weak Areas</button>
                    ` : `
                        <button type="button" class="vbtn vbtn-secondary" data-action="browse-skills">Browse Skills</button>
                    `}
                    <div class="gd-results-secondary-links">
                        <button type="button" class="gd-results-link" data-action="change-settings">Settings</button>
                        <button type="button" class="gd-results-link" data-action="exit-workshop">Back to Workshop</button>
                    </div>
                </div>
            </div>
        `;

        _container.querySelectorAll('[data-rule-skill]').forEach(btn => {
            btn.addEventListener('click', () => _openRuleModal(btn.dataset.ruleSkill));
        });

        _container.querySelector('[data-action="play-again"]').addEventListener('click', _startSession);
        _container.querySelector('[data-action="change-settings"]').addEventListener('click', _abortSession);

        const weakBtn = _container.querySelector('[data-action="go-to-weak"]');
        if (weakBtn) {
            weakBtn.addEventListener('click', () => {
                _activeTab = TAB.WEAK;
                _abortSession();
            });
        }

        const browseBtn = _container.querySelector('[data-action="browse-skills"]');
        if (browseBtn) {
            browseBtn.addEventListener('click', () => {
                _activeTab = TAB.SKILL;
                _abortSession();
            });
        }

        const exitBtn = _container.querySelector('[data-action="exit-workshop"]');
        if (exitBtn) {
            exitBtn.addEventListener('click', () => {
                if (typeof Workshop !== 'undefined') Workshop.close();
            });
        }

        if (typeof RecommendationEngine !== 'undefined') {
            RecommendationEngine.mountNextAction(_container);
        }
    }

    // ================================================================
    //  PUBLIC API
    // ================================================================
    async function render(root, options) {
        _container = root;

        if (options && (options.skill || options.autoStart)) {
            _phase = PHASE.SETTINGS;
        }

        if (_phase === PHASE.SETTINGS) {
            _container.innerHTML = `<div class="gd-loading">Loading…</div>`;
            await _load();
            await _loadWeakAreas();

            if (options && (options.skill || options.autoStart)) {
                if (options.skill) {
                    _activeTab = TAB.SKILL;
                    _selectedSkill = _canonicalSkill(options.skill);
                } else {
                    _activeTab = TAB.WEAK;
                    if (_weakCandidates.length) {
                        _checkedWeakSkills = new Set(_weakCandidates.map(c => c.skillId));
                    }
                }

                if (options.count) {
                    _questionCount = options.count;
                }

                await _startSession();
            } else {
                if (_weakCandidates.length === 0 && _getLearnedSkillIds().size === 0) {
                    _activeTab = TAB.SKILL;
                }
                await _renderSettings();
            }
        } else if (_phase === PHASE.SESSION) {
            _renderSession();
        } else {
            _renderResults();
        }
    }

    function stop() {
        _closeRuleModal();
        _creditRecycle();
        _phase = PHASE.SETTINGS;
    }

    return { render, stop };
})();
