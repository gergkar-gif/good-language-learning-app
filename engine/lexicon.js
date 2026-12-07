// ============================================
// LEXICON — word lookup (lemma + grammar + translation)
// ============================================
// Spanish: three data layers, loaded together on first use:
//   generated/indexes/verb-index.json  conjugated form -> lemma + full analysis
//   generated/indexes/word-index.json  inflected noun/adj/adv -> lemma
//   imports/dictionary/spanish-en.json lemma -> English translation
//
// Hungarian: same shape, different source and no verb/word split (Hungarian
// conjugation is regular enough to resolve by rule rather than needing its
// own precomputed table — see engine/morphology/hungarian.js):
//   content/hu/indexes/word-index.json      noun/adj case+possessive forms
//                                            for common lemmas (built by
//                                            scripts/import_hu_dictionary.py)
//   imports/dictionary/hungarian-en.json    lemma -> English translation
//   content/hu/indexes/frequency.json       lemma frequency ranking
// Anything the static word-index doesn't cover (case+possessive stacking,
// any verb form, lemmas outside the frequency cutoff) falls through to
// HungarianMorphology.analyze() at lookup time.
//
// These total several MB, so they are fetched lazily the first time a
// learner taps a word rather than on app startup.

const Lexicon = (function () {
    'use strict';

    let _verbIndex = null;
    let _wordIndex = null;
    let _dictionary = null;
    let _verbExtra = null;   // verb senses for headwords the dictionary holds as another part of speech
    let _frequency = null;   // lemma -> rank (lower is more common)
    let _loadPromise = null;
    let _lang = null;        // language this load() call fetched data for

    const TENSE_LABELS = {
        presente: 'Present', preterito: 'Preterite', imperfecto: 'Imperfect',
        futuro: 'Future', condicional: 'Conditional'
    };
    const MOOD_LABELS = {
        indicativo: 'Indicative', subjuntivo: 'Subjunctive', imperative: 'Imperative'
    };
    const FORM_LABELS = {
        infinitive: 'Infinitive', gerund: 'Gerund', participle: 'Past participle'
    };
    const POS_LABELS = {
        n: 'noun', adj: 'adjective', adv: 'adverb', pron: 'pronoun',
        prep: 'preposition', conj: 'conjunction', interj: 'interjection',
        art: 'article', num: 'numeral', determiner: 'determiner', part: 'particle'
    };
    const PERSON_LABELS = {
        '1-singular': '1st person singular', '2-singular': '2nd person singular',
        '3-singular': '3rd person singular', '1-plural': '1st person plural',
        '2-plural': '2nd person plural', '3-plural': '3rd person plural'
    };

    const _morphologyProviders = Object.create(null);

    function registerMorphology(langCode, provider) {
        if (langCode && provider) {
            _morphologyProviders[langCode] = provider;
        }
    }

    function getMorphology(langCode) {
        const code = langCode || _lang || (typeof Lang !== 'undefined' ? Lang.code() : null);
        if (code && _morphologyProviders[code]) return _morphologyProviders[code];
        const base = code ? code.split('-')[0] : '';
        if (base && _morphologyProviders[base]) return _morphologyProviders[base];
        return null;
    }

    document.addEventListener('language-changed', () => {
        _verbIndex = null;
        _wordIndex = null;
        _dictionary = null;
        _verbExtra = null;
        _frequency = null;
        _loadPromise = null;
        _lang = null;
        _foldAll = _foldDict = null;
    });

    function load() {
        const targetLang = Lang.code();
        if (_loadPromise && _lang === targetLang) return _loadPromise;

        _lang = targetLang;
        _verbIndex = null;
        _wordIndex = null;
        _dictionary = null;
        _verbExtra = null;
        _frequency = null;
        _foldAll = _foldDict = null;

        let dictFailed = false;
        const fetchJson = (url, fallback, markDict) =>
            fetch(url).then(r => {
                if (r.ok) return r.json();
                if (markDict) dictFailed = true;
                return fallback;
            }).catch(() => {
                if (markDict) dictFailed = true;
                return fallback;
            });

        let sources;
        if (targetLang === 'hu') {
            sources = [
                Promise.resolve({}),   // no separate verb index — see file header
                fetchJson(Lang.content('indexes/word-index.json'), {}),
                fetchJson('imports/dictionary/hungarian-en.json', {}, true),
                fetchJson(Lang.content('indexes/frequency.json'), []),
                Promise.resolve({})
            ];
        } else if (targetLang && targetLang.startsWith('es')) {
            sources = [
                fetchJson('generated/indexes/verb-index.json', {}),
                fetchJson('generated/indexes/word-index.json', {}),
                fetchJson('imports/dictionary/spanish-en.json', {}, true),
                fetchJson('generated/indexes/frequency.json', []),
                fetchJson('imports/dictionary/spanish-verb-homographs.json', {})
            ];
        } else {
            // Generic course (e.g. fr, pl, de)
            const baseLang = targetLang ? targetLang.split('-')[0] : targetLang;
            const dictName = (typeof Lang !== 'undefined' && Lang.profile(targetLang).name ? Lang.profile(targetLang).name : baseLang).toLowerCase();
            sources = [
                fetchJson(Lang.content('indexes/verb-index.json'), {}),
                fetchJson(Lang.content('indexes/word-index.json'), {}),
                fetch(`imports/dictionary/${dictName}-en.json`).then(r => {
                    if (r.ok) return r.json();
                    return fetchJson(`imports/dictionary/${targetLang}-en.json`, {}, true);
                }).catch(() => fetchJson(`imports/dictionary/${targetLang}-en.json`, {}, true)),
                fetchJson(Lang.content('indexes/frequency.json'), []),
                Promise.resolve({})
            ];
        }

        // Prototype-less copies: a tapped word like "constructor" must not
        // resolve to Object.prototype.constructor (a function) and throw.
        const bare = obj => Object.assign(Object.create(null), obj);
        const promise = Promise.all(sources).then(([verbs, words, dict, freq, extraVerbs]) => {
            if (_lang !== targetLang) return; // course switched mid-fetch
            _verbExtra = bare(extraVerbs);
            _verbIndex = bare(verbs);
            _wordIndex = bare(words);
            _dictionary = bare(dict);
            _frequency = new Map((Array.isArray(freq) ? freq : []).map((lemma, i) => [lemma, i]));
            if (dictFailed && _loadPromise === promise) {
                _loadPromise = null; // allow retry once back online
            }
            // The accent-folding index takes a few hundred ms to build;
            // do it while idle so the first accentless tap doesn't wait.
            if (targetLang === 'hu' && typeof requestIdleCallback === 'function') {
                requestIdleCallback(() => { if (!_foldAll && _dictionary && _lang === 'hu') buildFoldIndexes(); });
            }
        }).catch(err => {
            console.error('Lexicon failed to load:', err);
            if (_lang !== targetLang) return;
            _verbIndex = _verbIndex || Object.create(null);
            _wordIndex = _wordIndex || Object.create(null);
            _dictionary = _dictionary || Object.create(null);
            _verbExtra = _verbExtra || Object.create(null);
            _frequency = _frequency || new Map();
            if (_loadPromise === promise) _loadPromise = null;
        });

        _loadPromise = promise;
        return _loadPromise;
    }

    // Runtime twin of build-manifest.py's short_gloss(), used there only
    // for pre-built Parlour Decks. This is for every other path a word
    // reaches an SRS/Deck card from — chiefly tapping it in the Reader —
    // where the raw dictionary gloss ("to hang (to cause something to be
    // suspended, as from a hook, hanger or the like)") would otherwise
    // ride straight onto the card. The Reader popup itself deliberately
    // keeps the full gloss — see showWord()/​_renderWordReadings() in
    // reader.js — since a learner who just tapped a word has room for the
    // detail; a review card testing recall doesn't.
    // A handful of parenthetical tags are grammatical disambiguators we
    // wrote ourselves, not Wiktionary-style explanatory asides — "yours
    // (singular)" and "yours (plural)" (tiéd vs. tiétek) are two different
    // correct answers, and stripping the tag made both read as the bare
    // word "yours" on a review card, so a learner asked to produce the
    // Hungarian from the English translation had no way to tell which one
    // was wanted. Keep these verbatim; still strip everything else.
    const KEEP_PAREN_TAGS = /^(singular|plural|informal|formal|familiar|polite|masculine|feminine)$/i;

    function stripBalanced(text, openCh, closeCh, keep) {
        let out = '', depth = 0, buf = '';
        for (const ch of text) {
            if (ch === openCh) {
                if (depth === 0) { depth = 1; buf = ''; }
                else { depth++; buf += ch; }
                continue;
            }
            if (ch === closeCh) {
                if (depth === 0) continue;
                depth--;
                if (depth === 0) {
                    if (keep && keep.test(buf.trim())) out += openCh + buf + closeCh;
                    continue;
                }
                buf += ch;
                continue;
            }
            if (depth === 0) out += ch;
            else buf += ch;
        }
        return out;
    }

    function shortGloss(text) {
        let first = String(text || '').split(';')[0];
        first = stripBalanced(first, '(', ')', KEEP_PAREN_TAGS);
        first = stripBalanced(first, '[', ']');
        first = first.replace(/^(comparative|superlative|diminutive|augmentative|inflection)\s+of\s+[^:]*:\s*/i, '');
        first = first.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');

        // Cap to the first 3 synonyms, not just a character count — kept in
        // sync with short_gloss() in build-manifest.py, see its comment.
        const parts = first.split(', ');
        if (parts.length > 3) {
            first = parts.slice(0, 3).join(', ') + '…';
        }

        if (first.length > 56) {
            const truncated = first.slice(0, 56);
            const cut = truncated.lastIndexOf(', ');
            first = (cut > 20 ? truncated.slice(0, cut) : truncated.slice(0, 53))
                .replace(/[\s,]+$/, '') + '…';
        }
        return first;
    }

    // Strips only the same redundant Wiktionary-style explanatory
    // parenthetical/bracket clauses shortGloss() does (e.g. "cinema, movie
    // theater (building where movies are shown to an audience)" -> "cinema,
    // movie theater") — but, unlike shortGloss(), keeps every semicolon-
    // joined sense and never truncates or caps synonym count. For the
    // Reader popup specifically: its "full gloss" design intent (see the
    // comment above shortGloss) is about not losing genuine detail, not
    // about preserving encyclopedic restatement that adds nothing a
    // synonym list didn't already say.
    function stripExplanatoryClauses(text) {
        let out = stripBalanced(String(text || ''), '(', ')', KEEP_PAREN_TAGS);
        out = stripBalanced(out, '[', ']');
        return out.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
    }

    function normalise(word) {
        return String(word || '').toLowerCase().replace(/[.,!?¡¿;:"'()]/g, '').trim();
    }

    // "Imperfect, Indicative, 1st person plural" from a verb-index entry
    function describeVerb(a) {
        if (a.form) return FORM_LABELS[a.form] || a.form;
        const bits = [];
        if (a.tense) bits.push(TENSE_LABELS[a.tense] || a.tense);
        if (a.mood) bits.push(MOOD_LABELS[a.mood] || a.mood);
        if (a.polarity === 'negativo') bits.push('negative');
        const person = PERSON_LABELS[a.person + '-' + a.number];
        if (person) bits.push(person);
        return bits.join(', ');
    }

    // Cheap morphological description for nouns/adjectives. The word index
    // gives us lemma + part of speech but not number/gender, and deriving
    // them properly would need the full inflection tables; comparing the
    // surface form against its lemma covers the common regular cases and
    // stays silent when it isn't confident.
    function describeWord(form, lemma) {
        const isPlural = form.endsWith('s') && !lemma.endsWith('s');
        const isFeminine = /a$|as$/.test(form) && /o$/.test(lemma);
        if (isPlural && isFeminine) return 'feminine plural';
        if (isPlural) return 'plural';
        if (isFeminine) return 'feminine';
        return '';
    }

    // Object/reflexive pronouns attach directly onto an infinitive, gerund
    // or affirmative command with no space — "conocerte" (conocer + te),
    // "dármelo" (dar + me + lo) — a fully productive construction, so it
    // can't be enumerated in the verb index the way finite conjugations
    // are (checked: none of these forms are in generated/indexes/verb-
    // index.json, confirmed against 102 real examples found across the
    // course's own reading content, "conocerte" among them). Longest
    // pronoun first so "selo" strips as one clitic pair, not "s" + "elo".
    const ENCLITIC_PRONOUNS = ['selo', 'sela', 'selos', 'selas',
        'nos', 'les', 'los', 'las', 'me', 'te', 'se', 'lo', 'la', 'le'];

    // Acute accents only: ñ and ü are letters, not accents, and stripping
    // them ("enseñar" -> "ensenar") turns a real verb into a non-word.
    const ACUTE = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' };
    function stripAccents(text) {
        return text.replace(/[áéíóú]/g, ch => ACUTE[ch]);
    }

    // a + el and de + el are written as one word, so neither is a
    // dictionary headword ("al" is only there as an initialism).
    const CONTRACTIONS = Object.assign(Object.create(null), {
        del: { lemma: 'de', translation: 'of the; from the', analysis: 'contraction of de + el' },
        al: { lemma: 'a', translation: 'to the; at the', analysis: 'contraction of a + el' }
    });

    // Feminine and plural forms of a past participle ("fundada", "liderados",
    // "inscritas") are not in the verb index, which only lists the masculine
    // singular. Rebuild that form and reuse its participle reading.
    function participleGender(key) {
        const m = /^(.{3,})(a|os|as)$/.exec(key);
        if (!m) return null;
        const label = { a: 'feminine', os: 'plural', as: 'feminine plural' }[m[2]];
        return { masculine: m[1] + 'o', label: label };
    }

    // Every way `word` could be an infinitive/gerund with one or two
    // enclitic pronouns stuck on the end, longest (most specific) match
    // first. A stem only counts if it still looks like a verb form once
    // the pronoun(s) are gone — checked accent-insensitively, since a
    // second pronoun can force a written accent onto the stem ("dar" ->
    // "dármelo") that a bare infinitive never carries. The stem itself is
    // returned accent-stripped too, since that written accent exists only
    // to preserve the pronunciation once the pronouns are attached — the
    // dictionary/verb-index key underneath is always the plain "dar".
    function encliticStems(word) {
        const stems = [];
        const seen = new Set();
        const pushStem = s => {
            if (!seen.has(s)) { seen.add(s); stems.push(s); }
            const plain = stripAccents(s);
            if (!seen.has(plain)) { seen.add(plain); stems.push(plain); }
        };
        const looksLikeVerb = s => /(ar|er|ir|ando|iendo|yendo)$/.test(stripAccents(s));

        for (const p1 of ENCLITIC_PRONOUNS) {
            if (!word.endsWith(p1) || word.length - p1.length < 3) continue;
            const stem1 = word.slice(0, -p1.length);
            if (looksLikeVerb(stem1)) pushStem(stem1);

            for (const p2 of ENCLITIC_PRONOUNS) {
                if (!stem1.endsWith(p2) || stem1.length - p2.length < 3) continue;
                const stem2 = stem1.slice(0, -p2.length);
                if (looksLikeVerb(stem2)) pushStem(stem2);
            }
        }
        return stems;
    }

    // Affirmative imperatives with one or two enclitic pronouns ("dime",
    // "siéntate", "dímelo", "hazlo", "vámonos"): matched strictly against
    // affirmative imperative entries in _verbIndex so short non-verbs never
    // false-match.
    function encliticImperativeForms(word) {
        if (!_verbIndex) return [];
        const out = [];
        const seen = new Set();
        const tryStem = (raw, droppedNos) => {
            const cands = [raw, stripAccents(raw)];
            if (droppedNos) cands.push(raw + 's', stripAccents(raw) + 's');
            for (const c of cands) {
                if (!c || c.length < 2 || seen.has(c)) continue;
                seen.add(c);
                const forms = (_verbIndex[c] || []).filter(a =>
                    (a.mood === 'imperative' && a.polarity !== 'negativo') ||
                    (droppedNos && a.mood === 'indicativo' && a.tense === 'presente' && a.person === 1 && a.number === 'plural') ||
                    (droppedNos && a.mood === 'subjuntivo' && a.tense === 'presente' && a.person === 1 && a.number === 'plural')
                );
                if (forms.length) out.push.apply(out, forms);
            }
        };
        for (const p1 of ENCLITIC_PRONOUNS) {
            if (!word.endsWith(p1) || word.length - p1.length < 2) continue;
            const stem1 = word.slice(0, -p1.length);
            tryStem(stem1, p1 === 'nos');
            for (const p2 of ENCLITIC_PRONOUNS) {
                if (!stem1.endsWith(p2) || stem1.length - p2.length < 2) continue;
                const stem2 = stem1.slice(0, -p2.length);
                tryStem(stem2, p1 === 'nos' || p2 === 'nos');
            }
        }
        return out;
    }

    /**
     * Look up a word, returning every reading we can find.
     *
     * Ordering is deliberate: a word that is itself a dictionary headword
     * comes first, then noun/adjective inflections, then verb forms. Many
     * Spanish words are genuinely ambiguous ("casas" is both "houses" and
     * "you marry"), and at A1/A2 the everyday-noun reading is far more
     * often the intended one — but every reading is returned so the UI can
     * offer the alternatives rather than silently choosing.
     */
    // Hungarian has no gender, no separate verb-index table, and its
    // productive suffixation (see engine/morphology/hungarian.js) means
    // the "peel a pronoun off and look again" fallback below doesn't
    // apply — a single dictionary/word-index/morphology-analyzer pipeline
    // covers it instead.
    function lookupHungarian(word) {
        const key = normalise(word);
        if (!key) return { word: word, readings: [] };
        let result = lookupHungarianKey(key);
        // Only an unresolved word (nothing, or just a compound-split guess)
        // written with no accents at all gets the accent-restoring retry:
        // Hungarian accents are distinctive ("kor" age / "kór" disease /
        // "kör" circle), so a word that resolves as written keeps its own
        // reading, and one that carries any accent was typed with accents.
        if (!result.readings.some(r => !r.compoundParts) && foldHu(key) === key) {
            result = lookupHungarianAccentless(key) || result;
        }
        return { word: word, readings: result.readings, ladder: result.ladder };
    }

    // Texts pasted or typed without accents ("kerdes", "kerdezte") have no
    // exact match. Fold every accented vowel to its bare letter and look for
    // real spellings that fold the same way: first whole words (dictionary
    // headwords and word-index forms — "kerdes" -> "kérdés", "varosban" ->
    // "városban"), then, for inflections neither index lists (any verb
    // form), a dictionary stem plus every accent variant of the remaining
    // suffix ("kerdez|te" -> "kérdez" + "te"/"té"), longest stem first —
    // kept only when it reads as a verb form of that very stem, or is a
    // listed irregular form ("ment|ünk" -> "megy"): the analyser accepts
    // too many odd spellings ("kés"+"ma", English "bans" as an imperative)
    // for a blind guess to be trusted.
    // Each candidate goes through the ordinary exact lookup, so morphology
    // still decides what it actually is.
    const HU_FOLD = { á: 'a', é: 'e', í: 'i', ó: 'o', ö: 'o', ő: 'o', ú: 'u', ü: 'u', ű: 'u' };
    const HU_VARIANTS = { a: ['a', 'á'], e: ['e', 'é'], i: ['i', 'í'], o: ['o', 'ó', 'ö', 'ő'], u: ['u', 'ú', 'ü', 'ű'] };
    let _foldAll = null;    // folded spelling -> real dictionary/word-index spellings
    let _foldDict = null;   // same, dictionary headwords only (stems for the suffix pass)

    function foldHu(text) {
        return text.replace(/[áéíóöőúüű]/g, ch => HU_FOLD[ch]);
    }

    function buildFoldIndexes() {
        const index = (map, form) => {
            const k = foldHu(form);
            const list = map.get(k);
            if (!list) map.set(k, [form]);
            else if (!list.includes(form)) list.push(form);
        };
        _foldDict = new Map();
        _foldAll = new Map();
        Object.keys(_dictionary).forEach(f => { index(_foldDict, f); index(_foldAll, f); });
        // An accentless word-index form folds only to itself, which the exact
        // lookup already tried — skipping those keeps this build cheap.
        Object.keys(_wordIndex).forEach(f => { if (/[áéíóöőúüű]/.test(f)) index(_foldAll, f); });
    }

    function suffixVariants(suffix) {
        let out = [''];
        for (const ch of suffix) {
            const vs = HU_VARIANTS[ch] || [ch];
            out = out.flatMap(prefix => vs.map(v => prefix + v));
        }
        return out;
    }

    function lookupHungarianAccentless(key) {
        const folded = foldHu(key);
        if (!_foldAll) buildFoldIndexes();

        const resolve = (candidates, stem) => {
            const hits = [];
            candidates.forEach(c => {
                if (c === key) return;
                const res = lookupHungarianKey(c);
                const top = res.readings[0];
                if (!top || top.compoundParts) return;
                if (stem && !(top.pos === 'verb' && (top.lemma === stem(c) ||
                    HungarianMorphology.isIrregularVerbForm(c)))) return;
                hits.push(res);
            });
            if (!hits.length) return null;
            // The most frequent restored word wins; the rest stay on as
            // alternate readings (deduped), same as any ambiguous form.
            hits.sort((a, b) => rankOf(a.readings[0]) - rankOf(b.readings[0]));
            const seen = new Set();
            const readings = [];
            hits.forEach(h => h.readings.forEach(r => {
                const k = r.lemma + '|' + r.analysis + '|' + r.pos + ':' + r.translation;
                if (!seen.has(k)) { seen.add(k); readings.push(r); }
            }));
            return { readings: readings, ladder: hits[0].ladder };
        };

        const whole = resolve(_foldAll.get(folded) || []);
        if (whole) return whole;

        // Stems shorter than 2 letters, or suffixes with more than 4 vowels
        // (4^5 spellings), aren't worth guessing at.
        for (let i = folded.length - 1; i >= 2; i--) {
            const stems = _foldDict.get(folded.slice(0, i));
            const suffix = folded.slice(i);
            if (!stems || (suffix.match(/[aeiou]/g) || []).length > 4) continue;
            const variants = suffixVariants(suffix);
            const found = resolve(stems.flatMap(s => variants.map(v => s + v)), c => c.slice(0, i));
            if (found) return found;
        }
        return null;
    }

    function lookupHungarianKey(key) {
        const readings = [];
        const seen = new Set();

        // sense is an already-resolved single sense object ({type, en}),
        // never a raw (possibly multi-sense) dictionary entry — the caller
        // decides which sense applies (direct hit: whichever sorted
        // primary; word-index: always nominal, since that index only ever
        // comes from a noun/adjective's own declension table; analyze():
        // whatever HungarianMorphology already resolved from grammatical
        // context, including a synthesised sense for a prefixed verb that
        // isn't its own dictionary headword — see addPrefixedVerb() in
        // engine/morphology/hungarian.js).
        function add(lemma, sense, analysis, compoundParts) {
            // Translation (and POS) are part of the dedupe key, not just
            // lemma+analysis — two senses under the SAME (lemma, pos) with
            // no suffix to tell them apart ("kormány" = "steering wheel"
            // AND "government", both bare nouns) still need to survive as
            // separate readings rather than the second one silently
            // colliding with the first. POS matters too: "igen" is both an
            // interjection AND a noun glossed identically "yes" — without
            // POS in the key those two would collide on lemma+analysis+
            // translation alone even though they're genuinely different
            // readings.
            const dedupeKey = lemma + '|' + (analysis || '') + '|' +
                (sense ? sense.type + ':' + sense.en : '');
            if (seen.has(dedupeKey)) return;
            seen.add(dedupeKey);
            const reading = {
                lemma: lemma,
                pos: (sense && sense.type) || '',
                translation: sense ? sense.en : null,
                analysis: analysis || ''
            };
            // Only present for HungarianMorphology's last-resort compound
            // split ("haláltök" -> halál + tök) — reader.js checks for
            // this to render the literal-translation caveat instead of a
            // normal reading.
            if (compoundParts) reading.compoundParts = compoundParts;
            readings.push(reading);
        }

        // "The tapped word IS a dictionary headword" used to make analyze()
        // below skip entirely on a direct hit — but a headword can itself
        // collide with an irregular verb form of a completely different
        // word ("ment" is both the dictionary headword for "ment" [to
        // rescue] and megy's irregular past tense "went"), and skipping
        // analyze() meant that second, equally real reading never
        // surfaced at all. Same merge-don't-exclude approach as the
        // word-index case just below now applies here too — see that
        // block's own comment on why a same-lemma collision there stays
        // safe under the final rank-based sort.
        const directHit = !!_dictionary[key];
        // Every sense of the headword, not just the first — a bare tap on
        // "kormány" should offer "government" as an alternate reading
        // alongside "steering wheel", both plain nouns with no suffix to
        // otherwise distinguish them. add()'s dedupe key now includes the
        // translation text specifically so this doesn't collapse to one.
        if (directHit) {
            const entry = _dictionary[key];
            (Array.isArray(entry) ? entry : [entry]).forEach(sense => add(key, sense, ''));
        }

        // Run BEFORE the word-index below, not after: when both a lemma's
        // frequency-tied readings tie exactly (same lemma spelling either
        // way, so identical rank), the final sort is stable and keeps
        // whichever was added first. analyze() already tries verb
        // conjugation before any nominal suffix internally (see its own
        // comment on why), so running it first here means a genuine verb
        // reading is already in `readings` before a same-lemma word-index
        // case reading could contest the tie — resolved every such
        // collision found while building this ("nőtt", "élt", "örült").
        if (typeof HungarianMorphology !== 'undefined') {
            HungarianMorphology.analyze(key, _dictionary, _wordIndex)
                .forEach(r => add(r.lemma, { type: r.pos, en: r.translation }, r.analysis, r.compoundParts));
        }

        // nominalSense() picks the nominal sense specifically for a
        // word-index entry, since that index is nominal-only by
        // construction; if the dictionary no longer has ANY nominal sense
        // for that lemma, skip it (analyze() above is what finds the real
        // reading in that case, same "él" collision as above).
        (_wordIndex[key] || []).forEach(a => {
            // a.lemma === key means this word-index entry is the lemma's
            // own nominative-singular citation form ("július" indexed
            // under "július" itself, case=nom/number=sg) — every common
            // noun/adjective has one, since it's trivially part of the
            // declension table. That's always redundant with the direct-
            // hit branch above: it adds EVERY sense of _dictionary[key]
            // already (including "igen"'s noun "yes", not just its
            // interjection sense), so a word-index entry for the exact
            // same lemma can never contribute a sense direct-hit didn't
            // already cover.
            if (a.lemma === key && directHit) return;
            const sense = (typeof HungarianMorphology !== 'undefined')
                ? HungarianMorphology.nominalSense(_dictionary[a.lemma])
                : null;
            const desc = (typeof HungarianMorphology !== 'undefined')
                ? HungarianMorphology.describe(a)
                : '';
            if (sense || !_dictionary[a.lemma]) add(a.lemma, sense, desc);
        });

        // A reading whose lemma is a strict prefix of the tapped word was
        // reached by stripping a case/possessive/verb suffix off the
        // ORIGINAL surface form — a guess, validated only by the remainder
        // happening to also be a real word. Ranking that guess purely by
        // the guessed lemma's own frequency, with no regard for whether an
        // untouched match (a direct dictionary hit, or a same-length
        // irregular-table lookup) also exists, let a short, very common
        // lemma silently outrank the actual word being looked up: "nagyon"
        // ("very") is itself a dictionary headword, but stripping its
        // superessive "-on" leaves "nagy" ("big") — a real, nominal word,
        // and far more frequent (rank 29) than "nagyon" (rank 46) — so the
        // spurious "big" reading was sorting ahead of the correct "very"
        // one. Demoting every truncated reading below every untouched one
        // (frequency still breaks ties within each group) fixes that
        // without touching genuine homography between two full-length
        // matches ("ment" as "to rescue" vs. "megy"'s irregular past tense
        // "went" — neither is a truncation of "ment", so both stay ranked
        // by frequency exactly as before).
        function isTruncated(r) {
            return key.length > r.lemma.length;
        }
        readings.sort((a, b) => (isTruncated(a) - isTruncated(b)) || (rankOf(a) - rankOf(b)));
        // Pinned to the reading that actually won ranking — see ladder()'s
        // own comment on why ("lakom" is ambiguous between "lakik" the verb
        // and "lak" + possessive, and the ladder must agree with whichever
        // one the popup is showing above it).
        const ladder = (readings.length && typeof HungarianMorphology !== 'undefined')
            ? HungarianMorphology.ladder(key, _dictionary, _wordIndex, readings[0].lemma) : { chain: [], breakdown: [] };
        return { readings: readings, ladder: ladder };
    }

    function lookup(word) {
        const morph = getMorphology(_lang);
        if (morph && typeof morph.lookup === 'function') {
            return morph.lookup(word, {
                normalise: normalise,
                dictionary: _dictionary,
                wordIndex: _wordIndex,
                verbIndex: _verbIndex,
                frequency: _frequency
            });
        }
        if (_lang === 'hu') return lookupHungarian(word);

        const key = normalise(word);
        if (!key) return { word: word, readings: [] };

        const readings = [];
        const seen = new Set();
        const isSpanish = Boolean(_lang && _lang.startsWith('es'));

        function add(lemma, pos, analysis) {
            if (isSpanish && !_dictionary[lemma] && /(ar|er|ir)se$/.test(lemma) && _dictionary[lemma.slice(0, -2)]) {
                lemma = lemma.slice(0, -2);
            }
            // a verb reading of a headword the dictionary files under another part of speech
            const entry = (pos === 'verb' && _verbExtra && _verbExtra[lemma]) || _dictionary[lemma];
            const dedupeKey = lemma + '|' + (analysis || '');
            if (seen.has(dedupeKey)) return;
            seen.add(dedupeKey);
            readings.push({
                lemma: lemma,
                pos: (entry && entry.type) || POS_LABELS[pos] || pos || '',
                gender: entry && entry.gender,
                translation: entry ? entry.en : null,
                analysis: analysis || ''
            });
        }

        // "del" / "al": the contraction leads, ahead of any homograph headword
        if (isSpanish) {
            const contraction = CONTRACTIONS[key];
            if (contraction) {
                readings.push({
                    lemma: contraction.lemma, pos: 'contraction', gender: undefined,
                    translation: contraction.translation, analysis: contraction.analysis
                });
            }
        } else if (morph && morph.contractions && morph.contractions[key]) {
            const contraction = morph.contractions[key];
            readings.push({
                lemma: contraction.lemma, pos: 'contraction', gender: undefined,
                translation: contraction.translation, analysis: contraction.analysis
            });
        }

        // the word is already a dictionary headword
        if (_dictionary[key]) add(key, null, '');
        // ...and its verb reading when the headword is also a verb (circular)
        if (_verbExtra && _verbExtra[key]) add(key, 'verb', 'Infinitive');
        // inflected noun / adjective / adverb
        (_wordIndex[key] || []).forEach(a => add(a.lemma, a.pos, describeWord(key, a.lemma)));
        // conjugated verb
        (_verbIndex[key] || []).forEach(a => add(a.lemma, 'verb', describeVerb(a)));

        const activeMorph = morph || (isSpanish && typeof SpanishMorphology !== 'undefined' ? SpanishMorphology : null);

        // Nothing direct — try peeling one or two attached pronouns off and
        // looking up what's left, itself either a conjugated form (gerunds,
        // commands — checked first) or, failing that, a bare dictionary
        // headword. Whichever finds it, not both: the infinitive form of
        // "conocer" is in *both* the dictionary and the verb index, and
        // without this the two would add the same reading twice.
        if (isSpanish && !readings.length) {
            for (const stem of encliticStems(key)) {
                const verbForms = _verbIndex[stem] || [];
                if (verbForms.length) {
                    verbForms.forEach(a => add(a.lemma, 'verb', describeVerb(a) + ' + pronoun'));
                    break;
                } else if (_dictionary[stem]) {
                    add(stem, null, 'infinitive + pronoun');
                    break;
                } else if (activeMorph && typeof activeMorph.analyze === 'function') {
                    // a verb outside the verb index (gerund or infinitive of
                    // any dictionary verb) still resolves by rule
                    const analyzed = activeMorph.analyze(stem, _dictionary, _verbExtra);
                    if (analyzed.length) {
                        analyzed.forEach(a => add(a.lemma, 'verb', describeVerb(a) + ' + pronoun'));
                        break;
                    }
                }
            }
            if (!readings.length) {
                encliticImperativeForms(key).forEach(a => add(a.lemma, 'verb', describeVerb(a) + ' + pronoun'));
            }
        }

        // Still nothing — the verb index only covers the ~650 verbs in our
        // source corpus, but a reader can paste in ANY text. Fall back to
        // algorithmic conjugation analysis (regular endings, orthographic
        // and stem-vowel changes, irregular-root inheritance) so any verb
        // that's actually in the dictionary still resolves, same idea as
        // HungarianMorphology above.
        if (!readings.length && activeMorph && typeof activeMorph.analyze === 'function') {
            activeMorph.analyze(key, _dictionary, _verbExtra).forEach(a => add(a.lemma, 'verb', describeVerb(a)));
        }

        // Same idea for noun/adjective plural and gender forms: word-index
        // only covers whatever lemmas its own source corpus carries, so a
        // curated table entry can itself be incomplete — "buenas" maps
        // only to the rare noun "buena" there, silently missing the far
        // more common feminine-plural-adjective reading of "bueno". Rather
        // than gating on "found nothing at all" (which "buena"/"buenas"
        // both fail, keeping the gap alive), this runs whenever nothing
        // ADJECTIVE has been found yet — safe to merge alongside whatever
        // noun/verb readings already exist because analyzeWord()'s own
        // gender reconstruction only trusts a candidate when it resolves
        // as an ADJECTIVE itself: Spanish noun gender is lexical, not
        // inflectional, so a coincidental o/a-shaped noun pair (casa
        // "house" / caso "case") is never offered as a false alternate
        // reading of the same word.
        if (!readings.some(r => r.pos === 'adjective') && activeMorph && typeof activeMorph.analyzeWord === 'function') {
            activeMorph.analyzeWord(key, _dictionary).forEach(a => add(a.lemma, a.pos, describeWord(key, a.lemma)));
        }

        // Feminine / plural participle ("fundada", "liderados"): the verb
        // index only has the masculine singular, so add that reading with
        // the gender/number of the tapped form. Merged alongside whatever
        // adjective readings exist, since most such words are both.
        if (isSpanish) {
            const pg = participleGender(key);
            if (pg && !readings.some(r => /^Past participle/.test(r.analysis))) {
                const base = _verbIndex[pg.masculine] || [];
                let parts = base.filter(a => a.form === 'participle');
                if (!parts.length && activeMorph && typeof activeMorph.analyze === 'function') {
                    parts = activeMorph.analyze(pg.masculine, _dictionary, _verbExtra).filter(a => a.form === 'participle');
                }
                parts.forEach(a => add(a.lemma, 'verb', 'Past participle (' + pg.label + ')'));
            }
        }

        // Rank the readings so the likeliest one leads. Proper nouns sink
        // to the bottom (Wiktionary carries many surnames and place names
        // that collide with ordinary vocabulary), then the more frequent
        // lemma wins — that is what separates "vez" (54th most common word
        // in Spanish) from the rare preposition also spelled "veces".
        readings.sort((a, b) =>
            (isProperNoun(a) - isProperNoun(b)) || (rankOf(a) - rankOf(b))
        );

        return { word: word, readings: readings };
    }

    // Longest multi-word expression containing the tapped word, if any.
    // "mucho gusto" means "nice to meet you" — translating the two words
    // separately ("much" + "taste") is actively misleading, so a phrase
    // match takes priority over the individual word.
    const MAX_PHRASE_WORDS = 4;

    function findPhrase(tokens, index) {
        if (!_dictionary || !tokens || index == null) return null;
        const clean = tokens.map(normalise);

        for (let size = MAX_PHRASE_WORDS; size >= 2; size--) {
            // every window of this size that still covers the tapped word
            for (let start = index - size + 1; start <= index; start++) {
                if (start < 0 || start + size > clean.length) continue;
                const parts = clean.slice(start, start + size);
                if (parts.some(p => !p)) continue;
                const phrase = parts.join(' ');
                const entry = bestSense(_dictionary[phrase]);
                if (entry) {
                    return {
                        phrase: tokens.slice(start, start + size).join(' '),
                        pos: entry.type || '',
                        translation: entry.en
                    };
                }
            }
        }
        return null;
    }

    function isProperNoun(reading) {
        return reading.pos === 'proper noun' ? 1 : 0;
    }

    // Unranked lemmas fall outside the top 20k, so they sort after
    // everything that has a rank rather than ahead of it.
    function rankOf(reading) {
        if (!_frequency) return Number.MAX_SAFE_INTEGER;
        const rank = _frequency.get(String(reading.lemma).toLowerCase());
        return rank === undefined ? Number.MAX_SAFE_INTEGER : rank;
    }

    function isLoaded() {
        return _dictionary !== null;
    }

    // A Hungarian dictionary entry is an array of senses (see
    // scripts/import_hu_dictionary.py — "él" is both noun "edge" and verb
    // "to live", kept as two rather than one arbitrarily discarded); a
    // Spanish one is still a single flat object. anySense() normalises
    // either into the single "best" sense a generic caller (this function,
    // search() below, every SRS/Deck card display) wants — grammatical
    // disambiguation between senses only matters inside
    // HungarianMorphology's own lookup/analyse path, which reads the raw
    // (possibly multi-sense) entry itself rather than going through here.
    function bestSense(entry) {
        const morph = getMorphology(_lang);
        if (morph && typeof morph.bestSense === 'function') return morph.bestSense(entry);
        if (morph && typeof morph.anySense === 'function') return morph.anySense(entry);
        if (typeof HungarianMorphology !== 'undefined' && _lang === 'hu') return HungarianMorphology.anySense(entry);
        return entry;
    }

    /** Best dictionary sense for an exact lemma, or null if unavailable. */
    function define(lemma) {
        if (!_dictionary || !lemma) return null;
        return bestSense(_dictionary[String(lemma).toLowerCase()]) || null;
    }

    const WORD_CHAR = /[a-zà-ÿñ]/i;

    // Where q sits inside en (already known to be a substring, at index
    // `at`): a whole word/gloss match beats one that merely starts a word,
    // which beats one buried mid-word — so searching "a" doesn't rank every
    // definition containing "a difficulty..." above an actual match. Tiers
    // are interleaved with the Spanish-side tiers in search() below: an
    // exact English word ("table" -> "mesa") should outrank a Spanish word
    // that merely happens to start with the same letters ("tablero"), which
    // is why this returns 1/3/5 rather than 2/3/4.
    function englishMatchTier(en, q, at) {
        const before = at === 0 ? '' : en[at - 1];
        const after = en[at + q.length] || '';
        const startsWord = at === 0 || !WORD_CHAR.test(before);
        const endsWord = !WORD_CHAR.test(after);
        if (startsWord && endsWord) return 1;
        if (startsWord) return 3;
        return 5;
    }

    /**
     * Free-text lookup across every headword and its translation, for
     * pickers that let a learner find a word rather than tap one (e.g.
     * building a My Deck) — in Spanish ("aeropuerto") or in English
     * ("airport"), since a learner reaches for whichever they know. Ranked
     * by how the query matched (exact lemma, lemma prefix, whole-word
     * translation match, translation prefix, lemma substring, translation
     * substring), then by frequency within each tier — proper nouns and
     * unranked lemmas sink to the bottom of theirs, same reasoning as
     * lookup()'s reading order.
     */
    function foldSearch(text) {
        return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    function search(query, limit) {
        limit = limit || 20;
        const q = normalise(query);
        if (!_dictionary || !q) return [];
        const qFold = foldSearch(q);

        const scored = [];
        for (const lemma in _dictionary) {
            const entry = bestSense(_dictionary[lemma]);

            // A word can match on both sides at once ("mesa" -> "table" is
            // an exact English match; a Spanish query might also happen to
            // prefix-match its own lemma) — take whichever side matched
            // better rather than picking one side and ignoring the other.
            let tier = Infinity;
            if (lemma === q) tier = 0;
            else if (lemma.indexOf(q) === 0) tier = 2;
            else if (lemma.indexOf(q) !== -1) tier = 4;
            else {
                const lFold = foldSearch(lemma);
                if (lFold === qFold) tier = 0.5;
                else if (lFold.indexOf(qFold) === 0) tier = 2.5;
                else if (lFold.indexOf(qFold) !== -1) tier = 4.5;
            }

            const en = (entry && entry.en ? entry.en : '').toLowerCase();
            const at = en.indexOf(q);
            if (at !== -1) tier = Math.min(tier, englishMatchTier(en, q, at));

            if (tier === Infinity) continue;
            scored.push({ lemma: lemma, tier: tier });
        }

        const rank = item => {
            const entry = bestSense(_dictionary[item.lemma]);
            const reading = { pos: entry && entry.type, lemma: item.lemma };
            return (isProperNoun(reading) * 1e9) + rankOf(reading);
        };
        scored.sort((a, b) => a.tier - b.tier || rank(a) - rank(b) || a.lemma.localeCompare(b.lemma));

        return scored.slice(0, limit).map(item => {
            const entry = bestSense(_dictionary[item.lemma]);
            return { lemma: item.lemma, translation: entry.en, pos: entry.type || '' };
        });
    }

    // "el" or "la" for a noun with a known simple gender, so a learner
    // collecting vocabulary gets the article for free rather than having to
    // learn "mesa" and its gender as two separate facts. Deliberately silent
    // for anything not plainly 'm' or 'f' (invariant nouns, "m; f", plurals,
    // etc.) — a wrong guess is worse than no article at all.
    // Feminine nouns stressed on an initial a/ha take "el"/"un" in the
    // singular (el agua, un águila). Has to be a list: "starts with a"
    // alone would also catch la amiga, la abeja, la habitación.
    const STRESSED_A_FEMININE = new Set([
        'agua', 'águila', 'alma', 'arma', 'aula', 'área', 'ala', 'alba', 'ancla',
        'ansia', 'arca', 'arpa', 'asa', 'asma', 'acta', 'alza', 'ama', 'aura',
        'ave', 'aria', 'álgebra', 'ánima', 'ánfora', 'áncora', 'haba', 'habla',
        'hacha', 'hada', 'hambre', 'hampa', 'haya'
    ]);

    function article(lemma) {
        const morph = getMorphology(_lang);
        if (morph && typeof morph.article === 'function') {
            return morph.article(lemma, define(lemma));
        }
        if (!_lang || !_lang.startsWith('es')) return null;
        const entry = define(lemma);
        if (!entry || entry.type !== 'noun') return null;
        if (entry.gender === 'm') return 'el';
        if (entry.gender === 'f') return STRESSED_A_FEMININE.has(String(lemma).toLowerCase()) ? 'el' : 'la';
        return null;
    }

    // "gato" -> "el gato". The single place that formats a lemma with its
    // article, so every screen that lists Spanish words (Decks, Library) does
    // it the same way rather than each re-implementing the m/f check.
    function withArticle(lemma) {
        const morph = getMorphology(_lang);
        if (morph && typeof morph.withArticle === 'function') {
            const entry = define(lemma);
            return morph.withArticle(lemma, entry ? entry.gender : null);
        }
        const a = article(lemma);
        if (!a) return lemma;
        return a.endsWith("'") ? a + lemma : a + ' ' + lemma;
    }

    // Articles a typed answer may put before this noun: the definite and
    // indefinite form of its gender. A stressed-a feminine noun takes
    // el/un, and una is also correct there (una águila). null when the
    // gender isn't known, so graders don't demand an article nobody can
    // check.
    function acceptedArticles(lemma) {
        const morph = getMorphology(_lang);
        if (morph && typeof morph.acceptedArticles === 'function') {
            return morph.acceptedArticles(lemma, define(lemma));
        }
        if (!_lang || !_lang.startsWith('es')) return null;
        const a = article(lemma);
        if (!a) return null;
        if (a === 'la') return ['la', 'una'];
        return define(lemma).gender === 'f' ? ['el', 'un', 'una'] : ['el', 'un'];
    }

    // Rank of a lemma in the frequency list (0 = most common), or null if it
    // falls outside the top 20k or the list hasn't loaded. Used to estimate a
    // My Text's reading level — a coarse proxy, not a real CEFR assessment.
    function frequencyRank(lemma) {
        if (!_frequency) return null;
        const rank = _frequency.get(String(lemma || '').toLowerCase());
        return rank === undefined ? null : rank;
    }

    return {
        load: load, lookup: lookup, isLoaded: isLoaded, article: article,
        withArticle: withArticle, acceptedArticles: acceptedArticles, frequencyRank: frequencyRank,
        define: define, findPhrase: findPhrase, search: search,
        shortGloss: shortGloss, stripExplanatoryClauses: stripExplanatoryClauses,
        registerMorphology: registerMorphology, getMorphology: getMorphology
    };
})();

if (typeof HungarianMorphology !== 'undefined') {
    Lexicon.registerMorphology('hu', HungarianMorphology);
}
if (typeof SpanishMorphology !== 'undefined') {
    Lexicon.registerMorphology('es', SpanishMorphology);
}
if (typeof FrenchMorphology !== 'undefined') {
    Lexicon.registerMorphology('fr', FrenchMorphology);
}
if (typeof ItalianMorphology !== 'undefined') {
    Lexicon.registerMorphology('it', ItalianMorphology);
}
if (typeof PolishMorphology !== 'undefined') {
    Lexicon.registerMorphology('pl', PolishMorphology);
}
if (typeof CzechMorphology !== 'undefined') {
    Lexicon.registerMorphology('cs', CzechMorphology);
}
if (typeof SlovakMorphology !== 'undefined') {
    Lexicon.registerMorphology('sk', SlovakMorphology);
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = Lexicon;
}

