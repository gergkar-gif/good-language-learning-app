# Roadmap

Open work only, ranked. Finished work goes to `ACHIEVED.md` (same item number);
standing rules live in `AGENTS.md`, `DESIGN.md` and `docs/`. Restructured with
the user on 2026-12-04 (grill session); what left this file is in ACHIEVED.md
under "Roadmap clean-up (2026-12-04)".

State on 2026-12-04: every unit of every course-level is frozen (hu, es-es,
es-latam, A1–C1; `python scripts/freeze_unit.py --status`), `check-content.py`
reports 0 errors at every level, `validate-content.py` passes.

---

## 1. Now: launch

157. **Public launch for strangers, then Google Play, then the App Store (order set by the user 2026-12-03).** Done so far: ACHIEVED.md 157 and "Google Play prep". Decisions from the 2026-12-03 grill session (all applied, ACHIEVED.md 157): zero running budget on free tiers (TTS caps fit Chirp 3: HD's free 1M characters a month; Google Cloud budget alert at £1); controller named, contact@parlour.me.uk; resident in Hungary, NAIH, Hungarian law; 16+ for accounts and the Friends board; accessibility claim "built towards WCAG 2.2 AA, automated checks pass, screen reader not yet tested" (`PRODUCT.md`); Spanish B1–C1 ships as a demo with the flag button and no native check; personal Google Play account with ~15 friends-and-family testers; quiet soft launch, watch bug reports and costs for 2–3 weeks, then wider. In order:
    1. **Before the web launch:** nothing left from the user's list (158(a), the es-latam scenarios set in Spain, done 2026-12-04). Proposed, *(sign-off)*: 158(o), the Spanish writing exchanges written without accents.
    2. **Web soft launch:** post in a few learner communities; run `node scripts/walk_lessons.js <course> <level>` against the live site once (it has only run locally, and skips speaking and challenge steps and wrong-answer paths); watch bug reports and TTS/Workers usage for 2–3 weeks.
    3. **Before Google Play** (user, 2026-12-04): item 154 ("known", not just "seen"); item 159 (offline lesson audio); TWA signing and the real `.well-known/assetlinks.json`; the Data safety form; the closed test (about 12 testers for 14 days for new personal accounts, from memory: check on support.google.com, unreachable from the cloud session).
    4. **App Store (last):** guideline 4.2 rejects a repackaged website, so a Capacitor-style build with bundled content and some native behaviour; check whether Sign in with Google triggers 4.8; magic links need universal links; check browser speech recognition in WKWebView (the cloud transcription path may have to cover iOS); a Mac or cloud build and the yearly fee.
    - **WCAG 2.2 AA leftovers, not launch blockers (ACHIEVED.md 157):** no real screen-reader pass (NVDA or VoiceOver) on a lesson and sign-in; untagged language of parts in the Hungarian verb studio tables, bracketed translations ("[¿Cuál era…?]"), mixed `.hce-row-inline` counts, and `___` multiple-choice questions with an English frame (`markTargetLanguage` in `engine/lessons.js`); bare unaccented options ("como", "kutya") stay untagged by design; the `.nav-brand` logo is a clickable `div`.

154. **Practice offers need "known", not just "seen" (added 2026-10-12; before Google Play, user 2026-12-04).** Speaking / Translation / Listening offers draw only on sentences from reached lessons (ACHIEVED.md 154), but a sentence counts once its lesson is done, even if the learner failed it in review, and `_isLemmaKnown` (`engine/recommendationEngine.js`) counts any SRS review as known. Split seen (lesson done) from known (passed review / `strong`+): speaking and writing need known, listening and reading seen. *(sign-off on thresholds: proposed 90–95% known for speaking/writing, 85% seen for listening/reading, minimum 8 sentences)*. Later, once this holds: unknown words within a sentence (≤10%, needs a lemmatiser; `word-lesson-index.json` is keyed by lemma); what to do with backfill sentences (1531 es-latam, 1208 hu, never offered by engine launches); scoring candidates instead of fixed precedence, `outcomeStats()` down-ranking, a "why this" line *(sign-off)*.

159. **Offline lesson audio (added 2026-10-30 as an idea; before Google Play, user 2026-12-04).** Audio is cached (R2 in `cloudflare-worker/tts-worker.js`, IndexedDB in `engine/tts.js`) only once heard or preloaded, and lessons never call `ParlourTTS.preload` (only `leveltest.js`, `verbs/table.js`, `decks/blast.js`, `reader.js` do). Offline on an unheard lesson the learner gets device speech, and many Android and desktop systems have no Hungarian voice. (1) Preload a lesson's spoken text when it starts (or a unit's when it opens), from what `engine/exercise-audio.js` would say; mind the free-tier TTS caps (item 157). (2) `sessionKey()` in `engine/tts.js` carries a hand-bumped `v4` prefix: derive it from the text-cleaning rules or add a check, so a cleaning change refreshes cached audio.

158. **Post-freeze content leftovers (added 2026-12-04; replaces the open parts of items 125, 130, 148, 152 and 153, each line checked on disk 2026-12-04).** None blocks the launch; (o) is proposed as a pre-launch fix. Frozen units need a review for every edit (`check-content.py --changed` blocks them).
    - (b) 15 `story-quote` suspects, nearly all real quotations: HU B1 (Fundamental Law preamble, Himnusz title, Nemzeti dal, *Aki nincs ellenünk…*, *A vas és acél országa…*, *Cum Deo pro Patria et Libertate*, each in segment and unit story) and HU B2 (`b2-eszmetortenet-02-eotvosjozsef` title, `b2-jogvedelem-05-hivatalosbeadvany` model petition). Check each against a source and accept, or paraphrase.
    - (c) 14 `unmet-word` suspects at A1–A2, mostly names: hu `a2-177-writing-1` *nyelvtanulóként*; es-es `a1-03c-05-r03`, `a1.abi.02.ex09`, `a2.condicionalsimple.01/05.ex07`, `a2.vosotrospeninsular.05.ex07`; es-latam `a2.19.05`, `a2.20.05`, `a2.condicionalsimple.05` (*chile*, *argentina*). List: `python scripts/check-content.py <course> <level>`.
    - (d) Frozen B1 unmet words: `node scripts/unmet-words.js es-es b1` ~45 hits, `es-latam b1` ~55 (mostly names; real ones include *facilita*, *afecta*, *adaptábamos*, *golpeado*, *conmoverá*).
    - (e) Exercises in files but in no lesson: es-es 67, es-latam 89 ids (many are `b1-NN-05` ex11/12/18/19; es-latam includes all 20 of `b1-subjuntivo-practica-ex.json`, which also holds the last 3 retired slugs `conectores-con-subjuntivo` and 1 above-level tag). Write a check script, then wire in or delete each.
    - (f) C1 forms in frozen es-latam content: 7 (`python scripts/check_es_c1_forms.py es-latam --track core`: `relativos-el-cual` 2, `infinitivo-compuesto-nominal` 3, `comparativas-de-lo-que` 2; B2 classics b2-15, b2-23, b2-30 among them).
    - (g) Recap references whose named unit doesn't show the form: `python scripts/check_unit_refs.py es-latam b1 --named` 57, `b2` 13; read each.
    - (h) B2 story `summary` language is inconsistent: es-es 70 of 72 in Spanish, es-latam mostly English (70 of 504 Spanish). Pick one.
    - **Decisions for the user:** (i) B1 prerequisite order, 4 pairs exempted in `KNOWN_PREREQ_ORDER` (`scripts/validate-content.py`): `estilo-indirecto-informacion` ← `estilo-indirecto`, `hypothetical-structures` ← `si-clauses`, `opinion-verbs-mood` ← `giving-opinions`, `correlativos-no-solo-sino` ← `sino-vs-pero`. (j) Keep `como-condicional-subjuntivo` (recommended: keep). (k) HU: five A1/A2 skill titles name a word their screen never shows (`kell-infinitive` *muszáj*, `mert-because` *ezért*, `kellene` *ajánlott*, `ha-clause` *amennyiben*, `concessive-annak-ellenere` *habár*); 17 HU B1 core units teach no registry skill; resultative *-ra/-re* (B2 Unit 61) has no skill and is tagged `ra-re`. (l) ES B1: a ceiling for lesson word lists; b1-07-02 and b1-08-03 teach no new grammar; no item on *me parece que*; structured-writing prompts in Units 1–27 may not pin their stored answer. (m) A per-course `taught_in` map for skills whose screen exists in one course only (`ser-passive`, `prepositional-phrases`, `verbos-regimen-preposicional`, `relativo-posesivo-cuyo`, `cuanto-mas-tanto-mas`, `correlativos-no-solo-sino`); **User: later.**
    - (n) The Instituto Cervantes *Plan curricular* check of the ES B1 skill list (the site redirects to a maintenance page from the container).
    - (o) **Spanish writing exchanges have almost no accents** (found 2026-12-04): `content/es-es/writing-exchanges.json` and `content/es-latam/writing-exchanges.json` (12 exchanges each, 15 and 18 accented letters in the whole file; the Hungarian one has 1,016) write *cumpleanos*, *espanol*, *Podria*, *dos anos* ("two anuses"), with no ¿ or ¡. Not a style choice (nothing in `scripts/generate_writing_exchanges.py` says so). Restore accents and opening marks in prompts, cues, hints and keywords in both courses, by hand or a reviewed agent pass (a script can't guess them safely); the generators refuse to run (ROADMAP 158(a), ACHIEVED), so edit the JSON.

---

## 2. Next, after launch (ranked)

131. **Skill map (added 2026-10-04; the post-launch headline, user 2026-12-04).** Like Kwiziq's Brainmap, with vocabulary too: one cell per fine skill, grouped by family × level, coloured by the learner model's states (not seen, weak, developing, strong) plus "mislearned" from `distractor_skills`; a cell opens its `taught_in` screen or the unit's words; level scores add up the cells; `requires` allows testing out. Likely home: Journey; design it against `home-screen-spec` and DESIGN.md first. Prerequisite: `LearnerModel` must record which option a learner picked on a choice item and map it through `distractor_skills` (the engine doesn't read them yet).

104. **C1 exam prep (added 2026-09-28; the rest is built, ACHIEVED.md 104).** DELE A1–B2, ECL A1–B2, CCSE and the Hungarian cultural exam exist (audited 2026-11-26). Open: DELE C1 (es-es, es-latam) and ECL C1 (hu), on the same `engine/cefr-exam.js` shell and pass rules.

160. **Small engine and test fixes (added 2026-12-04, from item 155).** The placement diagnostic and the level tests share `readingScores[level]` (a 2/2 there blocks a later 7/8; nothing reads the key yet); `tests/drills/test-diagnostic-test.js` tests a copy of the placement logic instead of the real one; `validate-content.py` skips `diagnostic-test.json`.

---

## 3. Parked

149. **New lesson courses (one-button course generation).** **PARKED by the user 2026-12-04 until launch data shows demand.** Italian, French, Czech, Polish and Slovak exist as Workshop-only courses (dictionaries, morphology, drillers, exam prep; ACHIEVED.md "course integration" entries). A full lesson course would follow `docs/course-generation-brief.md` and `docs/unit-pipeline-log.md` (Sonnet regeneration was the cheapest route in the 2026-10-10 pilot, `imports/review/pilot-results.md`), start with a reviewed dry run on a small slice of Italian A1, and set up AGENTS.md § "Adding a new course" before any content.

---

## 4. Ideas (unscoped, ranked by value for effort)

1. **Word-level error hints on typed answers:** "right word, wrong form" from `Lexicon` / HU morphology on top of `generateAnswerDiff()`; makes the 2nd and 3rd tries useful in a course built on suffixes and conjugations.
2. **"Can't listen right now"** for listening and dictation steps, like `lessonSkipSpeaking()`; and recycle snoozed steps (snoozed speaking steps are dropped from `missedSteps` in `nextLessonStep()`).
3. **Choose which Workshop modules are shown:** with exams, studios and drillers across eight languages, an onboarding toggle or settings page to hide unused sections.
4. **Library comprehension:** recount coverage (the 2026-09-24 audit is stale), backfill questions where missing, interleave checks between paragraphs, link reading results to the Can-Do Journey.
5. **Long-form listening:** a Listening Lab of ~2-minute multi-voice TTS dialogues and monologues with questions, A1 to C1, extending the single-sentence Listening Driller.
6. **Hands-free audio review:** a unit's sentences as English → pause → target language, from the `english` fields; shares a player with "listen through a shelf" (244 ES readings have audio). Test screen-lock behaviour on real phones first.
7. **Minimal-pairs listening:** hear one word, pick which of two (HU length: *kor/kór*, *szel/szél*; ES stress and r/rr); HU recorded pairs exist in `content/hu/audio/sounds/`.
8. **Artifacts:** real menus, signs, tickets shown once the learner knows their words and grammar (matched by `teaches` tags), kept as a collection; image rights first (`CREDITS.md`).
9. **Story follow-ups:** "drill this story" (cloze from its sentences), save a sentence as a card, an optional 5-word preview before a story, use "% familiar" in recommendations.
10. **Driller answer audio:** the "exercises speak the right answer" rule (ACHIEVED.md 122) for the Workshop Grammar and Vocabulary drillers; re-run `node scripts/audit-exercise-audio.js` after big content passes.
11. **Retype the answer after a reveal** (changes the lesson gating rule: always on or optional).
12. **Sentence-builders accept more than one word order** (plan in ACHIEVED.md 144; PARKED by the user 2026-10-07).
13. **Library look:** book-spine shelf view, timeline covers for history tracks (optional `era` field), covers derived from the topic.
14. **Citizenship exam-readiness view** for HU B1 (per-topic status across the track).
15. **Share into Parlour:** a Web Share Target in `manifest.webmanifest` opening My Texts (installed Android PWA only).
16. **Journey stats:** words read and listening time (counted, not estimated); custom review that leaves the SRS schedule alone (check Decks' Learn/Match first).
17. **"Assumed known" after test-out** instead of fully known, if placed learners find the Reader too generous.
18. **Milder length give-aways** (1.5×, about 3,600 items).
19. **An es-es B2 culture track (Spain)**, when the user wants one.
20. **Culture-track extras:** slang and colloquial expressions, curated recommendations, exam-focused writing and speaking units.
21. **IP / attribution audit** of third-party content (word lists, texts, images, audio) next to `CREDITS.md` and an AI-use disclosure.
22. **Teacher portal:** separate teacher log-in, class management and monitoring (long shot).

**Left out on purpose, don't propose again:** hearts and energy, leagues, duels and leaderboards, gems, shops and paid streak repair, double-XP days, home-screen widgets (not possible for a PWA), community correction (needs moderation), AI mnemonic images, script tracing, filter chips in the Library search (2026-10-02). Dropped 2026-12-04: new app sounds, legal and trademark registration as a task (privacy and terms are done), the hero "boot-up" load animation (clashes with DESIGN.md), sourcing exercises from ProfeDeELE (copyrighted), a separate "B2+ civic education engine" (the HU and ES culture tracks cover it), describe-a-photo (DELE and ECL photo tasks exist), native-speaker review items (the flag button covers them, user 2026-12-04).
