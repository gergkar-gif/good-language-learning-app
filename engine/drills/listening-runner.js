// ============================================
// LISTENING RUNNER
// ============================================
// Renders one listening exercise: a Play/Replay button, then (once played)
// the answer control for whichever kind this item is, then Check -> reveal
// the full Spanish transcript and English translation -> Next.
//
// Not built on GrammarRunner, per PARLOUR_LISTENING_SPEC.md — audio has its
// own gating (nothing is answerable before the learner has actually
// listened) that doesn't belong in a text-exercise renderer, so this keeps
// its own normalise()/shuffle(), same reasoning GrammarRunner's own header
// comment gives for not sharing those with engine/verbs/table.js.
//
//   listen-choice:        { kind, audio, promptText, options, correct, transcript, translation }
//   listen-type:          { kind, audio, answer, transcript, translation }
//   listen-missing-word:  { kind, audio, sentence, answer, transcript, translation }

const ListeningRunner = (function () {
    'use strict';

    let _container = null;
    let _exercise  = null;
    let _onResult  = null;
    let _onNext    = null;
    let _solved    = false;
    let _played    = false;
    let _checkFn   = null;

    // ---- Helpers ----
    function _esc(text) {
        const d = document.createElement('div');
        d.textContent = text;
        return d.innerHTML;
    }

    function _targetLangAttr() {
        const base = (typeof Lang !== 'undefined' && Lang.baseCode)
            ? Lang.baseCode()
            : String((typeof Lang !== 'undefined' && Lang.code) ? Lang.code() : 'es').toLowerCase().split('-')[0];
        return _esc(base || 'es');
    }

    // Accents are checked directly (2026-08-27) — see engine/lessons.js's
    // normalise() for why.
    function _normalise(text) {
        return String(text || '').toLowerCase().trim()
            .replace(/[.,!?¡¿;:]/g, '')
            .replace(/\s+/g, ' ')
            .normalize('NFC');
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
        const order = _shuffled(options.map((text, i) => ({ text, i })));
        return {
            options: order.map(o => o.text),
            correct: order.findIndex(o => o.i === correct)
        };
    }

    function _setFeedback(ok, message) {
        const el = _container.querySelector('.gd-feedback');
        if (!el) return;
        el.textContent = message;
        el.className = 'gd-feedback ' + (ok ? 'gd-feedback-correct' : 'gd-feedback-wrong');
    }

    // Shown after Check regardless of exercise kind — "reveal the transcript
    // after the answer" applies even to the choice types, which never show
    // any Spanish text before that point.
    function _reveal(ex) {
        const el = _container.querySelector('.lr-reveal');
        if (!el) return;
        const tLang = _targetLangAttr();
        el.classList.remove('hidden');
        el.innerHTML = `
            <div class="lr-reveal-label">Transcript</div>
            <p class="lr-transcript" lang="${tLang}">${_esc(ex.transcript)}</p>
            <p class="lr-translation">${_esc(ex.translation)}</p>
        `;
    }

    function _finish(ok, ex, details = {}) {
        const feedbackMsg = ok ? '✓ Correct!' : (details.feedback || '✗ Not quite.');
        _setFeedback(ok, feedbackMsg);
        _reveal(ex);
        _resolve(ok, details);
    }

    function _resolve(correct, details = {}) {
        if (_solved) return;
        _solved = true;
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
    function _renderChoice(ex) {
        const pick = _shuffledOptions(ex.options, ex.correct);
        const optLangAttr = ex.optionsLang ? ` lang="${_esc(ex.optionsLang)}"` : '';
        _container.querySelector('.lr-answer').innerHTML = `
            <p class="gd-question">${_esc(ex.promptText)}</p>
            <div class="gd-options">
                ${pick.options.map((option, i) => `
                    <button type="button" class="gd-option" data-index="${i}"><span class="lsn-key-hint">${i + 1}</span><span${optLangAttr}>${_esc(option)}</span></button>
                `).join('')}
            </div>
        `;

        let picked = null;
        _container.querySelectorAll('.gd-option').forEach(btn => {
            btn.addEventListener('click', () => {
                if (_solved) return;
                _container.querySelectorAll('.gd-option').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                picked = Number(btn.dataset.index);
            });
        });

        _checkFn = () => {
            if (picked === null) { _setFeedback(false, 'Pick an answer first.'); return; }
            const ok = picked === pick.correct;
            _container.querySelectorAll('.gd-option').forEach((b, i) => {
                if (i === pick.correct) b.classList.add('correct');
                else if (i === picked) b.classList.add('wrong');
            });
            const correctText = pick.options[pick.correct];
            const userText = pick.options[picked] || '';
            _finish(ok, ex, {
                question: ex.promptText || ex.transcript,
                correct: correctText,
                user: userText,
                feedback: `✗ Not quite. The correct answer is: "${correctText}".`
            });
        };
    }

    function _renderType(ex) {
        _container.querySelector('.lr-answer').innerHTML = `
            <input class="gd-input" type="text" placeholder="Type what you heard" aria-label="Type what you heard"
                autocomplete="off" autocapitalize="off" spellcheck="false">
            ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.gd-input') : ''}
        `;
        const input = _container.querySelector('.gd-input');
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); _doCheck(); } });

        _checkFn = () => {
            const userVal = input.value;
            const ok = _normalise(userVal) === _normalise(ex.answer);
            input.classList.toggle('gd-correct', ok);
            input.classList.toggle('gd-wrong', !ok);
            _finish(ok, ex, {
                question: ex.transcript || 'Type what you heard',
                correct: ex.answer,
                user: userVal,
                feedback: userVal
                    ? `✗ Not quite. You wrote "${userVal}". The correct answer is "${ex.answer}".`
                    : `✗ Not quite. The correct answer is "${ex.answer}".`
            });
        };
    }

    function _renderMissingWord(ex) {
        const tLang = _targetLangAttr();
        _container.querySelector('.lr-answer').innerHTML = `
            <p class="gd-question" lang="${tLang}">${_esc(ex.sentence).replace(/_{2,}/, '<span class="gd-blank">?</span>')}</p>
            <input class="gd-input" type="text" placeholder="Type the missing word" aria-label="Type the missing word"
                autocomplete="off" autocapitalize="off" spellcheck="false">
            ${typeof UI !== 'undefined' && UI.diacriticsBarHtml ? UI.diacriticsBarHtml('.gd-input') : ''}
        `;
        const input = _container.querySelector('.gd-input');
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); _doCheck(); } });

        _checkFn = () => {
            const userVal = input.value;
            const ok = _normalise(userVal) === _normalise(ex.answer);
            input.classList.toggle('gd-correct', ok);
            input.classList.toggle('gd-wrong', !ok);
            _finish(ok, ex, {
                question: ex.sentence || ex.transcript,
                correct: ex.answer,
                user: userVal,
                feedback: userVal
                    ? `✗ Not quite. You wrote "${userVal}". The missing word was "${ex.answer}".`
                    : `✗ Not quite. The missing word was "${ex.answer}".`
            });
        };
    }

    const renderers = {
        'listen-choice': _renderChoice,
        'listen-type': _renderType,
        'listen-missing-word': _renderMissingWord
    };

    // ---- Check/Play wiring ----
    function _doCheck() {
        if (_solved) return;
        // Audio is the primary information source (spec §3) — nothing is
        // gradeable until the learner has actually pressed Play at least once.
        if (!_played) { _setFeedback(false, 'Play the audio first.'); return; }
        if (_checkFn) _checkFn();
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
        _played    = false;
        _checkFn   = null;

        const instruction = _exercise.kind === 'listen-type'
            ? 'Listen to the audio and type what you hear'
            : _exercise.kind === 'listen-missing-word'
            ? 'Listen to the audio and fill in the missing word'
            : (_exercise.promptText === 'Which sentence did you hear?'
                ? 'Listen to the audio and choose the matching sentence'
                : 'Listen to the audio and choose what it means');

        const listenIcon = (typeof Art !== 'undefined') ? Art.icon('listening') : '';

        _container.innerHTML = `
            <div class="lr-stage">
                <div class="lr-stage-meta">
                    <span class="lr-stage-badge">Listening drill</span>
                    <span class="lr-stage-sub">${instruction}</span>
                </div>
                <div class="lr-audio-wrap lr-stage-controls">
                    <button type="button" class="lr-play-btn" data-action="play" aria-label="Play audio">
                        <span class="lr-play-icon">${listenIcon}</span>
                        <span class="lr-play-label">Play audio</span>
                    </button>
                    <button type="button" class="lr-play-btn lr-play-slow" data-action="play-slow" aria-label="Play audio slow">
                        <span class="lr-play-icon">${listenIcon}</span>
                        <span class="lr-play-label">Slow</span>
                    </button>
                </div>
            </div>
            <div class="lr-answer hidden"></div>
            <div class="lr-reveal hidden"></div>
            <p class="gd-feedback" aria-live="polite"></p>
            <div class="gd-actions">
                <button type="button" class="vbtn vbtn-primary" data-action="check">Check</button>
                <button type="button" class="vbtn vbtn-secondary hidden" data-action="next">Next</button>
            </div>
        `;

        const renderer = renderers[_exercise.kind];
        if (renderer) renderer(_exercise);

        if (_exercise && _exercise.audio && typeof ParlourTTS !== 'undefined' && ParlourTTS.preload) {
            ParlourTTS.preload({ text: _exercise.audio, type: 'listening' });
        }

        const playBtn = _container.querySelector('[data-action="play"]');
        playBtn.addEventListener('click', () => {
            ParlourTTS.speak({ text: _exercise.audio, type: 'listening', speed: 1.0, triggerBtn: playBtn });
            // Unlimited replay, never penalised (spec §3) — this only fires
            // the reveal-the-answer-controls step once.
            if (!_played) {
                _played = true;
                _container.querySelector('.lr-answer').classList.remove('hidden');
            }
            const label = playBtn.querySelector('.lr-play-label');
            if (label) label.textContent = 'Replay audio';
        });

        const playSlowBtn = _container.querySelector('[data-action="play-slow"]');
        if (playSlowBtn) {
            playSlowBtn.addEventListener('click', () => {
                ParlourTTS.speak({ text: _exercise.audio, type: 'listening', speed: 0.75, triggerBtn: playSlowBtn });
                if (!_played) {
                    _played = true;
                    _container.querySelector('.lr-answer').classList.remove('hidden');
                }
            });
        }

        _container.querySelector('[data-action="check"]').addEventListener('click', _doCheck);
        _container.querySelector('[data-action="next"]').addEventListener('click', () => {
            if (typeof ParlourTTS !== 'undefined') ParlourTTS.stop();
            _onNext();
        });
        _wireEnterToCheck();
    }

    // An option button's own Enter just re-fires its click (re-selecting the
    // same option) rather than submitting — redirect it to Check instead.
    // Text inputs already wire Enter directly where they're rendered.
    // _container is the same node across exercises in one session (only its
    // innerHTML is replaced), so this is wired once rather than per exercise.
    let _windowKeydownWired = false;
    function _wireEnterToCheck() {
        if (_windowKeydownWired) return;
        _windowKeydownWired = true;

        window.addEventListener('keydown', e => {
            if (!_container || !document.body.contains(_container)) return;
            if (_container.offsetParent === null && _container.offsetWidth === 0 && _container.offsetHeight === 0) return;
            const modalOpen = Array.from(document.querySelectorAll('.wp-overlay, #br-overlay, .gd-rule-overlay'))
                .some(el => el.offsetParent !== null && !el.classList.contains('hidden'));
            if (modalOpen) return;

            const isInput = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');

            if (e.key === 'Enter') {
                // Same guard as GrammarRunner: a text input's own Enter has
                // already run Check, so don't also click the Next it revealed.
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
                    return;
                }
            }

            if (e.key === 'p' || e.key === 'P' || e.key === 'r' || e.key === 'R') {
                const playBtn = _container.querySelector('.lr-play-btn, [data-action="play"]');
                if (playBtn) {
                    e.preventDefault();
                    playBtn.click();
                    return;
                }
            }
        });
    }

    return { render };
})();
