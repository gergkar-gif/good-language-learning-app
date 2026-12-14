// ============================================
// HOME
// ============================================
// The screen that answers one question: what should I do now?
//
// Nothing is studied here. Every object on it is a door into the section that
// owns the work, and the screen is deliberately short — one dominant thing to
// continue, three other ways in, where today stands, and how far the course
// has come. Detail about progress belongs on My Journey; anything that needs
// choosing between belongs in the section that owns it.
//
// Home keeps no state of its own. Every figure is counted at render time from
// data another module owns, and the tab is redrawn on every entry (see
// showTab in engine/init.js), so it cannot go stale.

const Home = (function () {
    'use strict';

    function esc(value) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(value) : String(value == null ? '' : value);
    }

    function plural(n, one, many) {
        return n === 1 ? one : (many || one + 's');
    }

    // The page title. Time of day, not progress: the header is editorial and
    // carries no running state, so the one thing on it that changes is the
    // one thing that has nothing to do with how the learner is doing.
    function greeting() {
        const hour = new Date().getHours();
        let timeStr = 'Good morning';
        if (hour >= 12 && hour < 18) timeStr = 'Good afternoon';
        else if (hour >= 18) timeStr = 'Good evening';

        const name = (typeof Sync !== 'undefined' && typeof Sync.getUserName === 'function')
            ? Sync.getUserName()
            : (typeof localStorage !== 'undefined' ? localStorage.getItem('parlour_user_name') || '' : '');

        if (name) {
            return `${timeStr}, ${name}`;
        }
        return timeStr;
    }

    // ----------------------------------------
    // GATHERING
    // ----------------------------------------

    // Counted here rather than taken from getDueCards(), which answers within
    // whatever deck the last review session was scoped to. Home is asking
    // about the whole deck.
    function deckStanding() {
        const deck = (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) ? srsDeck : [];
        const now = Date.now();
        let due = 0;
        let soonest = null;

        deck.forEach(card => {
            // No schedule means the card has never been reviewed. The deck
            // browser counts those as due; so does this.
            if (!card.nextReview) { due++; return; }
            const at = new Date(card.nextReview).getTime();
            if (at <= now) { due++; return; }
            if (soonest === null || at < soonest) soonest = at;
        });

        return {
            size: deck.length,
            // New cards beyond today's limit are held back (dueQueue() in
            // engine/srs.js), so the count matches what Review serves.
            due: (typeof countDueToday === 'function') ? countDueToday() : due,
            waitMinutes: soonest === null ? null : Math.max(1, Math.round((soonest - now) / 60000))
        };
    }

    // The post-unit practice nudge and the per-lesson mini-game offer are
    // both computed by engine/recommendationEngine.js now, alongside the
    // plain continue card — one RecommendationEngine.recommend() call in
    // render() below replaces what used to be three separate calls here.
    // Every card's buttons go through RecommendationEngine.open()/skip()
    // (data-rec-open / data-skip-rec), which also log the outcome.
    const dismissMiniGame = RecommendationEngine.dismissMiniGame;
    let _currentPrimaryRec = null;
    let _renderGen = 0;

    // ----------------------------------------
    // PIECES
    // ----------------------------------------

    function meter(percent) {
        const width = Math.max(0, Math.min(100, percent));
        return `<span class="hm-track"><span class="hm-fill" style="width:${width}%"></span></span>`;
    }

    // The dominant object on the screen, and the only thing wearing the
    // accent: the course is the spine of the app, so what comes next in it
    // leads whatever else is waiting.
    function continueCard(step) {
        if (!step) {
            const data = window._curriculumData;
            const total = data && data.levels ? Object.values(data.levels).reduce((sum, lvl) => {
                return sum + ((lvl && lvl.units) ? lvl.units.reduce((uSum, u) => uSum + (u.lessons || []).length, 0) : 0);
            }, 0) : 0;

            if (total === 0) {
                return `
                    <button type="button" class="hm-continue" data-go="drills">
                        <span class="hm-eyebrow">${esc(Lang.name())} course</span>
                        <span class="hm-continue-title">Lessons coming soon!</span>
                        <span class="hm-continue-sub">Lessons for ${esc(Lang.name())} are in development. Explore the Workshop, Library, and Decks in the meantime.</span>
                        <span class="hm-continue-foot">
                            <span class="hm-cta">Explore Workshop</span>
                            <span class="hm-rule" aria-hidden="true"></span>
                        </span>
                    </button>
                `;
            }

            return `
                <section class="hm-continue is-done">
                    <span class="hm-eyebrow">The course</span>
                    <span class="hm-continue-title">Every lesson is finished</span>
                    <span class="hm-continue-sub">Nothing is left to unlock. Keep the
                        words alive in Decks, and read.</span>
                </section>
            `;
        }

        const level = step.level;
        const levelTitle = step.title;
        const percent = step.total ? Math.round((step.done / step.total) * 100) : 0;
        const count = `${step.done} of ${step.total} ${plural(step.total, 'lesson')}`;
        const foot = label => `
            <span class="hm-continue-foot">
                <span class="hm-cta">${label}</span>
                <span class="hm-rule" aria-hidden="true"></span>
            </span>`;

        if (step.kind === 'test') {
            const best = step.result
                ? `Best so far ${step.result.correct} / ${step.result.total} · 80% to move on`
                : '20 questions · 80% to move on';

            return `
                <button type="button" class="hm-continue" data-open-test="${esc(level)}">
                    <span class="hm-eyebrow">${esc(level)}${levelTitle ? ' · ' + esc(levelTitle) : ''}</span>
                    <span class="hm-continue-title">${esc(level)} level test</span>
                    <span class="hm-continue-sub">${esc(best)}</span>
                    ${meter(percent)}
                    <span class="hm-count">${count}</span>
                    ${foot('Take the test')}
                </button>
            `;
        }

        const lesson = step.lesson;
        // Just the lesson number: the lesson's grammar note is authoring
        // metadata, and repeating it here made the card long and jargon-heavy.
        const sub = lesson.label ? 'Lesson ' + lesson.label : '';

        // Bilingual titles read "English - Hungarian". Split them so the second
        // language sits on its own quieter line instead of one long sentence.
        const dash = String(lesson.title || '').indexOf(' - ');
        const targetLang = (typeof Lang !== 'undefined' && typeof Lang.code === 'function')
            ? (Lang.code() === 'hu' ? 'hu' : 'es') : '';
        const altLangAttr = targetLang ? ` lang="${esc(targetLang)}"` : '';
        const titleHtml = dash > 0
            ? esc(lesson.title.slice(0, dash)) +
              `<span class="hm-title-alt"${altLangAttr}>` + esc(lesson.title.slice(dash + 3)) + '</span>'
            : esc(lesson.title);

        return `
            <button type="button" class="hm-continue" data-start-lesson="${esc(lesson.id)}">
                <span class="hm-eyebrow">${esc(level)}${levelTitle ? ' · ' + esc(levelTitle) : ''}</span>
                <span class="hm-continue-title">${titleHtml}</span>
                ${sub ? `<span class="hm-continue-sub">${esc(sub)}</span>` : ''}
                ${meter(percent)}
                <span class="hm-count">${count}</span>
                ${foot(step.done ? 'Resume lesson' : 'Begin')}
            </button>
        `;
    }

    // Stands in the continue card's slot for exactly one visit after a unit
    // ends — same dominant position, because this is the one moment a
    // detour here is worth more than the default "keep going." Two real
    // actions rather than one whole-row click (unlike continueCard's
    // button), since "practise" and "not now" aren't the same weight.
    // RecommendationEngine's unit-nudge is scenario-only now (2026-09-23) —
    // a plain grammar recap of the unit competes as an ordinary mini-game
    // candidate instead, so this card no longer has a non-scenario branch.
    function practiceNudgeCard(nudge) {
        const title = nudge.unit.title || 'that unit';
        const isExchange = nudge.type === 'exchange';
        const item = isExchange ? nudge.exchange : nudge.scenario;
        const driller = isExchange ? 'writing' : 'speaking';
        const label = isExchange ? 'written exchange' : 'oral roleplay';
        const cta = isExchange ? 'Start exchange' : 'Start roleplay';
        return `
            <section class="hm-continue hm-nudge">
                <span class="hm-eyebrow">${esc(nudge.levelKey)} · Unit Milestone</span>
                <span class="hm-continue-title">Put it into conversation</span>
                <span class="hm-continue-sub">Complete the ${label} "${esc(item.title)}" to put what "${esc(title)}" taught into active practice.</span>
                <span class="hm-continue-foot">
                    <button type="button" class="hm-cta-btn" data-practice-scenario="${esc(item.id)}"
                        data-practice-driller="${esc(driller)}"
                        data-unit-id="${esc(nudge.unit.id)}">${esc(cta)}</button>
                    <button type="button" class="dk-link-btn" data-skip-rec="1">Not now</button>
                </span>
            </section>
        `;
    }

    function miniGameCard(mini) {
        const blurb = [mini.blurb || 'Your last lesson is worth a second look.', mini.invite || 'Practice it here:'].join(' ');
        const title = mini.challengeTitle || 'Practice';
        const primaryLabel = mini.buttonLabel || (mini.skill ? 'Grammar practice' : 'Practice');

        return `
            <section class="hm-continue hm-nudge">
                <span class="hm-eyebrow">Practice</span>
                <span class="hm-continue-title">${esc(title)}</span>
                <span class="hm-continue-sub">${esc(blurb)}</span>
                <span class="hm-continue-foot">
                    <button type="button" class="hm-cta-btn" data-rec-open="1">${esc(primaryLabel)}</button>
                    <button type="button" class="dk-link-btn" data-skip-rec="1">Not now</button>
                </span>
            </section>
        `;
    }

    // An occasional pointer at the level's optional track (B1 Spain's CCSE
    // units, B1 Latin America's history units) — see
    // RecommendationEngine's _electiveCandidate(). "Not now" skips that
    // unit for good; the next offer moves on to the following one.
    function electiveCard(elective) {
        return `
            <section class="hm-continue hm-nudge">
                <span class="hm-eyebrow">${esc(elective.levelKey)} · Optional track</span>
                <span class="hm-continue-title">${esc(elective.unit.title)}</span>
                <span class="hm-continue-sub">${esc(elective.trackDescription || `From ${elective.trackTitle}, alongside the main course.`)} Next up: ${esc(elective.lesson.title)}.</span>
                <span class="hm-continue-foot">
                    <button type="button" class="hm-cta-btn" data-rec-open="1">Start</button>
                    <button type="button" class="dk-link-btn" data-skip-rec="1">Not now</button>
                </span>
            </section>
        `;
    }

    // Back after a break with words due (RecommendationEngine's
    // _welcomeBack()): review first, then the course.
    function welcomeBackCard(back) {
        return `
            <section class="hm-continue hm-nudge">
                <span class="hm-eyebrow">Welcome back</span>
                <span class="hm-continue-title">Start with a review</span>
                <span class="hm-continue-sub">It's been ${back.days} days. ${back.due} ${plural(back.due, 'word')} came due while you were away, and going through them first makes the next lesson easier.</span>
                <span class="hm-continue-foot">
                    <button type="button" class="hm-cta-btn" data-rec-open="1">Review ${back.due} ${plural(back.due, 'word')}</button>
                    <button type="button" class="dk-link-btn" data-skip-rec="1">Not now</button>
                </span>
            </section>
        `;
    }

    // How each kind of card has been received on this account, for tuning
    // the engine. Not for learners: only drawn when the address has
    // ?recstats. See RecommendationEngine.outcomeStats().
    function recStatsPanel() {
        if (!/[?&]recstats\b/.test(location.search)) return '';
        const stats = RecommendationEngine.outcomeStats();
        const pct = (n, d) => d ? Math.round((n / d) * 100) + '%' : '–';
        const rows = Object.keys(stats).sort().map(type => {
            const r = stats[type];
            return `<tr><td>${esc(type)}</td><td>${r.shown}</td><td>${r.taken} (${pct(r.taken, r.shown)})</td><td>${r.skipped} (${pct(r.skipped, r.shown)})</td></tr>`;
        }).join('');
        return `
            <section class="hm-recstats">
                <span class="hm-eyebrow">Recommendation outcomes</span>
                <table>
                    <thead><tr><th>Card</th><th>Shown</th><th>Taken</th><th>Skipped</th></tr></thead>
                    <tbody>${rows || '<tr><td colspan="4">Nothing logged yet</td></tr>'}</tbody>
                </table>
            </section>
        `;
    }

    // ----------------------------------------
    // FIRST OPEN
    // ----------------------------------------
    // The first thing a new learner sees: a name, one sentence and one
    // question at a time — which language, which Spanish, then where to
    // start. No tour (docs/feature-guidance-copy.md, section 1). Shown
    // over the whole app until a starting point is chosen.

    const WELCOME_PENDING_KEY = 'parlour_welcome_pending';

    function _getWelcomeLanguages() {
        if (typeof Lang === 'undefined' || !Lang.available) {
            return [
                { label: 'Spanish', codes: ['es-latam', 'es-es'] },
                { label: 'Hungarian', codes: ['hu'] }
            ];
        }
        const available = Lang.available();
        const groups = {};
        available.forEach(code => {
            const label = (Lang.languageNameFor && Lang.languageNameFor(code)) || (Lang.nameFor && Lang.nameFor(code)) || code;
            if (!groups[label]) groups[label] = [];
            groups[label].push(code);
        });
        return Object.keys(groups).map(label => ({
            label,
            codes: groups[label]
        }));
    }

    function _getWelcomeVariants(langLabel) {
        if (typeof Lang === 'undefined' || !Lang.available) {
            return [
                { label: 'Latin America', code: 'es-latam' },
                { label: 'Spain', code: 'es-es' }
            ];
        }
        const langs = _getWelcomeLanguages();
        const target = langs.find(l => l.label === langLabel) || langs[0];
        if (!target) return [];
        return target.codes.map(code => {
            const fullName = (Lang.nameFor && Lang.nameFor(code)) || code;
            const match = fullName.match(/\((.*?)\)/);
            const label = match ? match[1] : fullName;
            return { label, code };
        });
    }

    let _welcomeCode = null;
    let _welcomeLangLabel = null;
    let _welcomeStreakOpen = false;
    let _welcomeStreakDays = 0;

    function _welcomeHasVariants() {
        return _welcomeLangLabel ? _getWelcomeVariants(_welcomeLangLabel).length > 1 : false;
    }

    function _welcomeProgressLabel(step) {
        if (step === 'language') return 'Step 1';
        const hasVariants = _welcomeHasVariants();
        const total = hasVariants ? 4 : 3;
        const map = hasVariants
            ? { variant: 2, pace: 3, start: 4 }
            : { pace: 2, start: 3 };
        const current = map[step] || 1;
        return `Step ${current} of ${total}`;
    }

    function _welcomeStreakHtml() {
        if (_welcomeStreakDays > 0 && !_welcomeStreakOpen) {
            return `
                <div class="pl-welcome-streak-row">
                    <span class="pl-welcome-streak-saved">${_welcomeStreakDays}-day streak added</span>
                    <button type="button" class="pl-welcome-streak-change" data-welcome-streak-toggle="1">Change</button>
                </div>
            `;
        }
        if (_welcomeStreakOpen) {
            const val = _welcomeStreakDays > 0 ? String(_welcomeStreakDays) : '';
            return `
                <form class="pl-welcome-streak-form" data-welcome-streak-form="1">
                    <label class="sr-only" for="pl-welcome-streak-input">Current streak in days</label>
                    <input id="pl-welcome-streak-input" class="pl-welcome-streak-input" type="number"
                        min="1" max="3650" inputmode="numeric" placeholder="Current streak (days)" value="${esc(val)}">
                    <button type="submit" class="pl-welcome-streak-apply">Apply</button>
                </form>
            `;
        }
        return `<button type="button" class="pl-welcome-streak-toggle" data-welcome-streak-toggle="1">Switching from another app? Bring your streak</button>`;
    }

    function _welcomeStepHtml(step) {
        const progress = `<p class="pl-welcome-progress">${esc(_welcomeProgressLabel(step))}</p>`;
        if (step === 'language') {
            const choices = _getWelcomeLanguages()
                .map(l => `<button type="button" class="pl-welcome-choice" data-welcome-language="${esc(l.label)}">${esc(l.label)}</button>`)
                .join('');
            return `
                ${progress}
                <p class="pl-welcome-question">What would you like to learn?</p>
                <div class="pl-welcome-choices">${choices}</div>
            `;
        }
        if (step === 'variant') {
            const choices = _getWelcomeVariants(_welcomeLangLabel)
                .map(v => `<button type="button" class="pl-welcome-choice" data-welcome-code="${esc(v.code)}">${esc(v.label)}</button>`)
                .join('');
            const q = _welcomeLangLabel ? `Which ${_welcomeLangLabel}?` : 'Which variety?';
            return `
                ${progress}
                <p class="pl-welcome-question">${esc(q)}</p>
                <div class="pl-welcome-choices">${choices}</div>
                <button type="button" class="pl-welcome-back" data-welcome-step="language">← Back</button>
            `;
        }
        if (step === 'pace') {
            const hasVariants = _welcomeHasVariants();
            return `
                ${progress}
                <p class="pl-welcome-question">How much time do you have?</p>
                <div class="pl-welcome-choices">
                    <button type="button" class="pl-welcome-choice" data-welcome-pace="casual">
                        Casual
                        <span class="pl-welcome-choice-sub">~5–10 min a day · 10 new words</span>
                    </button>
                    <button type="button" class="pl-welcome-choice" data-welcome-pace="steady">
                        Steady
                        <span class="pl-welcome-choice-sub">~15 min a day · 20 new words</span>
                    </button>
                    <button type="button" class="pl-welcome-choice" data-welcome-pace="serious">
                        Serious
                        <span class="pl-welcome-choice-sub">~25+ min a day · 30 new words</span>
                    </button>
                </div>
                ${_welcomeStreakHtml()}
                <button type="button" class="pl-welcome-back" data-welcome-step="${hasVariants ? 'variant' : 'language'}">← Back</button>
            `;
        }
        return `
            ${progress}
            <p class="pl-welcome-question">Where would you like to begin?</p>
            <div class="pl-welcome-choices">
                <button type="button" class="pl-welcome-choice" data-welcome-start="start">
                    Start from the beginning
                    <span class="pl-welcome-choice-sub">Lesson 1, from scratch</span>
                </button>
                <button type="button" class="pl-welcome-choice" data-welcome-start="placement">
                    Find my level
                    <span class="pl-welcome-choice-sub">Quick adaptive placement test</span>
                </button>
            </div>
            <div class="pl-welcome-foot-actions">
                <button type="button" class="pl-welcome-back" data-welcome-step="pace">← Back</button>
                <button type="button" class="pl-welcome-explore" data-welcome-start="explore">Explore Home first</button>
            </div>
        `;
    }

    function _showWelcomeStep(step) {
        const slot = document.getElementById('pl-welcome-step');
        if (slot) slot.innerHTML = _welcomeStepHtml(step);
    }

    function showWelcome() {
        if (document.getElementById('pl-welcome')) return;
        _welcomeStreakOpen = false;
        _welcomeStreakDays = (typeof getImportedStreak === 'function') ? getImportedStreak() : 0;
        const el = document.createElement('div');
        el.id = 'pl-welcome';
        el.className = 'pl-welcome';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.setAttribute('aria-labelledby', 'pl-welcome-title');
        const canSignIn = typeof Sync !== 'undefined' && typeof Sync.openSignInModal === 'function' && !Sync.isLoggedIn();
        el.innerHTML = `
            <div class="pl-welcome-inner">
                ${(typeof Art !== 'undefined' && Art.heroSvg) ? Art.heroSvg('home', 'pl-welcome-art') : ''}
                <h1 id="pl-welcome-title" class="pl-welcome-name">Parlour</h1>
                <p class="pl-welcome-line">A place to learn a language properly, at your own pace.</p>
                <div id="pl-welcome-step" class="pl-welcome-step"></div>
                ${canSignIn ? '<button type="button" class="pl-welcome-signin" data-welcome-signin="1">Already have an account? Sign in</button>' : ''}
            </div>
        `;
        document.body.appendChild(el);
        _showWelcomeStep('language');

        el.addEventListener('submit', e => {
            const streakForm = e.target.closest('[data-welcome-streak-form]');
            if (!streakForm) return;
            e.preventDefault();
            const input = streakForm.querySelector('#pl-welcome-streak-input');
            const days = input ? parseInt(input.value, 10) : NaN;
            if (isNaN(days) || days < 1 || days > 3650) {
                if (input) input.focus();
                return;
            }
            if (typeof importStreak === 'function') importStreak(days);
            _welcomeStreakDays = days;
            _welcomeStreakOpen = false;
            _showWelcomeStep('pace');
        });

        el.addEventListener('click', e => {
            if (e.target.closest('[data-welcome-signin]')) {
                if (typeof Sync !== 'undefined' && Sync.openSignInModal) Sync.openSignInModal();
                return;
            }

            const language = e.target.closest('[data-welcome-language]');
            if (language) {
                const label = language.getAttribute('data-welcome-language');
                _welcomeLangLabel = label;
                const choice = _getWelcomeLanguages().find(l => l.label === label);
                const codes = (choice && choice.codes) ? choice.codes.filter(c => Lang.available().includes(c)) : [];
                if (codes.length > 1) {
                    _showWelcomeStep('variant');
                } else {
                    _welcomeCode = codes[0];
                    _showWelcomeStep('pace');
                }
                return;
            }

            const variant = e.target.closest('[data-welcome-code]');
            if (variant) {
                _welcomeCode = variant.getAttribute('data-welcome-code');
                _showWelcomeStep('pace');
                return;
            }

            if (e.target.closest('[data-welcome-streak-toggle]')) {
                _welcomeStreakOpen = true;
                _showWelcomeStep('pace');
                const input = el.querySelector('#pl-welcome-streak-input');
                if (input) input.focus();
                return;
            }

            const pace = e.target.closest('[data-welcome-pace]');
            if (pace) {
                const preset = pace.getAttribute('data-welcome-pace');
                if (typeof setWeeklyGoal === 'function') setWeeklyGoal(preset);
                _showWelcomeStep('start');
                return;
            }

            const back = e.target.closest('[data-welcome-step]');
            if (back) {
                _showWelcomeStep(back.getAttribute('data-welcome-step'));
                return;
            }

            const start = e.target.closest('[data-welcome-start]');
            if (start) {
                const action = start.getAttribute('data-welcome-start');
                if (_welcomeCode && _welcomeCode !== Lang.code()) {
                    // Changing course reloads the app; the choice is carried
                    // across the reload and acted on by render().
                    try { localStorage.setItem(WELCOME_PENDING_KEY, action); } catch (err) {}
                    Lang.set(_welcomeCode);
                    location.reload();
                    return;
                }
                hideWelcome();
                _startFrom(action);
            }
        });
    }

    function hideWelcome() {
        try { localStorage.setItem('parlour_first_open_completed', 'true'); } catch (err) {}
        const el = document.getElementById('pl-welcome');
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    // 'placement' opens the short placement test; 'explore' lands on Home;
    // 'start' goes straight into the first lesson.
    function _startFrom(action) {
        if (action === 'placement' && typeof DiagnosticTest !== 'undefined') {
            DiagnosticTest.open({ onExit: () => render() });
            return;
        }
        if (typeof DiagnosticTest !== 'undefined') DiagnosticTest.dismissOnboarding();
        if (action === 'explore') {
            render();
            return;
        }
        const next = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
        if (next && next.kind === 'lesson' && typeof startLesson === 'function') {
            startLesson(next.lesson.id);
        } else {
            render();
        }
    }

    // A one-tap Quick Budget bar directly under the hero card — lets the
    // learner size and launch a finite study session (5, 10, 15, or 30 min)
    // without navigating away or opening extra modal sheets.
    function quickBudgetBar() {
        return `
            <div class="hm-budget-bar">
                <span class="hm-budget-label">Short on time?</span>
                <div class="hm-budget-pills">
                    <button class="hm-budget-pill" data-sp-budget="5" type="button">5 min</button>
                    <button class="hm-budget-pill" data-sp-budget="10" type="button">10 min</button>
                    <button class="hm-budget-pill" data-sp-budget="15" type="button">15 min</button>
                    <button class="hm-budget-pill" data-sp-budget="30" type="button">30 min</button>
                </div>
            </div>
        `;
    }

    // The three doors. Each is a door into the section that owns the work;
    // only Review carries a figure, because a due count is what decides whether
    // it is worth opening. Practise carries none: drill accuracy is never
    // written down.
    function exploreRows(deck) {
        const due = deck && deck.due ? deck.due : 0;
        const thumb = (id, opts) => (typeof Art !== 'undefined' && Art.thumb) ? Art.thumb(id, opts) : '';
        const row = (attrs, name, desc, fact, art, cls) => `
            <button class="hm-row${cls ? ' ' + cls : ''}" type="button" ${attrs}>
                <span class="hm-row-main"><span class="hm-row-name">${name}</span><span class="hm-row-desc">${desc}</span></span>
                <span class="hm-row-fact">${fact}</span>
                ${art}
            </button>`;
        const reviewFact = due
            ? `<span class="hm-figure">${due}</span><small>due today</small>`
            : (deck && deck.size ? '<small>nothing due</small>' : '');
        const allLevelRead = (typeof Reader !== 'undefined' && typeof Reader.allStoriesReadInCurrentLevel === 'function')
            ? Reader.allStoriesReadInCurrentLevel()
            : false;
        const readFact = allLevelRead ? '<small>re-reads count</small>' : '';
        return `
            <h2 class="hm-sec">Explore</h2>
            <div class="hm-rows">
                ${row(due ? 'data-review-all="1"' : 'data-go="review"', 'Review',
                    due ? 'Words that have come due' : 'Your deck, and its decks',
                    reviewFact, thumb('review', { due: !!due }), due ? 'is-due' : '')}
                ${row('data-go="reader"', 'Read',
                    allLevelRead ? 'Re-read for fluency or explore new stories' : 'Stories and your own texts',
                    readFact, thumb('read'))}
                ${row('data-go="drills"', 'Practise', 'Speak, write, listen, or drill', '', thumb('practise'))}
            </div>
        `;
    }

    // Today's three activities

    // Today's three activities and the streak they keep. Streamlined to keep
    // Home calm and focused: daily trio status and interactive activity chips.
    function todayStrip() {
        return `
            <div class="today">
                <div class="today-head">
                    <span id="daily-trio-status" class="daily-trio-status">Daily Trio: 0 of 3</span>
                    <span id="header-streak" class="today-streak"></span>
                    <span id="header-xp" class="today-xp"></span>
                </div>
                <div id="daily-activities" class="daily-activities"></div>
            </div>
        `;
    }

    // ----------------------------------------
    // ACTIONS
    // ----------------------------------------

    function goTab(id, options) {
        const button = document.querySelector('.nav button[data-tab="' + id + '"]');
        if (typeof showTab === 'function') showTab(id, button, options);
    }

    function attach(host) {
        host.addEventListener('click', e => {
            const start = e.target.closest('[data-start-lesson]');
            if (start && typeof startLesson === 'function') {
                start.classList.add('is-loading');
                startLesson(start.getAttribute('data-start-lesson'));
                return;
            }

            const test = e.target.closest('[data-open-test]');
            if (test && typeof LevelTest !== 'undefined') {
                test.classList.add('is-loading');
                LevelTest.open(test.getAttribute('data-open-test'));
                return;
            }

            const openGuideModal = e.target.closest('[data-open-guide-modal]');
            if (openGuideModal) {
                if (typeof Guide !== 'undefined' && Guide.openOverviewModal) {
                    Guide.openOverviewModal();
                }
                return;
            }

            // Straight into a session over the whole deck — the door already
            // said how many were waiting, so the deck browser in between would
            // only ask the question a second time.
            const reviewAll = e.target.closest('[data-review-all]');
            if (reviewAll) {
                reviewAll.classList.add('is-loading');
                goTab('review', { skipReviewReset: true });
                if (typeof Decks !== 'undefined') Decks.reviewDeck('all');
                return;
            }

            const story = e.target.closest('[data-open-story]');
            if (story) {
                story.classList.add('is-loading');
                goTab('reader');
                if (typeof Reader !== 'undefined') Reader.loadStory(story.getAttribute('data-open-story'));
                return;
            }

            const go = e.target.closest('[data-go]');
            if (go) goTab(go.getAttribute('data-go'));

            const trio = e.target.closest('[data-trio-activity]');
            if (trio) {
                const act = trio.getAttribute('data-trio-activity');
                if (act === 'review') {
                    goTab('review');
                } else if (act === 'reading') {
                    goTab('reader');
                } else if (act === 'learn') {
                    const next = (typeof LearnerPath !== 'undefined') ? LearnerPath.nextStep() : null;
                    if (next && next.kind === 'lesson' && typeof startLesson === 'function') {
                        trio.classList.add('is-loading');
                        startLesson(next.lesson.id);
                    } else {
                        goTab('learn');
                    }
                }
                return;
            }

            const practiseScenario = e.target.closest('[data-practice-scenario]');
            if (practiseScenario) {
                if (_currentPrimaryRec && _currentPrimaryRec.kind === 'unit-nudge') {
                    RecommendationEngine.open(_currentPrimaryRec);
                }
                return;
            }

            if (e.target.closest('[data-rec-open]')) {
                if (_currentPrimaryRec) RecommendationEngine.open(_currentPrimaryRec);
                return;
            }

            if (e.target.closest('[data-skip-rec]')) {
                if (_currentPrimaryRec) RecommendationEngine.skip(_currentPrimaryRec);
                render();
                return;
            }

            const miniGrammar = e.target.closest('[data-mini-game-grammar]');
            if (miniGrammar) {
                dismissMiniGame(miniGrammar.getAttribute('data-mini-game-lesson'));
                goTab('drills');
                if (typeof Workshop !== 'undefined') {
                    Workshop.open('grammar', {
                        skill: miniGrammar.getAttribute('data-mini-game-grammar'),
                        count: (typeof QUICK_REINFORCE_COUNT === 'number') ? QUICK_REINFORCE_COUNT : 5
                    });
                }
                return;
            }

            const miniVocab = e.target.closest('[data-mini-game-vocab]');
            if (miniVocab) {
                const lessonId = miniVocab.getAttribute('data-mini-game-lesson');
                dismissMiniGame(lessonId);
                (async () => {
                    const lesson = (typeof loadLesson === 'function') ? await loadLesson(lessonId) : null;
                    const words = (lesson && typeof collectLessonVocabulary === 'function')
                        ? await collectLessonVocabulary(lesson) : [];
                    goTab('drills');
                    if (typeof Workshop !== 'undefined') Workshop.open('vocabulary', { words: words });
                })();
                return;
            }

            const budgetBtn = e.target.closest('[data-sp-budget]');
            if (budgetBtn && typeof StudyPlanRunner !== 'undefined') {
                const minutes = Number(budgetBtn.getAttribute('data-sp-budget'));
                StudyPlanRunner.start(minutes);
                return;
            }

            if (e.target.closest('[data-open-study-plan]')) {
                if (typeof StudyPlanRunner !== 'undefined') StudyPlanRunner.openBudgetPicker();
                return;
            }
        });

        host.addEventListener('change', e => {
            const select = e.target.closest('#hm-lang-select');
            if (!select || select.value === Lang.code()) return;
            try {
                localStorage.setItem('parlour_first_open_completed', 'true');
                localStorage.setItem(`${select.value}:diagnosticOnboardingDismissed`, 'true');
            } catch (err) {}
            Lang.set(select.value);
            location.reload();
        });
    }

    // Which course the learner is studying. Refined into a discreet topbar chip
    // rather than a bulky form group, leaving Home's primary focus on learning.
    function courseBlock() {
        const options = Lang.available()
            .map(code => `<option value="${code}"${code === Lang.code() ? ' selected' : ''}>${esc(Lang.nameFor(code))}</option>`)
            .join('');

        return `
            <div class="hm-topbar">
                <div class="hm-lang-chip">
                    <label class="hm-lang-label" for="hm-lang-select">Course:</label>
                    <select id="hm-lang-select" class="hm-lang-select" aria-label="Course">${options}</select>
                </div>
            </div>
        `;
    }

    // ----------------------------------------
    // RENDER
    // ----------------------------------------

    async function render() {
        const host = document.getElementById('home-root');
        if (!host) return;
        const myGen = ++_renderGen;

        if (typeof Reader !== 'undefined' && typeof Reader.ensureStories === 'function') {
            try { await Reader.ensureStories(); } catch (err) {}
        }
        if (myGen !== _renderGen) return;

        const step = LearnerPath.nextStep();
        const deck = deckStanding();
        const rec = await RecommendationEngine.recommend();
        if (myGen !== _renderGen) return;
        const primary = (rec && rec.primary) ? rec.primary : { kind: 'continue', step };
        _currentPrimaryRec = primary;

        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        const completedCount = Object.keys(progress).length;
        let hasEverOnboarded = false;
        try { hasEverOnboarded = !!localStorage.getItem('parlour_first_open_completed'); } catch (err) {}
        const showOnboarding = !hasEverOnboarded
            && completedCount === 0
            && typeof DiagnosticTest !== 'undefined'
            && !DiagnosticTest.hasTaken()
            && !DiagnosticTest.isOnboardingDismissed();

        // A starting point chosen on the first-open screen just before the
        // course switch reloaded the app.
        let pending = null;
        try {
            pending = localStorage.getItem(WELCOME_PENDING_KEY);
            if (pending) localStorage.removeItem(WELCOME_PENDING_KEY);
        } catch (err) {}

        host.innerHTML = `
            ${primary.kind === 'welcome-back' ? welcomeBackCard(primary)
                : primary.kind === 'unit-nudge' ? practiceNudgeCard(primary)
                : primary.kind === 'mini-game' ? miniGameCard(primary)
                : primary.kind === 'elective' ? electiveCard(primary)
                : continueCard(primary.step)}
            ${quickBudgetBar()}
            ${exploreRows(deck)}
            ${todayStrip()}
            <div class="hm-footer">
                ${courseBlock()}
                <button type="button" class="hm-guide-link" data-open-guide-modal="1">About Parlour</button>
            </div>
            ${recStatsPanel()}
        `;
        RecommendationEngine.noteShown(primary);

        // The streak, the XP and the three activity marks are written by the
        // XP module, which owns them and keeps them right everywhere.
        if (typeof updateXPHeader === 'function') updateXPHeader();

        if (!host.dataset.wired) {
            attach(host);
            host.dataset.wired = '1';
        }

        if (pending) {
            hideWelcome();
            _startFrom(pending);
        } else if (showOnboarding) {
            showWelcome();
        } else {
            hideWelcome();
            if (typeof Guide !== 'undefined' && hasEverOnboarded) {
                Guide.note('home-desk', host.querySelector('.hm-continue'),
                    'Your study desk. Come back here anytime for what to do next, or pick a quick session below.');
            }
        }
    }

    return { render, greeting, nextStep: LearnerPath.nextStep };
})();
