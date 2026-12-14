// ============================================
// TRANSLATION RUNNER
// ============================================
// Renders one translation exercise: a source sentence, a text input, and a
// Check that reveals the model translation for the learner to compare
// against their own attempt — the same "show a model answer, let the
// learner judge it" philosophy engine/lessons.js already uses for
// structured-writing, applied here because a full sentence has too many
// valid phrasings for exact-string grading to be fair. The learner then
// self-rates ("Got it" / "Not quite"), which is what feeds the session
// score — nothing here grades automatically.
//
// Not built on GrammarRunner: that module's Check auto-grades a known-
// correct answer, which doesn't apply to open translation.

const TranslationRunner = (function () {
    'use strict';

    let _container = null;
    let _onResult  = null;
    let _onNext    = null;
    let _solved    = false;

    function _escapeHtml(text) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(text)
            : String(text == null ? '' : text)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
    }

    // Next stays hidden until the learner has self-rated, not merely once
    // Check is pressed — Check only reveals the model translation, Got
    // it/Not quite is what actually resolves the exercise.
    function _resolve(correct, details = {}) {
        if (_solved) return;
        _solved = true;
        const nextBtn = _container.querySelector('[data-action="next"]');
        if (nextBtn) {
            nextBtn.classList.remove('hidden');
            try { nextBtn.focus(); } catch (e) {}
        }
        if (_onResult) _onResult(correct, details);
    }

    function _setFeedback(ok, message) {
        const el = _container.querySelector('.gd-feedback');
        if (!el) return;
        el.textContent = message;
        el.className = 'gd-feedback ' + (ok ? 'gd-feedback-correct' : 'gd-feedback-wrong');
    }

    let _windowKeydownWired = false;
    function _wireEnter() {
        if (_windowKeydownWired) return;
        _windowKeydownWired = true;
        window.addEventListener('keydown', e => {
            if (!_container || !document.body.contains(_container)) return;
            if (_container.offsetParent === null && _container.offsetWidth === 0 && _container.offsetHeight === 0) return;
            if (document.querySelector('.wp-overlay:not(.hidden), #br-overlay:not(.hidden), .gd-rule-overlay:not(.hidden)')) return;
            if (e.key === 'Enter') {
                const nextBtn = _container.querySelector('[data-action="next"]:not(.hidden)');
                if (nextBtn && !nextBtn.disabled) {
                    e.preventDefault();
                    nextBtn.click();
                    return;
                }
            }
            const tag = (document.activeElement && document.activeElement.tagName) || '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (e.key === '1' || e.key === 'y' || e.key === 'Y') {
                const gotBtn = _container.querySelector('[data-action="got-it"]');
                if (gotBtn && !gotBtn.disabled) { e.preventDefault(); gotBtn.click(); }
            } else if (e.key === '2' || e.key === 'n' || e.key === 'N') {
                const notBtn = _container.querySelector('[data-action="not-quite"]');
                if (notBtn && !notBtn.disabled) { e.preventDefault(); notBtn.click(); }
            }
        });
    }

    function _targetLangCode() {
        if (typeof Lang !== 'undefined') {
            if (typeof Lang.baseCode === 'function') return Lang.baseCode();
            if (typeof Lang.code === 'function') return String(Lang.code()).split('-')[0];
        }
        return 'es';
    }

    function _reveal(exercise, modelLang) {
        if (_solved || !_container) return; // one reveal per exercise — repeat clicks are no-ops
        if (_container.querySelector('.td-self-rate')) return;
        const input = _container.querySelector('.td-input');
        if (input) input.disabled = true;

        _container.querySelector('.td-model-wrap').innerHTML = `
            <p class="td-model-label">Model translation</p>
            <p class="td-model" lang="${_escapeHtml(modelLang || 'en')}">${_escapeHtml(exercise.model)}</p>
            <div class="td-self-rate">
                <button type="button" class="vbtn vbtn-primary" data-action="got-it">✓ Got it</button>
                <button type="button" class="vbtn vbtn-secondary" data-action="not-quite">✗ Not quite</button>
            </div>
        `;
        const checkBtn = _container.querySelector('[data-action="check"]');
        if (checkBtn) checkBtn.classList.add('hidden');

        const gotBtn = _container.querySelector('[data-action="got-it"]');
        const notBtn = _container.querySelector('[data-action="not-quite"]');
        const lockRateButtons = () => {
            const rateWrap = _container && _container.querySelector('.td-self-rate');
            if (rateWrap) rateWrap.classList.add('td-rated');
            if (gotBtn) gotBtn.disabled = true;
            if (notBtn) notBtn.disabled = true;
        };

        gotBtn.addEventListener('click', () => {
            lockRateButtons();
            _setFeedback(true, '✓ Good match with the model translation.');
            _resolve(true, { question: exercise.prompt, correct: exercise.model, user: input ? input.value : '' });
        });
        notBtn.addEventListener('click', () => {
            lockRateButtons();
            _setFeedback(false, `✗ Marked for review — compare your attempt with the model: "${exercise.model}".`);
            _resolve(false, { question: exercise.prompt, correct: exercise.model, user: input ? input.value : '' });
        });
        try { gotBtn.focus(); } catch (e) {}
    }

    /**
     * @param {HTMLElement} root
     * @param {{ exercise:{prompt:string, model:string, promptLabel:string, direction?:string},
     *          onResult:function(boolean), onNext:function }} options
     */
    function render(root, options) {
        _container = root;
        _onResult  = options.onResult || function () {};
        _onNext    = options.onNext || function () {};
        _solved    = false;

        const exercise = options.exercise;
        const placeholder = exercise.placeholder || 'Type your translation';
        const targetLang = _targetLangCode();
        const isToTarget = exercise.direction !== 'es-en';
        const sourceLang = isToTarget ? 'en' : targetLang;
        const modelLang  = isToTarget ? targetLang : 'en';

        _container.innerHTML = `
            <p class="td-source-label">${_escapeHtml(exercise.promptLabel)}</p>
            <p class="td-source" lang="${_escapeHtml(sourceLang)}">${_escapeHtml(exercise.prompt)}</p>
            <input class="td-input" type="text" lang="${_escapeHtml(modelLang)}" aria-label="${_escapeHtml(placeholder)}"
                placeholder="${_escapeHtml(placeholder)}"
                autocomplete="off" autocapitalize="off" spellcheck="false">
            ${isToTarget && typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.td-input') : ''}
            <div class="td-model-wrap"></div>
            <p class="gd-feedback" role="status" aria-live="polite"></p>
            <div class="gd-actions">
                <button type="button" class="vbtn vbtn-primary" data-action="check">Check</button>
                <button type="button" class="vbtn vbtn-secondary hidden" data-action="next">Next</button>
            </div>
        `;

        _container.querySelector('.td-input').addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                _reveal(exercise, modelLang);
            }
        });
        _container.querySelector('[data-action="check"]').addEventListener('click', () => _reveal(exercise, modelLang));
        _container.querySelector('[data-action="next"]').addEventListener('click', () => _onNext());
        _wireEnter();
    }

    function stop() {
        _container = null;
        _onResult = null;
        _onNext = null;
        _solved = false;
    }

    return { render, stop };
})();
