// Word lookup lives in engine/lexicon.js (Lexicon), which loads the
// dictionary and morphology indexes lazily on the first word tap — they
// total several MB and shouldn't block app startup.

// =============================================
// READER WORD COLORING (Familiarity Ramp)
// ============================================
function cleanReaderWord(word) {
    return String(word || '').toLowerCase()
        .replace(/^[¿¡"“«»'‘(\[]+/, '')
        .replace(/[.,!?:;)"”»'’\]]+$/, '')
        .trim();
}

function getWordStatus(spanish) {
    const clean = cleanReaderWord(spanish);
    if (!clean) return 'unknown';

    // 1. Check knownWords (graduated or declared known)
    if (typeof isKnown === 'function' && isKnown(clean)) {
        return 'mastered';
    }
    if (typeof knownWords !== 'undefined' && Array.isArray(knownWords)) {
        if (knownWords.some(w => ((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(w) : w.spanish) === clean)) return 'mastered';
    }

    // 2. Check active SRS deck
    let card = null;
    if (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) {
        card = srsDeck.find(w => ((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(w) : w.spanish) === clean);
    }

    // 3. If not found, check via Lexicon lemma resolution
    // lookup() throws until the dictionary has loaded, which on a slow phone
    // can still be in flight when the first story paints.
    if (!card && typeof Lexicon !== 'undefined' && typeof Lexicon.lookup === 'function' &&
        (typeof Lexicon.isLoaded !== 'function' || Lexicon.isLoaded())) {
        const lookup = Lexicon.lookup(clean);
        if (lookup && lookup.readings && lookup.readings.length > 0) {
            const lemma = lookup.readings[0].lemma.toLowerCase();
            if (typeof isKnown === 'function' && isKnown(lemma)) {
                return 'mastered';
            }
            if (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) {
                card = srsDeck.find(w => ((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(w) : w.spanish) === lemma);
            }
        }
    }

    if (!card) return 'unknown';
    // From FSRS stability (engine/srs.js wordState()): mature words are
    // mastered, learning and young ones known.
    const state = (typeof wordState === 'function') ? wordState(card)
        : card.reviews >= 3 ? 'mature' : card.reviews >= 1 ? 'learning' : 'new';
    if (state === 'mature') return 'mastered';
    if (state === 'new') return 'seen';
    return 'known';
}

function updateReaderWordColors() {
    document.querySelectorAll('[data-word]').forEach(el => {
        const word = el.getAttribute('data-word');
        const status = getWordStatus(word);
        const tapped = el.classList.contains('word-tapped');
        el.className = 'word word-' + status + (tapped ? ' word-tapped' : '');
    });
}

// Word status is not drawn by default: the page reads as plain text and every
// word is tappable. The learner can switch on marks for the words they are
// learning (in their deck), which styles/components.css keys off this class on
// <html>. New words stay plain either way.
const READER_MARKS_KEY = 'parlour_reader_mark_learning';

function readerMarksOn() {
    try { return localStorage.getItem(READER_MARKS_KEY) === '1'; } catch (e) { return false; }
}

function setReaderMarks(on) {
    try { localStorage.setItem(READER_MARKS_KEY, on ? '1' : '0'); } catch (e) {}
    _applyReaderMarks(on);
}

function _applyReaderMarks(on) {
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.classList) {
        document.documentElement.classList.toggle('reader-marks', !!on);
    }
}

_applyReaderMarks(readerMarksOn());

// ============================================
// WORD POPUP
// ============================================
function _ensureWordPopup() {
    let popup = document.getElementById('word-popup');
    if (popup) return popup;

    popup = document.createElement('div');
    popup.id = 'word-popup';
    popup.innerHTML = `
        <div id="popup-overlay" class="wp-overlay">
            <div class="wp-sheet" role="dialog" aria-modal="true" aria-labelledby="popup-word">
                <div class="wp-header">
                    <div>
                        <h2 id="popup-word" class="wp-word"></h2>
                        <button id="popup-speak" class="speak-btn wp-speak" type="button"
                                aria-label="Listen" hidden>${Art.icon('listening')}</button>
                        <p id="popup-analysis" class="wp-analysis"></p>
                    </div>
                    <button type="button" class="wp-close" onclick="closePopup()" aria-label="Close">×</button>
                </div>
                <div id="popup-body"></div>
                <button type="button" id="popup-lesson-link" class="dk-link-btn wp-lesson-link" hidden></button>
                <div class="wp-actions">
                    <button type="button" id="popup-add-btn" class="wp-add" onclick="addToSRS()">+ Add to review</button>
                    <button type="button" id="popup-add-to-deck-btn" class="wp-add-to-deck" onclick="openWordDeckPicker()">+ Add to a deck</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(popup);

    // Backdrop click dismisses popup
    popup.querySelector('#popup-overlay').addEventListener('click', e => {
        if (e.target.id === 'popup-overlay') closePopup();
    });

    // Escape key dismisses popup or tapped-words drawer
    window.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            const drawer = document.getElementById('reader-tapped-drawer');
            if (drawer && typeof Reader !== 'undefined' && Reader.closeTappedWordsDrawer) {
                Reader.closeTappedWordsDrawer();
                return;
            }
            const p = document.getElementById('word-popup');
            if (p && p.style.display === 'block') closePopup();
        }
    });

    return popup;
}

// The popup's speaker button is a fixed element rather than fresh markup, so
// it is pointed at the current word instead of being re-rendered. It stays
// hidden only when neither cloud nor device speech can run.
function _setSpeakTarget(text) {
    const btn = document.getElementById('popup-speak');
    if (!btn) return;
    const ok = typeof ParlourTTS !== 'undefined' && ParlourTTS.available() && text;
    btn.hidden = !ok;
    if (ok) {
        const said = (typeof Speech !== 'undefined') ? Speech.sayable(text) : text;
        btn.setAttribute('data-tts-text', said);
        btn.setAttribute('data-tts-type', 'vocabulary');
    }
}

// Rich breakdown for a stacked Hungarian form: the contextual meaning
// ("with my friends"), the lemma/POS/plain gloss ("barát · noun" /
// "friend"), the word's build-up as a compact arrow chain ("barát →
// barátaim → barátaimmal"), and a per-suffix table ("-ai" plural/
// possessive, "-m" my, "-mal" with). From HungarianMorphology.ladder()
// via Lexicon.lookup(). Spanish readings never carry a ladder (Lexicon
// only builds one on the Hungarian path), so this renders nothing for
// that course — the popup falls back to the plain "from <lemma>" +
// .wp-meaning lines below instead.
function _hungarianBreakdownHtml(primary, ladder) {
    if (!ladder || !ladder.chain || ladder.chain.length < 2) return '';
    const chain = ladder.chain;
    const lemmaStep = chain[0];
    // Same redundant-parenthetical stripping as the plain-reading path
    // below (see Lexicon.stripExplanatoryClauses' own comment) — the
    // breakdown's raw translation text comes from the same dictionary
    // sense strings, so it carries the same Wiktionary-style boilerplate.
    const contextual = Lexicon.stripExplanatoryClauses(chain[chain.length - 1].translation);
    const chainText = chain.map(s => Reader.escapeHtml(s.form)).join(' → ');

    const breakdown = ladder.breakdown || [];
    const rows = breakdown.map(b => `
        <div class="wp-suffix-row">
            <span class="wp-suffix-form">-${Reader.escapeHtml(b.suffix)}</span>
            <span class="wp-suffix-label">${Reader.escapeHtml(b.label)}</span>
        </div>
    `).join('');

    // "Why -mal?" — only the suffixes that actually deviate from the
    // default form carry a why (see verbSuffixWhy()/caseSuffixWhy() in
    // engine/morphology/hungarian.js), so this section is often empty and
    // renders nothing rather than explaining every ordinary suffix.
    const whyRows = breakdown.filter(b => b.why).map(b => `
        <div class="wp-why">
            <p class="wp-why-q">Why -${Reader.escapeHtml(b.suffix)}?</p>
            <p class="wp-why-a">${Reader.escapeHtml(b.why)}</p>
        </div>
    `).join('');

    return `
        <p class="wp-contextual">${Reader.escapeHtml(contextual)}</p>
        <div class="wp-lemma-block">
            <p class="wp-lemma-pos">${Reader.escapeHtml(lemmaStep.form)}${primary.pos ? ' · ' + Reader.escapeHtml(primary.pos) : ''}</p>
            <p class="wp-lemma-gloss">${Reader.escapeHtml(Lexicon.stripExplanatoryClauses(lemmaStep.translation))}</p>
        </div>
        <p class="wp-chain">${chainText}</p>
        <div class="wp-suffixes">${rows}</div>
        ${whyRows}
    `;
}

// Last-resort compound guess ("haláltök" -> halál + tök, "death" +
// "pumpkin") from HungarianMorphology's splitCompound() via analyze() ->
// Lexicon.lookup()'s compoundParts field — see that function's own
// comment for why this only ever appears when nothing else resolved the
// word at all. Rendered as a distinct, clearly-caveated block rather
// than folded into the normal reading, since it's a guess about what the
// word probably means, not a real dictionary definition of it.
function _compoundSplitHtml(primary) {
    if (!primary.compoundParts || primary.compoundParts.length < 2) return '';
    const parts = primary.compoundParts.map(p => `
        <div class="wp-compound-part">
            <span class="wp-compound-form">${Reader.escapeHtml(p.form)}</span>
            <span class="wp-compound-gloss">${Reader.escapeHtml(Lexicon.stripExplanatoryClauses(p.translation))}</span>
        </div>
    `).join('');
    return `
        <div class="wp-compound">${parts}</div>
        <p class="wp-meaning">${Reader.escapeHtml(Lexicon.stripExplanatoryClauses(primary.translation))}</p>
        <div class="wp-why">
            <p class="wp-why-q">Literal translation</p>
            <p class="wp-why-a">“${Reader.escapeHtml(primary.lemma)}” isn’t in the dictionary yet — this combines its two parts word-by-word, which may not match the real meaning.</p>
        </div>
    `;
}

function _renderWordReadings(tappedWord, readings, phrase, ladder, looksLikeName) {
    const body = document.getElementById('popup-body');
    const analysisEl = document.getElementById('popup-analysis');

    // A multi-word expression leads, since translating it word by word
    // gives the wrong meaning ("mucho gusto" is not "much" + "taste").
    let phraseHtml = '';
    if (phrase) {
        document.getElementById('popup-word').textContent = phrase.phrase;
        _setSpeakTarget(phrase.phrase);
        analysisEl.textContent = ['expression', phrase.pos].filter(Boolean).join(' · ');
        phraseHtml =
            `<p class="wp-meaning">${Reader.escapeHtml(Lexicon.stripExplanatoryClauses(phrase.translation))}</p>` +
            `<p class="wp-lemma">You tapped <strong>${Reader.escapeHtml(tappedWord)}</strong>, part of this expression.</p>`;
    }

    if (!readings.length) {
        if (phrase) { body.innerHTML = phraseHtml; return; }
        // A capitalised word in the middle of a sentence that has no entry is
        // almost always a name (person, place, title). Say so, rather than
        // suggesting the dictionary is missing something.
        if (looksLikeName) {
            analysisEl.textContent = 'name';
            body.innerHTML = '<p class="wp-meaning">' + Reader.escapeHtml(tappedWord) + '</p>' +
                '<p class="wp-lemma">A name of a person or a place.</p>';
            return;
        }
        analysisEl.textContent = '';
        body.innerHTML = '<p class="wp-empty">Not in the dictionary yet.</p>';
        return;
    }

    // Primary reading fills the header; any others are listed below, so an
    // ambiguous word ("casas" = houses / you marry) still shows both.
    const primary = readings[0];
    const compoundHtml = phrase ? '' : _compoundSplitHtml(primary);
    const breakdownHtml = (phrase || compoundHtml) ? '' : _hungarianBreakdownHtml(primary, ladder);
    if (!phrase) {
        // The breakdown/compound block already states the POS and full
        // morphology more clearly than this compact subtitle would
        // alongside it. The plain fallback path (below) leads with the
        // actual translation instead and folds this same grammar summary
        // in underneath it, so it's never shown up here either.
        analysisEl.textContent = '';
    }

    let html = phraseHtml;
    if (phrase) {
        html += `<p class="wp-alts-title wp-alts-title--spaced">${Reader.escapeHtml(tappedWord)} on its own</p>`;
    }
    if (compoundHtml) {
        html += compoundHtml;
    } else if (breakdownHtml) {
        html += breakdownHtml;
    } else {
        // The real translation leads, at the same visual weight the
        // Hungarian breakdown gives its contextual meaning (.wp-contextual)
        // — a learner taps a word to find out what it means, not to read
        // its grammatical parse first. "from <lemma>" and the parse itself
        // (pos/gender/tense-mood-person) follow underneath, smaller.
        // The full gloss is kept deliberately (see Lexicon.shortGloss's own
        // comment) — a learner who tapped a word has room for detail. What
        // isn't kept is the redundant Wiktionary-style explanatory clause
        // ("cinema, movie theater (building where movies are shown to an
        // audience)"), which restates the synonym list rather than adding
        // to it — Lexicon.stripExplanatoryClauses() strips only that,
        // never truncating or capping the synonyms themselves.
        const gloss = Lexicon.stripExplanatoryClauses(primary.translation);
        html += `<p class="wp-contextual">${Reader.escapeHtml(gloss || '— no translation available —')}</p>`;
        if (primary.lemma.toLowerCase() !== String(tappedWord).toLowerCase()) {
            html += `<p class="wp-lemma">from <strong>${Reader.escapeHtml(primary.lemma)}</strong></p>`;
        }
        const grammar = [primary.pos, primary.gender, primary.analysis].filter(Boolean).join(' · ');
        if (grammar) {
            html += `<p class="wp-analysis">${Reader.escapeHtml(grammar)}</p>`;
        }
    }

    if (readings.length > 1) {
        html += '<div class="wp-alts"><p class="wp-alts-title">Other readings</p>';
        readings.slice(1, 4).forEach(r => {
            const meta = [r.pos, r.analysis].filter(Boolean).join(' · ');
            html += `
                <div class="wp-alt">
                    <div class="wp-alt-lemma">${Reader.escapeHtml(r.lemma)}
                        <span class="wp-alt-meta">${Reader.escapeHtml(meta)}</span>
                    </div>
                    <div class="wp-alt-en">${Reader.escapeHtml(Lexicon.stripExplanatoryClauses(r.translation) || '—')}</div>
                </div>
            `;
        });
        html += '</div>';
    }
    body.innerHTML = html;
}

// The sentence a tapped word sits in, for the gloss service (a few words of
// context change which meaning a model picks).
function _sentenceAround(text, word) {
    const flat = String(text || '').replace(/\s+/g, ' ');
    const at = flat.toLowerCase().indexOf(String(word).toLowerCase());
    if (at === -1) return flat.slice(0, 300);
    let start = at, end = at + word.length;
    while (start > 0 && !/[.!?…]/.test(flat[start - 1])) start--;
    while (end < flat.length && !/[.!?…]/.test(flat[end])) end++;
    return flat.slice(start, Math.min(end + 1, flat.length)).trim().slice(0, 300);
}

// Machine-suggested gloss (engine/gloss-ai.js) shown under "Not in the
// dictionary yet" or when a morphological reading lacks a translation. Labelled
// as a suggestion, never saved to a deck, and a stale-tap guard keeps a slow
// answer from landing on the next word's popup.
async function _showAiGloss(word, contextText, tapId, primaryReading) {
    if (typeof GlossAI === 'undefined' || !GlossAI.available()) return;
    const body = document.getElementById('popup-body');
    const analysisEl = document.getElementById('popup-analysis');
    const empty = '<p class="wp-empty">Not in the dictionary yet.</p>';

    if (!primaryReading) {
        body.innerHTML = empty + '<p class="wp-ai-note">Looking for a suggestion…</p>';
    } else {
        const contextualEl = body.querySelector('.wp-contextual');
        if (contextualEl && contextualEl.textContent.includes('no translation available')) {
            contextualEl.textContent = '— looking for suggestion… —';
        }
    }

    const answer = await GlossAI.lookup(word, _sentenceAround(contextText, word), Lang.code());
    if (tapId !== _wordPopupTapId) return;
    if (!answer || !answer.found) {
        if (!primaryReading) {
            body.innerHTML = empty;
        } else {
            const contextualEl = body.querySelector('.wp-contextual');
            if (contextualEl && contextualEl.textContent.includes('looking for suggestion')) {
                contextualEl.textContent = '— no translation available —';
            }
        }
        return;
    }

    if (primaryReading) {
        const contextualEl = body.querySelector('.wp-contextual');
        if (contextualEl) {
            contextualEl.textContent = answer.gloss;
        }
        analysisEl.textContent = 'machine suggestion';
        const aiNote = document.createElement('p');
        aiNote.className = 'wp-ai-note';
        aiNote.textContent = 'A machine suggestion, not from the dictionary. It may be wrong.';
        body.appendChild(aiNote);
    } else {
        analysisEl.textContent = 'machine suggestion';
        body.innerHTML =
            '<p class="wp-meaning">' + Reader.escapeHtml(answer.gloss) + '</p>' +
            '<p class="wp-lemma">from <strong>' + Reader.escapeHtml(answer.lemma) + '</strong> · ' + Reader.escapeHtml(answer.pos) + '</p>' +
            '<p class="wp-ai-note">A machine suggestion, not from the dictionary. It may be wrong.</p>';
    }
}

// Identifies which call to showWord() is the most recent one, so an async
// step resuming after the learner has since tapped another word (or a
// phrase match has legitimately overwritten #popup-word's own text — see
// _showLessonLink's own comment on why that DOM text isn't itself a safe
// staleness check) can tell it's no longer the active tap. A plain
// incrementing counter rather than comparing DOM text, since the DOM text
// is not this function's alone to read back — other rendering (the
// phrase branch in _renderWordReadings) legitimately changes it for its
// own display purposes mid-flow.
let _wordPopupTapId = 0;

async function showWord(spanish, contextTokens, tokenIndex, looksLikeName, contextText) {
    const tapId = ++_wordPopupTapId;
    const popup = _ensureWordPopup();
    const wordHeading = document.getElementById('popup-word');
    wordHeading.textContent = spanish;
    if (typeof Lang !== 'undefined' && (Lang.baseCode || Lang.code)) {
        const targetLang = Lang.baseCode ? Lang.baseCode() : String(Lang.code() || '').split('-')[0];
        if (targetLang) wordHeading.setAttribute('lang', targetLang);
    }
    _setSpeakTarget(spanish);
    popup.style.display = 'block';

    if (!Lexicon.isLoaded()) {
        document.getElementById('popup-analysis').textContent = '';
        document.getElementById('popup-body').innerHTML = '<p class="wp-empty">Loading dictionary…</p>';
        await Lexicon.load();
        // the learner may have closed the popup or tapped another word meanwhile
        if (tapId !== _wordPopupTapId) return;
    }

    const phrase = Lexicon.findPhrase(contextTokens, tokenIndex);
    const lookup = Lexicon.lookup(spanish);
    const readings = lookup.readings;
    _renderWordReadings(spanish, readings, phrase, lookup.ladder, !!looksLikeName);
    // Nothing from the dictionary or the rules (or reading lacks translation),
    // and not a name: ask the gloss service for a machine suggestion rather than leaving the learner empty-handed.
    const hasTranslation = readings.length > 0 && readings.some(r => r.translation);
    if (!hasTranslation && !phrase && !looksLikeName) {
        _showAiGloss(spanish, contextText, tapId, readings[0]);
    }

    // The deck stores dictionary forms, so a tapped "días" is saved as "día".
    currentWord = readings.length
        ? readings[0].lemma.toLowerCase()
        : String(spanish).toLowerCase().replace(/[.,]/g, '');
    currentWordTranslation = readings.length ? readings[0].translation : null;
    currentWordPos = readings.length ? readings[0].pos : 'unknown';

    const cleanWord = currentWord;
    // A lookup is evidence the word isn't known (LearnerModel.recordLookup()).
    // Only for a tap that resolved to a dictionary word — names, numbers and
    // stray punctuation would otherwise pile up as "looked-up words".
    if (readings.length && hasTranslation && typeof LearnerModel !== 'undefined' && LearnerModel.recordLookup) {
        const gloss = (currentWordTranslation && typeof Lexicon.shortGloss === 'function')
            ? Lexicon.shortGloss(currentWordTranslation) : currentWordTranslation;
        LearnerModel.recordLookup(cleanWord, gloss, currentWordPos);
    }
    // No daily cap here: new words are limited when they are first reviewed
    // (newCardsLeftToday() in engine/srs.js), so adding is never blocked.
    if (readings.length && hasTranslation && typeof Reader !== 'undefined' && typeof Reader.recordSessionTappedWord === 'function') {
        const gloss = (currentWordTranslation && typeof Lexicon.shortGloss === 'function')
            ? Lexicon.shortGloss(currentWordTranslation) : currentWordTranslation;
        Reader.recordSessionTappedWord(cleanWord, gloss, currentWordPos, spanish);
    }
    const btn = document.getElementById('popup-add-btn');
    const deckBtn = document.getElementById('popup-add-to-deck-btn');
    const alreadySaved = srsDeck.find(w => ((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(w) : w.spanish) === cleanWord);
    const alreadyKnown = typeof isKnown === 'function' && isKnown(cleanWord);

    btn.classList.remove('is-saved', 'is-disabled');
    // addToSRS() disables and recolours the button; undo that for the next word.
    btn.disabled = false;
    btn.style.background = '';
    // Hide Add buttons when the word has no dictionary translation (names,
    // unknown words, or AI-suggested glosses which stay read-only per gloss-ai.js).
    const canSaveToDeck = !!(readings.length && hasTranslation);
    btn.style.display = canSaveToDeck ? '' : 'none';
    if (deckBtn) deckBtn.style.display = canSaveToDeck ? '' : 'none';

    if (canSaveToDeck) {
        if (alreadyKnown) {
            btn.textContent = '✓ Already known';
            btn.classList.add('is-saved');
        } else if (alreadySaved) {
            btn.textContent = '✓ Already in deck';
            btn.classList.add('is-saved');
        } else {
            btn.textContent = '+ Add to review';
        }
    }

    _showLessonLink(cleanWord, tapId);
}

// "Taught in Unit X · Lesson X.Y" — the Tier 2 word-lesson-index.json
// cross-link. Hidden by default; only shown when the tapped word's lemma
// is actually in the index (see scripts/build_word_lesson_index.py — a
// word tapped while reading is very often one the curriculum never
// formally taught, e.g. a frequency-deck word, and this link has nothing
// honest to say for those). A stale-tap guard mirrors the one showWord()
// already uses around the dictionary load, since fetching the index is
// itself async and the learner may have moved on to another word by the
// time it resolves. Checked via showWord()'s tapId counter, not by
// re-reading #popup-word's text — that text gets legitimately overwritten
// to the matched phrase for a word that's part of one (see
// _renderWordReadings' phrase branch), which used to make this guard
// fire as "stale" for every such word even though the tap never changed,
// permanently hiding a real, working lesson link (found via bug sweep,
// 2026-09-02).
async function _showLessonLink(lemma, tapId) {
    const linkBtn = document.getElementById('popup-lesson-link');
    if (!linkBtn) return;
    linkBtn.hidden = true;

    let index;
    try {
        index = await Content.json(Lang.content('indexes/word-lesson-index.json'));
    } catch (error) {
        return;
    }
    if (tapId !== _wordPopupTapId) return;

    const lessonId = index && index.byLemma && index.byLemma[lemma];
    if (!lessonId) return;

    const info = (typeof lessonLabelFor === 'function') ? lessonLabelFor(lessonId) : null;
    if (!info) return;

    linkBtn.textContent = `Taught in ${info.label}`;
    linkBtn.hidden = false;
    linkBtn.onclick = () => {
        closePopup();
        if (typeof startLesson === 'function') startLesson(lessonId);
    };
}

function closePopup() {
    _wordPopupTapId++;
    if (typeof _srsClosePopupTimer !== 'undefined' && _srsClosePopupTimer) {
        clearTimeout(_srsClosePopupTimer);
        _srsClosePopupTimer = null;
    }
    const popup = document.getElementById('word-popup');
    if (popup) popup.style.display = 'none';
    const btn = document.getElementById('popup-add-btn');
    if (btn) {
        btn.disabled = false;
        btn.classList.remove('is-saved', 'is-disabled');
        btn.style.background = '';
    }
}

// Membership, not SRS activation — see engine/decks.js. currentWord is the
// same resolved lemma addToSRS() uses, set by showWord() below.
function openWordDeckPicker() {
    if (!currentWord || typeof Decks === 'undefined') return;
    Decks.openAddToDeckPicker(currentWord, currentWordTranslation, currentWordPos);
}

// ============================================
// READ-STATE TRACKING (which stories a learner has opened)
// ============================================
const readStoriesKey = () => Lang.key('readStories');

function getReadStoryIds() {
    try {
        return JSON.parse(localStorage.getItem(readStoriesKey()) || '[]');
    } catch (e) {
        return [];
    }
}

// Returns true only the first time a story is finished, so re-reading keeps
// the daily activity but doesn't pay the reading XP again.
function markStoryRead(storyId) {
    const read = getReadStoryIds();
    if (read.includes(storyId)) return false;
    read.push(storyId);
    localStorage.setItem(readStoriesKey(), JSON.stringify(read));
    if (typeof Sync !== 'undefined' && typeof Sync.scheduleAutoSave === 'function') {
        Sync.scheduleAutoSave();
    }
    return true;
}

if (typeof window !== 'undefined') {
    window.markStoryRead = markStoryRead;
    window.getReadStoryIds = getReadStoryIds;
}

// ============================================
// READING POSITION (how far into an unfinished story the learner got)
// ============================================
// { storyId: { pct, at } } — pct of the story body scrolled, at = last
// touched (ms). Cleared when the story is finished. Local to this device.
const storyProgressKey = () => Lang.key('storyProgress');

// Bump to discard every cached story-lemma list (see Reader._lemmaCache) —
// e.g. after a lemmatiser or dictionary change.
const STORY_LEMMA_CACHE_VERSION = 1;

// Below this a story counts as opened, not started.
const STORY_STARTED_PCT = 5;

function getStoryProgress() {
    try {
        return JSON.parse(localStorage.getItem(storyProgressKey()) || '{}') || {};
    } catch (e) {
        return {};
    }
}

function setStoryProgress(storyId, pct) {
    const all = getStoryProgress();
    if (pct === null) delete all[storyId];
    else all[storyId] = { pct: Math.min(99, Math.round(pct)), at: Date.now() };
    try { localStorage.setItem(storyProgressKey(), JSON.stringify(all)); } catch (e) {}
    if (typeof Sync !== 'undefined' && typeof Sync.scheduleAutoSave === 'function') {
        Sync.scheduleAutoSave();
    }
}

function hasReadStory(storyId) {
    return getReadStoryIds().includes(storyId);
}

// ============================================
// READER ENGINE — Dynamic JSON Story Loader
// ============================================

const STORY_TYPE_LABELS = {
    original: 'Original',
    classics: 'Classics',
    world: 'World',
    current: 'Current Events'
};

const TRACK_SHELF_LABELS = {
    latam: 'Latin America',
    citizenship: 'Citizenship',
    cultura: 'Cultura y Ciudadanía',
    regional: 'Regional',
    culture: 'Culture'
};

// Shelf key for a story in a dual-track level's non-core track, else null.
function _trackShelfKey(story) {
    const track = story.unit && story.unit.track;
    if (story.type === 'world' && track && track !== 'core') return 'track-' + track;
    return null;
}

// Shelf order: Original and the non-core track read chronologically (curriculum
// order — unit label, then lesson, then id); everything else alphabetically.
function _shelfComparator(shelfKey) {
    const byTitle = (a, b) => (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' });
    const chronological = shelfKey === 'original' || shelfKey.indexOf('track-') === 0;
    if (!chronological) return byTitle;
    const num = v => { const n = parseInt(v, 10); return isNaN(n) ? Infinity : n; };
    return (a, b) =>
        (num(a.unit && a.unit.label) - num(b.unit && b.unit.label)) ||
        (num(a.lesson) - num(b.lesson)) ||
        (a.id || '').localeCompare(b.id || '', undefined, { numeric: true }) ||
        byTitle(a, b);
}

// Fixed shelf order within a room, rather than whatever order the manifest
// happens to list types in: Original, the track, then Classics/World/Current.
function _shelfRank(shelfKey) {
    if (shelfKey.indexOf('track-') === 0) return 1;
    const rank = { original: 0, classics: 2, world: 3, current: 4 }[shelfKey];
    return rank === undefined ? 5 : rank;
}

// Every CEFR level gets a reading room, even before it has any stories —
// matches the Learn tab, which shows all levels up front.
const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];

// A room only gets a search box once it has more cards than this — see
// buildLibraryUI().
const SEARCH_THRESHOLD = 15;

// A 'world' story comes in two shapes: one short segment per lesson of its
// unit plus one "combined" version pulling them together for standalone
// reading. B1 segments use dot-notation (e.g. "story.b1.americalatinadosmil.03");
// B2/C1 segments use hyphen-notation (e.g. "b2-amazoniapan-01"). Both should
// be hidden from the Library — showing all of them as separate Library
// cards inflated ES B1's World shelf to 216 entries for what are really 36
// readings. Filtering to the combined version only is scoped to type
// 'world' specifically because other shelves (classics, original) also use
// a trailing-number id ("story.b1.12") that means something different there
// — a plain per-unit story, not a fragment of a larger one.
// Consolidation stories (id ends in "-consolidation") are grammar exercises
// embedded in their lesson, not standalone readings for the Library.
function _isBrowsableStory(story) {
    if (story.type !== 'world') return true;
    const id = story.id || '';
    if (/[.\-]\d+([.\-][a-z0-9]+)?$/.test(id)) return false;       // segment: story.b1.xxx.01, b2-xxx-01, or c1-xxx-01-deak
    if (id.endsWith('-consolidation')) return false; // grammar consolidation lesson
    return true;
}

// Deterministic disc mark per story, so the same book always looks the
// same instead of reshuffling on every render. Switched 2026-08-14 from
// four flat navy-shade backgrounds + one shared book glyph to the same
// PATH_SHAPES disc language as the Lessons path and Workshop drillers
// (see [[preferred-disc-art-language]]) — but muted deliberately: no
// orange accent (see .story-card-cover-icon .ps-accent override in
// styles/components.css), because a shelf can hold dozens of these at
// once and the disc language's usual orange accent is tuned for a
// handful of items on screen, not dozens.
function coverArtIndexFor(id) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (hash * 37 + id.charCodeAt(i)) >>> 0;
    return hash;
}

const BILINGUAL_TOPIC_SYNONYMS = {
    // Technology
    technology: ['tecnologia', 'digital', 'internet', 'dispositivo', 'pantalla', 'conexion', 'ordenador', 'computadora', 'telefono', 'movil', 'red', 'redes', 'tech', 'technológia', 'számítógép', 'telefon', 'internet'],
    tecnologia: ['technology', 'digital', 'internet', 'dispositivo', 'pantalla', 'conexion', 'ordenador', 'computadora', 'telefono', 'movil', 'red', 'redes', 'tech'],
    digital: ['technology', 'tecnologia', 'internet', 'virtual', 'online'],
    internet: ['technology', 'tecnologia', 'red', 'online', 'web', 'conexion'],
    
    // Travel & Transport
    travel: ['viaje', 'viajar', 'turismo', 'destino', 'hotel', 'tren', 'avion', 'vuelo', 'aeropuerto', 'estacion', 'ciudad', 'pais', 'utazás', 'repülő', 'vonat'],
    viaje: ['travel', 'trip', 'turismo', 'destino', 'hotel', 'tren', 'avion', 'vuelo', 'ciudad'],
    turismo: ['tourism', 'travel', 'viaje', 'hotel', 'visita', 'guia'],
    transport: ['transporte', 'tren', 'metro', 'autobus', 'bus', 'coche', 'auto', 'bicicleta'],
    transporte: ['transport', 'tren', 'metro', 'autobus', 'bus', 'coche', 'auto', 'bicicleta'],

    // Food & Dining
    food: ['comida', 'cocina', 'restaurante', 'plato', 'receta', 'ingrediente', 'cena', 'almuerzo', 'desayuno', 'vino', 'cafe', 'étel', 'étterem', 'főzés'],
    comida: ['food', 'cocina', 'restaurante', 'plato', 'receta', 'cena', 'almuerzo', 'desayuno'],
    cooking: ['cocina', 'cocinar', 'receta', 'plato', 'ingrediente', 'gastronomia'],
    cocina: ['cooking', 'food', 'kitchen', 'receta', 'plato', 'gastronomia'],
    restaurant: ['restaurante', 'bar', 'cafeteria', 'menu', 'camarero', 'mesa'],
    restaurante: ['restaurant', 'bar', 'cafeteria', 'menu', 'camarero', 'mesa'],

    // Work & Career
    work: ['trabajo', 'empleo', 'oficina', 'carrera', 'profesion', 'negocio', 'empresa', 'jefe', 'colega', 'munka', 'karrier', 'iroda'],
    trabajo: ['work', 'job', 'empleo', 'oficina', 'carrera', 'profesion', 'negocio', 'empresa'],
    business: ['negocios', 'empresa', 'economia', 'comercio', 'mercado', 'trabajo'],
    negocio: ['business', 'empresa', 'comercio', 'economia', 'mercado'],

    // Family & Relationships
    family: ['familia', 'padres', 'madre', 'padre', 'hijo', 'hija', 'hermano', 'hermana', 'abuelo', 'abuela', 'amigo', 'relacion', 'család', 'barát'],
    familia: ['family', 'padres', 'madre', 'padre', 'hijo', 'hermano', 'abuelo', 'pariente'],
    friendship: ['amistad', 'amigos', 'amigo', 'amiga', 'companero'],
    amistad: ['friendship', 'amigo', 'amiga', 'relacion'],

    // Health & Body
    health: ['salud', 'medico', 'hospital', 'enfermedad', 'cuerpo', 'ejercicio', 'mente', 'bienestar', 'egészség', 'orvos'],
    salud: ['health', 'medico', 'hospital', 'medicina', 'bienestar', 'cuerpo'],

    // Nature, Environment & Weather
    nature: ['naturaleza', 'medioambiente', 'bosque', 'montana', 'rio', 'mar', 'playa', 'arbol', 'animal', 'clima', 'tiempo', 'természet', 'erdő'],
    naturaleza: ['nature', 'medioambiente', 'bosque', 'montana', 'rio', 'mar', 'animal', 'clima'],
    weather: ['tiempo', 'clima', 'lluvia', 'sol', 'calor', 'frio', 'nieve', 'viento'],
    clima: ['weather', 'climate', 'tiempo', 'temperatura', 'medioambiente'],

    // Culture, Art & History
    history: ['historia', 'historico', 'pasado', 'siglo', 'antiguo', 'guerra', 'revolucion', 'történelem'],
    historia: ['history', 'historico', 'pasado', 'siglo', 'antiguo', 'cultura', 'memoria'],
    culture: ['cultura', 'tradicion', 'costumbre', 'arte', 'musica', 'literatura', 'fiesta', 'kód', 'kultúra'],
    cultura: ['culture', 'tradicion', 'arte', 'musica', 'literatura', 'costumbre'],
    art: ['arte', 'pintura', 'museo', 'artista', 'cuadro', 'escultura', 'művészet'],
    arte: ['art', 'pintura', 'museo', 'artista', 'escultura'],
    music: ['musica', 'cancion', 'concierto', 'instrumento', 'guitarra', 'zene'],
    musica: ['music', 'cancion', 'concierto', 'instrumento', 'guitarra']
};

function _normSearch(str) {
    if (!str) return '';
    return String(str)
        .toLowerCase()
        .replace(/ł/g, 'l')
        .replace(/ß/g, 'ss')
        .replace(/ø/g, 'o')
        .replace(/đ/g, 'd')
        .replace(/œ/g, 'oe')
        .replace(/æ/g, 'ae')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\w\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function _matchesTerm(haystack, term) {
    if (!haystack || !term) return false;
    const hNorm = _normSearch(haystack);
    const tNorm = _normSearch(term);
    if (!hNorm || !tNorm) return false;

    // For short terms (<= 4 chars, like "red" or "food"), enforce word-boundary matching
    // to avoid substring false positives (e.g. "red" matching inside "ingredientes")
    if (tNorm.length <= 4) {
        const regex = new RegExp(`(^|\\s)${tNorm}(\\s|$)`, 'i');
        return regex.test(hNorm);
    }
    return hNorm.includes(tNorm);
}

// ============================================
// SUBSTACK-STYLE STORY AUDIO PLAYER (Online Google Cloud TTS / Neural)
// ============================================

// Gender-matched Chirp3-HD voice pools a story's characters are assigned
// from, one each, so two characters of the same gender still sound like two
// different people rather than both defaulting to "the male voice". Kept
// separate from tts-worker.js's narrator/vocabulary/instruction/example
// voices so a character never sounds like the narrator or the app itself.
const CHARACTER_VOICE_POOL = {
    male: ['Charon', 'Enceladus', 'Algieba', 'Achird', 'Algenib', 'Alnilam'],
    female: ['Kore', 'Aoede', 'Leda', 'Zephyr', 'Callirrhoe', 'Autonoe']
};

const COMMON_FEMALE_NAMES = new Set([
    'meg', 'anna', 'elena', 'maría', 'maria', 'carmen', 'zsuzsa', 'kati', 'eszter', 'mariann',
    'sofía', 'sofia', 'lucía', 'lucia', 'laura', 'marta', 'julia', 'sara', 'paula', 'clara',
    'rosa', 'dóra', 'dora', 'bogi', 'judit', 'kinga', 'réka', 'reka', 'viki', 'nóra', 'nora',
    'lili', 'zsófi', 'zsofi', 'emma', 'isabel', 'teresa', 'ana', 'eva', 'claudia', 'patricia',
    'andrea', 'monica', 'mónica', 'alicia', 'pilar', 'rocío', 'rocio', 'beatriz', 'cristina',
    'ángela', 'angela', 'valeria', 'camila', 'daniela', 'victoria', 'gabriela', 'martina',
    'katalin', 'erzsébet', 'erzsebet', 'ági', 'agi', 'szilvia', 'anett', 'tünde', 'tunde',
    'enikő', 'eniko', 'virág', 'virag', 'fanni', 'noémi', 'noemi', 'hanna', 'flóra', 'flora'
]);

const COMMON_MALE_NAMES = new Set([
    'carlos', 'károly', 'karoly', 'andrás', 'andras', 'juan', 'pedro', 'tibor', 'dávid', 'david',
    'miguel', 'josé', 'jose', 'manuel', 'alejandro', 'javier', 'daniel', 'luis', 'mateo', 'lucas',
    'bence', 'balázs', 'balazs', 'márk', 'mark', 'péter', 'peter', 'tamás', 'tamas', 'zoltán', 'zoltan',
    'gábor', 'gabor', 'attila', 'lászló', 'laszlo', 'istván', 'istvan', 'ádám', 'adam', 'levente',
    'máté', 'mate', 'zsombor', 'antonio', 'francisco', 'pablo', 'jorge', 'alberto', 'diego', 'raúl',
    'raul', 'enrique', 'sergio', 'fernando', 'mario', 'roberto', 'ángel', 'angel', 'marcos',
    'béla', 'bela', 'jános', 'janos', 'sándor', 'sandor', 'ferenc', 'miklós', 'miklos', 'györgy',
    'gyorgy', 'norbert', 'richárd', 'richard', 'roland', 'viktor', 'barna', 'barnabás', 'kristóf'
]);

function inferCharacterGender(name, speakersMeta, usedGenders) {
    if (speakersMeta && speakersMeta[name] && (speakersMeta[name].gender === 'male' || speakersMeta[name].gender === 'female')) {
        return speakersMeta[name].gender;
    }
    const clean = String(name || '').trim().toLowerCase();
    if (COMMON_FEMALE_NAMES.has(clean)) return 'female';
    if (COMMON_MALE_NAMES.has(clean)) return 'male';

    // Heuristics based on common gendered words
    if (/\b(madre|abuela|chica|mujer|tía|hija|anya|nagymama|lány|nő)\b/i.test(clean)) return 'female';
    if (/\b(padre|abuelo|chico|hombre|tío|hijo|apa|nagypapa|fiú|férfi)\b/i.test(clean)) return 'male';

    // Morphological suffix heuristic
    if (clean.endsWith('a')) return 'female';
    if (clean.endsWith('o')) return 'male';

    // Fallback: alternate between male and female to maximize contrast within a story
    return (usedGenders.female <= usedGenders.male) ? 'female' : 'male';
}

// One voice per named character, assigned once per story so "Meg" keeps the
// same voice in every paragraph. Narrator isn't in story.characters and
// keeps its own fixed voice (tts-worker.js's narrator default) — there's
// only ever one narrator, so it doesn't need a pool.
function assignCharacterVoices(story) {
    const speakers = (story && story.narration && story.narration.speakers) || {};
    const used = { male: 0, female: 0 };
    const assigned = {};
    const genders = {};

    // Collect characters from both story.characters and dialogue paragraphs
    const names = [];
    const seen = new Set();
    const addName = (n) => {
        const trimmed = (n || '').trim();
        if (!trimmed || trimmed === 'Narrator' || seen.has(trimmed)) return;
        seen.add(trimmed);
        names.push(trimmed);
    };

    ((story && story.characters) || []).forEach(addName);
    ((story && story.paragraphs) || []).forEach(p => {
        if (p && p.speaker) addName(p.speaker);
    });

    names.forEach(name => {
        const gender = inferCharacterGender(name, speakers, used);
        const pool = CHARACTER_VOICE_POOL[gender];
        assigned[name] = pool[used[gender] % pool.length];
        genders[name] = gender;
        used[gender]++;
    });

    assigned._genders = genders;
    return assigned;
}

// Scramble multiple-choice options dynamically at render time so that
// authoring-order conventions (e.g. correct answer authored first) do not
// leave the answer predictably in the same position on screen.
function _shuffled(list) {
    const copy = (list || []).slice();
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

const StoryAudioPlayer = {
    story: null,
    paragraphs: [],
    characterVoices: {},
    characterGenders: {},
    currentParaIndex: 0,
    isPlaying: false,
    speed: 1.0,
    speeds: [0.8, 1.0, 1.2, 1.5],
    isOnline: (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') ? navigator.onLine : true,

    init(story, container) {
        this.teardown();
        if (!story || !story.paragraphs || !story.paragraphs.length) return;

        this.story = story;
        this.paragraphs = story.paragraphs;
        this.characterVoices = assignCharacterVoices(story);
        this.characterGenders = (this.characterVoices && this.characterVoices._genders) || {};
        this.currentParaIndex = 0;
        this.speed = 1.0;

        const playerEl = document.getElementById('story-substack-player');
        if (!playerEl) return;

        this.updateOnlineState();

        this._onOnline = () => this.updateOnlineState();
        this._onOffline = () => this.updateOnlineState();
        this._onVisibility = () => {
            if (typeof document !== 'undefined' && document.hidden && this.isPlaying) {
                this.pause();
            }
        };
        window.addEventListener('online', this._onOnline);
        window.addEventListener('offline', this._onOffline);
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('visibilitychange', this._onVisibility);
        }

        const playBtn = document.getElementById('story-audio-play-btn');
        const slider = document.getElementById('story-audio-slider');
        const speedBtn = document.getElementById('story-audio-speed-btn');

        if (speedBtn) {
            speedBtn.textContent = this.speed.toFixed(1) + '×'; speedBtn.setAttribute('aria-label', 'Playback speed ' + speedBtn.textContent);
            speedBtn.onclick = () => {
                const nextIdx = (this.speeds.indexOf(this.speed) + 1) % this.speeds.length;
                this.speed = this.speeds[nextIdx];
                ParlourTTS.setRate(this.speed);
                speedBtn.textContent = this.speed.toFixed(1) + '×'; speedBtn.setAttribute('aria-label', 'Playback speed ' + speedBtn.textContent);
            };
        }

        if (playBtn) {
            playBtn.onclick = () => this.togglePlay();
        }

        if (slider) {
            const targetIdxFromVal = (val) => Math.min(
                this.paragraphs.length - 1,
                Math.max(0, Math.floor((parseFloat(val) / 100) * this.paragraphs.length))
            );
            slider.oninput = (e) => {
                if (e.target.style) e.target.style.setProperty('--p', e.target.value + '%');
                const idx = targetIdxFromVal(e.target.value);
                const curEl = document.getElementById('story-audio-time-cur');
                const remEl = document.getElementById('story-audio-time-rem');
                if (curEl) curEl.textContent = `${idx + 1}/${this.paragraphs.length}`;
                if (remEl) {
                    const rem = this.paragraphs.length - (idx + 1);
                    remEl.textContent = rem > 0 ? `-${rem} left` : 'Done';
                }
            };
            slider.onchange = (e) => {
                this.playParagraph(targetIdxFromVal(e.target.value));
            };
        }

        // Wire paragraph seek buttons
        const root = container || document.getElementById('reader-content');
        if (root) {
            const seekBtns = root.querySelectorAll('.story-para-play-btn');
            seekBtns.forEach(btn => {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    const pIdx = parseInt(btn.getAttribute('data-para-index'), 10);
                    if (!isNaN(pIdx)) {
                        this.playParagraph(pIdx);
                    }
                };
            });
        }

        this.updateProgressUI();
    },

    preloadUpcoming(startIdx) {
        if (typeof ParlourTTS === 'undefined' || !ParlourTTS.preload) return;
        const courseLang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        for (let i = startIdx; i <= startIdx + 1 && i < this.paragraphs.length; i++) {
            const p = this.paragraphs[i];
            if (!p || !p.text) continue;
            const pLang = p.lang || courseLang;
            const spk = p.speaker || 'Narrator';
            const isNarrator = !p.speaker || p.speaker === 'Narrator';
            const charVoice = isNarrator ? undefined : this.characterVoices[spk];
            const charGender = isNarrator ? undefined : (this.characterGenders && this.characterGenders[spk]);
            ParlourTTS.preload({
                text: p.text,
                language: pLang,
                type: isNarrator ? 'story' : 'dialogue',
                character: charVoice,
                gender: charGender
            });
        }
    },

    updateOnlineState() {
        this.isOnline = (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') ? navigator.onLine : true;
        const playerEl = document.getElementById('story-substack-player');
        if (!playerEl) return;
        playerEl.classList.toggle('is-offline', !this.isOnline);
        playerEl.removeAttribute('hidden');
    },

    togglePlay() {
        if (this.isPlaying) {
            this.pause();
        } else {
            this.playParagraph(this.currentParaIndex);
        }
    },

    pause() {
        this.isPlaying = false;
        if (typeof ParlourTTS !== 'undefined') ParlourTTS.stop();
        this.updatePlayBtn();
    },

    async playParagraph(idx) {
        if (idx < 0 || idx >= this.paragraphs.length) {
            this.finish();
            return;
        }

        this.currentParaIndex = idx;
        this.isPlaying = true;
        this.updatePlayBtn();
        this.updateHighlight(idx);
        this.updateProgressUI();

        // Speculatively preload the upcoming paragraph in the background so
        // playback flows seamlessly without an awkward silence between paragraphs
        this.preloadUpcoming(idx + 1);

        const para = this.paragraphs[idx];
        const speakerTag = document.getElementById('ssp-speaker-tag');
        const courseLang = (typeof Lang !== 'undefined') ? Lang.code() : 'es';
        const paraLang = para.lang || courseLang;
        const speaker = para.speaker || 'Narrator';
        const isNarrator = !para.speaker || para.speaker === 'Narrator';
        // Each character's voice was assigned once in init() (gender-matched,
        // distinct per character) — Narrator isn't in that map and falls
        // through to the worker's fixed narrator voice instead.
        const character = isNarrator ? undefined : this.characterVoices[speaker];
        const gender = isNarrator ? undefined : (this.characterGenders && this.characterGenders[speaker]);

        if (speakerTag) {
            const langLabel = paraLang === 'en' ? 'English' : ((typeof Lang !== 'undefined' && typeof Lang.nameFor === 'function') ? (Lang.nameFor(paraLang) || Lang.name()) : (paraLang === 'hu' ? 'Hungarian' : 'Spanish'));
            speakerTag.textContent = `${speaker} (${langLabel})`;
        }

        const text = para.text || '';

        const played = await ParlourTTS.speak({
            text,
            language: paraLang,
            type: isNarrator ? 'story' : 'dialogue',
            character,
            gender,
            speed: this.speed,
            onEnded: () => {
                if (this.isPlaying && this.currentParaIndex === idx) {
                    this.playParagraph(idx + 1);
                }
            }
        });
        if (!this.isPlaying || this.currentParaIndex !== idx) return;

        if (!played) {
            this.finish();
        }
    },

    updateHighlight(idx) {
        document.querySelectorAll('.story-paragraph.is-narrating').forEach(el => el.classList.remove('is-narrating'));
        const activeEl = document.querySelector(`.story-paragraph[data-para-index="${idx}"]`);
        if (activeEl) {
            activeEl.classList.add('is-narrating');
            activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    },

    updateProgressUI() {
        const slider = document.getElementById('story-audio-slider');
        const curEl = document.getElementById('story-audio-time-cur');
        const remEl = document.getElementById('story-audio-time-rem');

        const total = this.paragraphs.length;
        const cur = this.currentParaIndex + 1;

        if (slider) {
            slider.value = total > 1 ? (this.currentParaIndex / (total - 1)) * 100 : 0;
            // The filled part of the bar is drawn from this (see .ssp-slider).
            if (slider.style) slider.style.setProperty('--p', slider.value + '%');
        }
        if (curEl) {
            curEl.textContent = `${cur}/${total}`;
        }
        if (remEl) {
            const rem = total - cur;
            remEl.textContent = rem > 0 ? `-${rem} left` : 'Done';
        }
    },

    updatePlayBtn() {
        const btn = document.getElementById('story-audio-play-btn');
        if (!btn || typeof Art === 'undefined') return;
        btn.innerHTML = Art.icon(this.isPlaying ? 'pause' : 'play');
        btn.setAttribute('aria-label', this.isPlaying ? 'Pause reading' : 'Play reading');
    },

    finish() {
        this.isPlaying = false;
        this.currentParaIndex = 0;
        this.updatePlayBtn();
        document.querySelectorAll('.story-paragraph.is-narrating').forEach(el => el.classList.remove('is-narrating'));
        const speakerTag = document.getElementById('ssp-speaker-tag');
        if (speakerTag) speakerTag.textContent = 'Finished';
        this.updateProgressUI();
    },

    formatTime(sec) {
        const s = Math.floor(sec || 0);
        const m = Math.floor(s / 60);
        const rem = s % 60;
        return m + ':' + (rem < 10 ? '0' : '') + rem;
    },

    seekTo(sec) {
        if (!this.story || !this.story.narration || !this.story.narration.segments) return;
        const seg = this.story.narration.segments.find(s => sec >= s.startTime && sec < s.endTime);
        if (seg && typeof seg.paraIndex === 'number') {
            this.playParagraph(seg.paraIndex);
        }
    },

    teardown() {
        this.pause();
        this.story = null;
        this.paragraphs = [];
        this.characterVoices = {};
        this.characterGenders = {};
        this.currentParaIndex = 0;
        if (this._onOnline) window.removeEventListener('online', this._onOnline);
        if (this._onOffline) window.removeEventListener('offline', this._onOffline);
        if (this._onVisibility && typeof document !== 'undefined' && document.removeEventListener) {
            document.removeEventListener('visibilitychange', this._onVisibility);
            this._onVisibility = null;
        }
    }
};

window.StoryAudioPlayer = StoryAudioPlayer;

window.Reader = {
    showWord: showWord,
    _normSearch: _normSearch,
    _matchesTerm: _matchesTerm,
    _shuffled: _shuffled,
    assignCharacterVoices: assignCharacterVoices,
    inferCharacterGender: inferCharacterGender,
    markStoryRead: markStoryRead,
    getReadStoryIds: getReadStoryIds,
    allStoriesReadInCurrentLevel() {
        if (!this.stories || !this.stories.length) return false;
        const currentLvl = (typeof LearnerPath !== 'undefined' && typeof LearnerPath.currentLevel === 'function')
            ? (LearnerPath.currentLevel() || 'A1').toUpperCase()
            : 'A1';
        const browsable = this.stories.filter(_isBrowsableStory);
        const levelStories = browsable.filter(s => (s.level || '').toUpperCase() === currentLvl);
        if (!levelStories.length) return false;
        const readIds = (typeof getReadStoryIds === 'function') ? getReadStoryIds() : [];
        return levelStories.every(s => readIds.includes(s.id));
    },
    // Resolved on every read rather than captured at load. The course can
    // change after this file runs — startup falls back to the default when
    // the chosen one has no content — and a value frozen here would leave the
    // Library fetching stories from a language the rest of the app has left.
    get storiesBasePath() { return Lang.content('stories/'); },
    stories: [],
    currentStory: null,
    _storyLoadId: 0,

    getComprehension(storyId) {
        if (!storyId) return null;
        try {
            const key = (typeof Lang !== 'undefined' && Lang.key) ? Lang.key('storyComprehension') : 'parlour_storyComprehension';
            const all = JSON.parse(localStorage.getItem(key) || '{}');
            return all[storyId] || null;
        } catch (e) {
            return null;
        }
    },

    saveComprehension(storyId, correct, total) {
        if (!storyId || !total) return;
        try {
            const key = (typeof Lang !== 'undefined' && Lang.key) ? Lang.key('storyComprehension') : 'parlour_storyComprehension';
            const all = JSON.parse(localStorage.getItem(key) || '{}');
            const prev = all[storyId];
            if (!prev || (correct / total) >= (prev.correct / prev.total)) {
                all[storyId] = { correct, total, takenAt: new Date().toISOString() };
                localStorage.setItem(key, JSON.stringify(all));
                if (typeof Sync !== 'undefined' && typeof Sync.scheduleAutoSave === 'function') {
                    Sync.scheduleAutoSave();
                }
            }
        } catch (e) {
            console.warn('Reader: failed to save story comprehension result', e);
        }
    },

    init() {
        this.renderLibrary();
    },

    // The manifest, loaded once. Home asks for it too — it names the next
    // unread story — and it must not depend on the Library having been opened
    // first, which is what reading Reader.stories directly would require.
    // Content caches by path, so this is one fetch however often it is called.
    // The course can change while the fetch is in flight (a ?lang= link
    // switches it during boot; so does the course picker). The
    // language-changed handler clears this.stories, but a late response used
    // to write the old course's list back, so a Hungarian learner was shown
    // Spanish recommendations that 404 on open. A list fetched for a course
    // that is no longer current is dropped and fetched again.
    async ensureStories() {
        if (this.stories.length) return this.stories;
        const course = (typeof Lang !== 'undefined') ? Lang.code() : null;
        const manifest = await Content.manifest('stories');
        if (course && typeof Lang !== 'undefined' && Lang.code() !== course) {
            return this.ensureStories();
        }
        this.stories = (manifest.stories || []).filter(s => !s.hidden);   // hidden tracks (build-manifest.py HIDDEN_TRACKS)
        return this.stories;
    },

    // Scrolls an unfinished story back to where the learner stopped. Runs a
    // frame later because the reading view is only shown (and laid out) at
    // the end of renderStory().
    _restoreReadingPosition(storyId) {
        const saved = storyId && getStoryProgress()[storyId];
        if (!saved || saved.pct < STORY_STARTED_PCT) return;
        requestAnimationFrame(() => {
            const storyBody = document.querySelector('.story-body');
            if (!storyBody) return;
            const rect = storyBody.getBoundingClientRect();
            const maxScroll = Math.max(1, rect.height - window.innerHeight * 0.5);
            window.scrollTo(0, window.scrollY + rect.top + maxScroll * saved.pct / 100);
            if (typeof UI !== 'undefined' && UI.toast) UI.toast('Picked up where you left off', 'info', 2000);
        });
    },

    // With a storyId (Parlour readings, not My Texts), the position is also
    // remembered so the story can be resumed — see setStoryProgress().
    _wireScrollProgress(storyId) {
        let saveTimer = null;
        const onScroll = () => {
            const bar = document.getElementById('story-scroll-bar');
            const storyBody = document.querySelector('.story-body');
            if (!bar || !storyBody) return;
            const rect = storyBody.getBoundingClientRect();
            const total = rect.height;
            const scrolled = Math.max(0, -rect.top);
            const maxScroll = Math.max(1, total - window.innerHeight * 0.5);
            const pct = Math.min(100, Math.max(0, (scrolled / maxScroll) * 100));
            bar.style.width = pct + '%';
            if (storyId && pct >= STORY_STARTED_PCT) {
                clearTimeout(saveTimer);
                saveTimer = setTimeout(() => setStoryProgress(storyId, pct), 400);
            }
        };
        if (window._storyScrollListener) {
            window.removeEventListener('scroll', window._storyScrollListener);
        }
        window._storyScrollListener = onScroll;
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
    },

    async renderLibrary() {
        const libraryEl = document.getElementById('reader-library');
        if (!libraryEl) {
            console.error('Reader: #reader-library not found in DOM');
            return;
        }

        try {
            await this.ensureStories();
            this.buildLibraryUI(libraryEl);

            // Event delegation, attached once — buildLibraryUI() replaces the
            // container's innerHTML on every re-render (e.g. after closing a
            // story or switching courses), so guard against stacking duplicate
            // listeners on #reader-library.
            if (!libraryEl._readerDelegated) {
                libraryEl._readerDelegated = true;
                const self = this;
                libraryEl.addEventListener('click', function(e) {
                    const clearBtn = e.target.closest('#library-search-clear');
                    if (clearBtn) {
                        const input = document.getElementById('library-universal-search');
                        if (input) {
                            input.value = '';
                            input.focus();
                        }
                        self._filterUniversalSearch('', libraryEl);
                        return;
                    }

                    const roomToggle = e.target.closest('[data-room-toggle]');
                    if (roomToggle) {
                        const levelId = roomToggle.getAttribute('data-room-toggle');
                        const body = document.getElementById('reading-room-body-' + levelId);
                        const arrow = document.getElementById('reading-room-arrow-' + levelId);
                        if (!body) return;
                        const nowOpen = body.classList.toggle('hidden') === false;
                        roomToggle.setAttribute('aria-expanded', String(nowOpen));
                        if (arrow) arrow.textContent = nowOpen ? '▼' : '▶';
                        return;
                    }

                    const shelfToggle = e.target.closest('[data-shelf-toggle]');
                    if (shelfToggle) {
                        const shelfId = shelfToggle.getAttribute('data-shelf-toggle');
                        const body = document.getElementById('story-shelf-body-' + shelfId);
                        const arrow = document.getElementById('story-shelf-arrow-' + shelfId);
                        if (!body) return;
                        const nowOpen = body.classList.toggle('hidden') === false;
                        shelfToggle.setAttribute('aria-expanded', String(nowOpen));
                        if (arrow) arrow.textContent = nowOpen ? '▼' : '▶';
                        return;
                    }

                    const recCard = e.target.closest('[data-rec-story]');
                    if (recCard) {
                        const storyId = recCard.getAttribute('data-rec-story');
                        if (storyId) {
                            recCard.classList.add('is-loading');
                            self.loadStory(storyId);
                        }
                        return;
                    }

                    const myTextHit = e.target.closest('[data-search-mytext]');
                    if (myTextHit) {
                        const textId = myTextHit.getAttribute('data-search-mytext');
                        if (textId && typeof Library !== 'undefined' && typeof Library.openFromSearch === 'function') {
                            Library.openFromSearch(textId);
                        }
                        return;
                    }

                    const card = e.target.closest('.story-card');
                    if (!card) return;
                    const storyId = card.getAttribute('data-story-id');
                    if (storyId) {
                        card.classList.add('is-loading');
                        self.loadStory(storyId);
                    }
                });

                libraryEl.addEventListener('input', function(e) {
                    const universalInput = e.target.closest('#library-universal-search');
                    if (universalInput) {
                        self._filterUniversalSearch(universalInput.value, libraryEl);
                    }
                });
            }
        } catch (e) {
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            libraryEl.innerHTML = '<p class="text-muted">' +
                (offline ? 'You are offline. Connect to load the Library.' : 'Could not load stories right now. Please try again.') +
                '</p>';
            console.error('Reader: failed to load manifest', e);
        }
    },

    _filterUniversalSearch(query, libraryEl) {
        const q = (query || '').trim().toLowerCase();
        const clearBtn = document.getElementById('library-search-clear');
        const summary = document.getElementById('library-search-summary');
        const extraEl = document.getElementById('library-search-extra');
        if (clearBtn) clearBtn.classList.toggle('hidden', !q);

        libraryEl.querySelectorAll('.lib-recs-container, .lib-continue').forEach(el => {
            el.classList.toggle('hidden', !!q);
        });

        const rooms = libraryEl.querySelectorAll('.reading-room');

        if (!q) {
            if (summary) {
                summary.classList.add('hidden');
                summary.innerHTML = '';
            }
            if (extraEl) {
                extraEl.classList.add('hidden');
                extraEl.innerHTML = '';
            }
            rooms.forEach(room => {
                room.classList.remove('hidden');
                const roomToggle = room.querySelector('[data-room-toggle]');
                const levelId = roomToggle ? roomToggle.getAttribute('data-room-toggle') : null;
                const body = levelId ? document.getElementById('reading-room-body-' + levelId) : null;
                const arrow = levelId ? document.getElementById('reading-room-arrow-' + levelId) : null;
                // Back to the initial view: only the learner's own level open.
                const open = room.hasAttribute('data-default-open');
                if (body) body.classList.toggle('hidden', !open);
                if (roomToggle) roomToggle.setAttribute('aria-expanded', String(open));
                if (arrow) arrow.textContent = open ? '▼' : '▶';

                room.querySelectorAll('.story-shelf').forEach(shelf => shelf.classList.remove('hidden'));
                room.querySelectorAll('.story-card').forEach(card => {
                    card.classList.remove('hidden');
                    const matchTag = card.querySelector('.story-card-topic-match');
                    if (matchTag) matchTag.remove();
                });
            });
            return;
        }

        const qNorm = _normSearch(q);
        const searchTerms = new Set([qNorm]);
        if (BILINGUAL_TOPIC_SYNONYMS[q]) {
            BILINGUAL_TOPIC_SYNONYMS[q].forEach(syn => searchTerms.add(_normSearch(syn)));
        }
        if (BILINGUAL_TOPIC_SYNONYMS[qNorm]) {
            BILINGUAL_TOPIC_SYNONYMS[qNorm].forEach(syn => searchTerms.add(_normSearch(syn)));
        }
        for (const [k, v] of Object.entries(BILINGUAL_TOPIC_SYNONYMS)) {
            const kNorm = _normSearch(k);
            if (kNorm === qNorm || v.some(syn => _normSearch(syn) === qNorm)) {
                searchTerms.add(kNorm);
                v.forEach(syn => searchTerms.add(_normSearch(syn)));
            }
        }

        const self = this;
        let matchCount = 0;
        rooms.forEach(room => {
            let roomMatches = 0;
            room.querySelectorAll('.story-shelf').forEach(shelf => {
                let shelfMatches = 0;
                shelf.querySelectorAll('.story-card').forEach(card => {
                    const storyId = card.getAttribute('data-story-id');
                    const story = self.stories ? self.stories.find(s => s.id === storyId) : null;

                    let isMatch = false;
                    let matchTagText = null;

                    if (story) {
                        const titleNorm = _normSearch(story.title);
                        const authorNorm = _normSearch(story.author);
                        const levelNorm = _normSearch(story.level);
                        const unitNorm = story.unit ? _normSearch(story.unit.title) : '';
                        const summaryNorm = _normSearch(story.summary);

                        // 1. Direct title/author/level match
                        if (titleNorm.includes(qNorm)) {
                            isMatch = true;
                        } else if (authorNorm && authorNorm.includes(qNorm)) {
                            isMatch = true;
                        } else if (levelNorm === qNorm) {
                            isMatch = true;
                        } else if (unitNorm && unitNorm.includes(qNorm)) {
                            isMatch = true;
                            matchTagText = 'Unit topic';
                        } else {
                            // 2. Topic tags / vocabulary topics
                            const topicsList = (story.topics || []);
                            for (const tp of topicsList) {
                                const tpNorm = _normSearch(tp);
                                for (const term of searchTerms) {
                                    if (_matchesTerm(tpNorm, term)) {
                                        isMatch = true;
                                        matchTagText = 'Topic match';
                                        break;
                                    }
                                }
                                if (isMatch) break;
                            }

                            // 3. Story summary match
                            if (!isMatch && summaryNorm) {
                                for (const term of searchTerms) {
                                    if (_matchesTerm(summaryNorm, term)) {
                                        isMatch = true;
                                        matchTagText = 'Topic match';
                                        break;
                                    }
                                }
                            }

                            // 4. Keywords match from story text
                            if (!isMatch && story.keywords && story.keywords.length) {
                                for (const kw of story.keywords) {
                                    const kwNorm = _normSearch(kw);
                                    for (const term of searchTerms) {
                                        if (_matchesTerm(kwNorm, term)) {
                                            isMatch = true;
                                            matchTagText = 'Topic match';
                                            break;
                                        }
                                    }
                                    if (isMatch) break;
                                }
                            }
                        }
                    } else {
                        // Fallback to DOM attributes
                        const title = card.getAttribute('data-title') || '';
                        const author = card.getAttribute('data-author') || '';
                        const level = card.getAttribute('data-level') || '';
                        isMatch = title.includes(q) || author.includes(q) || level === q;
                    }

                    card.classList.toggle('hidden', !isMatch);
                    const existingTag = card.querySelector('.story-card-topic-match');
                    if (isMatch && matchTagText) {
                        if (!existingTag) {
                            const newTag = document.createElement('span');
                            newTag.className = 'story-card-topic-match';
                            newTag.textContent = matchTagText;
                            const target = card.querySelector('.story-card-meta') || card;
                            target.appendChild(newTag);
                        } else {
                            existingTag.textContent = matchTagText;
                        }
                    } else if (existingTag) {
                        existingTag.remove();
                    }

                    if (isMatch) {
                        shelfMatches++;
                        roomMatches++;
                        matchCount++;
                    }
                });
                shelf.classList.toggle('hidden', shelfMatches === 0);
                if (shelfMatches > 0) {
                    const shelfToggle = shelf.querySelector('[data-shelf-toggle]');
                    const shelfId = shelfToggle ? shelfToggle.getAttribute('data-shelf-toggle') : null;
                    const shelfBody = shelfId ? document.getElementById('story-shelf-body-' + shelfId) : null;
                    const shelfArrow = shelfId ? document.getElementById('story-shelf-arrow-' + shelfId) : null;
                    if (shelfBody) shelfBody.classList.remove('hidden');
                    if (shelfToggle) shelfToggle.setAttribute('aria-expanded', 'true');
                    if (shelfArrow) shelfArrow.textContent = '▼';
                }
            });

            const roomHasMatches = roomMatches > 0;
            room.classList.toggle('hidden', !roomHasMatches);

            if (roomHasMatches) {
                const roomToggle = room.querySelector('[data-room-toggle]');
                const levelId = roomToggle ? roomToggle.getAttribute('data-room-toggle') : null;
                const body = levelId ? document.getElementById('reading-room-body-' + levelId) : null;
                const arrow = levelId ? document.getElementById('reading-room-arrow-' + levelId) : null;
                if (body) body.classList.remove('hidden');
                if (roomToggle) roomToggle.setAttribute('aria-expanded', 'true');
                if (arrow) arrow.textContent = '▼';
            }
        });

        // Also surface matching personal books/texts from My Texts
        let myTextMatches = [];
        if (typeof Library !== 'undefined' && typeof Library.searchMyTexts === 'function') {
            myTextMatches = Library.searchMyTexts(qNorm);
        }
        if (extraEl) {
            if (myTextMatches.length > 0) {
                extraEl.classList.remove('hidden');
                extraEl.innerHTML =
                    '<div class="lib-search-mytexts">' +
                        '<h4 class="story-shelf-title">My Texts <span class="story-shelf-count">(' + myTextMatches.length + ')</span></h4>' +
                        '<div class="lt-list">' +
                            myTextMatches.map(t => {
                                const chCount = (Array.isArray(t.chapters) && t.chapters.length) ? t.chapters.length : 1;
                                const meta = [t.author, chCount > 1 ? chCount + ' chapters' : null, t.analysis && t.analysis.level].filter(Boolean).join(' · ');
                                return '<button type="button" class="lt-card-main lib-search-mytext-hit" data-search-mytext="' + self.escapeHtml(t.id) + '">' +
                                    '<span class="lt-card-title">' + self.escapeHtml(t.title) + '</span>' +
                                    (meta ? '<span class="lt-card-meta">' + self.escapeHtml(meta) + '</span>' : '') +
                                '</button>';
                            }).join('') +
                        '</div>' +
                    '</div>';
            } else {
                extraEl.classList.add('hidden');
                extraEl.innerHTML = '';
            }
        }
        matchCount += myTextMatches.length;

        if (summary) {
            summary.classList.remove('hidden');
            if (matchCount > 0) {
                summary.innerHTML = `<p class="library-search-count">Found <strong>${matchCount}</strong> reading${matchCount === 1 ? '' : 's'} matching "${this.escapeHtml(query)}"</p>`;
            } else {
                summary.innerHTML = `<p class="library-search-empty">No stories or books matching "${this.escapeHtml(query)}". Try another topic, word, or author.</p>`;
            }
        }
    },

    getRecommendations() {
        if (!this.stories || !this.stories.length) return null;

        const readIds = (typeof getReadStoryIds === 'function') ? getReadStoryIds() : [];
        const browsable = this.stories.filter(_isBrowsableStory);
        if (!browsable.length) return null;

        const currentLvl = (typeof LearnerPath !== 'undefined' && typeof LearnerPath.currentLevel === 'function')
            ? (LearnerPath.currentLevel() || 'A1').toUpperCase()
            : 'A1';

        const unread = browsable.filter(s => !readIds.includes(s.id));
        const pool = unread.length > 0 ? unread : browsable;

        const currentLevelStories = browsable.filter(s => (s.level || '').toUpperCase() === currentLvl);
        const unreadInCurrentLevel = currentLevelStories.filter(s => !readIds.includes(s.id));
        const allLevelRead = currentLevelStories.length > 0 && unreadInCurrentLevel.length === 0;

        // 1. SELECT COMFORTABLE READ (i + 0, fluency, completed units or accessible consolidation)
        let comfortable = null;
        let comfortableReason = '';
        let isReRead = false;

        if (allLevelRead) {
            // Learner has completed every story at their current level — recommend a re-read / listen-through
            // for fluency rather than prematurely jumping ahead.
            comfortable = currentLevelStories.slice().sort((a, b) => (a.estimatedMinutes || 3) - (b.estimatedMinutes || 3))[0];
            comfortableReason = 'Re-read for fluency and listening practice · Re-reads count toward your daily streak';
            isReRead = true;
        } else {
            // Priority 1A: An unread story with withinReach (unit just completed!)
            const withinReachStory = pool.find(s => this.isStoryWithinReach(s, readIds));
            if (withinReachStory) {
                comfortable = withinReachStory;
                comfortableReason = withinReachStory.unit && withinReachStory.unit.title
                    ? `Builds on your completed "${withinReachStory.unit.title}" unit`
                    : 'Consolidates vocabulary and patterns from your completed lessons';
            }

            // Priority 1B: An unread story in the current level from a lower/equal unit
            if (!comfortable) {
                const unreadCurrent = pool.filter(s => (s.level || '').toUpperCase() === currentLvl);
                // Prefer carrying on a series the learner has already started.
                const nextInSeries = unreadCurrent.find(s => /^Next in /.test(this._specificReason(s, readIds) || ''));
                if (nextInSeries) {
                    comfortable = nextInSeries;
                } else if (unreadCurrent.length > 0) {
                    // Prefer shorter duration (2-4 min)
                    comfortable = unreadCurrent.slice().sort((a, b) => (a.estimatedMinutes || 3) - (b.estimatedMinutes || 3))[0];
                    comfortableReason = `Reinforces ${currentLvl} vocabulary at a comfortable pace`;
                }
            }

            // Priority 1C: If learner is in A2/B1/etc., look at previous level
            if (!comfortable) {
                const lvlIdx = CEFR_LEVELS.indexOf(currentLvl);
                if (lvlIdx > 0) {
                    const prevLvl = CEFR_LEVELS[lvlIdx - 1];
                    const prevLevelStories = pool.filter(s => (s.level || '').toUpperCase() === prevLvl);
                    if (prevLevelStories.length > 0) {
                        comfortable = prevLevelStories[0];
                        comfortableReason = `Smooth, confidence-building consolidation in ${prevLvl}`;
                    }
                }
            }

            // Fallback for comfortable
            if (!comfortable) {
                comfortable = pool[0];
                comfortableReason = 'Accessible reading practice tailored for your level';
            }
        }

        // 2. SELECT CHALLENGING READ (i + 1, stretch vocabulary, literary or upper level)
        let challenging = null;
        let challengingReason = '';

        const remainingPool = pool.filter(s => s.id !== comfortable.id);
        const searchPool = remainingPool.length > 0 ? remainingPool : browsable;

        // Target level: next level if available, or current level
        const lvlIdx = CEFR_LEVELS.indexOf(currentLvl);
        const nextLvl = (lvlIdx >= 0 && lvlIdx < CEFR_LEVELS.length - 1) ? CEFR_LEVELS[lvlIdx + 1] : currentLvl;

        // Priority 2A: Unread story in next level (e.g. A2 if learner is A1)
        if (nextLvl !== currentLvl) {
            const nextLvlStories = searchPool.filter(s => (s.level || '').toUpperCase() === nextLvl);
            if (nextLvlStories.length > 0) {
                challenging = nextLvlStories[0];
                challengingReason = `Step up into ${nextLvl} with stretch vocabulary and new sentence structures`;
            }
        }

        // Priority 2B: Classics or longer world stories (>= 5 min) in current level
        if (!challenging) {
            const richStories = searchPool.filter(s => (s.level || '').toUpperCase() === currentLvl && (s.type === 'classics' || (s.estimatedMinutes || 0) >= 5));
            if (richStories.length > 0) {
                challenging = richStories[0];
                challengingReason = `Deeper authentic narrative with richer sentence structures`;
            }
        }

        // Priority 2C: Longest unread story
        if (!challenging) {
            challenging = searchPool.slice().sort((a, b) => (b.estimatedMinutes || 3) - (a.estimatedMinutes || 3))[0];
            challengingReason = `Expands your lexical range and reading stamina`;
        }

        if (!challenging) {
            challenging = comfortable;
            challengingReason = 'Stretch your comprehension with authentic reading';
        }

        // A concrete reason beats a generic one. The "within reach" reason
        // (names the unit just finished) is already concrete, so it stays.
        if (!allLevelRead) {
            const withinReachStory = pool.find(s => this.isStoryWithinReach(s, readIds));
            if (!withinReachStory || comfortable !== withinReachStory) {
                comfortableReason = this._specificReason(comfortable, readIds) || comfortableReason;
            }
        }
        challengingReason = this._specificReason(challenging, readIds) || challengingReason;

        return {
            comfortable: {
                story: comfortable,
                reason: comfortableReason,
                isReRead: isReRead || readIds.includes(comfortable.id)
            },
            challenging: {
                story: challenging,
                reason: challengingReason
            }
        };
    },

    // The series a story belongs to — its level's Original shelf or track
    // shelf, read in order — with a display name; null for other shelves.
    _seriesOf(story) {
        const key = _trackShelfKey(story) || (story.type === 'original' ? 'original' : null);
        if (!key) return null;
        const stories = this.stories
            .filter(s => _isBrowsableStory(s) && s.level === story.level && (_trackShelfKey(s) || s.type) === key)
            .sort(_shelfComparator(key));
        const name = key === 'original'
            ? story.level + ' story series'
            : (TRACK_SHELF_LABELS[key.replace('track-', '')] || 'this') + ' series';
        return { key: key, name: name, stories: stories };
    },

    // The first unread part after this one in its series, or null.
    _nextInSeries(story, readIds) {
        const series = this._seriesOf(story);
        if (!series) return null;
        const idx = series.stories.findIndex(s => s.id === story.id);
        const next = series.stories.slice(idx + 1).find(s => !readIds.includes(s.id));
        return next ? { story: next, seriesName: series.name } : null;
    },

    // "Next in the Latin America series" when the learner has started that
    // shelf and this is its first unread part; "Adapted from <work> by
    // <author>" for a classic; otherwise null (caller keeps its own reason).
    // How a classic relates to its source: an adaptation of the work, an
    // original text on its themes (`inspired`), or an original text about
    // the author or the work (`about`, e.g. an essay on Bibó's ideas).
    _sourceVerb(story) {
        if (story.about) return 'About ';
        return story.inspired ? 'Inspired by ' : 'Adapted from ';
    },

    _specificReason(story, readIds) {
        const series = this._seriesOf(story);
        if (series) {
            const started = series.stories.some(s => readIds.includes(s.id));
            const nextUnread = series.stories.find(s => !readIds.includes(s.id));
            if (started && nextUnread && nextUnread.id === story.id) {
                return 'Next in the ' + series.name;
            }
        }
        if (story.author) {
            return this._sourceVerb(story) + (story.work ? story.work + ' by ' : '') + story.author;
        }
        return null;
    },

    buildRecommendationsHtml() {
        const recs = this.getRecommendations();
        if (!recs || !recs.comfortable || !recs.challenging) return '';

        const comf = recs.comfortable.story;
        const comfReason = recs.comfortable.reason;
        const chall = recs.challenging.story;
        const challReason = recs.challenging.reason;

        const comfMin = comf.estimatedMinutes ? `${comf.estimatedMinutes} min` : '';
        const challMin = chall.estimatedMinutes ? `${chall.estimatedMinutes} min` : '';

        const isComfReRead = !!(recs.comfortable && recs.comfortable.isReRead);
        const comfBadge = isComfReRead ? 'Re-read · Fluency' : 'Comfortable Read';
        const comfBtnText = isComfReRead ? 'Re-read story →' : 'Read Now →';

        return `
            <div class="lib-recs-container">
                <div class="lib-recs-header">
                    <h3 class="lib-recs-heading">Recommended For You</h3>
                    <span class="lib-recs-sub">Personalized based on your learning journey</span>
                </div>
                <div class="lib-recs-grid">
                    <div class="lib-rec-card lib-rec-comfortable" data-rec-story="${this.escapeHtml(comf.id)}">
                        <div class="lib-rec-top">
                            <span class="lib-rec-badge badge-comfortable">${this.escapeHtml(comfBadge)}</span>
                            <span class="lib-rec-meta">${this.escapeHtml(comf.level || '')}${comfMin ? ' · ' + comfMin : ''}</span>
                        </div>
                        <h4 class="lib-rec-title">${this.escapeHtml(comf.title)}</h4>
                        <p class="lib-rec-reason">${this.escapeHtml(comfReason)}</p>
                        <div class="lib-rec-action">
                            <button type="button" class="vbtn vbtn-primary lib-rec-btn" data-rec-story="${this.escapeHtml(comf.id)}">
                                ${this.escapeHtml(comfBtnText)}
                            </button>
                        </div>
                    </div>

                    <div class="lib-rec-card lib-rec-challenging" data-rec-story="${this.escapeHtml(chall.id)}">
                        <div class="lib-rec-top">
                            <span class="lib-rec-badge badge-challenging">Challenging Read</span>
                            <span class="lib-rec-meta">${this.escapeHtml(chall.level || '')}${challMin ? ' · ' + challMin : ''}</span>
                        </div>
                        <h4 class="lib-rec-title">${this.escapeHtml(chall.title)}</h4>
                        <p class="lib-rec-reason">${this.escapeHtml(challReason)}</p>
                        <div class="lib-rec-action">
                            <button type="button" class="vbtn vbtn-secondary lib-rec-btn" data-rec-story="${this.escapeHtml(chall.id)}">
                                Read Now →
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    buildLibraryUI(container) {
        const self = this;
        const readIds = getReadStoryIds();

        // Each CEFR level is a "reading room" — a collapsible top-level section.
        const byLevel = {};
        this.stories.forEach(function(s) {
            const level = s.level || 'Unknown';
            if (!byLevel[level]) byLevel[level] = [];
            byLevel[level].push(s);
        });

        // Any level present in the data but outside the known CEFR set
        // (shouldn't normally happen) still gets shown, appended at the end.
        const extraLevels = Object.keys(byLevel).filter(l => !CEFR_LEVELS.includes(l)).sort();
        const levels = CEFR_LEVELS.concat(extraLevels);
        const currentLevel = (typeof LearnerPath !== 'undefined' && typeof LearnerPath.currentLevel === 'function')
            ? (LearnerPath.currentLevel() || 'A1').toUpperCase()
            : 'A1';

        // Read once per render; the cards and the Continue row both use them.
        this._progress = getStoryProgress();
        this._familiarLemmas = this._buildFamiliarSet();

        const recsHtml = self.buildRecommendationsHtml();

        let html = self.buildContinueReadingHtml(readIds) + recsHtml + `
            <div class="library-search-bar">
                <div class="library-search-wrap">
                    <span class="library-search-icon" aria-hidden="true">${typeof Art !== 'undefined' ? Art.icon('decks') : ''}</span>
                    <input type="search" id="library-universal-search" class="library-search-input"
                           placeholder="Search stories, books, topics, authors…"
                           autocomplete="off" autocapitalize="off" spellcheck="false"
                           aria-label="Search stories and books">
                    <button type="button" id="library-search-clear" class="library-search-clear hidden" aria-label="Clear search">×</button>
                </div>
                <div id="library-search-summary" class="library-search-summary hidden"></div>
                <div id="library-search-extra" class="library-search-extra hidden"></div>
            </div>
        `;

        levels.forEach(function(level) {
            // Fragments (see _isBrowsableStory) are excluded up front so
            // every count, shelf, and the room/read tally below all agree —
            // a fragment's own read-state still gets set (finishing a
            // lesson's embedded segment marks it read the normal way), it's
            // only browsing it directly from the Library that's hidden.
            const roomStories = (byLevel[level] || []).filter(_isBrowsableStory);
            const readCount = roomStories.filter(s => readIds.includes(s.id)).length;
            const levelId = level.toLowerCase().replace(/[^a-z0-9]/g, '-');

            // Rooms start collapsed — fifty story cards across five levels is
            // a wall to scroll past before you reach the one you want —
            // except the learner's own level, which is where they'll look.
            const isHere = level === currentLevel && roomStories.length > 0;
            const countText = !roomStories.length
                ? 'Coming soon'
                : readCount + ' / ' + roomStories.length + ' read' + (isHere ? ' · you’re here' : '');
            html += '<div class="reading-room' + (roomStories.length ? '' : ' is-empty') + '"' +
                    (isHere ? ' data-default-open' : '') + '>' +
                '<button type="button" class="reading-room-header" data-room-toggle="' + levelId + '" aria-expanded="' + isHere + '">' +
                    ((typeof Art !== 'undefined' && Art.levelMark) ? Art.levelMark(level, isHere ? 'now' : 'todo', 'reading-room-mark') : '') +
                    '<div class="reading-room-head-text">' +
                        '<h3 class="reading-room-title">' + self.escapeHtml(level) + '</h3>' +
                        '<span class="reading-room-count">' + countText + '</span>' +
                    '</div>' +
                    '<span class="reading-room-arrow" id="reading-room-arrow-' + levelId + '">' + (isHere ? '▼' : '▶') + '</span>' +
                '</button>' +
                '<div class="reading-room-body' + (isHere ? '' : ' hidden') + '" id="reading-room-body-' + levelId + '">';

            if (!roomStories.length) {
                html += '<p class="text-muted reading-room-empty">No stories at this level yet.</p>';
            } else {
                // Within a room, stories are always split into shelves by type
                // (original / classics / world) — whichever are available.
                // A dual-track level's non-core track (ES B1 "latam", HU B1
                // "citizenship") is stored as type 'world' but is a course of
                // its own, so it gets its own shelf keyed by the track.
                const shelfKeyOf = s => _trackShelfKey(s) || s.type || s.source || 'original';
                const types = Array.from(new Set(roomStories.map(shelfKeyOf))).sort((a, b) => _shelfRank(a) - _shelfRank(b));

                types.forEach(function(type) {
                    const group = roomStories.filter(s => shelfKeyOf(s) === type).sort(_shelfComparator(type));
                    const shelfId = levelId + '-' + type;
                    // A series shelf (Original, the track) shows how far
                    // through it the learner is, once they've started it.
                    const isSeries = type === 'original' || type.indexOf('track-') === 0;
                    const shelfRead = group.filter(s => readIds.includes(s.id)).length;
                    const shelfCount = isSeries && shelfRead
                        ? shelfRead + ' / ' + group.length + ' read'
                        : String(group.length);
                    // Shelves start expanded (unlike rooms) — opening a room
                    // is already the deliberate step that says "let me look
                    // in here"; collapsing is for putting away a shelf you've
                    // decided you don't want, not the default first view.
                    html += '<div class="story-shelf">' +
                        '<button type="button" class="story-shelf-header" data-shelf-toggle="' + shelfId + '" aria-expanded="true">' +
                            '<h4 class="story-shelf-title">' +
                                self.escapeHtml(STORY_TYPE_LABELS[type] || TRACK_SHELF_LABELS[type.replace('track-', '')] || type) +
                                ' <span class="story-shelf-count">(' + shelfCount + ')</span>' +
                            '</h4>' +
                            '<span class="story-shelf-arrow" id="story-shelf-arrow-' + shelfId + '">▼</span>' +
                        '</button>' +
                        '<div class="story-shelf-body" id="story-shelf-body-' + shelfId + '">' +
                            '<div class="story-grid" data-room="' + levelId + '">' +
                                group.map(story => self.buildStoryCardHtml(story, readIds, type.indexOf('track-') === 0)).join('') +
                            '</div>' +
                        '</div>' +
                    '</div>';
                });
            }

            html += '</div></div>';
        });

        container.innerHTML = html;
        this._fillFamiliarity(container);
        this.showGuideNotes();
    },

    // My Texts, once the learner reads enough to want texts of their own.
    // Also called from showTab(), since walking into the Library doesn't
    // rebuild the shelves.
    showGuideNotes() {
        if (typeof Guide === 'undefined') return;
        const myTextsTab = document.querySelector('#lib-subnav [data-lib-tab="mytexts"]');
        if (!myTextsTab || myTextsTab.classList.contains('active')) return;
        const level = (typeof LearnerPath !== 'undefined' && typeof LearnerPath.currentLevel === 'function')
            ? (LearnerPath.currentLevel() || 'A1').toUpperCase()
            : 'A1';
        if (getReadStoryIds().length < 5 && level === 'A1') return;
        Guide.note('library-mytexts', myTextsTab,
            'Import an EPUB, Word doc, or text file — or paste anything in — and look up words the same way.');
    },

    // ---- Familiarity ("62% familiar" on story cards) ----

    // Words the learner already has standing with: an SRS card reviewed at
    // least once (the same threshold as the reader's word colours and My
    // Texts' analysis) or a word marked known. Null for a learner with none
    // yet, so a brand-new learner doesn't see "0% familiar" on every card.
    _buildFamiliarSet() {
        const set = new Set();
        if (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) {
            srsDeck.forEach(c => { if ((c.reviews || 0) >= 1) set.add((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(c) : c.spanish); });
        }
        if (typeof knownWords !== 'undefined' && Array.isArray(knownWords)) {
            knownWords.forEach(w => set.add((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(w) : w.spanish));
        }
        return set.size ? set : null;
    },

    // { storyId: [lemma, ...] } per course. The lemmas come from the story
    // file, not the learner, so they're cached across sessions; only the
    // percentage is recomputed (against the current deck) on each render.
    _lemmaCache() {
        const key = Lang.key('storyLemmas');
        if (this._lemmaCacheKey !== key) {
            let cache = {};
            try { cache = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) {}
            if (cache.v !== STORY_LEMMA_CACHE_VERSION) cache = { v: STORY_LEMMA_CACHE_VERSION };
            this._lemmaCacheData = cache;
            this._lemmaCacheKey = key;
        }
        return this._lemmaCacheData;
    },

    // A story's content-word lemmas — nouns, verbs, adjectives, adverbs, as
    // in the end-of-story word review. Function words ("el", "de") are never
    // deck items, so counting them would pin every story's figure low.
    async _storyLemmas(meta) {
        const cache = this._lemmaCache();
        if (cache[meta.id]) return cache[meta.id];
        if (typeof Library === 'undefined' || !Library.analyseText) return null;
        if (typeof Lexicon !== 'undefined' && !Lexicon.isLoaded()) await Lexicon.load();
        const story = await Content.story(meta.path);
        const lemmas = Library.analyseText(this.storyPlainText(story)).lemmas
            .filter(w => this.CONTENT_POS[w.pos])
            .map(w => w.lemma);
        cache[meta.id] = lemmas;
        try { localStorage.setItem(this._lemmaCacheKey, JSON.stringify(cache)); } catch (e) {}
        return lemmas;
    },

    _familiarText(lemmas) {
        if (!lemmas || !lemmas.length || !this._familiarLemmas) return '';
        const known = lemmas.filter(l => this._familiarLemmas.has(l)).length;
        return Math.round((known / lemmas.length) * 100) + '% familiar';
    },

    // Cached stories get their figure straight away. The rest are worked out
    // only as their cards scroll into view, one story at a time — a phone
    // shouldn't fetch a whole level's stories just because the Library opened
    // (cards in closed rooms aren't visible, so they wait until it's opened).
    _fillFamiliarity(container) {
        if (this._familiarObserver) this._familiarObserver.disconnect();
        this._familiarObserver = null;
        if (!this._familiarLemmas) return;

        const cache = this._lemmaCache();
        const pending = [];
        container.querySelectorAll('[data-familiar-for]').forEach(el => {
            const id = el.getAttribute('data-familiar-for');
            if (cache[id]) el.textContent = this._familiarText(cache[id]);
            else pending.push(el);
        });
        if (!pending.length || typeof IntersectionObserver === 'undefined') return;

        const self = this;
        const queue = [];
        let running = false;
        const pump = async function() {
            if (running) return;
            running = true;
            while (queue.length) {
                const el = queue.shift();
                const meta = self.stories.find(s => s.id === el.getAttribute('data-familiar-for'));
                try {
                    const lemmas = meta ? await self._storyLemmas(meta) : null;
                    if (el.isConnected) el.textContent = self._familiarText(lemmas);
                } catch (e) {
                    // No figure for this card; the rest of the card is unaffected.
                }
            }
            running = false;
        };
        const io = new IntersectionObserver(function(entries) {
            entries.forEach(function(entry) {
                if (!entry.isIntersecting) return;
                io.unobserve(entry.target);
                const slot = entry.target.querySelector('[data-familiar-for]');
                if (slot) queue.push(slot);
            });
            pump();
        }, { rootMargin: '200px' });
        // The card, not the (empty, so hidden) figure slot, is what scrolls
        // into view.
        pending.forEach(el => io.observe(el.closest('.story-card') || el));
        this._familiarObserver = io;
    },

    // Up to three unfinished stories, most recently read first.
    buildContinueReadingHtml(readIds) {
        const progress = this._progress || {};
        const items = Object.keys(progress)
            .map(id => ({ story: this.stories.find(s => s.id === id), p: progress[id] }))
            .filter(x => x.story && !readIds.includes(x.story.id) && x.p.pct >= STORY_STARTED_PCT)
            .sort((a, b) => b.p.at - a.p.at)
            .slice(0, 3);
        if (!items.length) return '';

        const self = this;
        return '<div class="lib-continue">' +
            '<h3 class="lib-recs-heading">Continue Reading</h3>' +
            '<div class="lib-continue-list">' +
                items.map(function(x) {
                    const s = x.story;
                    const shelf = _trackShelfKey(s)
                        ? TRACK_SHELF_LABELS[_trackShelfKey(s).replace('track-', '')] + (s.unit && s.unit.label ? ' ' + s.unit.label : '')
                        : (STORY_TYPE_LABELS[s.type] || '');
                    return '<button type="button" class="lib-continue-item" data-rec-story="' + self.escapeHtml(s.id) + '">' +
                        '<span class="lib-continue-title">' + self.escapeHtml(s.title) + '</span>' +
                        '<span class="lib-continue-meta">' + self.escapeHtml(s.level + (shelf ? ' · ' + shelf : '')) + ' · ' + x.p.pct + '%</span>' +
                        '<span class="lib-continue-bar" aria-hidden="true"><span style="width:' + x.p.pct + '%"></span></span>' +
                    '</button>';
                }).join('') +
            '</div>' +
        '</div>';
    },

    isStoryWithinReach(story, readIds) {
        if (!story || (readIds && readIds.includes(story.id))) return false;
        const progress = (typeof getProgress === 'function') ? getProgress() : {};
        if (story.unit && story.unit.id) {
            const data = window._curriculumData;
            if (data && data.levels) {
                for (const lvl of Object.keys(data.levels)) {
                    const unit = (data.levels[lvl].units || []).find(u => u.id === story.unit.id);
                    if (unit && unit.lessons && unit.lessons.length > 0) {
                        return unit.lessons.every(l => progress[l.id]);
                    }
                }
            }
        }
        return false;
    },

    buildStoryCardHtml(story, readIds, inSeries) {
        const isRead = readIds.includes(story.id);
        const withinReach = this.isStoryWithinReach(story, readIds);
        // The cover is generated from the story id (Art.unitMark), so a story
        // always gets the same picture; its accent is green once read and
        // vermilion while it is under way.
        const savedPct = (this._progress || {})[story.id];
        const coverState = isRead ? 'done'
            : (savedPct && savedPct.pct >= STORY_STARTED_PCT ? 'now' : 'todo');
        const art = (typeof Art !== 'undefined' && Art.unitMark)
            ? Art.unitMark(story.id, coverState, 'story-card-cover-icon')
            : ((typeof pathArt === 'function') ? pathArt(coverArtIndexFor(story.id), 'story-card-cover-icon') : '');
        // The card already sits inside its level's room, so the level itself
        // isn't repeated here. A track reading is one part of a series, so it
        // shows its part number and the unit it belongs to; a classic shows
        // who wrote the original.
        const saved = (this._progress || {})[story.id];
        const inProgress = !isRead && saved && saved.pct >= STORY_STARTED_PCT ? saved : null;
        const seriesNo = inSeries && story.unit && story.unit.label;
        const subtitle = inSeries && story.unit && story.unit.title
            ? story.unit.title
            : (story.author || '');

        const comp = this.getComprehension(story.id);
        const compBadge = comp ? '<span class="story-card-comp-badge" title="Quiz: ' + comp.correct + '/' + comp.total + '">Quiz ' + comp.correct + '/' + comp.total + ' ✓</span>' : '';

        return '<button type="button" class="story-card" data-story-id="' + this.escapeHtml(story.id) + '" ' +
            'data-title="' + this.escapeHtml((story.title || '').toLowerCase()) + '" ' +
            'data-author="' + this.escapeHtml((story.author || '').toLowerCase()) + '" ' +
            'data-level="' + this.escapeHtml((story.level || '').toLowerCase()) + '">' +
            '<div class="story-card-cover">' +
                art +
                (seriesNo ? '<span class="story-card-series-no" title="Part ' + this.escapeHtml(String(seriesNo)) + '">' + this.escapeHtml(String(seriesNo)) + '</span>' : '') +
                (isRead ? '<span class="story-card-read-badge" title="Read">✓</span>' : '') +
                (inProgress ? '<span class="story-card-bookmark" title="In progress — ' + inProgress.pct + '%"></span>' +
                    '<span class="story-card-progress" aria-hidden="true"><span style="width:' + inProgress.pct + '%"></span></span>' : '') +
            '</div>' +
            '<div class="story-card-body">' +
                '<div class="story-card-title">' + this.escapeHtml(story.title) + '</div>' +
                (subtitle ? '<div class="story-card-subtitle">' + this.escapeHtml(subtitle) + '</div>' : '') +
                // Kept to what helps choose a book: whether it's within reach
                // and how familiar its words are. Reading time and the Audio
                // badge were dropped as clutter (2026-09-24); the narration
                // player still appears inside a story that has it.
                '<div class="story-card-meta">' +
                    (withinReach ? '<span class="story-card-reach-badge">Within Reach</span>' : '') +
                    compBadge +
                    // Filled in by _fillFamiliarity() — needs the story's words.
                    (this._familiarLemmas ? '<span class="story-card-familiar" data-familiar-for="' + this.escapeHtml(story.id) + '"></span>' : '') +
                '</div>' +
            '</div>' +
        '</button>';
    },

    async loadStory(storyId) {
        if (!this.stories || !this.stories.length) {
            try { await this.ensureStories(); } catch (e) { /* handled below */ }
        }
        const storyMeta = this.stories.find(s => s.id === storyId);
        if (!storyMeta) {
            const libEl = typeof document !== 'undefined' ? document.getElementById('reader-library') : null;
            if (libEl) libEl.querySelectorAll('.is-loading').forEach(el => el.classList.remove('is-loading'));
            console.error('Reader: unknown story id', storyId);
            if (typeof navigator !== 'undefined' && navigator.onLine === false && typeof UI !== 'undefined' && UI.toast) {
                UI.toast('You are offline. Connect to open this story.', 'warning');
            }
            return;
        }

        if (typeof UI !== 'undefined') UI.showLoading('Opening story…');
        // Content.story() has no in-flight de-dup, so two taps on different
        // story cards race on the network, not on tap order — without this
        // guard, whichever fetch happened to resolve LAST won, even if it
        // was the story the learner tapped first and had already moved on
        // from, silently showing (and marking currentStoryId as) the wrong
        // book.
        const loadId = ++this._storyLoadId;
        try {
            const story = await Content.story(storyMeta.path);
            // Word colouring resolves each word through the Lexicon; wait for
            // it here, but a lexicon failure must not fail the story itself.
            if (typeof Lexicon !== 'undefined' && !Lexicon.isLoaded()) {
                try { await Lexicon.load(); } catch (e) { console.warn('Reader: lexicon unavailable', e); }
            }
            if (loadId !== this._storyLoadId) return;
            // The manifest id is what read-state is keyed on; the story file
            // itself doesn't necessarily carry the same id.
            this.currentStoryId = storyId;
            // Which unit this reading is taught in lives only on the
            // manifest entry (build-manifest.py resolves it from which
            // lesson's story section actually references this file) — the
            // story file itself has no idea. Carried onto the loaded story
            // purely for renderStory()'s attribution line.
            story.unit = storyMeta.unit;
            this.currentStory = story;
            this.renderStory(story);
        } catch (e) {
            console.error('Reader: failed to load story file', storyMeta.path, e);
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            const msg = offline
                ? 'You are offline and this story isn\'t cached yet.'
                : ('Failed to load story: ' + (storyMeta.title || storyMeta.path));
            if (typeof UI !== 'undefined' && UI.toast) UI.toast(msg, offline ? 'warning' : 'error');
            else alert(msg);
        } finally {
            const libEl = typeof document !== 'undefined' ? document.getElementById('reader-library') : null;
            if (libEl) libEl.querySelectorAll('.is-loading').forEach(el => el.classList.remove('is-loading'));
            if (typeof UI !== 'undefined') UI.hideLoading();
        }
    },

    buildAudioPlayerHtml(paragraphCount) {
        const total = Math.max(1, paragraphCount || 1);
        const isOnline = (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') ? navigator.onLine : true;
        const playIcon = (typeof Art !== 'undefined' && Art.icon) ? Art.icon('play') : '▶';
        return `
            <div class="story-substack-player${isOnline ? '' : ' is-offline'}" id="story-substack-player"${isOnline ? '' : ' hidden'} role="region" aria-label="Audio Narration Player">
                <button type="button" class="ssp-play-btn" id="story-audio-play-btn" aria-label="Play reading">
                    ${playIcon}
                </button>
                <div class="ssp-info">
                    <div class="ssp-speaker" id="ssp-speaker-tag">Ready to read</div>
                    <div class="ssp-slider-wrap">
                        <input type="range" class="ssp-slider" id="story-audio-slider" min="0" max="100" value="0" step="1" aria-label="Paragraph progress">
                    </div>
                </div>
                <div class="ssp-meta">
                    <span class="ssp-time-cur" id="story-audio-time-cur">1/${total}</span>
                    <span class="ssp-time-rem" id="story-audio-time-rem"></span>
                </div>
                <button type="button" class="ssp-speed-btn" id="story-audio-speed-btn" aria-label="Playback speed 1.0×" title="Playback speed">1.0×</button>
            </div>
        `;
    },

    _sessionTappedWords: new Map(),

    resetSessionTappedWords() {
        this._sessionTappedWords = new Map();
        if (typeof this._updateTappedWordsBadge === 'function') this._updateTappedWordsBadge();
    },

    recordSessionTappedWord(lemma, translation, pos, surface) {
        if (!lemma || !translation) return;
        const key = String(lemma).toLowerCase();
        if (!this._sessionTappedWords) this._sessionTappedWords = new Map();
        if (!this._sessionTappedWords.has(key)) {
            this._sessionTappedWords.set(key, {
                lemma: key,
                translation: translation,
                pos: pos || '',
                surface: surface || key
            });
            if (typeof this._updateTappedWordsBadge === 'function') this._updateTappedWordsBadge();
        }
    },

    getSessionTappedWords() {
        return this._sessionTappedWords ? Array.from(this._sessionTappedWords.values()) : [];
    },

    tappedWordsButtonHtml() {
        const count = this._sessionTappedWords ? this._sessionTappedWords.size : 0;
        return '<button type="button" class="story-action reader-tapped-btn' + (count ? '' : ' hidden') +
            '" id="reader-tapped-words-btn" aria-label="Words looked up in this reading">Words (' + count + ')</button>';
    },

    _updateTappedWordsBadge() {
        const btn = document.getElementById('reader-tapped-words-btn');
        if (!btn) return;
        const count = this._sessionTappedWords ? this._sessionTappedWords.size : 0;
        btn.textContent = 'Words (' + count + ')';
        btn.classList.toggle('hidden', count === 0);
    },

    closeTappedWordsDrawer() {
        const drawer = document.getElementById('reader-tapped-drawer');
        if (drawer && drawer.parentNode) drawer.parentNode.removeChild(drawer);
        if (typeof updateReaderWordColors === 'function') updateReaderWordColors();
    },

    openTappedWordsDrawer() {
        const words = this.getSessionTappedWords();
        if (!words.length) return;
        this.closeTappedWordsDrawer();

        const self = this;
        const deck = (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) ? srsDeck : [];
        const hasCard = lemma => deck.some(c => ((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(c) : c.spanish) === lemma);

        const renderRows = () => words.map((w, idx) => {
            const known = typeof isKnown === 'function' && isKnown(w.lemma);
            const inReview = hasCard(w.lemma);
            const label = (typeof Lexicon !== 'undefined' && Lexicon.withArticle) ? Lexicon.withArticle(w.lemma) : w.lemma;
            const statusHtml = known
                ? '<span class="lsn-srs-badge">Known ✓</span>'
                : (inReview
                    ? '<span class="lsn-srs-badge">In review ✓</span>'
                    : '<button type="button" class="lt-card-action" data-tapped-add="' + idx + '">+ Review</button>' +
                      '<button type="button" class="lt-card-action" data-tapped-known="' + idx + '">Know it</button>');
            const deckBtnHtml = (typeof Decks !== 'undefined' && Decks.openAddToDeckPicker)
                ? '<button type="button" class="lt-card-action" data-tapped-deck="' + idx + '">+ Deck</button>'
                : '';
            return '<div class="wp-tapped-row">' +
                '<div class="wp-tapped-main">' +
                    '<div class="wp-tapped-word">' + self.escapeHtml(label) + (w.pos ? ' <span class="wp-tapped-pos">' + self.escapeHtml(w.pos) + '</span>' : '') + '</div>' +
                    '<div class="wp-tapped-gloss">' + self.escapeHtml(w.translation || '') + '</div>' +
                '</div>' +
                '<div class="wp-tapped-actions">' + statusHtml + deckBtnHtml + '</div>' +
            '</div>';
        }).join('');

        const overlay = document.createElement('div');
        overlay.id = 'reader-tapped-drawer';
        overlay.className = 'wp-overlay';
        overlay.innerHTML =
            '<div class="wp-sheet wp-tapped-sheet" role="dialog" aria-label="Words looked up">' +
                '<div class="wp-header">' +
                    '<div><h2 class="wp-word">Words looked up</h2><p class="wp-analysis">' + words.length + ' word' + (words.length === 1 ? '' : 's') + ' tapped in this reading</p></div>' +
                    '<button type="button" class="wp-close" aria-label="Close">×</button>' +
                '</div>' +
                '<div class="wp-tapped-list" id="wp-tapped-list">' + renderRows() + '</div>' +
                ((typeof Decks !== 'undefined' && Decks.openBulkAddPicker)
                    ? '<div class="wp-actions"><button type="button" class="dk-secondary" id="wp-tapped-bulk-deck">Add all to a deck</button></div>'
                    : '') +
            '</div>';

        const refreshList = () => {
            const listEl = overlay.querySelector('#wp-tapped-list');
            if (listEl) listEl.innerHTML = renderRows();
            if (typeof updateReaderWordColors === 'function') updateReaderWordColors();
        };

        overlay.addEventListener('click', e => {
            if (e.target === overlay || e.target.closest('.wp-close')) {
                self.closeTappedWordsDrawer();
                return;
            }
            const addBtn = e.target.closest('[data-tapped-add]');
            if (addBtn) {
                const w = words[parseInt(addBtn.getAttribute('data-tapped-add'), 10)];
                if (!w) return;
                if (typeof canAddNewWord === 'function' && !canAddNewWord()) {
                    if (typeof UI !== 'undefined' && UI.toast) UI.toast('Daily new word limit reached.', 'warning');
                    return;
                }
                if (typeof srsDeck !== 'undefined' && !hasCard(w.lemma)) {
                    if (typeof clearSrsLemmaReset === 'function') clearSrsLemmaReset(w.lemma);
                    srsDeck.push(Object.assign({
                        target: w.lemma,
                        spanish: w.lemma,
                        english: w.translation || 'unknown',
                        type: w.pos || 'unknown',
                        source: 'reading',
                        added: new Date().toISOString()
                    }, newCardSchedule()));
                    if (typeof saveDeck === 'function') saveDeck();
                }
                refreshList();
                return;
            }
            const knownBtn = e.target.closest('[data-tapped-known]');
            if (knownBtn) {
                const w = words[parseInt(knownBtn.getAttribute('data-tapped-known'), 10)];
                if (w && typeof addKnownWord === 'function') {
                    addKnownWord(w.lemma, w.translation, w.pos, 'reading');
                }
                refreshList();
                return;
            }
            const deckBtn = e.target.closest('[data-tapped-deck]');
            if (deckBtn) {
                const w = words[parseInt(deckBtn.getAttribute('data-tapped-deck'), 10)];
                if (w && typeof Decks !== 'undefined' && Decks.openAddToDeckPicker) {
                    Decks.openAddToDeckPicker(w.lemma, w.translation, w.pos);
                }
                return;
            }
            if (e.target.closest('#wp-tapped-bulk-deck') && typeof Decks !== 'undefined' && Decks.openBulkAddPicker) {
                Decks.openBulkAddPicker(words.map(w => ({ lemma: w.lemma, translation: w.translation, pos: w.pos })));
            }
        });

        document.body.appendChild(overlay);
    },

    renderStory(story, options) {
        const container = document.getElementById('reader-content');
        if (!container) return;
        if (!(options && options.preserveTapped)) {
            this.resetSessionTappedWords();
        }
        if (typeof pushNavState === 'function') pushNavState('reader');

        // Saving is Library's concern (it owns the Saved list), but the
        // action itself lives here because "save this" only makes sense
        // while looking at the thing — see PARLOUR_LIBRARY_SPEC.md §1.
        const canSave = typeof Library !== 'undefined' && this.currentStoryId;
        const saveBtnHtml = canSave
            ? '<button type="button" class="story-action" id="reader-save-btn">' +
                (Library.isSaved(this.currentStoryId) ? '● Saved' : '○ Save') + '</button>'
            : '';

        const hasNarration = !!(story.paragraphs && story.paragraphs.length);
        const substackPlayerHtml = hasNarration ? this.buildAudioPlayerHtml(story.paragraphs.length) : '';

        const targetLang = (typeof Lang !== 'undefined' && Lang.baseCode)
            ? Lang.baseCode()
            : ((typeof Lang !== 'undefined' && Lang.code) ? String(Lang.code() || 'es').split('-')[0] : 'es');
        const langAttr = targetLang ? ' lang="' + this.escapeHtml(targetLang) + '"' : '';

        // One slim bar above the title: where you came from on the left, Tapped Words + Save on
        // the right. The title and its level sit beneath it, on their own.
        let html = '<div class="story-bar">' +
            '<button type="button" class="story-action" id="reader-back-btn">&larr; Library</button>' +
            '<div class="story-bar-actions">' +
                this.tappedWordsButtonHtml() +
                saveBtnHtml +
            '</div>' +
        '</div>' +
        '<div class="story-header">' +
            '<div class="story-header-left">' +
                '<h3 class="story-title"' + langAttr + '>' + this.escapeHtml(story.title) + '</h3>' +
                '<span class="story-level-badge">' + this.escapeHtml(story.level) + '</span>' +
            '</div>' +
        '</div>' +
        '<div class="story-marks-row">' +
            '<span class="story-marks-label" id="story-marks-label">Mark words you\'re learning</span>' +
            '<button type="button" class="geo-toggle" id="story-marks-toggle" role="switch" aria-labelledby="story-marks-label" aria-checked="' + (readerMarksOn() ? 'true' : 'false') + '">' +
                '<span class="geo-toggle-track"></span>' +
                '<span class="geo-toggle-shape geo-toggle-shape--off"></span>' +
                '<span class="geo-toggle-shape geo-toggle-shape--on"></span>' +
            '</button>' +
        '</div>' +
        '<div class="story-scroll-track" aria-hidden="true"><div class="story-scroll-bar" id="story-scroll-bar"></div></div>';

        html += '<div class="story-body">';

        const self = this;
        if (story.paragraphs && story.paragraphs.length) {
            story.paragraphs.forEach(function(para, idx) {
                const paraClass = para.type === 'dialogue' ? 'story-paragraph dialogue' : 'story-paragraph narration';
                const speakerHtml = para.speaker
                    ? '<span class="speaker-label">' + self.escapeHtml(para.speaker) + ':</span> '
                    : '';
                // A paragraph's own `lang`, when present, overrides the
                // course language — Hungarian's A1 unit stories
                // deliberately narrate in English (scaffolding for a true
                // beginner) while dialogue stays in Hungarian. Tapping an
                // English word for a "Hungarian translation" ("a" ->
                // "the", since "a" is also the Hungarian definite
                // article) is actively wrong, not just unhelpful, and
                // hearing it read in the Hungarian voice would be too.
                // Absent `lang`, a paragraph is the course's own
                // language, matching every existing (monolingual) story.
                const isTargetLanguage = !para.lang || (typeof Lang !== 'undefined' && (para.lang === Lang.code() || (Lang.baseCode && para.lang === Lang.baseCode())));
                const bodyHtml = isTargetLanguage ? self.makeClickable(para.text) : self.escapeHtml(para.text);
                const paraLangAttr = para.lang ? ' lang="' + self.escapeHtml(para.lang) + '"' : langAttr;
                
                let speechHtml = '';
                if (hasNarration) {
                    speechHtml = `<button type="button" class="story-para-play-btn speak-btn" data-para-index="${idx}" aria-label="Listen to this paragraph" title="Listen to this paragraph">${Art.icon('listening')}</button>`;
                } else if (isTargetLanguage) {
                    speechHtml = (typeof ParlourTTS !== 'undefined') ? ParlourTTS.button(para.text, { type: 'story', label: 'Listen to this paragraph' }) : '';
                }

                html += '<p class="' + paraClass + '" data-para-index="' + idx + '"' + paraLangAttr + '>' +
                    speakerHtml + bodyHtml + speechHtml +
                '</p>';
            });
        } else if (story.text) {
            // Fallback: single text field
            html += '<p class="story-paragraph narration"' + langAttr + '>' +
                self.makeClickable(story.text) + (typeof ParlourTTS !== 'undefined' ? ParlourTTS.button(story.text, { type: 'story' }) : '') +
            '</p>';
        }

        html += '</div>';

        // Classics carry real source/author/work fields (see
        // story.schema.json) that were, until now, only ever used to build
        // this line — never shown to the reader. Original/world readings
        // instead get which unit they're taught in — `story.unit`, set by
        // loadStory() from the manifest entry (build-manifest.py resolves
        // it from whichever lesson's story section actually references
        // this file; a few older readings no lesson links to fall back to
        // just naming the level, per ROADMAP's note on this).
        const isClassic = story.type === 'classic' || story.type === 'classics';
        // 'current' readings (the fourth shelf) are adapted from a real
        // Wikipedia/news article rather than a literary work — same
        // work/author fields as classics, but the line names the source
        // publication (story.source) instead of implying a book.
        const isCurrent = story.type === 'current';
        if ((isClassic || isCurrent) && (story.work || story.author)) {
            let adapted = self._sourceVerb(story);
            if (isCurrent && story.source) adapted += self.escapeHtml(story.source) + ': ';
            if (story.work) adapted += '<em>' + self.escapeHtml(story.work) + '</em>';
            if (story.work && story.author) adapted += ' by ';
            if (story.author) adapted += self.escapeHtml(story.author);
            if (story.unit) {
                adapted += ' · Reading for Level ' + self.escapeHtml(story.level) +
                    ', Unit ' + self.escapeHtml(String(story.unit.label)) +
                    ': ' + self.escapeHtml(story.unit.title);
            }
            html += '<p class="story-attribution">' + adapted + '</p>';
        } else if (story.unit) {
            html += '<p class="story-attribution">This is the reading for Level ' +
                self.escapeHtml(story.level) + ', Unit ' + self.escapeHtml(String(story.unit.label)) +
                ': ' + self.escapeHtml(story.unit.title) +
            '</p>';
        } else {
            html += '<p class="story-attribution">This is a Level ' + self.escapeHtml(story.level) + ' reading.</p>';
        }

        // Pedagogical comprehension check questions
        let compHtml = '';
        if (story.narration && story.narration.pedagogical && story.narration.pedagogical.comprehensionQuestions && story.narration.pedagogical.comprehensionQuestions.length) {
            const qs = story.narration.pedagogical.comprehensionQuestions;
            // A1 questions are in the target language; when every question carries
            // its English, a toggle shows it (remembered per viewer).
            const hasEnglish = qs.every(q => q.questionEnglish && Array.isArray(q.optionsEnglish) &&
                q.optionsEnglish.length === (q.options || []).length);
            let showEnglish = false;
            if (hasEnglish) {
                try { showEnglish = localStorage.getItem('parlour-comp-english') === '1'; } catch (_) { /* storage blocked */ }
            }
            const enToggle = hasEnglish
                ? '<button type="button" class="story-comp-en-toggle" aria-pressed="' + showEnglish + '">' +
                    (showEnglish ? 'Hide English' : 'Show English') + '</button>'
                : '';
            const prevComp = this.getComprehension(this.currentStoryId);
            const prevBadge = prevComp
                ? '<span class="story-comp-prev-score">Previous score: ' + prevComp.correct + '/' + prevComp.total + ' ✓</span>'
                : '';
            compHtml = '<div class="story-comprehension-block' + (showEnglish ? ' show-english' : '') + '">' +
                '<div class="story-comp-header">' +
                    '<h4 class="story-comp-title">Comprehension Check</h4>' +
                    prevBadge + enToggle +
                '</div>' +
                '<div class="story-comp-list">' +
                    qs.map((q, qIdx) => {
                        const indexedOptions = (q.options || []).map((opt, oIdx) => ({ text: opt, originalIdx: oIdx,
                            en: hasEnglish ? q.optionsEnglish[oIdx] : '' }));
                        const shuffledOpts = _shuffled(indexedOptions);
                        return '<div class="story-comp-item" data-comp-idx="' + qIdx + '">' +
                            '<p class="story-comp-q"' + (hasEnglish ? langAttr : '') + '>' + self.escapeHtml(q.question) +
                                (hasEnglish ? '<span class="story-comp-en" lang="en">' + self.escapeHtml(q.questionEnglish) + '</span>' : '') +
                            '</p>' +
                            '<div class="story-comp-options">' +
                                shuffledOpts.map(item =>
                                    '<button type="button" class="story-comp-opt"' + (hasEnglish ? langAttr : '') + ' data-q="' + qIdx + '" data-opt="' + item.originalIdx + '" data-correct="' + q.correctIndex + '">' +
                                        self.escapeHtml(item.text) +
                                        (item.en ? '<span class="story-comp-en" lang="en">' + self.escapeHtml(item.en) + '</span>' : '') +
                                    '</button>'
                                ).join('') +
                            '</div>' +
                            '<div class="story-comp-explanation" id="comp-exp-' + qIdx + '" hidden>' +
                                self.escapeHtml(q.explanation || '') +
                            '</div>' +
                        '</div>';
                    }).join('') +
                '</div>' +
            '</div>';
        }
        html += compHtml;

        // Reading XP is for finishing a text, so it needs an explicit end —
        // opening a story says nothing about having read it.
        const alreadyRead = hasReadStory(this.currentStoryId);
        html += '<div class="story-finish">' +
            '<button type="button" class="btn-primary" id="reader-finish-btn">' +
                (alreadyRead ? 'Finished again ✓' : 'I finished this story ✓') +
            '</button>' +
        '</div>';

        html += substackPlayerHtml;

        container.innerHTML = html;

        if (hasNarration) {
            StoryAudioPlayer.init(story, container);
        }

        const enToggleBtn = container.querySelector('.story-comp-en-toggle');
        if (enToggleBtn) {
            enToggleBtn.addEventListener('click', () => {
                const block = container.querySelector('.story-comprehension-block');
                const on = !block.classList.contains('show-english');
                block.classList.toggle('show-english', on);
                enToggleBtn.setAttribute('aria-pressed', String(on));
                enToggleBtn.textContent = on ? 'Hide English' : 'Show English';
                try { localStorage.setItem('parlour-comp-english', on ? '1' : '0'); } catch (_) { /* storage blocked */ }
            });
        }

        container.querySelectorAll('.story-comp-opt').forEach(btn => {
            btn.addEventListener('click', () => {
                const qIdx = parseInt(btn.getAttribute('data-q'), 10);
                const correctIdx = parseInt(btn.getAttribute('data-correct'), 10);
                const itemEl = btn.closest('.story-comp-item');
                if (!itemEl) return;

                const chosenOpt = parseInt(btn.getAttribute('data-opt'), 10);
                itemEl.setAttribute('data-answered', '1');
                itemEl.setAttribute('data-is-correct', chosenOpt === correctIdx ? '1' : '0');

                itemEl.querySelectorAll('.story-comp-opt').forEach(b => {
                    b.disabled = true;
                    const bOpt = parseInt(b.getAttribute('data-opt'), 10);
                    if (bOpt === correctIdx) b.classList.add('is-correct');
                    else if (b === btn) b.classList.add('is-incorrect');
                });

                const expEl = itemEl.querySelector('#comp-exp-' + qIdx);
                if (expEl) expEl.hidden = false;

                const totalItems = container.querySelectorAll('.story-comp-item');
                const answeredItems = container.querySelectorAll('.story-comp-item[data-answered="1"]');
                if (totalItems.length > 0 && answeredItems.length === totalItems.length) {
                    let numCorrect = 0;
                    answeredItems.forEach(it => {
                        if (it.getAttribute('data-is-correct') === '1') numCorrect++;
                    });
                    self.saveComprehension(self.currentStoryId, numCorrect, totalItems.length);

                    let summaryEl = container.querySelector('.story-comp-summary');
                    if (!summaryEl) {
                        summaryEl = document.createElement('div');
                        summaryEl.className = 'story-comp-summary';
                        const blockEl = container.querySelector('.story-comprehension-block');
                        if (blockEl) blockEl.appendChild(summaryEl);
                    }
                    if (summaryEl) {
                        const pct = Math.round((numCorrect / totalItems.length) * 100);
                        summaryEl.textContent = 'Quiz completed: ' + numCorrect + ' of ' + totalItems.length + ' correct (' + pct + '%)';
                    }
                }
            });
        });

        const marksToggle = document.getElementById('story-marks-toggle');
        if (marksToggle) marksToggle.addEventListener('click', () => {
            const on = marksToggle.getAttribute('aria-checked') !== 'true';
            marksToggle.setAttribute('aria-checked', on ? 'true' : 'false');
            setReaderMarks(on);
        });
        this._restoreReadingPosition(this.currentStoryId);
        this._wireScrollProgress(this.currentStoryId);

        // Back button
        const backBtn = document.getElementById('reader-back-btn');
        if (backBtn) {
            backBtn.addEventListener('click', function() {
                self.closeStory();
            });
        }

        const finishBtn = document.getElementById('reader-finish-btn');
        if (finishBtn) {
            finishBtn.addEventListener('click', function() {
                self.showWordReview();
            });
        }

        const tappedBtn = document.getElementById('reader-tapped-words-btn');
        if (tappedBtn) {
            tappedBtn.addEventListener('click', function() {
                self.openTappedWordsDrawer();
            });
        }

        const saveBtn = document.getElementById('reader-save-btn');
        if (saveBtn) {
            saveBtn.addEventListener('click', function() {
                const nowSaved = Library.toggleSave(self.currentStoryId);
                saveBtn.textContent = nowSaved ? '● Saved' : '○ Save';
            });
        }

        // Library owns which of Parlour/Saved/My Texts is showing underneath;
        // fall back to the old plain toggle if it isn't loaded for some reason.
        if (typeof Library !== 'undefined') {
            Library.showReading();
        } else {
            const libraryEl = document.getElementById('reader-library');
            if (libraryEl) libraryEl.classList.add('hidden');
            container.classList.remove('hidden');
        }

        updateReaderWordColors();

        // After the reading view is shown: a hidden anchor gets no note.
        if (typeof Guide !== 'undefined') {
            Guide.note('library-arrival', container.querySelector('.story-title, .story-header, .story-paragraph'),
                'Tap any word to see what it means. Words you look up can go into your deck.');
        }
    },

    // Spanish (\u00e1 \u00e9 \u00ed \u00f3 \u00fa \u00f1 \u00fc) plus Hungarian's remaining letters not
    // already in that set (\u00f6 \u0151 \u0171 \u2014 \u00fc is shared with Spanish already).
    // Missing \u00f6/\u0151/\u0171 here doesn't just mislabel a word's part of speech,
    // it splits the word itself into separate tap targets at those
    // letters ("bel\u0151le" -> "bel" / "\u0151" / "le" as three spans), which is
    // worse than an ordinary lookup miss.
    // (Latin-1 and Latin Extended-A/B letters, so Portuguese, Catalan, Vietnamese and
    // Hungarian names are not cut in two at õ, ô, è, ì ...)
    WORD_CHARS: 'a-zA-Z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f',

    makeClickable(text) {
        if (!text) return '';
        const w = this.WORD_CHARS;
        // Match compound words like aujourd'hui, elided clitics (l', c', d', j', qu', etc.), standard words, numbers, and punctuation
        const tokens = text.match(new RegExp("aujourd['’]hui|[" + w + "]+['’]|[" + w + "]+|[0-9]+|[^" + w + "0-9'’]+|['’]", 'gi')) || [];
        const self = this;
        const wordRe = new RegExp("^(" + "aujourd['’]hui|[" + w + "]+['’]?|[0-9]+" + ")$", 'i');

        return tokens.map(function(token, i) {
            // the ending stuck to a number ("A2-es", "1948-as") is part of
            // the number, not a word to look up
            if (i >= 2 && tokens[i - 1] === '-' && /^[0-9]+$/.test(tokens[i - 2]) && wordRe.test(token)) {
                return self.escapeHtml(token);
            }
            if (wordRe.test(token)) {
                const cleanWord = token.toLowerCase().replace(/[.,]/g, '');

                // Taps are handled by a delegated listener (see below), not an
                // inline onclick: JSON.stringify emits double quotes, which
                // terminate the HTML attribute early and silently break every
                // word in the story. No translation is baked in either —
                // showWord() resolves the word through the Lexicon on tap.
                return '<span class="word" data-word="' + self.escapeHtml(cleanWord) + '">' +
                    self.escapeHtml(token) + '</span>';
            }
            return self.escapeHtml(token);
        }).join('');
    },

    escapeHtml(text) {
        return (typeof UI !== 'undefined' && UI.escape)
            ? UI.escape(text)
            : String(text == null ? '' : text)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
    },

    // Content words only — a full story's plain-text analysis also resolves
    // every article/pronoun/preposition it contains, and nobody "reviews" or
    // "already knows" "el" as a vocabulary item the way they do a noun or a
    // verb. Same idea as the lesson-end word list, just derived from running
    // text instead of a curated list.
    CONTENT_POS: { noun: 1, verb: 1, adjective: 1, adverb: 1 },

    storyPlainText(story) {
        if (story.paragraphs && story.paragraphs.length) {
            // Only target-language paragraphs — HU A1 narrates in English
            // (see renderStory), and those words aren't vocabulary to review.
            return story.paragraphs
                .filter(p => !p.lang || (typeof Lang !== 'undefined' && p.lang === Lang.code()))
                .map(p => p.text || '').join(' ');
        }
        return story.text || '';
    },

    // The same "decide per word: keep reviewing it, or mark it known"
    // screen the end of a lesson shows (engine/lessons.js's `srs` step),
    // built here from Library.analyseText() instead of a lesson's curated
    // vocabulary list. Reuses that screen's CSS classes (.lsn-vocab,
    // .lsn-srs-row/-toggle/-opt/-badge) for the same look. Falls back to
    // finishing straight away if analysis isn't available for some reason,
    // rather than blocking completion on it.
    async showWordReview() {
        const story = this.currentStory;
        const container = document.getElementById('reader-content');
        if (!story || !container) {
            this.finishStory();
            return;
        }

        if (typeof StoryAudioPlayer !== 'undefined' && StoryAudioPlayer.pause) {
            StoryAudioPlayer.pause();
        }
        if (typeof Lexicon !== 'undefined' && !Lexicon.isLoaded()) {
            try { await Lexicon.load(); } catch (e) { console.warn('Reader: lexicon unavailable for word review', e); }
        }

        const deck = (typeof srsDeck !== 'undefined' && Array.isArray(srsDeck)) ? srsDeck : [];
        const hasCard = lemma => deck.some(c => ((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(c) : c.spanish) === lemma);

        const tappedRaw = this.getSessionTappedWords();
        const tappedLemmas = new Set(tappedRaw.map(w => w.lemma));
        const tappedWords = tappedRaw.map(w => ({
            lemma: w.lemma,
            translation: w.translation,
            pos: w.pos,
            familiar: hasCard(w.lemma) || (typeof isKnown === 'function' && isKnown(w.lemma)),
            inDeck: hasCard(w.lemma)
        }));

        let extraUnfamiliar = [];
        if (typeof Library !== 'undefined' && Library.analyseText) {
            const analysis = Library.analyseText(this.storyPlainText(story));
            extraUnfamiliar = analysis.lemmas.filter(w =>
                this.CONTENT_POS[w.pos] &&
                !tappedLemmas.has(w.lemma) &&
                !w.familiar &&
                !w.inDeck &&
                !(typeof isKnown === 'function' && isKnown(w.lemma))
            );
        }

        const allWords = tappedWords.concat(extraUnfamiliar);
        const self = this;
        // Neutral by default: never pre-select every word to flood SRS.
        this._reviewChoices = {};

        const targetLang = (typeof Lang !== 'undefined' && Lang.baseCode)
            ? Lang.baseCode()
            : ((typeof Lang !== 'undefined' && Lang.code) ? String(Lang.code() || 'es').split('-')[0] : 'es');
        const langAttr = targetLang ? ' lang="' + self.escapeHtml(targetLang) + '"' : '';

        const rowHtml = (w, i) => {
            const settled = (typeof isKnown === 'function' && isKnown(w.lemma)) ? 'already known'
                : (w.familiar || w.inDeck) ? 'already reviewing' : null;
            return '<div class="lsn-vocab-row lsn-srs-row">' +
                '<div><div class="lsn-es"' + langAttr + '>' + self.escapeHtml(w.lemma) + '</div>' +
                    '<div class="lsn-pos">' + self.escapeHtml(w.pos || '') + '</div></div>' +
                '<div class="lsn-en">' + self.escapeHtml(w.translation || '') + '</div>' +
                (settled
                    ? '<span class="lsn-srs-badge">' + settled + '</span>'
                    : '<div class="lsn-srs-toggle" role="group">' +
                        '<button type="button" class="lsn-srs-opt" data-review-choice="' + i + '" data-review-value="review">Review</button>' +
                        '<button type="button" class="lsn-srs-opt" data-review-choice="' + i + '" data-review-value="known">Know it</button>' +
                      '</div>') +
            '</div>';
        };

        const tappedHtml = tappedWords.length
            ? '<div class="lsn-vocab">' + tappedWords.map((w, i) => rowHtml(w, i)).join('') + '</div>'
            : '<p class="text-muted">You didn\'t tap any new words while reading this story.</p>';

        const extraOffset = tappedWords.length;
        const extraHtml = extraUnfamiliar.length
            ? '<div class="dk-group lt-vocab-group lt-vocab-group--spaced">' +
                '<button type="button" class="dk-group-header" id="reader-review-all-toggle" aria-expanded="false">' +
                    '<span><span class="dk-group-title">Show all unfamiliar words</span> <span class="dk-group-count">' + extraUnfamiliar.length + '</span></span>' +
                    '<span class="dk-group-arrow" id="reader-review-all-arrow" aria-hidden="true">▶</span>' +
                '</button>' +
                '<div class="dk-group-body hidden" id="reader-review-all-body">' +
                    '<div class="lsn-vocab">' + extraUnfamiliar.map((w, idx) => rowHtml(w, extraOffset + idx)).join('') + '</div>' +
                '</div>' +
              '</div>'
            : '';

        const intro = tappedWords.length
            ? 'Words you looked up in this story — choose any you want to review or mark as known.'
            : 'Ready to mark this story finished? You can also inspect unfamiliar words below.';

        container.innerHTML =
            '<div class="story-bar">' +
                '<button type="button" class="story-action" id="reader-word-back-btn">&larr; Back to story</button>' +
            '</div>' +
            '<div class="story-header"><h3 class="story-title">' + self.escapeHtml(story.title) + '</h3></div>' +
            '<p class="lsn-question">' + intro + '</p>' +
            tappedHtml +
            extraHtml +
            '<div class="lesson-footer">' +
                '<button type="button" class="btn-back" id="reader-word-skip-btn">Finish without saving</button>' +
                '<button type="button" class="btn-primary" id="reader-word-save-btn">Save and finish</button>' +
            '</div>';
        window.scrollTo(0, 0);

        const allToggle = document.getElementById('reader-review-all-toggle');
        if (allToggle) {
            allToggle.addEventListener('click', () => {
                const body = document.getElementById('reader-review-all-body');
                const arrow = document.getElementById('reader-review-all-arrow');
                if (!body) return;
                const nowOpen = body.classList.toggle('hidden') === false;
                allToggle.setAttribute('aria-expanded', String(nowOpen));
                if (arrow) arrow.textContent = nowOpen ? '▼' : '▶';
            });
        }

        container.querySelectorAll('[data-review-choice]').forEach(function(btn) {
            btn.addEventListener('click', function () {
                const i = btn.getAttribute('data-review-choice');
                const value = btn.getAttribute('data-review-value');
                if (self._reviewChoices[i] === value) {
                    delete self._reviewChoices[i];
                } else {
                    self._reviewChoices[i] = value;
                }
                const current = self._reviewChoices[i];
                container.querySelectorAll('[data-review-choice="' + i + '"]').forEach(function(b) {
                    b.classList.toggle('is-selected', b.getAttribute('data-review-value') === current);
                });
            });
        });

        const backBtn = document.getElementById('reader-word-back-btn');
        if (backBtn) backBtn.addEventListener('click', function () { self.renderStory(story, { preserveTapped: true }); });
        const saveBtn = document.getElementById('reader-word-save-btn');
        if (saveBtn) saveBtn.addEventListener('click', function () { self.saveWordChoices(allWords); });
        const skipBtn = document.getElementById('reader-word-skip-btn');
        if (skipBtn) skipBtn.addEventListener('click', function () { self.finishStory(); });
    },

    saveWordChoices(words) {
        const choices = this._reviewChoices || {};
        let skippedCap = 0;
        Object.keys(choices).forEach(function(key) {
            const w = words[Number(key)];
            if (!w) return;

            if (choices[key] === 'known') {
                if (typeof addKnownWord === 'function') addKnownWord(w.lemma, w.translation, w.pos, 'reading');
                return;
            }

            if (choices[key] !== 'review') return;
            if (typeof srsDeck === 'undefined' || srsDeck.find(function(c) { return ((typeof Lang !== 'undefined' && Lang.targetLemma) ? Lang.targetLemma(c) : c.spanish) === w.lemma; })) return;
            if (typeof canAddNewWord === 'function' && !canAddNewWord()) {
                skippedCap++;
                return;
            }
            if (typeof clearSrsLemmaReset === 'function') clearSrsLemmaReset(w.lemma);
            srsDeck.push(Object.assign({
                target: w.lemma,
                spanish: w.lemma,
                english: w.translation || 'unknown',
                type: w.pos || 'unknown',
                source: 'reading',
                added: new Date().toISOString()
            }, newCardSchedule()));
        });

        if (typeof saveDeck === 'function') saveDeck();
        if (typeof updateReaderWordColors === 'function') updateReaderWordColors();
        if (skippedCap > 0 && typeof UI !== 'undefined' && UI.toast) {
            UI.toast(`Daily new word limit reached (${skippedCap} word${skippedCap === 1 ? '' : 's'} not added).`, 'warning', 3500);
        }
        this.finishStory();
    },

    finishStory() {
        if (!this.currentStoryId) return;

        const rankBefore = (typeof getRank === 'function') ? getRank().rank : null;
        const firstTime = markStoryRead(this.currentStoryId);
        setStoryProgress(this.currentStoryId, null);
        if (typeof recordStoryCompleted === 'function') {
            recordStoryCompleted(firstTime);
        }
        const rankAfter = (typeof getRank === 'function') ? getRank().rank : null;
        const rankedUp = firstTime && rankBefore != null && rankAfter != null && rankAfter > rankBefore;

        const meta = this.stories.find(s => s.id === this.currentStoryId);
        // Inside a timed session, go straight back to it — no series offer.
        const inSession = typeof StudyPlanRunner !== 'undefined' && StudyPlanRunner.isReadingItem(this.currentStoryId);
        if (inSession) StudyPlanRunner.markReadingFinished(this.currentStoryId);
        const next = !inSession && meta && this._nextInSeries(meta, getReadStoryIds());
        if (next) this.showNextInSeries(meta, next, rankedUp, rankAfter);
        else this.closeStory();
    },

    // Between two parts of a series: offer the next one rather than dropping
    // the learner back at the shelf to find it themselves.
    showNextInSeries(finished, next, rankedUp, rankAfter) {
        StoryAudioPlayer.teardown();
        if (window._storyScrollListener) {
            window.removeEventListener('scroll', window._storyScrollListener);
            window._storyScrollListener = null;
        }
        const container = document.getElementById('reader-content');
        if (!container) { this.closeStory(); return; }
        const n = next.story;
        const minutes = n.estimatedMinutes ? ' · ' + n.estimatedMinutes + ' min' : '';
        const rankCardHtml = rankedUp
            ? (typeof renderRankUpCard === 'function'
                ? renderRankUpCard(rankAfter)
                : '<p class="lsn-summary-milestone">Rank up! You\'re now Rank ' + rankAfter + '.</p>')
            : '';
        container.innerHTML =
            '<div class="story-next">' +
                '<p class="story-next-done">Finished ✓ <em>' + this.escapeHtml(finished.title) + '</em></p>' +
                rankCardHtml +
                '<p class="story-next-label">Next in the ' + this.escapeHtml(next.seriesName) + '</p>' +
                '<h3 class="story-next-title">' + this.escapeHtml(n.title) + '</h3>' +
                '<p class="story-next-meta">' + this.escapeHtml(n.level || '') + minutes + '</p>' +
                '<div class="lesson-footer">' +
                    '<button type="button" class="btn-back" id="reader-next-back-btn">Back to Library</button>' +
                    '<button type="button" class="btn-primary" id="reader-next-read-btn">Read next →</button>' +
                '</div>' +
            '</div>';
        window.scrollTo(0, 0);
        const self = this;
        document.getElementById('reader-next-back-btn').addEventListener('click', () => self.closeStory());
        document.getElementById('reader-next-read-btn').addEventListener('click', () => self.loadStory(n.id));
    },

    closeStory() {
        StoryAudioPlayer.teardown();
        if (typeof closePopup === 'function') closePopup();
        if (typeof this.closeTappedWordsDrawer === 'function') this.closeTappedWordsDrawer();

        if (window._storyScrollListener) {
            window.removeEventListener('scroll', window._storyScrollListener);
            window._storyScrollListener = null;
        }

        const contentEl = document.getElementById('reader-content');
        if (contentEl) {
            contentEl.innerHTML = '';
            contentEl.classList.add('hidden');
        }

        // Library remembers which of Parlour/Saved/My Texts was open and
        // restores + refreshes it (read badges, saved list, etc). Without
        // Library loaded, fall back to the plain "always return to Parlour"
        // behaviour this had before Saved/My Texts existed.
        if (typeof Library !== 'undefined') {
            Library.returnFromReading();
        } else {
            const libraryEl = document.getElementById('reader-library');
            if (libraryEl) {
                libraryEl.classList.remove('hidden');
                this.buildLibraryUI(libraryEl);
            }
        }
        const closedId = this.currentStoryId;
        this.currentStory = null;
        this.currentStoryId = null;
        if (typeof StudyPlanRunner !== 'undefined') StudyPlanRunner.onReadingClosed(closedId);
    }
};

// ============================================
// AUTO-INIT
// ============================================

// True when the tapped word starts with a capital and is not the first word
// of its sentence, so a capital there marks a name rather than ordinary
// sentence-initial capitalisation.
function _isMidSentenceCapital(wordEl) {
    const text = wordEl.textContent.trim();
    if (!text || text[0] === text[0].toLowerCase()) return false;
    let before = '';
    for (const node of Array.from(wordEl.parentNode.childNodes)) {
        if (node === wordEl) break;
        before += node.textContent;
    }
    before = before.replace(/\s+$/, '');
    return before !== '' && !/[.!?\u2026:\u2014\u2013\u201e\u201c\u00ab\u00bf\u00a1]$/.test(before);
}

// Word taps, delegated once at the document level so it covers both the
// Library's story view and the story step inside a lesson, and survives
// every re-render of either.
document.addEventListener('click', function (e) {
    const wordEl = e.target.closest('.word');
    if (!wordEl) return;

    if (typeof Guide !== 'undefined') {
        if (wordEl.closest('#lesson-content')) Guide.markSeen('lesson-tap-word');
        else Guide.markSeen('library-arrival');
    }

    // A word you have looked up gets a faint line everywhere it appears in
    // this story, so you can spot it again a few lines later. It lasts until
    // the story is re-rendered.
    const story = wordEl.closest('.story-body, #lesson-content') || document;
    const key = wordEl.getAttribute('data-word');
    if (key) {
        story.querySelectorAll('.word[data-word="' + CSS.escape(key) + '"]')
            .forEach(el => el.classList.add('word-tapped'));
    }

    // Pass the surrounding words so showWord() can recognise a multi-word
    // expression the tapped word belongs to ("mucho gusto", "hasta luego").
    const scope = wordEl.closest('p, div') || document;
    const siblings = Array.from(scope.querySelectorAll('.word'));
    showWord(
        wordEl.textContent.trim(),
        siblings.map(el => el.textContent.trim()),
        siblings.indexOf(wordEl),
        _isMidSentenceCapital(wordEl),
        scope.textContent
    );
});

(function initWhenReady() {
    function start() {
        if (window.Reader) {
            window.Reader.init();
        } else {
            console.error('Reader object missing');
        }
    }
    if (typeof document !== 'undefined' && document.readyState) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', start);
        } else {
            start();
        }
    }
})();

document.addEventListener('language-changed', () => {
    if (typeof closePopup === 'function') closePopup();
    if (window.Reader) {
        if (typeof window.Reader.closeTappedWordsDrawer === 'function') {
            window.Reader.closeTappedWordsDrawer();
        }
        if (window.Reader.currentStoryId) {
            window.Reader.closeStory();
        }
        window.Reader.stories = [];
        window.Reader.currentStory = null;
        window.Reader.currentStoryId = null;
        window.Reader._lemmaCacheKey = null;
        window.Reader._lemmaCacheData = null;
        // The course picker switches without a reload, so the Library's
        // shelves and recommendations must be redrawn for the new course;
        // otherwise they keep the old course's cards, which 404 on open.
        if (document.getElementById('reader-library') && typeof window.Reader.renderLibrary === 'function') {
            window.Reader.renderLibrary();
        }
    }
});

if (typeof module !== 'undefined' && module.exports) {
    window.Reader._isBrowsableStory = _isBrowsableStory;
    window.Reader._trackShelfKey = _trackShelfKey;
    window.Reader.TRACK_SHELF_LABELS = TRACK_SHELF_LABELS;
    window.Reader.markStoryRead = markStoryRead;
    window.Reader.getReadStoryIds = getReadStoryIds;
    window.Reader._shuffled = _shuffled;
    module.exports = window.Reader;
}
