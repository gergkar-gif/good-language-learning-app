const Verbs = (function () {
    'use strict';

    // ---- Tense catalogue ----
    var TENSE_OPTIONS = [
        { value: 'indicativo.presente',         label: 'Present' },
        { value: 'indicativo.preterito',        label: 'Preterite' },
        { value: 'indicativo.imperfecto',       label: 'Imperfect' },
        { value: 'indicativo.presentePerfecto', label: 'Present Perfect' },
        { value: 'indicativo.pluscuamperfecto', label: 'Pluperfect' },
        { value: 'indicativo.futuro',           label: 'Future' },
        { value: 'indicativo.condicional',      label: 'Conditional' },
        { value: 'afirmativo',                  label: 'Imperative (Affirmative)' },
        { value: 'negativo',                    label: 'Imperative (Negative)' },
        { value: 'subjuntivo.presente',         label: 'Present Subjunctive' },
        { value: 'subjuntivo.imperfecto',       label: 'Imperfect Subjunctive' },
        { value: 'subjuntivo.presentePerfecto', label: 'Present Perfect Subjunctive' },
        { value: 'all',                         label: 'All Tenses' }
    ];

    // Only the real (non-"all") tenses, for random picking
    var REAL_TENSES = TENSE_OPTIONS.filter(function (t) { return t.value !== 'all'; });

    var PERSONS_WITHOUT_VOSOTROS = ['yo', 'tu', 'ud', 'nosotros', 'uds'];
    var PERSONS_WITH_VOSOTROS   = ['yo', 'tu', 'ud', 'nosotros', 'vosotros', 'uds'];

    // ---- Module state (single owner) ----
    var _activeRenderOptions = null;
    var _loadError = false;
    var _loadGen = 0;
    var _state = {
        mode:            'table',
        tense:           'indicativo.presente',
        includeVosotros: false,
        knownOnly:       false,
        timer:           120,
        currentVerb:     null,
        currentVerbIndex: 0,
        verbList:        [],
        session:         null
    };

    // ---- Helpers ----
    function _getTenseOptions() {
        var p = (typeof Lang !== 'undefined' && Lang.paradigm) ? Lang.paradigm() : null;
        if (p && p.tenses && p.tenses.length) return p.tenses;
        return TENSE_OPTIONS;
    }

    function _getRealTenses() {
        var real = _getTenseOptions().filter(function (t) { return t.value !== 'all'; });
        if (_activeRenderOptions && Array.isArray(_activeRenderOptions.tenses) && _activeRenderOptions.tenses.length) {
            var allowed = real.filter(function (t) { return _activeRenderOptions.tenses.indexOf(t.value) !== -1; });
            if (allowed.length) return allowed;
        }
        return real;
    }

    function _getPersons() {
        var p = (typeof Lang !== 'undefined' && Lang.paradigm) ? Lang.paradigm() : null;
        if (p) {
            if (_state.includeVosotros && p.hasVosotros && p.vosotrosPersons) return p.vosotrosPersons.slice();
            return (p.defaultPersons || Object.keys(p.persons || {})).slice();
        }
        return _state.includeVosotros
            ? PERSONS_WITH_VOSOTROS.slice()
            : PERSONS_WITHOUT_VOSOTROS.slice();
    }

    function _getTenseLabel() {
        var opts = _getTenseOptions();
        for (var i = 0; i < opts.length; i++) {
            if (opts[i].value === _state.tense) return opts[i].label;
        }
        return _state.tense;
    }


    function _shuffle(arr) {
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
        }
        return arr;
    }

    function _escapeHtml(text) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(text)
            : String(text == null ? '' : text)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
    }

    /**
     * Resolve the effective tense path for table mode.
     * If "all" is selected, pick a random real tense.
     * Returns { path, label }.
     */
    function _effectiveTense() {
        if (_state.tense !== 'all') {
            return { path: _state.tense, label: _getTenseLabel() };
        }
        var realTenses = _getRealTenses();
        var pick = realTenses[Math.floor(Math.random() * realTenses.length)];
        return { path: pick.value, label: pick.label };
    }

    // ---- Verb loading ----
    function _loadVerb(name) {
        var gen = ++_loadGen;
        var lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        return Content.verb(name).then(function (data) {
            if (gen !== _loadGen || (typeof Lang !== 'undefined' && Lang.code() !== lang)) return null;
            _loadError = false;
            _state.currentVerb = data;
            return data;
        }).catch(function (err) {
            if (gen !== _loadGen) return null;
            console.error('Failed to load verb:', name, err);
            _loadError = true;
            _state.currentVerb = null;
            return null;
        });
    }

    function _loadRandomVerb() {
        var name = _state.verbList[_state.currentVerbIndex];
        _state.currentVerbIndex = (_state.currentVerbIndex + 1) % _state.verbList.length;
        return _loadVerb(name);
    }

    // ================================================================
    //  RENDERING — Main shell (mode switcher + shared settings)
    // ================================================================
    function _stateHasVosotros() {
        var p = (typeof Lang !== 'undefined' && Lang.paradigm) ? Lang.paradigm() : null;
        return !p || p.hasVosotros;
    }

    function _buildShellHtml() {
        // Tense options
        var tenseOptions = '';
        var opts = _getTenseOptions();
        for (var i = 0; i < opts.length; i++) {
            var t = opts[i];
            var sel = _state.tense === t.value ? ' selected' : '';
            tenseOptions += '<option value="' + t.value + '"' + sel + '>' + _escapeHtml(t.label) + '</option>';
        }

        return ''
            + '<div class="vb">'
            +   '<div class="vb-head">'
            +     '<h2 class="vb-title">Verb Practice</h2>'
            +     (typeof DrillInfo !== 'undefined' ? DrillInfo.buttonHtml('verbs') : '')
            +   '</div>'

            // Mode switcher
            +   '<div class="vb-mode-switcher" role="tablist" aria-label="Verb practice mode">'
            +     '<button type="button" class="vb-mode-btn' + (_state.mode === 'table' ? ' active' : '') + '"'
            +       ' data-action="switch-mode" data-mode="table" role="tab"'
            +       ' aria-selected="' + (_state.mode === 'table') + '">Table</button>'
            +     '<button type="button" class="vb-mode-btn' + (_state.mode === 'speed' ? ' active' : '') + '"'
            +       ' data-action="switch-mode" data-mode="speed" role="tab"'
            +       ' aria-selected="' + (_state.mode === 'speed') + '">Speed</button>'
            +   '</div>'

            // Shared settings
            +   '<div class="vb-settings">'
            +     '<div class="vb-setting">'
            +       '<label for="vb-tense">Tense</label>'
            +       '<select id="vb-tense" class="vb-select">' + tenseOptions + '</select>'
            +     '</div>'
            +     '<div class="vb-setting vb-setting-row"' + (_stateHasVosotros() ? '' : ' style="display:none;"') + '>'
            +       '<label id="vb-vosotros-label">Include vosotros</label>'
            +       '<button type="button" class="geo-toggle"'
            +         ' data-action="toggle-vosotros" role="switch"'
            +         ' aria-checked="' + _state.includeVosotros + '"'
            +         ' aria-labelledby="vb-vosotros-label">'
            +         '<span class="geo-toggle-track"></span>'
            +         '<span class="geo-toggle-shape geo-toggle-shape--off"></span>'
            +         '<span class="geo-toggle-shape geo-toggle-shape--on"></span>'
            +       '</button>'
            +     '</div>'
            +     '<div class="vb-setting vb-setting-row">'
            +       '<label id="vb-known-label">Only verbs from my lessons</label>'
            +       '<button type="button" class="geo-toggle"'
            +         ' data-action="toggle-known" role="switch"'
            +         ' aria-checked="' + _state.knownOnly + '"'
            +         ' aria-labelledby="vb-known-label">'
            +         '<span class="geo-toggle-track"></span>'
            +         '<span class="geo-toggle-shape geo-toggle-shape--off"></span>'
            +         '<span class="geo-toggle-shape geo-toggle-shape--on"></span>'
            +       '</button>'
            +     '</div>'
            +   '</div>'

            // Mode-specific content area
            +   '<div id="vb-mode-content" class="vb-mode-content"></div>'
            + '</div>';
    }

    function _attachShellEvents(root) {
        if (typeof DrillInfo !== 'undefined') DrillInfo.attach(root);

        // Mode switcher (click + arrow-key tablist navigation)
        var modeBtns = Array.prototype.slice.call(root.querySelectorAll('[data-action="switch-mode"]'));
        for (var i = 0; i < modeBtns.length; i++) {
            modeBtns[i].addEventListener('click', function () {
                Verbs.switchMode(this.dataset.mode);
            });
        }
        var modeList = root.querySelector('.vb-mode-switcher');
        if (modeList && modeBtns.length) {
            modeList.addEventListener('keydown', function (e) {
                var idx = modeBtns.indexOf(e.target);
                if (idx < 0) return;
                var nextIdx = -1;
                if (e.key === 'ArrowRight') nextIdx = (idx + 1) % modeBtns.length;
                else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + modeBtns.length) % modeBtns.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = modeBtns.length - 1;
                if (nextIdx >= 0 && modeBtns[nextIdx]) {
                    e.preventDefault();
                    var nextMode = modeBtns[nextIdx].dataset.mode;
                    Verbs.switchMode(nextMode);
                    var focused = root.querySelector('[data-action="switch-mode"][data-mode="' + nextMode + '"]');
                    if (focused && focused.focus) focused.focus();
                }
            });
        }

        // Tense select
        var tenseSelect = root.querySelector('#vb-tense');
        if (tenseSelect) {
            tenseSelect.addEventListener('change', function (e) {
                _state.tense = e.target.value;
                // If switching to/from "all", reset speed mode
                VerbsSpeed.reset();
                _renderModeContent();
            });
        }

        // Vosotros toggle
        var vosotrosBtn = root.querySelector('[data-action="toggle-vosotros"]');
        if (vosotrosBtn) {
            vosotrosBtn.addEventListener('click', function () {
                _state.includeVosotros = !_state.includeVosotros;
                this.setAttribute('aria-checked', String(_state.includeVosotros));
                VerbsSpeed.reset();
                _renderModeContent();
            });
        }

        // Known-words-only toggle — rebuilds the verb list from the same
        // word-lesson-index.json lookup engine/drills/vocabulary.js already
        // filters through, opt-in since ALL_VERBS is deliberately the full
        // list by default (see init()'s own comment).
        var knownBtn = root.querySelector('[data-action="toggle-known"]');
        if (knownBtn) {
            knownBtn.addEventListener('click', function () {
                _state.knownOnly = !_state.knownOnly;
                this.setAttribute('aria-checked', String(_state.knownOnly));
                var btn = this;
                (typeof TaughtWords !== 'undefined' && TaughtWords.load ? TaughtWords.load().catch(function () {}) : Promise.resolve()).then(function () {
                    _rebuildVerbList();
                    VerbsSpeed.reset();
                    return _loadRandomVerb();
                }).then(function () {
                    _renderModeContent();
                });
            });
        }
    }

    // ================================================================
    //  RENDERING — Mode-specific content
    // ================================================================
    function _renderModeContent() {
        var container = document.getElementById('vb-mode-content');
        if (!container) return;

        if (_state.mode === 'table') {
            var effective = _effectiveTense();
            var meaning = '';
            if (_state.currentVerb && _state.currentVerb.english) {
                meaning = _state.currentVerb.english.infinitivo || '';
            }

            VerbsTable.render(container, {
                verb:       _state.currentVerb,
                loadError:  _loadError,
                tensePath:  effective.path,
                tenseLabel: effective.label,
                persons:    _getPersons(),
                meaning:    meaning,
                onNext:     function () { Verbs.nextVerb(); },
                onRetry:    function () { Verbs.nextVerb(); }
            });
        } else {
            var speedOpts = {
                tense:        _state.tense,
                tenseLabel:   _getTenseLabel(),
                tenseOptions: _getRealTenses(),
                persons:      _getPersons(),
                verbList:     _state.verbList
            };
            if (_activeRenderOptions) {
                if (_activeRenderOptions.duration) speedOpts.duration = _activeRenderOptions.duration;
                if (_activeRenderOptions.autoStart) speedOpts.autoStart = _activeRenderOptions.autoStart;
            }
            VerbsSpeed.render(container, speedOpts);
        }
    }

    // ================================================================
    //  FULL RENDER
    // ================================================================
    function _render() {
        var root = document.getElementById('verb-driller-root');
        if (!root) return;
        root.innerHTML = _buildShellHtml();
        _attachShellEvents(root);
        _renderModeContent();
    }

    // ================================================================
    //  PUBLIC API
    // ================================================================

    var _loadedLang = null;

    // Rebuilds _state.verbList from ALL_VERBS (or ALL_FRENCH_VERBS), filtered to only
    // already-taught verbs when knownOnly is on. Falls back to the
    // unfiltered list if that filter would leave nothing to drill — same
    // fail-open reasoning TaughtWords.isReached() itself documents, rather
    // than silently breaking the driller for a learner early in the course.
    function _rebuildVerbList() {
        var lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        var base;
        if (lang === 'fr' || (typeof lang === 'string' && lang.startsWith('fr-'))) {
            base = (typeof ALL_FRENCH_VERBS !== 'undefined') ? ALL_FRENCH_VERBS.slice() : ['parler', 'aimer', 'finir', 'aller', 'avoir', 'etre', 'faire'];
        } else if (lang === 'it' || (typeof lang === 'string' && lang.startsWith('it-'))) {
            base = (typeof ALL_ITALIAN_VERBS !== 'undefined') ? ALL_ITALIAN_VERBS.slice() : ['parlare', 'credere', 'dormire', 'andare', 'avere', 'essere', 'fare'];
        } else if (lang === 'pl' || (typeof lang === 'string' && lang.startsWith('pl-'))) {
            base = (typeof ALL_POLISH_VERBS !== 'undefined') ? ALL_POLISH_VERBS.slice() : ['być', 'mieć', 'robić', 'mówić', 'chcieć'];
        } else if (lang === 'cs' || (typeof lang === 'string' && lang.startsWith('cs-'))) {
            base = (typeof ALL_CZECH_VERBS !== 'undefined') ? ALL_CZECH_VERBS.slice() : ['být', 'mít', 'dělat', 'říkat', 'chtít', 'vědět'];
        } else if (lang === 'sk' || (typeof lang === 'string' && lang.startsWith('sk-'))) {
            base = (typeof ALL_SLOVAK_VERBS !== 'undefined') ? ALL_SLOVAK_VERBS.slice() : ['byť', 'mať', 'robiť', 'hovoriť', 'chcieť', 'vedieť'];
        } else {
            base = (typeof ALL_VERBS !== 'undefined') ? ALL_VERBS.slice() : ['hablar', 'comer', 'vivir'];
        }
        if (_activeRenderOptions && Array.isArray(_activeRenderOptions.verbs) && _activeRenderOptions.verbs.length) {
            var explicit = base.filter(function (v) { return _activeRenderOptions.verbs.indexOf(v) !== -1; });
            if (explicit.length) {
                base = explicit;
            } else if (_state.knownOnly && typeof TaughtWords !== 'undefined') {
                var knownFallback = base.filter(function (v) { return TaughtWords.isReached(v); });
                if (knownFallback.length) base = knownFallback;
            }
        } else if (_state.knownOnly && typeof TaughtWords !== 'undefined') {
            var known = base.filter(function (v) { return TaughtWords.isReached(v); });
            if (known.length) base = known;
        }
        _state.verbList = base;
        _shuffle(_state.verbList);
        _state.currentVerbIndex = 0;
    }

    function _ensureValidTense() {
        var tenses = _getTenseOptions();
        if (tenses && tenses.length && !tenses.some(function (t) { return t.value === _state.tense; })) {
            _state.tense = tenses[0].value;
        }
    }

    /**
     * One-time initialisation.
     * Loads the verb list and renders the Drills tab.
     */
    function init() {
        _loadedLang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        _ensureValidTense();
        _rebuildVerbList();

        // Load first verb but do NOT render — avoid racing with user interactions.
        // The first full render happens when render() is called (tab switch).
        _loadRandomVerb().then(function () {
            // If the drills tab is visible and we are in table mode, refresh just the
            // table content so the loaded verb appears without rebuilding the shell.
            var drillsTab = document.getElementById('drills');
            if (drillsTab && !drillsTab.classList.contains('hidden') && _state.mode === 'table') {
                _renderModeContent();
            }
        });
    }

    /** Re-render the current state (call when the tab becomes visible). */
    function render(options) {
        _activeRenderOptions = options || null;
        var lang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        var langChanged = _loadedLang !== lang;
        if (langChanged) {
            _loadedLang = lang;
        }
        if (!_stateHasVosotros()) {
            _state.includeVosotros = false;
        }
        _ensureValidTense();
        if (options && options.mode) {
            _state.mode = options.mode;
        }
        if (options && options.tense && _getTenseOptions().some(function (t) { return t.value === options.tense; })) {
            _state.tense = options.tense;
        }
        if (options && typeof options.knownOnly === 'boolean') {
            _state.knownOnly = options.knownOnly;
        }
        if (langChanged || _state.knownOnly || !_state.currentVerb || (options && Array.isArray(options.verbs) && options.verbs.length)) {
            var twPromise = (typeof TaughtWords !== 'undefined' && TaughtWords.load)
                ? TaughtWords.load().catch(function () {})
                : Promise.resolve();
            return twPromise.then(function () {
                if (typeof Lang !== 'undefined' && Lang.code() !== lang) return;
                _rebuildVerbList();
                if (_state.mode === 'table') {
                    return _loadRandomVerb().then(function () {
                        if (typeof Lang !== 'undefined' && Lang.code() !== lang) return;
                        _render();
                    });
                }
                _render();
            });
        }
        _render();
    }

    /** Switch between 'table' and 'speed' modes. Preserves shared settings. */
    function switchMode(mode) {
        if (_state.mode === mode) return;
        _state.mode = mode;
        // Leaving Speed mode mid-session (same as the tense/vosotros
        // handlers below) must stop its timer — otherwise it keeps
        // ticking against a container this module no longer renders into,
        // and silently records an abandoned session to the leaderboard
        // once it runs out.
        VerbsSpeed.reset();
        _render();
    }

    /** Load a specific verb by name and refresh the view. */
    function loadVerb(name) {
        _loadVerb(name).then(function () {
            _renderModeContent();
        });
    }

    /** Advance to a random next verb and refresh the view. */
    function nextVerb() {
        _loadRandomVerb().then(function () {
            _renderModeContent();
        });
    }

    /** Reset everything to initial defaults. */
    function reset() {
        VerbsSpeed.reset();
        _state.mode = 'table';
        _state.tense = 'indicativo.presente';
        _state.includeVosotros = false;
        _state.knownOnly = false;
        _rebuildVerbList();
        _loadRandomVerb().then(function () {
            _render();
        });
    }

    // ---- Expose ----
    return {
        init:       init,
        render:     render,
        switchMode: switchMode,
        loadVerb:   loadVerb,
        nextVerb:   nextVerb,
        reset:      reset,
        // 'indicativo.preterito' -> 'Preterite', for the study plan's label
        tenseLabel: function (path) {
            var opts = _getTenseOptions();
            var t = opts.filter(function (o) { return o.value === path; })[0]
                || TENSE_OPTIONS.filter(function (o) { return o.value === path; })[0];
            return t ? t.label : path;
        }
    };
})();
