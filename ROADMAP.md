# Roadmap

Open work only, ranked. Finished work goes to `ACHIEVED.md` (same item number);
standing rules live in `AGENTS.md`, `DESIGN.md` and `docs/`. Restructured with
the user on 2026-12-04 (grill session); what left this file is in ACHIEVED.md
under "Roadmap clean-up (2026-12-04)".

State on 2026-12-04: every unit of every course-level is frozen (hu, es-es,
es-latam, A1–C1; `python scripts/freeze_unit.py --status`), `check-content.py`
reports 0 errors at every level, `validate-content.py` passes.

**Lesson content is closed (user, 2026-12-04):** no more Hungarian or Spanish
content fixes or additions; only functionality (engine, app, launch) is worked
on. A content problem a learner reports through the flag button is the only
exception.

---

## 1. Now: launch

157. **Public launch for strangers, then Google Play, then the App Store (order set by the user 2026-12-03).** Done so far: ACHIEVED.md 157 and "Google Play prep". Decisions from the 2026-12-03 grill session (all applied, ACHIEVED.md 157): zero running budget on free tiers (TTS caps fit Chirp 3: HD's free 1M characters a month; Google Cloud budget alert at £1); controller named, contact@parlour.me.uk; resident in Hungary, NAIH, Hungarian law; 16+ for accounts and the Friends board; accessibility claim "built towards WCAG 2.2 AA, automated checks pass, screen reader not yet tested" (`PRODUCT.md`); Spanish B1–C1 ships as a demo with the flag button and no native check; personal Google Play account with ~15 friends-and-family testers; quiet soft launch, watch bug reports and costs for 2–3 weeks, then wider. In order:
    1. **Before the web launch:** nothing left.
    2. **Web soft launch:** post in a few learner communities; run `node scripts/walk_lessons.js <course> <level>` against the live site once (it has only run locally, and skips speaking and challenge steps and wrong-answer paths); watch bug reports and TTS/Workers usage for 2–3 weeks.
    3. **Before Google Play** (revised to native Capacitor app, user 2026-12-06; replaces TWA plan — see `docs/google-play-release.md`): scaffold Capacitor Android (`uk.me.parlour.app`) with a runtime-only `dist/` bundle script (verify zipped `content/` size stays under Play's 200 MB base limit); wire native mic/speech recognition + Android AudioFocus in `engine/speech-input.js` behind `Capacitor.isNativePlatform()`; switch Google Sign-In to native Android Credential Manager + Android OAuth Client ID; allow `https://localhost` in Cloudflare Worker CORS and handle Turnstile for native builds; configure Android App Links in `AndroidManifest.xml` + `.well-known/assetlinks.json` (both SHA-256 fingerprints from Play Console → App integrity) for magic links; build signed `.aab` in Android Studio (Play App Signing); run the closed test (at least 12 testers opted in for 14 continuous days, Play Console Help 14151465); complete store graphics (1024×500 feature graphic, screenshots) and the Data safety form from `docs/google-play-release.md` (user 2026-12-07: declare both the 2-day hashed IP and Turnstile/YouTube under Device or other IDs → Fraud prevention).
    4. **App Store (last):** reuses the Capacitor build and native plugins from step 3; check whether Sign in with Google triggers 4.8; magic links need universal links; check native speech recognition on iOS (cloud transcription path as fallback); a Mac or cloud build and the yearly fee.
    - **WCAG 2.2 AA leftovers, not launch blockers (ACHIEVED.md 157, 164):** no real screen-reader pass (NVDA, VoiceOver, or TalkBack) on a lesson and sign-in; bracketed translations ("[¿Cuál era…?]"); bare unaccented options ("como", "kutya") stay untagged by design.

154. **Practice offers: what is left after "known" and skip down-ranking (added 2026-10-12; known/seen split done 2026-12-04, `outcomeStats()` skip down-ranking done 2026-12-07 in F7 — ACHIEVED.md 154).** Deferred until post-launch usage data (user 2026-12-07): unknown words within a sentence (≤10%, needs a lemmatiser; `word-lesson-index.json` is keyed by lemma); what to do with backfill sentences (1531 es-latam, 1208 hu, never offered by engine launches); weighted candidate scoring instead of fixed precedence, a "why this" line *(sign-off)*; tightening a lesson out of "known" when one of its recycle cards turns weak.

163. **Personal FSRS weights (split from 162, 2026-12-05).** Fit FSRS-6 weights per learner from the review log (`engine/reviewLog.js`, spec `docs/srs-spec.md` § Phase 2) once learners have enough ratings, a few thousand reviews; until then the default weights stay. Not started; low priority until there are real logs to fit.

---

## 2. Next, after launch (ranked)

165. **Exam Prep post-launch review & re-enable (added 2026-12-08).** Exam Prep is hidden in Workshop pre-launch (`SHOW_EXAMS = false` in `engine/workshop.js`; DELE/ECL/CCSE/Cultural Exam modules and content files remain in place, copy trimmed from `index.html`, `engine/home.js`, `engine/guide.js`). Audit DELE A1–C1, ECL A1–C1, CCSE, and the Hungarian Cultural Exam end-to-end before flipping `SHOW_EXAMS = true` and restoring the public copy.

---

## 3. Parked

149. **New lesson courses (one-button course generation).** **PARKED by the user 2026-12-04 until launch data shows demand.** Italian, French, Czech, Polish and Slovak exist as Workshop-only courses (dictionaries, morphology, drillers, exam prep; ACHIEVED.md "course integration" entries). A full lesson course would follow `docs/course-generation-brief.md` and `docs/unit-pipeline-log.md` (Sonnet regeneration was the cheapest route in the 2026-10-10 pilot, `imports/review/pilot-results.md`), start with a reviewed dry run on a small slice of Italian A1, and set up AGENTS.md § "Adding a new course" before any content.

167. **C1 grammar explanations in the target language (added 2026-12-17).** **PARKED (content closed 2026-12-04).** Rewrite C1 grammar explanations across courses (`hu`, `es-es`, `es-latam`, and any future C1 courses under item 149) in the target language instead of English. Revisit when lesson content reopens or before generating new C1 courses; update `docs/course-generation-brief.md` and course authoring guides alongside the change.

168. **Hungarian B2 & C1 curriculum redesign & remaining Spanish C1 rebalance (added 2026-12-22; Spanish C1 surgical polish done 2026-12-22, HU Phase 1 lock + Phase 2 C1 pilot done 2026-12-24, entire 36-unit HU B2 core overhaul done 2026-12-27, all 9 HU C1 core replacements + Batch 1 `c1-01, 03..08` + Batch 2 `c1-09..11, 13..16` reframes done 2026-12-31 — ACHIEVED.md 168).**
    - **HU C1 (`docs/hu-c1-redesign-proposal.md`) & HU B2 (`docs/hu-b2-audit.md`):** Both 36-unit `culture` tracks remain frozen and untouched. Core-only surgical redo locked and signed off 2026-12-24 in `docs/hu-b2-c1-core-redo-map.md`: **HU B2 core (all 36 units DONE — 6 replacements + 30 polish/listening units)**; **HU C1 core (24 / 36 DONE: all 9 replacements + pilot reframe `c1-02` + Batch 1 `c1-01, 03..08` + Batch 2 `c1-09..11, 13..16`; 12 remaining reframes**, trimming vocab from ~49 → ~25–30, stripping PhD/linguistics metalanguage, drilling 22 C1 grammar skills, 1 listening item/lesson), plus broadening `content/hu/tests/c1-test.json` beyond 4× *jogállamiság* (200–250 words writing). Optional broader B1/B2-to-C1 exercise rebalancing across the remaining 14 zero-C1-grammar ES C1 units remains parked.
    - **State:** Verified on disk 2026-12-31 (`hu b2: 72 / 72 frozen`, `hu c1: 72 / 72 frozen`, `validate-content.py --changed` `hu: 324 passed, 0 failed`, `check-content.py hu c1 <id>` 0 errors / 0 suspects across all completed units, `check_unit_refs.py hu c1` 0 issues in Batches 1–2, `check_unused_exercises.py hu --level c1 --strict` 0 unused, `test-diagnostic-engine.js` ALL PASS, `audit_scenario_vocabulary.py --lang hu` 18/18 at 100%, direct `gate()` check `blocked=[], errors=0, suspects=0`):
      - **HU B2 core (36 / 36 units complete & frozen):** All 6 replacements (`b2-11, 15, 16, 25, 29, 33`) and all 30 kept/polished units (`b2-01..10, 12..14, 17..24, 26..28, 30..32, 34..36`) carry 1 listening item/lesson (216/216 lessons), `30.6%–76.5%` genuine B2 grammar share (0 zero-B2-grammar units, all thin B2 skills boosted), `b2-24` trimmed to 27 lemmas, capstone `b2-36` stripped of all linguistics metalanguage (26 lemmas, 18-skill synthesis), tag-locked, and refrozen with 0 accepted findings.
      - **HU C1 core (24 / 36 units complete & frozen):** All 7 new C1 grammar skills live in `skills/hu.json` + `skills/frozen-hu.json`; pilot reframe `c1-02` (`syntactic-compression`), **all 9 replacement units** (`c1-12, 20, 22, 25, 27, 30, 32, 35, 36` hitting 22/22 C1 grammar skills, 86.0%–89.5% C1gr), **Batch 1 reframes** (`c1-01, 03..08`: 26 unique lemmas/unit, 59 ex/unit, 6 listening/unit, 54.4%–82.5% C1gr, `definite-indefinite-complex` @ `c1-08-04-a-gr` with 19 ex), and **Batch 2 reframes** (`c1-09..11, 13..16`: 26 unique lemmas/unit, 59 ex/unit, 6 listening/unit, 84.2%–89.5% C1gr, `verb-case-governance-c1` @ `c1-13-01-a-gr` with 27 ex, `productive-word-formation` @ `c1-14-05-a-gr` with 14 ex) are authored, tag-locked, manifest/index-synced, and frozen.
    - **Next (Phase 3 HU C1 Core Reframes — fresh chat):** Follow `docs/hu-b2-c1-core-redo-map.md` § 3B (max 2 concurrent subagents): (1) **12 remaining HU C1 core reframes** (`c1-17, 18, 19, 21, 23, 24, 26, 28, 29, 31, 33, 34`, preserving `*miként … akként*` on `c1-17`, **`elengedhetetlen` on `c1-18-02-a-gr`**, `scalar-adverbs` @ `c1-19-05-a-gr`, `*szembeötlően*` on `c1-21`, `*míg … addig*` on `c1-23`, and all frozen-culture recaps); (2) **`content/hu/tests/c1-test.json`** (200–250w writing, diversified topics) + **Phase 4 Sync** (`build-manifest.py hu`, `build_grammar_index.py hu`, `build_grammar_guide_index.py hu`, `build_translation_index.py hu`, `audit_scenario_vocabulary.py`, `test-diagnostic-engine.js`, `audit-exercise-audio.js`).

---

## 4. Ideas (unscoped, ranked by value for effort)

1. **Word-level error hints on typed answers:** "right word, wrong form" from `Lexicon` / HU morphology on top of `generateAnswerDiff()`; makes the 2nd and 3rd tries useful in a course built on suffixes and conjugations.
2. **"Can't listen right now"** for listening and dictation steps, like `lessonSkipSpeaking()`; and recycle snoozed steps (snoozed speaking steps are dropped from `missedSteps` in `nextLessonStep()`).
3. **Choose which Workshop modules are shown:** with exams, studios and drillers across eight languages, an onboarding toggle or settings page to hide unused sections.
4. **Library comprehension:** interleave the stories' existing questions between paragraphs, link reading results to the Can-Do Journey (no new questions: content is closed).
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
16. **Journey stats:** words read and listening time (counted, not estimated). (Custom review that leaves the schedule alone shipped as "Practice the rest", ACHIEVED.md 162.)
17. **"Assumed known" after test-out** instead of fully known, if placed learners find the Reader too generous.
18. **IP / attribution audit** of third-party content (word lists, texts, images, audio) next to `CREDITS.md` and an AI-use disclosure.
19. **Teacher portal:** separate teacher log-in, class management and monitoring (long shot).

**Left out on purpose, don't propose again:** hearts and energy, leagues, duels and leaderboards, gems, shops and paid streak repair, double-XP days, home-screen widgets (not possible for a PWA), community correction (needs moderation), AI mnemonic images, script tracing, filter chips in the Library search (2026-10-02). Dropped 2026-12-04: new app sounds, legal and trademark registration as a task (privacy and terms are done), the hero "boot-up" load animation (clashes with DESIGN.md), sourcing exercises from ProfeDeELE (copyrighted), a separate "B2+ civic education engine" (the HU and ES culture tracks cover it), describe-a-photo (DELE and ECL photo tasks exist), native-speaker review items (the flag button covers them, user 2026-12-04); all lesson-content leftovers (item 158), milder length give-aways, an es-es B2 culture track and culture-track extras (content is closed, user 2026-12-04).
