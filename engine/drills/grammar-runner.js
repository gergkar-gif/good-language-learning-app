// ============================================
// GRAMMAR RUNNER
// ============================================
// Renders one grammar exercise at a time and checks the answer. Mirrors
// engine/verbs/table.js: a self-contained render(root, options) with its own
// Check -> feedback -> Next flow. Deliberately not shared with
// engine/lessons.js's stepRenderers — this is free practice (no attempt
// limit, no Continue-button gate, wrong answers just reveal the right one
// and the learner moves on whenever they like), where lessons.js's renderers
// are built around gating a lesson's Continue button. Same reason
// engine/verbs/table.js keeps its own normalise()/shuffle() rather than
// importing lessons.js's.
//
// GrammarDriller normalises every exercise (bank item or lesson exercise)
// into one of the shapes below before calling render(); this module only
// ever sees the normalised form, never the raw content-file shape.
//
//   multiple-choice:   { kind, question, options, correct, explanation? }
//   fill-blank:        { kind, sentence, hint?, answer, explanation? }
//   sentence-builder:  { kind, tiles, solution, english? }
//   sentence-order:    { kind, sentences, solution }
//   dialogue-complete: { kind, prompt, options, correct }
//   error-correction:  { kind, sentence, solution, explanation? }

const GrammarRunner = (function () {
    'use strict';

    let _container = null;
    let _exercise  = null;
    let _onResult  = null;
    let _onNext    = null;
    let _solved    = false;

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

    // Accents are checked directly for every language (2026-08-27) — this
    // mirrors engine/lessons.js's normalise(), which used to strip them for
    // Spanish as lenient grading (á≈a) but that leniency was hiding real
    // content bugs: Spanish minimal pairs like qué/que and dónde/donde are
    // taught as accent-distinguished on purpose, so accepting the unaccented
    // form as correct silently defeated those lessons. Still canonicalise to
    // NFC (compose, don't strip) — an accented letter typed via IME/some
    // keyboards can arrive decomposed (e + combining acute) rather than
    // precomposed (é), which renders identically but wouldn't string-equal a
    // source-file literal without this.
    function _normalise(text) {
        return String(text || '').toLowerCase().trim()
            .replace(/[.,!?¡¿;:]/g, '')
            .replace(/\s+/g, ' ')
            .normalize('NFC');
    }

    function _targetLangAttr() {
        const code = (typeof Lang !== 'undefined' && typeof Lang.baseCode === 'function') ? Lang.baseCode() : '';
        return code ? ` lang="${code}"` : '';
    }

    function _shuffled(list) {
        const copy = list.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    function _shuffledOptions(options, correct) {
        const order = _shuffled((options || []).map((text, i) => ({ text, i })));
        const remap = i => order.findIndex(o => o.i === i);
        return {
            options: order.map(o => o.text),
            correct: Array.isArray(correct) ? correct.map(remap) : remap(correct)
        };
    }

    function _feedbackHtml() {
        return `<p class="gd-feedback" aria-live="polite"></p>`;
    }

    // answerIsTarget: the quoted answer in the message is target-language
    // (a typed form, a built sentence), so it gets its own lang for screen
    // readers even when it is a single word (WCAG 3.1.2).
    function _setFeedback(ok, message, answerIsTarget) {
        const el = _container.querySelector('.gd-feedback');
        if (!el) return;
        el.textContent = message;
        el.className = 'gd-feedback ' + (ok ? 'gd-feedback-correct' : 'gd-feedback-wrong');
        if (answerIsTarget && typeof Lang !== 'undefined' && Lang.markQuotedAnswer) Lang.markQuotedAnswer(el);
    }

    // A multiple-choice answer is target-language when its option button
    // was marked so (Lang's guess on the options).
    function _optionIsTarget(index) {
        const btn = _container.querySelectorAll('.gd-option')[index];
        const tag = btn && btn.getAttribute('lang');
        return !!tag && tag !== 'en';
    }

    function _explanationHtml(explanation) {
        return explanation
            ? `<p class="gd-explanation">${_escapeHtml(explanation)}</p>`
            : '';
    }

    // A general grammar reference for the CONCEPT the exercise is testing
    // (e.g. "About the Illative case"), distinct from _explanationHtml's
    // per-word "why" — collapsed by default via <details> so it doesn't
    // compete with the feedback for attention, expandable for a learner who
    // wants the fuller rule rather than just this one word's answer.
    function _moreInfoHtml(moreInfo) {
        if (!moreInfo || !moreInfo.explanation) return '';
        const exTarget = moreInfo.example && (moreInfo.example.hu || moreInfo.example.target || moreInfo.example.es || '');
        const example = (moreInfo.example && exTarget)
            ? `<p class="gd-more-info-example"><span${_targetLangAttr()}>${_escapeHtml(exTarget)}</span> — <em>${_escapeHtml(moreInfo.example.en || '')}</em></p>`
            : '';
        return `
            <details class="gd-more-info">
                <summary>${_escapeHtml('About the ' + (moreInfo.title || 'concept'))}</summary>
                ${moreInfo.suffix ? `<p class="gd-more-info-suffix">${_escapeHtml(moreInfo.suffix)}</p>` : ''}
                <p>${_escapeHtml(moreInfo.explanation)}</p>
                ${example}
            </details>
        `;
    }

    // Next starts hidden — showing both buttons at once let a learner skip
    // straight past an answer without ever seeing whether they were right.
    // _resolve() (called by every renderer once it knows the result) swaps
    // them, so the flow is always Check -> see the answer -> Next.
    function _actionsHtml() {
        return `
            <div class="gd-actions">
                <button type="button" class="vbtn vbtn-primary" data-action="check">Check</button>
                <button type="button" class="vbtn vbtn-primary hidden" data-action="next">Next</button>
            </div>
        `;
    }

    function _resolve(correct, details = {}) {
        if (_solved) return;
        _solved = true;
        if (_exercise && _exercise.audioText) {
            const fb = _container && _container.querySelector('.gd-feedback');
            if (fb) {
                const audioBtn = (typeof ParlourTTS !== 'undefined' && ParlourTTS.button)
                    ? ParlourTTS.button(_exercise.audioText, { type: 'vocabulary', label: 'Listen to ' + _exercise.audioText })
                    : (typeof Speech !== 'undefined' && Speech.button ? Speech.button(_exercise.audioText) : '');
                if (audioBtn) {
                    const wrap = document.createElement('span');
                    wrap.className = 'gd-feedback-audio';
                    wrap.innerHTML = audioBtn;
                    fb.appendChild(wrap);
                }
            }
        }
        const checkBtn = _container.querySelector('[data-action="check"]');
        const nextBtn = _container.querySelector('[data-action="next"]');
        if (checkBtn) checkBtn.classList.add('hidden');
        if (nextBtn) {
            nextBtn.classList.remove('hidden');
            try { nextBtn.focus(); } catch (e) {}
        }
        if (_onResult) _onResult(correct, details);
    }

    // ---- Renderers, one per kind ----
    const renderers = {
        'multiple-choice': _renderMultipleChoice,
        'dialogue-complete': _renderDialogueComplete,
        'fill-blank': _renderFillBlank,
        'sentence-builder': _renderSentenceBuilder,
        'sentence-order': _renderSentenceOrder,
        'error-correction': _renderErrorCorrection
    };

    function _renderMultipleChoice(ex) {
        const pick = _shuffledOptions(ex.options, ex.correct);
        const isMulti = Array.isArray(ex.correct) && ex.correct.length > 1;
        const multiHint = isMulti && !/more than one|multiple|either|any of|which two/i.test(ex.question || '')
            ? `<p class="gd-multi-hint">(More than one answer is acceptable — pick any)</p>`
            : '';
        const optLangAttr = ex.optionsLang ? ` lang="${_escapeHtml(ex.optionsLang)}"` : '';
        _container.innerHTML = `
            <p class="gd-question">${_escapeHtml(ex.question)}</p>
            ${multiHint}
            <div class="gd-options">
                ${pick.options.map((option, i) => `
                    <button type="button" class="gd-option" data-index="${i}" aria-pressed="false"${optLangAttr}><span class="lsn-key-hint">${i + 1}</span>${_escapeHtml(option)}</button>
                `).join('')}
            </div>
            ${_feedbackHtml()}
            ${_actionsHtml()}
        `;

        let picked = null;
        const checkBtn = _container.querySelector('[data-action="check"]');
        if (checkBtn) checkBtn.disabled = true;
        _container.querySelectorAll('.gd-option').forEach(btn => {
            btn.addEventListener('click', () => {
                if (_solved) return;
                _container.querySelectorAll('.gd-option').forEach(b => {
                    b.classList.remove('selected');
                    b.setAttribute('aria-pressed', 'false');
                });
                btn.classList.add('selected');
                btn.setAttribute('aria-pressed', 'true');
                picked = Number(btn.dataset.index);
                if (checkBtn) checkBtn.disabled = false;
            });
        });

        _onCheck(() => {
            if (picked === null) { _setFeedback(false, 'Pick an answer first.'); return; }
            const correctList = Array.isArray(pick.correct) ? pick.correct : [pick.correct];
            const ok = correctList.includes(picked);
            _container.querySelectorAll('.gd-option').forEach((b, i) => {
                if (correctList.includes(i)) b.classList.add('correct');
                else if (i === picked) b.classList.add('wrong');
            });
            const correctText = correctList.map(ci => pick.options[ci]).join(' / ');
            const userText = pick.options[picked] || '';
            _setFeedback(ok, ok ? '✓ Correct!' : `✗ Not quite. The correct answer is: "${correctText}".`,
                correctList.every(_optionIsTarget));
            if (ex.explanation) _container.insertAdjacentHTML('beforeend', _explanationHtml(ex.explanation));
            if (ex.moreInfo) _container.insertAdjacentHTML('beforeend', _moreInfoHtml(ex.moreInfo));
            _resolve(ok, { question: ex.question, correct: correctText, user: userText });
        });
    }

    function _renderDialogueComplete(ex) {
        const pick = _shuffledOptions(ex.options, ex.correct);
        const isMulti = Array.isArray(ex.correct) && ex.correct.length > 1;
        _container.innerHTML = `
            <div class="gd-dialogue">
                ${(ex.prompt || []).map(line => `
                    <div class="gd-dialogue-line">
                        <span class="gd-dialogue-speaker">${_escapeHtml(line.speaker)}</span>
                        <span class="gd-dialogue-text"${_targetLangAttr()}>${_escapeHtml(line.text)}</span>
                    </div>
                `).join('')}
            </div>
            <p class="gd-question">Choose the missing line:${isMulti ? ' <span class="gd-multi-hint">(more than one answer is acceptable — pick any)</span>' : ''}</p>
            <div class="gd-options">
                ${pick.options.map((option, i) => `
                    <button type="button" class="gd-option" data-index="${i}" aria-pressed="false"><span class="lsn-key-hint">${i + 1}</span>${_escapeHtml(option)}</button>
                `).join('')}
            </div>
            ${_feedbackHtml()}
            ${_actionsHtml()}
        `;

        let picked = null;
        const checkBtn = _container.querySelector('[data-action="check"]');
        if (checkBtn) checkBtn.disabled = true;
        _container.querySelectorAll('.gd-option').forEach(btn => {
            btn.addEventListener('click', () => {
                if (_solved) return;
                _container.querySelectorAll('.gd-option').forEach(b => {
                    b.classList.remove('selected');
                    b.setAttribute('aria-pressed', 'false');
                });
                btn.classList.add('selected');
                btn.setAttribute('aria-pressed', 'true');
                picked = Number(btn.dataset.index);
                if (checkBtn) checkBtn.disabled = false;
            });
        });

        _onCheck(() => {
            if (picked === null) { _setFeedback(false, 'Pick an answer first.'); return; }
            const correctList = Array.isArray(pick.correct) ? pick.correct : [pick.correct];
            const ok = correctList.includes(picked);
            _container.querySelectorAll('.gd-option').forEach((b, i) => {
                if (correctList.includes(i)) b.classList.add('correct');
                else if (i === picked) b.classList.add('wrong');
            });
            const correctText = correctList.map(ci => pick.options[ci]).join(' / ');
            const userText = pick.options[picked] || '';
            _setFeedback(ok, ok ? '✓ Correct!' : `✗ Not quite. The correct answer is: "${correctText}".`, true);
            if (ex.explanation) _container.insertAdjacentHTML('beforeend', _explanationHtml(ex.explanation));
            if (ex.moreInfo) _container.insertAdjacentHTML('beforeend', _moreInfoHtml(ex.moreInfo));
            _resolve(ok, { question: 'Complete the dialogue', correct: correctText, user: userText });
        });
    }

    function _renderFillBlank(ex) {
        let hintLevel = 0;
        let usedHint = false;
        const englishGloss = ex.english || ex.translation || '';

        _container.innerHTML = `
            <p class="gd-question">${_escapeHtml(ex.sentence).replace(/_{2,}/, '<span class="gd-blank">?</span>'
                + (ex.hint ? ` <span class="gd-blank-hint">(${_escapeHtml(ex.hint)})</span>` : ''))}</p>
            <input class="gd-input" type="text" placeholder="Type the missing word" aria-label="Type the missing word"
                autocomplete="off" autocapitalize="off" spellcheck="false">
            ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.gd-input') : ''}
            <div class="lsn-hint-action">
                <button type="button" class="lsn-hint-btn gd-hint-btn">Need a hint?</button>
            </div>
            <div class="lsn-hint-area gd-hint-area hidden"></div>
            ${_feedbackHtml()}
            ${_actionsHtml()}
        `;

        const input = _container.querySelector('.gd-input');
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); _doCheck(); } });

        const hintBtn = _container.querySelector('.gd-hint-btn');
        const hintArea = _container.querySelector('.gd-hint-area');
        if (hintBtn && hintArea) {
            hintBtn.addEventListener('click', () => {
                if (_solved) return;
                usedHint = true;
                hintLevel++;
                const raw = String(ex.answer || '').trim();
                const match = raw.match(/[\p{L}\p{N}]/u);
                const firstChar = match ? match[0] : raw.charAt(0);

                if (hintLevel === 1) {
                    hintArea.classList.remove('hidden');
                    hintArea.innerHTML = `
                        <div class="lsn-hint-box">
                            <span class="lsn-hint-label">Hint:</span>
                            <span>Starts with <strong>"${_escapeHtml(firstChar)}"</strong></span>
                        </div>
                    `;
                    if (englishGloss) {
                        hintBtn.textContent = 'Next hint';
                    } else {
                        hintBtn.textContent = 'All hints shown';
                        hintBtn.disabled = true;
                    }
                } else if (hintLevel >= 2) {
                    hintArea.classList.remove('hidden');
                    hintArea.innerHTML = `
                        <div class="lsn-hint-box">
                            <div class="gd-hint-row">
                                <span class="lsn-hint-label">Hint:</span>
                                <span>Starts with <strong>"${_escapeHtml(firstChar)}"</strong></span>
                            </div>
                            ${englishGloss ? `
                                <div>
                                    <span class="lsn-hint-label">English:</span>
                                    <span>"${_escapeHtml(englishGloss)}"</span>
                                </div>
                            ` : ''}
                        </div>
                    `;
                    hintBtn.textContent = 'All hints shown';
                    hintBtn.disabled = true;
                }
            });
        }

        _onCheck(() => {
            const acceptable = ex.acceptable || [ex.answer];
            const userVal = input.value;
            const ok = acceptable.some(a => _normalise(userVal) === _normalise(a));
            input.classList.toggle('gd-correct', ok);
            input.classList.toggle('gd-wrong', !ok);
            if (hintBtn) hintBtn.classList.add('hidden');
            if (hintArea) hintArea.classList.add('hidden');
            if (!ok) input.value = ex.answer;
            _setFeedback(ok, ok ? '✓ Correct!' : `✗ The correct answer is "${ex.answer}".`, true);
            if (ex.explanation) _container.insertAdjacentHTML('beforeend', _explanationHtml(ex.explanation));
            if (ex.moreInfo) _container.insertAdjacentHTML('beforeend', _moreInfoHtml(ex.moreInfo));
            _resolve(ok, { question: ex.sentence, correct: ex.answer, user: userVal, usedHint });
        });
    }

    function _renderErrorCorrection(ex) {
        _container.innerHTML = `
            <p class="gd-question">Fix the mistake:</p>
            <p class="gd-broken-sentence"${_targetLangAttr()}>${_escapeHtml(ex.sentence)}</p>
            <input class="gd-input" type="text" placeholder="Type the corrected sentence" aria-label="Type the corrected sentence"
                autocomplete="off" autocapitalize="off" spellcheck="false">
            ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.gd-input') : ''}
            ${_feedbackHtml()}
            ${_actionsHtml()}
        `;

        const input = _container.querySelector('.gd-input');
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); _doCheck(); } });

        _onCheck(() => {
            const userVal = input.value;
            const ok = _normalise(userVal) === _normalise(ex.solution);
            input.classList.toggle('gd-correct', ok);
            input.classList.toggle('gd-wrong', !ok);
            if (!ok) input.value = ex.solution;
            _setFeedback(ok, ok ? '✓ Correct!' : `✗ The correct sentence was "${ex.solution}".`, true);
            if (ex.explanation) _container.insertAdjacentHTML('beforeend', _explanationHtml(ex.explanation));
            if (ex.moreInfo) _container.insertAdjacentHTML('beforeend', _moreInfoHtml(ex.moreInfo));
            _resolve(ok, { question: ex.sentence, correct: ex.solution, user: userVal });
        });
    }

    // ---- Sentence builder (tap tiles into place) ----
    function _renderSentenceBuilder(ex) {
        const tiles = _shuffled((ex.tiles || []).map((text, i) => ({ text, i })));
        let built = [];

        function tileText(i) { const t = tiles.find(t => t.i === i); return t ? t.text : ''; }

        function bankHtml() {
            return tiles.map(t => {
                const used = built.includes(t.i);
                return `<button type="button" class="gd-tile${used ? ' used' : ''}" data-add="${t.i}"${used ? ' disabled' : ''}>${_escapeHtml(t.text)}</button>`;
            }).join('');
        }

        function targetHtml() {
            if (!built.length) return '<span class="gd-target-empty">Tap the words below.</span>';
            return built.map((i, pos) => `<button type="button" class="gd-tile" data-remove="${pos}">${_escapeHtml(tileText(i))}</button>`).join('');
        }

        function redraw() {
            _container.querySelector('.gd-build-target').innerHTML = targetHtml();
            _container.querySelector('.gd-build-bank').innerHTML = bankHtml();
            attachTileEvents();
        }

        function attachTileEvents() {
            _container.querySelectorAll('[data-add]').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (_solved) return;
                    built.push(Number(btn.dataset.add));
                    redraw();
                });
            });
            _container.querySelectorAll('[data-remove]').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (_solved) return;
                    built.splice(Number(btn.dataset.remove), 1);
                    redraw();
                });
            });
        }

        _container.innerHTML = `
            <p class="gd-question">Build the sentence.</p>
            <div class="gd-build-target">${targetHtml()}</div>
            <div class="gd-build-bank gd-tiles">${bankHtml()}</div>
            ${_feedbackHtml()}
            ${_actionsHtml()}
        `;
        attachTileEvents();

        _onCheck(() => {
            const sentence = built.map(tileText).join(' ');
            const correctSolution = Array.isArray(ex.solution) ? ex.solution.join(' ') : (ex.solution || ex.sentence || '');
            const ok = _normalise(sentence) === _normalise(correctSolution);

            _container.querySelector('.gd-build-target').innerHTML =
                `<span class="gd-built ${ok ? 'gd-correct' : 'gd-wrong'}">${_escapeHtml(correctSolution)}</span>`;
            _container.querySelector('.gd-build-bank').innerHTML = '';

            if (ex.english) {
                _container.insertAdjacentHTML('afterbegin',
                    `<p class="gd-build-english">${_escapeHtml(ex.english)}</p>`);
            }

            _setFeedback(ok, ok ? '✓ Correct!' : `✗ Not quite. The correct sentence was: "${correctSolution}".`, true);
            _resolve(ok, { question: ex.english || 'Build the sentence', correct: correctSolution, user: sentence });
        });
    }

    // ---- Sentence order (tap sentences into sequence) ----
    function _renderSentenceOrder(ex) {
        let order = [];

        _container.innerHTML = `
            <p class="gd-question">Tap the sentences in the right order.</p>
            <div class="gd-options">
                ${_shuffled((ex.sentences || []).map((text, i) => ({ text, i }))).map(item => `
                    <button type="button" class="gd-option" data-index="${item.i}" data-orig-text="${_escapeHtml(item.text)}">${_escapeHtml(item.text)}</button>
                `).join('')}
            </div>
            ${_feedbackHtml()}
            ${_actionsHtml()}
        `;

        function syncLabels() {
            _container.querySelectorAll('.gd-option').forEach(btn => {
                const idx = Number(btn.dataset.index);
                const pos = order.indexOf(idx);
                const orig = btn.dataset.origText || '';
                if (pos >= 0) {
                    btn.classList.add('used');
                    btn.textContent = (pos + 1) + '. ' + orig;
                } else {
                    btn.classList.remove('used');
                    btn.textContent = orig;
                }
            });
        }

        _container.querySelectorAll('.gd-option').forEach(btn => {
            btn.addEventListener('click', () => {
                if (_solved) return;
                const idx = Number(btn.dataset.index);
                const pos = order.indexOf(idx);
                if (pos >= 0) {
                    order.splice(pos, 1);
                } else {
                    order.push(idx);
                }
                syncLabels();
            });
        });

        _onCheck(() => {
            const expectedLen = (ex.solution || []).length;
            if (order.length < expectedLen) {
                _setFeedback(false, 'Tap all sentences in order first.');
                return;
            }
            const ok = order.length === expectedLen
                && order.every((v, i) => v === ex.solution[i]);

            const correctOrder = (ex.solution || []).map((i, pos) => `${pos + 1}. ${ex.sentences[i]}`).join(' / ');
            const userOrder = order.map((i, pos) => `${pos + 1}. ${ex.sentences[i]}`).join(' / ');

            if (!ok) {
                _container.querySelector('.gd-options').insertAdjacentHTML('afterend', `
                    <div class="gd-reveal">
                        ${(ex.solution || []).map((i, pos) => `<div>${pos + 1}. ${_escapeHtml(ex.sentences[i])}</div>`).join('')}
                    </div>
                `);
            }

            _setFeedback(ok, ok ? '✓ Correct order!' : '✗ Not the right order — correct sequence shown below.');
            if (ex.explanation) _container.insertAdjacentHTML('beforeend', _explanationHtml(ex.explanation));
            if (ex.moreInfo) _container.insertAdjacentHTML('beforeend', _moreInfoHtml(ex.moreInfo));
            _resolve(ok, { question: 'Order the sentences', correct: correctOrder, user: userOrder });
        });
    }

    // ---- Check/Next wiring ----
    let _checkHandler = null;
    function _onCheck(fn) { _checkHandler = fn; }
    function _doCheck() { if (_solved) return; if (_checkHandler) _checkHandler(); }

    function _attachActions() {
        const checkBtn = _container.querySelector('[data-action="check"]');
        const nextBtn = _container.querySelector('[data-action="next"]');
        if (checkBtn) checkBtn.addEventListener('click', _doCheck);
        if (nextBtn) nextBtn.addEventListener('click', () => { if (_onNext) _onNext(); });
        _wireEnterToCheck();
    }

    // An option button's own Enter just re-fires its click (re-selecting the
    // same option) rather than submitting — redirect it to Check instead.
    // Text inputs already wire Enter directly where they're rendered.
    let _windowKeydownWired = false;
    function _wireEnterToCheck() {
        if (_windowKeydownWired) return;
        _windowKeydownWired = true;

        window.addEventListener('keydown', e => {
            if (!_container || !document.body.contains(_container)) return;
            if (_container.offsetParent === null && _container.offsetWidth === 0 && _container.offsetHeight === 0) return;
            if (document.querySelector('.wp-overlay, .gd-rule-overlay')) return;

            const isInput = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');

            if (e.key === 'Enter') {
                // A text input's own Enter already ran Check (and marked the
                // event handled); acting on it again here clicked the Next
                // button Check had just revealed, skipping the feedback.
                if (e.defaultPrevented) return;
                const nextBtn = _container.querySelector('[data-action="next"]:not(.hidden)');
                const checkBtn = _container.querySelector('[data-action="check"]:not(.hidden)');
                if (nextBtn && !nextBtn.disabled) {
                    e.preventDefault();
                    nextBtn.click();
                    return;
                }
                if (checkBtn && !checkBtn.disabled) {
                    e.preventDefault();
                    checkBtn.click();
                    return;
                }
                return;
            }

            if (isInput) return;

            let digit = null;
            if (e.key >= '1' && e.key <= '4') {
                digit = parseInt(e.key, 10);
            } else if (e.code && e.code.startsWith('Numpad') && e.code.length === 7) {
                const val = parseInt(e.code.replace('Numpad', ''), 10);
                if (val >= 1 && val <= 4) digit = val;
            }

            if (digit !== null) {
                const opts = _container.querySelectorAll('.gd-option');
                if (opts && opts[digit - 1]) {
                    e.preventDefault();
                    opts[digit - 1].click();
                }
            }
        });
    }

    // ---- Public API ----
    /**
     * @param {HTMLElement} root
     * @param {{ exercise:Object, onResult:function(boolean), onNext:function }} options
     */
    function render(root, options) {
        _container = root;
        _exercise  = options.exercise;
        _onResult  = options.onResult || function () {};
        _onNext    = options.onNext || function () {};
        _solved    = false;
        _checkHandler = null;

        const renderer = renderers[_exercise.kind];
        if (!renderer) {
            root.innerHTML = `<p class="gd-empty">This exercise type is not supported yet.</p>${_actionsHtml()}`;
            _attachActions();
            return;
        }

        renderer(_exercise);
        _attachActions();
    }

    return { render };
})();
