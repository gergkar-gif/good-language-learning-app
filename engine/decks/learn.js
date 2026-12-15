// ============================================
// DECK LEARN MODE
// ============================================
// Gradual, escalating-difficulty practice through a deck, in small
// rounds rather than the whole deck at once. Feedback that shaped this
// (2026-08-27): "you only go through one round, and it's not enough...
// not too many words at one go... maybe seven, maximum ten... it needs
// to be asked at least three times with increasing difficulty."
//
// A deck's words are shuffled once and chunked into rounds of
// ROUND_SIZE. Only the current round's words are in play — the rest of
// the deck isn't touched until this round is cleared, which is what
// keeps a single pass manageable instead of dumping a 40+ word deck into
// one session. Within a round, each word must be answered correctly at
// each of four STAGES, in order, before it's mastered and drops out
// (sequence and grading per explicit direction, 2026-08-27 — "the learn
// sequence should be from target to English, then multiple choice also
// from English to target, then from English to target typed no accent
// checking, and the fourth one should be from English to target.
// Perfect."):
//   1. Multiple choice, target-language term shown -> pick the English
//      meaning.
//   2. Multiple choice, English shown -> pick the target-language term
//      (the reverse direction, so recognition is solid both ways before
//      asking for production).
//   3. Typed, English shown -> type the target-language term, graded
//      leniently (accents not checked — see _gradeTargetLenient below).
//      A first, lower-stakes rep at production before the real test.
//   4. Typed, English shown -> type the target-language term again, the
//      same direction as stage 3 but graded strictly this time — accents
//      included (_gradeTarget) — "has to be perfect," so it's last.
// A wrong answer at any stage doesn't demote the word, just re-asks the
// same stage a few questions later (_requeue) rather than immediately —
// long enough that the answer isn't just sitting in short-term memory,
// short enough it isn't the following round. Passing a stage does the
// same: it doesn't re-ask stage 2 back-to-back with stage 1, it comes
// back around a few words later, which is the "gradual recall" this was
// built for, not just four ticks in a row.
// Once every word in the round is mastered, the next round starts
// automatically (new words, same rules) until the deck is done.
//
// Deliberately NOT the same thing as SRS review (engine/srs.js): this is
// an unscheduled, on-demand pass through THIS deck's words that resets
// every time it's opened. SRS still owns "when should I see this word
// next"; this is just "let me drill this deck right now." The one hand-off
// (2026-09-25): the first try at stage 4 — strict, accented production,
// as hard as any Review card — counts as a review: 'good' if right,
// 'hard' if wrong. Only for a card that's due (creditPractice()), so
// re-running a deck can't push intervals out.

const DeckLearn = (function () {
    'use strict';

    const ROUND_SIZE = 7; // words per round — Quizlet's own Learn mode uses roughly this, and it's the low end of the "seven, maximum ten" the feedback asked for
    const DECOY_COUNT = 3;
    const RETRY_DELAY = 3; // a requeued word reappears after roughly this many other questions, not immediately and not at the very end

    // Increasing difficulty, in order. `kind` is 'mc' or 'typed'; `prompt`/
    // `answer` say which field (lemma or translation) is shown as the
    // question vs. expected as the answer (multiple-choice options, or —
    // for 'typed', which is always target-language production here — the
    // value graded against). `strict` (typed stages only) picks the
    // grading function: false is _gradeTargetLenient (accents optional),
    // true is _gradeTarget (accents required).
    const STAGES = [
        { kind: 'mc', prompt: 'lemma', answer: 'translation', label: 'Step 1 of 4 · Recognize it' },
        { kind: 'mc', prompt: 'translation', answer: 'lemma', label: 'Step 2 of 4 · Recall it' },
        { kind: 'typed', prompt: 'translation', answer: 'lemma', strict: false, label: 'Step 3 of 4 · Try producing it' },
        { kind: 'typed', prompt: 'translation', answer: 'lemma', strict: true, label: 'Step 4 of 4 · Produce it perfectly' }
    ];

    let _container = null;
    let _pool = [];      // every word in the deck — sourced for multiple-choice decoys regardless of which round is active
    let _rounds = [];     // [[word, ...], ...] — the deck chunked into ROUND_SIZE-word rounds
    let _roundIndex = 0;
    let _queue = [];      // this round's working set: [{ lemma, translation, pos, stage: 0|1|2 }], front = next question
    let _current = null;
    let _masteredThisRound = 0;
    let _masteredTotal = 0;
    let _seen = 0;
    let _correct = 0;
    let _onExit = null;
    let _solved = false; // true once the current question has been checked, before Next
    let _onKeyDown = null;

    function _escapeHtml(text) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(text)
            : String(text == null ? '' : text)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
    }

    function _shuffled(list) {
        const copy = list.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    function _withArticle(lemma) {
        return (typeof Lexicon !== 'undefined' && Lexicon.withArticle) ? Lexicon.withArticle(lemma) : lemma;
    }

    function _targetLabel() {
        return (typeof Lang !== 'undefined' && Lang.name) ? Lang.name() : 'the target language';
    }

    // Base normalisation shared by both typed-target graders: lowercase,
    // trim, drop terminal punctuation, and settle Unicode representation
    // (NFC) so a precomposed accented letter from one keyboard/IME matches
    // a decomposed one from another — representation, not leniency.
    function _normaliseTarget(text) {
        return String(text || '').toLowerCase().trim().replace(/[.,!?¡¿;:]/g, '').normalize('NFC');
    }

    // Accent marks stripped entirely (Unicode combining-diacritic range),
    // for the deliberately lenient first production stage (stage 3) —
    // "no accent checking" per the 2026-08-27 direction above.
    function _stripAccents(text) {
        return text.normalize('NFD').replace(/[̀-ͯ]/g, '');
    }

    // Strict: accents checked, matching the standard the main lesson flow
    // settled on for the same reason (engine/lessons.js's normalise(),
    // also 2026-08-27) — an accent is often the entire distinction between
    // two different target-language words, not typing friction to wave
    // through. A noun whose gender is known must come with a matching
    // article (el/un perro, la/una casa, el agua) — the gender is part of
    // knowing the word.
    function _matchesTarget(guess, lemma, fold) {
        if (!guess) return false;
        const accepted = (typeof Lexicon !== 'undefined' && Lexicon.acceptedArticles) ? Lexicon.acceptedArticles(lemma) : null;
        const bare = fold(_normaliseTarget(lemma));
        if (!accepted) return guess === bare || guess === fold(_normaliseTarget(_withArticle(lemma)));
        const m = guess.match(/^(\S+)\s+(.+)$/);
        return !!m && accepted.includes(m[1]) && m[2] === bare;
    }

    function _gradeTarget(input, lemma) {
        return _matchesTarget(_normaliseTarget(input), lemma, s => s);
    }

    // Lenient: same as above but with accents stripped from both sides
    // first — a first rep at production shouldn't fail over a missed
    // accent when a stricter identical-direction stage is coming right
    // after it.
    function _gradeTargetLenient(input, lemma) {
        return _matchesTarget(_stripAccents(_normaliseTarget(input)), lemma, _stripAccents);
    }

    // ---- Round setup ----
    function _buildRounds() {
        const shuffledPool = _shuffled(_pool);
        _rounds = [];
        for (let i = 0; i < shuffledPool.length; i += ROUND_SIZE) {
            _rounds.push(shuffledPool.slice(i, i + ROUND_SIZE));
        }
        _roundIndex = 0;
        _masteredTotal = 0;
        _seen = 0;
        _correct = 0;
    }

    function _startRound() {
        _queue = _shuffled(_rounds[_roundIndex]).map(w => ({ lemma: w.lemma, translation: w.translation, pos: w.pos, stage: 0 }));
        _masteredThisRound = 0;
    }

    function _requeue(word) {
        // Reinsert a few slots in rather than at the very front (an
        // immediate repeat is trivial to "answer" from short-term memory
        // alone) or the very back (too long a gap to reinforce anything).
        const at = Math.min(RETRY_DELAY, _queue.length);
        _queue.splice(at, 0, word);
    }

    function _decoysFor(word, n, field) {
        const candidates = _pool.filter(w => w.lemma !== word.lemma && w.translation !== word.translation);
        const seen = new Set();
        const out = [];
        _shuffled(candidates).forEach(w => {
            if (out.length >= n) return;
            const text = field === 'lemma' ? _withArticle(w.lemma) : w.translation;
            if (seen.has(text)) return;
            seen.add(text);
            out.push(text);
        });
        return out;
    }

    // ---- Rendering ----
    function _renderQuestion() {
        _current = _queue.shift();
        _solved = false;

        if (!_current) { _finishRound(); return; }

        const stage = STAGES[_current.stage];
        if (stage.kind === 'mc') {
            const decoys = _decoysFor(_current, DECOY_COUNT, stage.answer);
            if (decoys.length < 2) {
                // Not enough other words in this deck to build a fair
                // multiple-choice round at this stage — skip straight past
                // it rather than show a spuriously easy 1-option question,
                // so a tiny deck still runs, just with less friction.
                _current.stage++;
                if (_current.stage >= STAGES.length) {
                    _masteredThisRound++;
                    _masteredTotal++;
                } else {
                    _queue.unshift(_current);
                }
                _renderQuestion();
                return;
            }
            _renderChoice(decoys, stage);
            return;
        }
        _renderTyped(stage);
    }

    function _progressHtml() {
        const remaining = _queue.length + 1; // +1 for _current
        const stage = STAGES[_current.stage];
        return `
            <p class="dkl-round-line">Round ${_roundIndex + 1} of ${_rounds.length} ·
                ${_masteredTotal} of ${_pool.length} words learned</p>
            <p class="dkl-progress">${stage.label} · ${_masteredThisRound} mastered this round · ${remaining} left this round</p>
        `;
    }

    function _targetLangAttr() {
        if (typeof Lang === 'undefined') return '';
        const code = Lang.htmlLang ? Lang.htmlLang() : (Lang.baseCode ? Lang.baseCode() : (Lang.code ? String(Lang.code() || '').split('-')[0] : ''));
        return code ? ` lang="${_escapeHtml(code)}"` : '';
    }

    function _renderChoice(decoys, stage) {
        const promptText = stage.prompt === 'lemma' ? _withArticle(_current.lemma) : _current.translation;
        const correctAnswer = stage.answer === 'lemma' ? _withArticle(_current.lemma) : _current.translation;
        const options = _shuffled([correctAnswer, ...decoys]);
        const targetLang = _targetLangAttr();
        const promptLang = stage.prompt === 'lemma' ? targetLang : '';
        const optLang = stage.answer === 'lemma' ? targetLang : '';
        _container.innerHTML = `
            <div class="dkl">
                <div class="dkl-head">
                    <button type="button" class="dk-back" data-learn-exit="1">← Back to deck</button>
                </div>
                ${_progressHtml()}
                <p class="dkl-question"${promptLang}>${_escapeHtml(promptText)}</p>
                <div class="dkl-options">
                    ${options.map((opt, i) => `<button type="button" class="dkl-option" data-learn-option="${i}"><span class="dkl-key-hint" aria-hidden="true">${i + 1}</span><span class="dkl-option-text"${optLang}>${_escapeHtml(opt)}</span></button>`).join('')}
                </div>
                <p class="dkl-feedback" aria-live="polite"></p>
                <div class="dkl-actions">
                    <button type="button" class="btn-primary hidden" data-learn-next="1">Next</button>
                </div>
            </div>
        `;
        const correctIndex = options.indexOf(correctAnswer);
        _container.querySelectorAll('[data-learn-option]').forEach((btn, i) => {
            btn.onclick = () => {
                if (_solved) return;
                _solved = true;
                _container.querySelectorAll('[data-learn-option]').forEach((b, j) => {
                    if (j === correctIndex) b.classList.add('is-correct');
                    else if (j === i) b.classList.add('is-wrong');
                    b.disabled = true;
                });
                _resolve(i === correctIndex, correctAnswer, true);
            };
        });
        _wireExitAndNext();
    }

    function _renderTyped(stage) {
        const promptText = stage.prompt === 'lemma' ? _withArticle(_current.lemma) : _current.translation;
        const placeholder = `Type it in ${_targetLabel()}`;
        const promptLang = stage.prompt === 'lemma' ? _targetLangAttr() : '';
        _container.innerHTML = `
            <div class="dkl">
                <div class="dkl-head">
                    <button type="button" class="dk-back" data-learn-exit="1">← Back to deck</button>
                </div>
                ${_progressHtml()}
                <p class="dkl-question"${promptLang}>${_escapeHtml(promptText)}</p>
                <div class="lsn-input-with-mic">
                    <input class="dkl-input" type="text" placeholder="${_escapeHtml(placeholder)}"
                        autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
                    <button type="button" class="lsn-mic-addon" onclick="typeof lessonInlineVoiceInput === 'function' && lessonInlineVoiceInput('.dkl-input', this)" aria-label="Speak to type" title="Speak to type">
                        ${typeof Art !== 'undefined' ? Art.icon('mic') : ''}
                    </button>
                </div>
                ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.dkl-input') : ''}
                <p class="dkl-feedback" aria-live="polite"></p>
                <div class="dkl-actions">
                    <button type="button" class="btn-primary" data-learn-check="1">Check</button>
                    <button type="button" class="btn-primary hidden" data-learn-next="1">Next</button>
                </div>
            </div>
        `;
        const input = _container.querySelector('.dkl-input');
        input.focus();
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                _checkTyped();
            }
        });
        _container.querySelector('[data-learn-check]').onclick = _checkTyped;
        _wireExitAndNext();
    }

    function _diagnoseTypedMiss(rawInput, lemma, strict) {
        const guess = _normaliseTarget(rawInput);
        if (!guess) return '';
        const accepted = (typeof Lexicon !== 'undefined' && Lexicon.acceptedArticles) ? Lexicon.acceptedArticles(lemma) : null;
        if (accepted && accepted.length) {
            const bareFolded = _stripAccents(_normaliseTarget(lemma));
            const guessFolded = _stripAccents(guess);
            const parts = guessFolded.match(/^(\S+)\s+(.+)$/);
            if (guessFolded === bareFolded || (parts && parts[2] === bareFolded && !accepted.includes(parts[1]))) {
                return `Include the matching article (${accepted.slice(0, 2).join(' / ')})`;
            }
        }
        if (strict && _gradeTargetLenient(rawInput, lemma)) {
            return 'Check the accent mark';
        }
        return '';
    }

    function _checkTyped() {
        if (_solved) return;
        _solved = true;
        const stage = STAGES[_current.stage];
        const input = _container.querySelector('.dkl-input');
        const ok = stage.strict ? _gradeTarget(input.value, _current.lemma) : _gradeTargetLenient(input.value, _current.lemma);
        const hint = ok ? '' : _diagnoseTypedMiss(input.value, _current.lemma, stage.strict);
        if (stage.strict && !_current.strictTried) {
            _current.strictTried = true;
            if (typeof creditPractice === 'function') creditPractice([{ lemma: _current.lemma, rating: ok ? 'good' : 'hard' }]);
        }
        const correctAnswerText = _withArticle(_current.lemma);
        input.disabled = true;
        input.classList.toggle('dkl-input-correct', ok);
        input.classList.toggle('dkl-input-wrong', !ok);
        const checkBtn = _container.querySelector('[data-learn-check]');
        if (checkBtn) checkBtn.classList.add('hidden');
        _resolve(ok, correctAnswerText, true, hint);
    }

    function _resolve(ok, correctAnswerText, focusNext, hint) {
        _seen++;
        const feedback = _container.querySelector('.dkl-feedback');
        const stage = STAGES[_current.stage];
        if (ok) {
            _correct++;
            _current.stage++;
            if (_current.stage >= STAGES.length) {
                _masteredThisRound++;
                _masteredTotal++;
                if (feedback) { feedback.textContent = '✓ Mastered!'; feedback.className = 'dkl-feedback dkl-feedback-correct'; }
            } else {
                if (feedback) { feedback.textContent = '✓ Correct!'; feedback.className = 'dkl-feedback dkl-feedback-correct'; }
                _requeue(_current);
            }
        } else {
            if (feedback) {
                const ansLang = (stage && stage.answer === 'lemma') ? _targetLangAttr() : '';
                const hintHtml = hint ? ` <span class="dkl-feedback-hint">— ${_escapeHtml(hint)}</span>` : '';
                feedback.innerHTML = `✗ <span${ansLang}>${_escapeHtml(correctAnswerText)}</span>${hintHtml}`;
                feedback.className = 'dkl-feedback dkl-feedback-wrong';
            }
            _requeue(_current);
        }
        const nextBtn = _container.querySelector('[data-learn-next]');
        if (nextBtn) {
            nextBtn.classList.remove('hidden');
            if (focusNext !== false) nextBtn.focus({ preventScroll: true });
        }
        // Read the target-language word (with its article) once the
        // answer is settled.
        if (typeof ParlourTTS !== 'undefined' && ParlourTTS.speak) {
            ParlourTTS.speak({ text: _withArticle(_current.lemma), type: 'vocabulary' });
        }
    }

    function _wireExitAndNext() {
        _container.querySelectorAll('[data-learn-exit]').forEach(btn => {
            btn.onclick = () => { stop(); if (_onExit) _onExit(); };
        });
        const nextBtn = _container.querySelector('[data-learn-next]');
        if (nextBtn) nextBtn.onclick = () => { _renderQuestion(); };
    }

    function _finishRound() {
        const isLastRound = _roundIndex >= _rounds.length - 1;
        if (isLastRound) { _renderResults(); return; }

        _container.innerHTML = `
            <div class="dkl">
                <button type="button" class="dk-back" data-learn-exit="1">← Back to deck</button>
                <div class="dkl-done">
                    <p class="dkl-done-title">Round ${_roundIndex + 1} complete — ${_masteredThisRound} words mastered</p>
                    <p class="dkl-done-stat">${_masteredTotal} of ${_pool.length} words learned so far</p>
                    <div class="dkl-done-actions">
                        <button type="button" class="btn-primary" data-learn-continue="1">Start round ${_roundIndex + 2}</button>
                        <button type="button" class="dk-secondary" data-learn-exit="1">Back to deck</button>
                    </div>
                </div>
            </div>
        `;
        _container.querySelectorAll('[data-learn-exit]').forEach(btn => {
            btn.onclick = () => { stop(); if (_onExit) _onExit(); };
        });
        _container.querySelector('[data-learn-continue]').onclick = () => {
            _roundIndex++;
            _startRound();
            _renderQuestion();
        };
    }

    function _renderResults() {
        const accuracy = _seen > 0 ? Math.round((_correct / _seen) * 100) : 0;
        _container.innerHTML = `
            <div class="dkl">
                <button type="button" class="dk-back" data-learn-exit="1">← Back to deck</button>
                <div class="dkl-done">
                    <p class="dkl-done-title">All ${_masteredTotal} words learned!</p>
                    <p class="dkl-done-stat">${accuracy}% accuracy across ${_seen} questions · ${_rounds.length} round${_rounds.length === 1 ? '' : 's'}</p>
                    <div class="dkl-done-actions">
                        <button type="button" class="btn-primary" data-learn-restart="1">Learn again</button>
                        <button type="button" class="dk-secondary" data-learn-exit="1">Back to deck</button>
                    </div>
                </div>
            </div>
        `;
        _container.querySelectorAll('[data-learn-exit]').forEach(btn => {
            btn.onclick = () => { stop(); if (_onExit) _onExit(); };
        });
        _container.querySelector('[data-learn-restart]').onclick = () => { _buildRounds(); _startRound(); _renderQuestion(); };
    }

    function stop() {
        if (_onKeyDown && typeof document !== 'undefined' && document.removeEventListener) {
            document.removeEventListener('keydown', _onKeyDown);
            _onKeyDown = null;
        }
    }

    /**
     * @param {HTMLElement} root
     * @param {{ words: {lemma:string, translation:string, pos?:string}[], onExit: function }} options
     */
    function render(root, options) {
        stop();
        _container = root;
        _pool = ((options && options.words) || []).filter(w => w && w.lemma && w.translation);
        _onExit = (options && options.onExit) || function () {};

        if (_pool.length < 2) {
            _container.innerHTML = `
                <div class="dkl">
                    <button type="button" class="dk-back" data-learn-exit="1">← Back to deck</button>
                    <p class="dk-empty">Not enough words in this deck to learn yet.</p>
                </div>
            `;
            _container.querySelectorAll('[data-learn-exit]').forEach(btn => {
                btn.onclick = () => { stop(); if (_onExit) _onExit(); };
            });
            return;
        }

        if (typeof document !== 'undefined' && document.addEventListener) {
            _onKeyDown = (e) => {
                if (!_container || !_current) return;
                if (e.metaKey || e.ctrlKey || e.altKey) return;
                const stage = STAGES[_current.stage];
                if (!stage) return;
                const inInput = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
                if (stage.kind === 'mc' && !_solved && !inInput) {
                    const num = parseInt(e.key, 10);
                    if (num >= 1 && num <= 4) {
                        const btn = _container.querySelector(`[data-learn-option="${num - 1}"]`);
                        if (btn && !btn.disabled) {
                            e.preventDefault();
                            btn.click();
                        }
                    }
                    return;
                }
                if (_solved && e.key === 'Enter' && !inInput) {
                    const nextBtn = _container.querySelector('[data-learn-next]:not(.hidden)');
                    if (nextBtn && e.target !== nextBtn && e.target.tagName !== 'BUTTON') {
                        e.preventDefault();
                        nextBtn.click();
                    }
                }
            };
            document.addEventListener('keydown', _onKeyDown);
        }

        _buildRounds();
        _startRound();
        _renderQuestion();
    }

    return { render, stop };
})();
