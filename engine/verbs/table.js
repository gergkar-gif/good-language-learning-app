const VerbsTable = (function () {
    'use strict';

    // ---- Constants ----
    var PERSON_LABELS = {
        yo:        'yo',
        tu:        't\u00fa',
        ud:        '\u00e9l / ella',
        nosotros:  'nosotros',
        vosotros:  'vosotros',
        uds:       'ellos / ustedes'
    };

    // ---- Private state ----
    var _container = null;
    var _onNext    = null;
    var _onRetry   = null;
    var _persons   = [];
    var _tensePath = null;
    var _allCorrect = false;
    var _checkedOnce = false;

    // ---- Helpers ----
    function _targetLangCode() {
        if (typeof Lang !== 'undefined' && Lang.baseCode) return Lang.baseCode();
        if (typeof Lang !== 'undefined' && Lang.code) return String(Lang.code()).split('-')[0];
        return 'es';
    }

    function _getPersonLabel(key) {
        var p = (typeof Lang !== 'undefined' && Lang.paradigm) ? Lang.paradigm() : null;
        if (p && p.persons && p.persons[key]) return p.persons[key].label;
        return PERSON_LABELS[key] || key;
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

    // Accents are checked directly (2026-08-27) \u2014 a conjugated form's
    // accent can be the only thing distinguishing it from another person
    // or tense (hablo "I speak" vs habl\u00f3 "he/she spoke"), so stripping it
    // would let a wrong answer through undetected. Still canonicalise to
    // NFC so a decomposed accented letter from some keyboards/IMEs
    // string-equals a precomposed one, without discarding the accent
    // itself.
    function _normalise(text) {
        return String(text || '').toLowerCase().trim().replace(/\s+/g, ' ').normalize('NFC');
    }

    function _matchesAnswer(userVal, correctAnswer) {
        var normUser = _normalise(userVal);
        if (!normUser) return false;
        var normCorrect = _normalise(correctAnswer);
        if (normUser === normCorrect) return true;
        if (normCorrect.indexOf('/') === -1) return false;
        var whole = normCorrect.split(/\s*\/\s*/);
        for (var i = 0; i < whole.length; i++) {
            if (whole[i] === normUser) return true;
        }
        var m = normCorrect.match(/^(.*?)([^\s/])\/([^\s/])$/);
        return !!(m && (normUser === m[1] + m[2] || normUser === m[1] + m[3]));
    }

    function _getTenseData(verb, tensePath) {
        var parts = tensePath.split('.');
        var data = verb;
        for (var i = 0; i < parts.length; i++) {
            if (!data) return null;
            data = data[parts[i]];
        }
        return data;
    }

    // ---- Rendering ----
    function _buildHtml(verb, tenseLabel, meaning, persons, tenseData, loadError) {
        if (!verb) {
            if (loadError) {
                return '<div class="vtable-empty">'
                    + '<p>Could not load verb data. Check your connection and try again.</p>'
                    + '<div class="vtable-actions vtable-retry-actions">'
                    +   '<button type="button" class="vbtn vbtn-primary" data-action="retry">Retry</button>'
                    + '</div>'
                    + '</div>';
            }
            return '<div class="vtable-empty">Loading verb data\u2026</div>';
        }

        var langCode = _targetLangCode();
        var verbAudio = (typeof ParlourTTS !== 'undefined')
            ? ParlourTTS.button(verb.infinitivo, { type: 'vocabulary', label: 'Listen to ' + verb.infinitivo })
            : (typeof Speech !== 'undefined' ? Speech.button(verb.infinitivo) : '');

        if (!tenseData) {
            return ''
                + '<div class="vtable-header">'
                +   '<div class="vtable-verb"><span lang="' + langCode + '">' + _escapeHtml(verb.infinitivo.toUpperCase()) + '</span>' + verbAudio + '</div>'
                +   (meaning ? '<div class="vtable-meaning">' + _escapeHtml(meaning) + '</div>' : '')
                + '</div>'
                + '<div class="vtable-empty">This tense is not available for this verb.</div>'
                + '<div class="vtable-actions">'
                +   '<button type="button" class="vbtn vbtn-primary" data-action="next">Next Verb</button>'
                + '</div>';
        }

        var rows = '';
        for (var i = 0; i < persons.length; i++) {
            var p = persons[i];
            var correct = tenseData[p] || '';
            if (!correct) continue; // omit persons absent in imperative or impersonal tenses
            var personLbl = _getPersonLabel(p);
            var rowAudio = (typeof ParlourTTS !== 'undefined')
                ? ParlourTTS.button(correct, { type: 'vocabulary', label: 'Listen to ' + personLbl + ' form' })
                : (typeof Speech !== 'undefined' ? Speech.button(correct) : '');
            rows += ''
                + '<div class="vtable-row">'
                +   '<label class="vtable-label" for="vtable-' + p + '" lang="' + langCode + '">' + _escapeHtml(personLbl) + '</label>'
                +   '<input id="vtable-' + p + '" class="vtable-input" type="text"'
                +     ' autocomplete="off" autocapitalize="off" spellcheck="false"'
                +     ' lang="' + langCode + '"'
                +     ' data-person="' + p + '" data-correct="' + _escapeHtml(correct) + '"'
                +     ' aria-label="' + _escapeHtml(personLbl) + '">'
                +   '<span class="vtable-correction hidden" lang="' + langCode + '" aria-live="polite"></span>'
                +   (rowAudio ? '<span class="vtable-row-audio hidden">' + rowAudio + '</span>' : '')
                + '</div>';
        }
        if (!rows) {
            return ''
                + '<div class="vtable-header">'
                +   '<div class="vtable-verb"><span lang="' + langCode + '">' + _escapeHtml(verb.infinitivo.toUpperCase()) + '</span>' + verbAudio + '</div>'
                +   (meaning ? '<div class="vtable-meaning">' + _escapeHtml(meaning) + '</div>' : '')
                + '</div>'
                + '<div class="vtable-empty">This tense is not available for this verb.</div>'
                + '<div class="vtable-actions">'
                +   '<button type="button" class="vbtn vbtn-primary" data-action="next">Next Verb</button>'
                + '</div>';
        }

        return ''
            + '<div class="vtable-header">'
            +   '<div class="vtable-verb"><span lang="' + langCode + '">' + _escapeHtml(verb.infinitivo.toUpperCase()) + '</span>' + verbAudio + '</div>'
            +   '<div class="vtable-meta">'
            +     (meaning ? '<span class="vtable-meaning">' + _escapeHtml(meaning) + '</span>' : '')
            +     '<span class="vtable-tense">' + _escapeHtml(tenseLabel) + '</span>'
            +   '</div>'
            + '</div>'
            + '<div class="vtable-body">' + rows + '</div>'
            + (typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.vtable-input') : '')
            + '<div class="vtable-actions">'
            +   '<button type="button" class="vbtn vbtn-primary" data-action="check">Check</button>'
            +   '<button type="button" class="vbtn vbtn-secondary" data-action="next" disabled>Next Verb</button>'
            +   '<button type="button" class="gd-results-link vtable-reveal-link" data-action="reveal">Show Answers</button>'
            + '</div>'
            + '<p class="vtable-feedback" aria-live="polite"></p>';
    }

    // ---- Event handling ----
    function _attachEvents(root) {
        var checkBtn  = root.querySelector('[data-action="check"]');
        var revealBtn = root.querySelector('[data-action="reveal"]');
        var nextBtn   = root.querySelector('[data-action="next"]');
        var retryBtn  = root.querySelector('[data-action="retry"]');

        if (checkBtn)  checkBtn.addEventListener('click', _handleCheck);
        if (revealBtn) revealBtn.addEventListener('click', _handleReveal);
        if (nextBtn)   nextBtn.addEventListener('click', function () { _onNext(); });
        if (retryBtn)  retryBtn.addEventListener('click', function () { _onRetry(); });

        // Enter key moves focus to next row, or triggers check on the last row / when all are filled
        var inputs = Array.prototype.slice.call(root.querySelectorAll('.vtable-input'));
        inputs.forEach(function (input, idx) {
            input.addEventListener('keydown', function (e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    var allFilled = inputs.every(function (inp) { return inp.value.trim().length > 0; });
                    if (idx < inputs.length - 1 && !allFilled) {
                        inputs[idx + 1].focus({ preventScroll: true });
                    } else {
                        _handleCheck();
                    }
                }
            });
        });
    }

    function _handleReveal() {
        var rows = _container.querySelectorAll('.vtable-row');
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            var input = row.querySelector('.vtable-input');
            var corr = row.querySelector('.vtable-correction');
            var audioWrap = row.querySelector('.vtable-row-audio');
            if (!input) continue;
            var correctAnswer = input.dataset.correct;
            if (correctAnswer) {
                input.value = correctAnswer;
                input.classList.remove('vtable-wrong');
                input.classList.add('vtable-correct');
                input.readOnly = true;
                if (corr) { corr.textContent = ''; corr.classList.add('hidden'); }
                if (audioWrap) audioWrap.classList.remove('hidden');
            }
        }
        _allCorrect = true;
        var checkBtn = _container.querySelector('[data-action="check"]');
        var revealBtn = _container.querySelector('[data-action="reveal"]');
        if (checkBtn) checkBtn.disabled = true;
        if (revealBtn) revealBtn.disabled = true;
        var nextBtn = _container.querySelector('[data-action="next"]');
        if (nextBtn) {
            nextBtn.disabled = false;
            nextBtn.focus();
        }
        var feedback = _container.querySelector('.vtable-feedback');
        if (feedback) {
            feedback.textContent = 'All forms revealed for reference.';
            feedback.className = 'vtable-feedback vtable-feedback-success';
        }
    }

    // ---- Check logic ----
    function _handleCheck() {
        if (_allCorrect) return;

        var rows = _container.querySelectorAll('.vtable-row');
        var correctCount = 0;
        var total = 0;
        var missedLabels = [];
        var recycleItems = [];

        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            var input = row.querySelector('.vtable-input');
            var corr = row.querySelector('.vtable-correction');
            var audioWrap = row.querySelector('.vtable-row-audio');
            if (!input) continue;
            var correctAnswer = input.dataset.correct;
            if (!correctAnswer) continue; // person not available in this tense

            total++;
            var p = input.dataset.person;
            var userVal = input.value;
            input.classList.remove('vtable-correct', 'vtable-wrong');
            if (audioWrap) audioWrap.classList.remove('hidden');

            if (_matchesAnswer(userVal, correctAnswer)) {
                input.classList.add('vtable-correct');
                input.readOnly = true;
                if (userVal !== correctAnswer.toLowerCase()) {
                    input.value = correctAnswer;
                }
                if (corr) { corr.textContent = ''; corr.classList.add('hidden'); }
                correctCount++;
                if (_tensePath && p) recycleItems.push({ id: 'verb:' + _tensePath + ':' + p, rating: 'good' });
            } else {
                input.classList.add('vtable-wrong');
                if (p && _getPersonLabel(p)) missedLabels.push(_getPersonLabel(p));
                if (corr) {
                    corr.textContent = 'Correct: ' + correctAnswer;
                    corr.classList.remove('hidden');
                }
                if (_tensePath && p) recycleItems.push({ id: 'verb:' + _tensePath + ':' + p, rating: 'again' });
            }
        }

        if (!_checkedOnce && total > 0) {
            _checkedOnce = true;
            if (recycleItems.length && typeof Recycle !== 'undefined' && Recycle.credit) {
                Recycle.credit(recycleItems);
            }
            if (typeof DrillHistory !== 'undefined' && DrillHistory.record) {
                DrillHistory.record('verbs', { correct: correctCount, wrong: total - correctCount });
            }
            if (correctCount > 0 && typeof XP !== 'undefined' && typeof XP.award === 'function') {
                XP.award(correctCount * 2, 'verb-table', 'Verb Practice');
            }
        }

        var feedback = _container.querySelector('.vtable-feedback');
        var nextBtn = _container.querySelector('[data-action="next"]');

        if (correctCount === total && total > 0) {
            _allCorrect = true;
            if (feedback) {
                feedback.textContent = '\u2713 Perfect!';
                feedback.className = 'vtable-feedback vtable-feedback-success';
            }
            if (nextBtn) {
                nextBtn.disabled = false;
                nextBtn.focus();
            }
        } else if (total > 0) {
            if (feedback) {
                var missedList = missedLabels.length ? ' (' + missedLabels.join(', ') + ')' : '';
                feedback.textContent = '\u2717 ' + correctCount + ' of ' + total + ' correct. Review the corrections shown above' + missedList + '.';
                feedback.className = 'vtable-feedback vtable-feedback-error';
            }
            // Enable next button so the learner can either correct their inputs or proceed after studying corrections
            if (nextBtn) nextBtn.disabled = false;
        }
    }

    // ---- Public API ----
    /**
     * Render the table mode into the given root element.
     * @param {HTMLElement} root
     * @param {{ verb:Object, tensePath:string, tenseLabel:string,
   *          persons:string[], meaning:string, onNext:function }} options
     */
    function render(root, options) {
        _container   = root;
        _onNext      = options.onNext || function () {};
        _onRetry     = options.onRetry || _onNext;
        _persons     = options.persons || [];
        _tensePath   = options.tensePath || null;
        _allCorrect  = false;
        _checkedOnce = false;

        var verb      = options.verb;
        var tensePath = options.tensePath;
        var tenseLabel = options.tenseLabel;
        var meaning   = options.meaning || '';

        var tenseData = verb ? _getTenseData(verb, tensePath) : null;

        root.innerHTML = _buildHtml(verb, tenseLabel, meaning, _persons, tenseData, !!options.loadError);
        _attachEvents(root);

        var firstInput = root.querySelector('.vtable-input');
        if (firstInput && (!window.matchMedia || !window.matchMedia('(max-width: 639px)').matches)) {
            firstInput.focus({ preventScroll: true });
        }
    }

    return { render: render };
})();
