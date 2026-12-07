// ============================================
// APP INITIALISATION
// ============================================

const LEVELS = ['a1', 'a2', 'b1', 'b2', 'c1'];

// A running count of app opens (one per page load), independent of course
// and of wall-clock time. engine/recycle.js schedules grammar/skill recycle
// items against this instead of real dates — a missed exercise should come
// back the next time the learner opens the app, not "due immediately"
// forever, and not spaced out by days when they might open the app five
// times in one afternoon.
//
// Each open also notes when it happened, so a return after a real break
// (RETURN_GAP_DAYS or more since the previous open) can be recognised:
// `returned()` gives { days, at } for the most recent such return, which
// Home's recommendation reads to open with a review.
window.AppOpens = (function () {
    const KEY = 'appOpenCount';
    const AT_KEY = 'appOpenAt';
    const RETURN_KEY = 'appReturn';
    const RETURN_GAP_DAYS = 3;
    function current() {
        return parseInt(localStorage.getItem(KEY), 10) || 0;
    }
    function bump() {
        const n = current() + 1;
        localStorage.setItem(KEY, String(n));
        const now = new Date();
        const previous = Date.parse(localStorage.getItem(AT_KEY) || '');
        const days = isFinite(previous) ? Math.floor((now - previous) / 86400000) : 0;
        if (days >= RETURN_GAP_DAYS) {
            localStorage.setItem(RETURN_KEY, JSON.stringify({ days, at: now.toISOString() }));
        }
        localStorage.setItem(AT_KEY, now.toISOString());
        return n;
    }
    function returned() {
        try { return JSON.parse(localStorage.getItem(RETURN_KEY) || 'null'); }
        catch (error) { return null; }
    }
    return { current, bump, returned };
})();

// A Workshop driller's Timed-mode timer, an in-progress lesson, or an open
// story used to just get hidden by the blanket .tab-hiding below, not
// actually stopped — a driller's setInterval kept ticking against a
// container that no longer existed, and the abandoned lesson/story stayed
// resumable in memory even though nothing on screen suggested it. Each
// teardown here is a plain, idempotent state reset that doesn't itself
// navigate anywhere, so calling it from inside showTab() can't recurse.
function teardownTab(tabId) {
    if (typeof ParlourTTS !== 'undefined') {
        ParlourTTS.stop();
    }
    if (tabId === 'drills' && typeof Workshop !== 'undefined') {
        Workshop.close();
    } else if (tabId === 'lesson-screen' && typeof teardownLesson === 'function') {
        teardownLesson();
    } else if (tabId === 'reader') {
        if (typeof Library !== 'undefined' && typeof Library.isReading === 'function' && Library.isReading()) {
            Library.closeMyText();
        } else if (typeof Reader !== 'undefined' && Reader.currentStoryId) {
            Reader.closeStory();
        }
    } else if (tabId === 'study-plan-screen' && typeof StudyPlanRunner !== 'undefined') {
        StudyPlanRunner.teardown();
    } else if (tabId === 'leveltest') {
        if (typeof LevelTest !== 'undefined' && typeof LevelTest.stop === 'function') LevelTest.stop();
        if (typeof DiagnosticTest !== 'undefined' && typeof DiagnosticTest.stop === 'function') DiagnosticTest.stop();
    }
}

let _ignoreNavPops = 0;

function pushNavState(tag) {
    if (typeof history !== 'undefined' && typeof history.pushState === 'function') {
        try {
            history.pushState({ parlourNav: tag || 'nav' }, '');
        } catch (e) {}
    }
}

function popNavState(tag) {
    if (typeof history !== 'undefined' && history.state && history.state.parlourNav === tag && typeof history.back === 'function') {
        _ignoreNavPops++;
        try {
            history.back();
        } catch (e) {
            _ignoreNavPops = Math.max(0, _ignoreNavPops - 1);
        }
    }
}

if (typeof window !== 'undefined') {
    window.pushNavState = pushNavState;
    window.popNavState = popNavState;
}

function _isElementVisible(el) {
    return Boolean(el && (!el.classList || !el.classList.contains('hidden')) && (!el.style || el.style.display !== 'none'));
}

function _handleAppBack() {
    if (typeof document === 'undefined') return false;

    const wordPopup = document.getElementById('word-popup');
    if (wordPopup && wordPopup.style && wordPopup.style.display && wordPopup.style.display !== 'none') {
        if (typeof closePopup === 'function') closePopup();
        else wordPopup.style.display = 'none';
        return true;
    }

    const brOverlay = document.querySelector ? document.querySelector('#br-overlay') : null;
    if (brOverlay && _isElementVisible(brOverlay)) {
        if (typeof BugReport !== 'undefined' && typeof BugReport.close === 'function') BugReport.close();
        else brOverlay.remove();
        return true;
    }

    const overlays = Array.from(document.querySelectorAll('.wp-overlay')).filter(_isElementVisible);
    if (overlays.length > 0) {
        const top = overlays[overlays.length - 1];
        const closeBtn = top.querySelector('.wp-close, [data-sync-prompt-close], [data-guide-modal-close], [data-delete-modal-close], [data-streak-modal-close], [data-cando-modal-close]');
        if (closeBtn && typeof closeBtn.click === 'function') closeBtn.click();
        else if (typeof top.remove === 'function') top.remove();
        return true;
    }

    const studyPlanTab = document.getElementById('study-plan-screen');
    if (_isElementVisible(studyPlanTab)) {
        showTab('home', null, { fromPopstate: true });
        return true;
    }

    const lessonScreen = document.getElementById('lesson-screen');
    const isLessonOpen = _isElementVisible(lessonScreen);
    if (isLessonOpen && typeof closeLesson === 'function') {
        closeLesson({ fromPopstate: true });
        return true;
    }

    const leveltestTab = document.getElementById('leveltest');
    if (_isElementVisible(leveltestTab)) {
        if (leveltestTab.querySelector('[data-close-test]') && typeof LevelTest !== 'undefined' && typeof LevelTest.close === 'function') {
            LevelTest.close({ fromPopstate: true });
        } else if (typeof DiagnosticTest !== 'undefined' && typeof DiagnosticTest.close === 'function') {
            DiagnosticTest.close({ fromPopstate: true });
        } else {
            showTab('learn', null, { fromPopstate: true });
        }
        return true;
    }

    const readerTab = document.getElementById('reader');
    const readerContent = document.getElementById('reader-content');
    if (_isElementVisible(readerTab)) {
        if (typeof Library !== 'undefined' && typeof Library.isReading === 'function' && Library.isReading()) {
            Library.closeMyText();
            return true;
        }
        if (typeof Reader !== 'undefined' && (Reader.currentStoryId || _isElementVisible(readerContent))) {
            if (typeof Reader.closeStory === 'function') {
                Reader.closeStory();
                return true;
            }
        }
        if (typeof Library !== 'undefined' && typeof Library.handleBack === 'function' && Library.handleBack()) {
            return true;
        }
    }

    const drillsTab = document.getElementById('drills');
    if (_isElementVisible(drillsTab) && typeof Workshop !== 'undefined' &&
        typeof Workshop.activeDriller === 'function' && Workshop.activeDriller()) {
        if (Workshop.activeDriller() === 'speaking' && typeof SpeakingDriller !== 'undefined' &&
            typeof SpeakingDriller.handleBack === 'function' && SpeakingDriller.handleBack()) {
            return true;
        }
        if (Workshop.activeDriller() === 'writing' && typeof WritingDriller !== 'undefined' &&
            typeof WritingDriller.handleBack === 'function' && WritingDriller.handleBack()) {
            return true;
        }
        if (typeof Workshop.close === 'function') {
            Workshop.close();
            return true;
        }
    }

    const reviewTab = document.getElementById('review');
    if (_isElementVisible(reviewTab)) {
        const reviewSession = document.getElementById('review-session');
        if (_isElementVisible(reviewSession) && typeof endReviewSession === 'function') {
            endReviewSession();
            return true;
        }
        const decksRoot = document.getElementById('decks-root');
        const deckBack = decksRoot ? decksRoot.querySelector('.dk-back') : null;
        if (deckBack && typeof deckBack.click === 'function') {
            deckBack.click();
            return true;
        }
    }

    const journeyTab = document.getElementById('journey');
    if (_isElementVisible(journeyTab)) {
        const jrRoot = document.getElementById('journey-root');
        const jrBack = jrRoot ? jrRoot.querySelector('[data-jr-back]') : null;
        if (jrBack && typeof jrBack.click === 'function') {
            jrBack.click();
            return true;
        }
    }

    const learnTab = document.getElementById('learn');
    if (_isElementVisible(learnTab)) {
        const learnRoot = document.getElementById('learn-content');
        const learnBack = learnRoot ? learnRoot.querySelector('.level-back') : null;
        if (learnBack && typeof learnBack.click === 'function') {
            learnBack.click();
            return true;
        }
    }

    const activeTab = document.querySelector('.tab:not(.hidden)');
    if (activeTab && activeTab.id && activeTab.id !== 'home') {
        showTab('home', null, { fromPopstate: true });
        return true;
    }

    return false;
}

if (typeof window !== 'undefined') {
    window._handleAppBack = _handleAppBack;
}

function showTab(tabName, button, options) {
    // A margin note belongs to the screen it was shown on.
    if (typeof Guide !== 'undefined') {
        Guide.clearNote();
        Guide.markVisited(tabName);
    }

    const previousTab = document.querySelector('.tab:not(.hidden)');
    if (previousTab && previousTab.id !== tabName) {
        teardownTab(previousTab.id);
    }

    if (previousTab && previousTab.id === 'review' && tabName !== 'review' &&
        typeof Decks !== 'undefined' && typeof Decks.stopStudyModes === 'function') {
        Decks.stopStudyModes();
    }

    document.querySelectorAll('.tab').forEach(tab => tab.classList.add('hidden'));
    const tab = document.getElementById(tabName);
    if (tab) tab.classList.remove('hidden');

    if (tabName !== 'home' && !(options && options.fromPopstate) && (!previousTab || previousTab.id !== tabName)) {
        pushNavState('tab:' + tabName);
    }

    document.querySelectorAll('.nav button').forEach(btn => btn.classList.remove('active'));
    const activeBtn = (button && button.matches && button.matches('.nav button[data-tab]'))
        ? button
        : (button && button.closest ? button.closest('.nav button[data-tab]') : null)
        || document.querySelector('.nav button[data-tab="' + tabName + '"]');
    if (activeBtn) activeBtn.classList.add('active');

    // The header is contextual — it names the room you just walked into.
    if (typeof PageHeader !== 'undefined') PageHeader.show(tabName);

    // Home is entirely counted from data other modules own, so it is redrawn
    // on entry rather than kept up to date. Walking back onto it after a
    // lesson is exactly when every number on it has just changed.
    if (tabName === 'home' && typeof Home !== 'undefined') {
        Home.render();
    }

    // Re-render on entry rather than trusting what was drawn last time. The
    // level list carries state the rest of the app changes — a finished
    // lesson, a passed level test — and coming back to a stale list is how a
    // pass appears not to have registered.
    if (tabName === 'learn' && typeof renderCurriculum === 'function') {
        renderCurriculum();
    }

    if (tabName === 'reader') {
        if (typeof Library !== 'undefined' && typeof Library.refreshActiveSection === 'function') {
            Library.refreshActiveSection();
        }
        if (typeof updateReaderWordColors === 'function') {
            updateReaderWordColors();
        }
        if (typeof Reader !== 'undefined' && Reader.showGuideNotes) {
            Reader.showGuideNotes();
        }
    }

    if (tabName === 'drills' && typeof Workshop !== 'undefined') {
        Workshop.render();
    }

    // Decks opens on the browser, not mid-session: arriving at a flashcard
    // you did not ask for is disorienting, and the point of the tab now is
    // choosing what to study. Skipped when the caller is about to start a
    // specific session immediately (Home's "Review all" quick action) --
    // otherwise this fires an un-awaited Decks.render() that races the
    // quick action's own reviewDeck() call, and whichever async chain
    // resolves last silently wins the shared #decks-root/#review-session
    // DOM, sometimes freezing on the deck browser instead of the session.
    if (tabName === 'review' && typeof Decks !== 'undefined' && !(options && options.skipReviewReset)) {
        if (typeof endReviewSession === 'function') endReviewSession();
        else Decks.render();
    }

    // Rendered on entry rather than kept up to date: everything on it is
    // counted from data the rest of the app owns, so the only moment it can
    // be wrong is the moment you walk in.
    if (tabName === 'journey' && typeof Journey !== 'undefined') {
        Journey.render();
    }

    // Re-checked on every entry rather than relying solely on an explicit
    // advance signal: a lesson plan item's own "Done" button returns here
    // through closeLesson()'s generic lessonReturnTab, with no StudyPlan
    // awareness of its own — onEnter() reconciles the queue against real
    // curriculum state (LearnerPath.isComplete) whenever that happens.
    if (tabName === 'study-plan-screen' && typeof StudyPlanRunner !== 'undefined') {
        StudyPlanRunner.onEnter();
    }
}

// The Learn page is rendered by engine/curriculum.js. An earlier accordion
// version lived here (renderLearnPage/toggleLevel); nothing called it once
// renderCurriculum took over, and the level list replaced it entirely.

// --------------------------------------------
// Lesson close button (replaces inline onclick)
// --------------------------------------------

function _attachLessonClose() {
    const btn = document.getElementById('lesson-close-btn');
    if (btn) btn.addEventListener('click', () => closeLesson());

    // Clean browser history navigation: Back closes overlays, lessons, tests,
    // Reader stories, Workshop drillers, Deck modes, and non-Home tabs before
    // letting the browser or TWA exit the app.
    window.addEventListener('popstate', e => {
        if (_ignoreNavPops > 0) {
            _ignoreNavPops--;
            return;
        }
        const handled = _handleAppBack();
        if (!handled && e && e.state && e.state.parlourNav && typeof history !== 'undefined' && typeof history.back === 'function') {
            history.back();
        }
    });

    // The Continue button is not bound here: renderStep() sets its onclick
    // every step, because the last step has to call finishLesson instead. A
    // listener here as well fired alongside that onclick, so one press
    // advanced two steps and the learner never saw every other screen.
}

// --------------------------------------------
// Lesson sound-effects toggle
// --------------------------------------------
// One global mute preference (see engine/sound.js), surfaced here because
// the lesson screen is the only place a sound effect plays today. Wired
// once at startup rather than per-lesson since the button itself is
// static markup — only its icon/label need refreshing, on click.

function _renderSoundToggleIcon(btn) {
    const isMuted = (typeof Sound !== 'undefined') && Sound.muted();
    btn.innerHTML = (typeof Art !== 'undefined')
        ? Art.icon(isMuted ? 'soundOff' : 'soundOn')
        : '';
    btn.setAttribute('aria-label', isMuted ? 'Sound effects off — tap to turn on' : 'Sound effects on — tap to turn off');
    btn.setAttribute('aria-pressed', String(!isMuted));
}

function _attachSoundToggle() {
    const btn = document.getElementById('lesson-sound-btn');
    if (!btn || typeof Sound === 'undefined') return;

    _renderSoundToggleIcon(btn);
    btn.addEventListener('click', () => {
        Sound.toggleMuted();
        _renderSoundToggleIcon(btn);
        // Immediate confirmation that turning it back on actually worked,
        // rather than the learner having to wait for the next exercise.
        if (!Sound.muted()) Sound.correct();
    });
}

// Spoken answers (ROADMAP 122): exercises read the right answer aloud once
// settled. On by default, unlike sound effects; the preference lives with
// the code that speaks (exerciseVoiceMuted() in engine/lessons.js).
function _renderVoiceToggleIcon(btn) {
    const isMuted = exerciseVoiceMuted();
    btn.innerHTML = (typeof Art !== 'undefined') ? Art.icon(isMuted ? 'listeningOff' : 'listening') : '';
    btn.setAttribute('aria-label', isMuted ? 'Spoken answers off — tap to turn on' : 'Spoken answers on — tap to turn off');
    btn.setAttribute('title', isMuted ? 'Spoken answers off' : 'Spoken answers on');
    btn.setAttribute('aria-pressed', String(!isMuted));
}

function _attachVoiceToggle() {
    const btn = document.getElementById('lesson-voice-btn');
    if (!btn || typeof exerciseVoiceMuted !== 'function') return;

    _renderVoiceToggleIcon(btn);
    btn.addEventListener('click', () => {
        setExerciseVoiceMuted(!exerciseVoiceMuted());
        _renderVoiceToggleIcon(btn);
    });
}

// --------------------------------------------
// Nav delegation (replaces inline onclick)
// --------------------------------------------

// Icons are put in from the registry rather than written into the markup, so
// there is one place a shape is defined and index.html stays readable.
function _drawNavIcons() {
    if (typeof Art === 'undefined') return;
    document.querySelectorAll('.nav button[data-icon]').forEach(btn => {
        const label = btn.textContent.trim();
        btn.innerHTML = (Art.navIcon ? Art.navIcon(btn.dataset.icon) : Art.icon(btn.dataset.icon)) +
            '<span class="nav-label">' + label + '</span>';
    });
    if (typeof Theme !== 'undefined') Theme.apply();
}

function _attachNavEvents() {
    document.querySelector('.nav').addEventListener('click', e => {
        if (e.target.closest('.nav-brand')) {
            showTab('home');
            return;
        }
        const btn = e.target.closest('button[data-tab]');
        if (btn) showTab(btn.dataset.tab, btn);
    });
}

// --------------------------------------------
// Startup
// --------------------------------------------

async function initialiseApp() {
    AppOpens.bump();

    // Safety timer: guarantee boot screen dismissal within 6s even under network/runtime failure
    let _bootTimer = setTimeout(() => {
        _hideBootScreen();
    }, 6000);

    // Deep-link or course switch via query parameters e.g. ?minigame=hu-suffix or ?lang=hu
    const searchParams = new URLSearchParams(location.search);
    const langParam = searchParams.get('lang');
    const minigameParam = searchParams.get('minigame') || searchParams.get('driller');

    if (typeof Lang !== 'undefined') {
        if (langParam && Lang.available().includes(langParam)) {
            Lang.set(langParam);
        } else if (minigameParam) {
            let handled = false;
            if (typeof Workshop !== 'undefined' && typeof Workshop.getDriller === 'function') {
                const driller = Workshop.getDriller(minigameParam);
                if (driller && driller.langs && driller.langs.length) {
                    const currentLang = Lang.code();
                    if (!driller.langs.some(l => l === currentLang || currentLang.startsWith(l + '-'))) {
                        const targetLang = driller.langs[0];
                        if (targetLang && Lang.available().includes(targetLang)) {
                            Lang.set(targetLang);
                        } else if (targetLang === 'es' && Lang.available().includes(Lang.defaultCode())) {
                            Lang.set(Lang.defaultCode());
                        }
                    }
                    handled = true;
                }
            }
            if (!handled) {
                if (minigameParam.startsWith('hu-') && Lang.code() !== 'hu') {
                    Lang.set('hu');
                } else if (minigameParam === 'verbs' && !Lang.code().startsWith('es') && !['fr', 'it', 'pl', 'cs', 'sk'].includes(Lang.code())) {
                    Lang.set(Lang.defaultCode());
                }
            }
        }
    }

    // A magic-link email lands back here as ?verify=<token> — exchange it
    // for a session before anything else, so My Journey's Account card
    // already reads as signed-in the moment the learner arrives.
    if (typeof Sync !== 'undefined') {
        try { await Sync.completeVerify(); } catch (error) { /* offline — the link stays usable */ }
        if (typeof Sync.syncOnStartup === 'function') {
            try { await Sync.syncOnStartup(); } catch (error) { /* offline — fallback to local storage */ }
        }
    }

    loadDeck();
    loadKnownWords();
    loadXP();
    updateXPHeader();

    // Home is the landing section, so its header is the first one drawn.
    if (typeof PageHeader !== 'undefined') PageHeader.show('home');

    // Falls back to the default course when the chosen one has no content.
    try {
        window._curriculumData = await loadCurriculumData();
    } catch (err) {
        console.error('Failed to load curriculum data:', err);
        window._curriculumData = { units: [] };
    }

    // Nav
    _drawNavIcons();
    _attachNavEvents();

    // Learn page. Drawn at startup even though Home is what is on screen —
    // the Lessons tab is one tap away and should not arrive empty.
    if (typeof renderCurriculum === 'function') {
        try {
            await renderCurriculum();
        } catch (e) {
            console.error('Failed to render curriculum:', e);
        }
    }

    // Home page. After the curriculum, which it reads to name the next lesson.
    if (typeof Home !== 'undefined') {
        try {
            await Home.render();
        } catch (e) {
            console.error('Failed to render home:', e);
        }
    }

    _hideBootScreen();

    // Lesson screen events
    _attachLessonClose();
    _attachSoundToggle();
    _attachVoiceToggle();

    // Verbs module — imports/verbs/verb-list.js is Spanish content with
    // no language scoping (same reason Workshop's own DRILLERS list gates
    // the Verb Driller card to Spanish), so initialising it under any
    // non-Spanish course fetches Spanish verb data nobody can reach and fails.
    if (typeof Verbs !== 'undefined' && (typeof Lang === 'undefined' || Lang.code().startsWith('es') || ['fr', 'it', 'pl', 'cs', 'sk'].includes(Lang.code()))) {
        Verbs.init();
    }

    if (typeof updateReaderWordColors === 'function') {
        updateReaderWordColors();
    }

    // A one-time, friendly invite to back up progress — after everything
    // else has rendered, so it never delays or competes with the actual
    // app content. No-ops on its own if already signed in or already
    // shown once on this device.
    if (typeof Sync !== 'undefined') Sync.maybeShowFirstVisitPrompt();

    // Deep-link to a minigame/driller via query parameter e.g. ?minigame=verbs
    if (minigameParam && typeof Workshop !== 'undefined') {
        showTab('drills');
        const count = parseInt(searchParams.get('count') || '5', 10);
        const duration = parseInt(searchParams.get('duration') || '60', 10);
        const mode = searchParams.get('mode') || (minigameParam === 'verbs' ? 'speed' : undefined);
        const skill = searchParams.get('skill') || undefined;
        const direction = searchParams.get('direction') || (minigameParam === 'translation' ? 'alternate' : undefined);
        Workshop.open(minigameParam, { autoStart: true, count, duration, mode, skill, direction });
    }

    // Deep-link to a friend invite via ?friend=PRL-XXXXX
    if (typeof Social !== 'undefined' && typeof Social.captureFriendInviteFromUrl === 'function') {
        const invitedCode = Social.captureFriendInviteFromUrl();
        if (invitedCode) {
            showTab('journey', document.querySelector('.nav button[data-tab="journey"]'));
            if (typeof Journey !== 'undefined' && typeof Journey.openView === 'function') {
                Journey.openView('social');
            }
        }
    }

    // Offline status indicator runs on both Web PWA and Capacitor Android
    _initOnlineStatus();

    // Native Capacitor hooks (Android hardware Back + App Links deep links)
    _initCapacitorBridge();

    // Register Service Worker for offline PWA capabilities
    _initServiceWorker();
}

function _hideBootScreen() {
    const boot = document.getElementById('boot-screen');
    if (!boot) return;
    boot.classList.add('is-hidden');
    boot.addEventListener('transitionend', () => {
        if (boot.parentNode) boot.remove();
    }, { once: true });
    // Safety fallback in case transitionend event is missed
    setTimeout(() => {
        if (boot.parentNode) boot.remove();
    }, 600);
}

function _initServiceWorker() {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    // In local development (localhost / 127.0.0.1), unregister any active service worker
    // and wipe caches so live code changes are immediately visible without stale cache traps.
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        navigator.serviceWorker.getRegistrations().then(regs => {
            for (const reg of regs) {
                reg.unregister();
                console.log('Parlour: Unregistered active ServiceWorker on localhost');
            }
        });
        if ('caches' in window) {
            caches.keys().then(names => {
                for (const name of names) {
                    caches.delete(name);
                }
            });
        }
        return;
    }

    const hadController = !!navigator.serviceWorker.controller;
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !refreshing) {
            refreshing = true;
            window.location.reload();
        }
    });

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
            console.log('Parlour: ServiceWorker registered successfully, scope:', reg.scope);
            if (typeof reg.update === 'function') {
                reg.update().catch(() => {});
            }

            reg.addEventListener('updatefound', () => {
                const newWorker = reg.installing;
                if (!newWorker) return;
                newWorker.addEventListener('statechange', () => {
                    if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                        newWorker.postMessage({ type: 'SKIP_WAITING' });
                    }
                });
            });
        }).catch(err => {
            console.warn('Parlour: ServiceWorker registration skipped/failed:', err);
        });
    });
}

function _initOnlineStatus() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    function updateOnlineStatus() {
        const isOffline = !navigator.onLine;
        document.body.classList.toggle('is-offline', isOffline);
        let indicator = document.getElementById('offline-indicator');
        if (isOffline) {
            if (!indicator) {
                indicator = document.createElement('div');
                indicator.id = 'offline-indicator';
                indicator.className = 'offline-banner';
                indicator.textContent = 'Working offline — your progress will be saved locally.';
                document.body.appendChild(indicator);
            }
            indicator.classList.remove('hidden');
        } else if (indicator) {
            indicator.classList.add('hidden');
        }
    }

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    if (!navigator.onLine) {
        updateOnlineStatus();
    }
}

function _initCapacitorBridge() {
    if (typeof window === 'undefined' || !window.Capacitor) return;
    if (typeof window.Capacitor.isNativePlatform !== 'function' || !window.Capacitor.isNativePlatform()) return;

    const AppPlugin = window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (!AppPlugin || typeof AppPlugin.addListener !== 'function') return;

    AppPlugin.addListener('backButton', () => {
        if (!_handleAppBack() && typeof AppPlugin.exitApp === 'function') {
            AppPlugin.exitApp();
        }
    });

    AppPlugin.addListener('appStateChange', state => {
        if (state && state.isActive === false) {
            if (typeof ParlourTTS !== 'undefined' && typeof ParlourTTS.stop === 'function') ParlourTTS.stop();
            if (typeof Speech !== 'undefined' && typeof Speech.stopFile === 'function') Speech.stopFile();
            if (typeof SpeechInput !== 'undefined' && typeof SpeechInput.cancelListening === 'function') SpeechInput.cancelListening();
            if (typeof Sound !== 'undefined' && typeof Sound.suspend === 'function') Sound.suspend();
        }
    });

    AppPlugin.addListener('appUrlOpen', event => {
        if (!event || !event.url) return;
        try {
            const parsed = new URL(event.url);
            if (parsed.search && parsed.search.length > 1) {
                window.location.href = window.location.origin + '/' + parsed.search;
            }
        } catch (e) {}
    });
}

document.addEventListener('DOMContentLoaded', initialiseApp);
