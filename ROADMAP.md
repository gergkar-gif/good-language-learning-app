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

168. **Hungarian B2 & C1 curriculum redesign & remaining Spanish C1 rebalance (added 2026-12-22; Spanish C1 surgical polish done 2026-12-22 — ACHIEVED.md 168).** **PARKED (content closed 2026-12-04).**
    - **HU C1 (`docs/hu-c1-redesign-proposal.md`):** Audit against ECL, ELTE Origó, BME and DELE/PCIC C1 syllabi confirmed HU C1 (72 units, 432 lessons, 3,694 exercises) suffers from heavy academic/political-science drift, PhD/linguistics metalanguage vocab, 0 listening exercises, only 13.2% C1 grammar drills, and a 4× *jogállamiság* `c1-test.json`. Spanish C1's surgical polish (2 new PCIC C1 grammar skills across 4 units + 220–250 word `c1-test.json` writing) shipped 2026-12-22; only optional broader B1/B2-to-C1 exercise rebalancing across the remaining 14 zero-C1-grammar ES C1 units remains parked.
    - **HU B2 (`docs/hu-b2-audit.md`, audited 2026-12-22):** Same structural/thematic drift as HU C1 — 72 units (36 core + 36 culture, 5,294 exercises) where core units mirror the 36 intellectual-history culture essays, 0 listening exercises (0%), 91.3 vocab entries/unit on the culture track (4.5× cap), only 2 spoken/colloquial units, and heavy B2↔C1 topic duplication (constitutional law, ombudsman, Visegrád, satire, rhetoric). Healthier than C1 on grammar drill share (28.8% across all 23 B2 skills), core vocab register (only Unit 36 `mastery-voice` leaks linguistics jargon), and `b2-test.json` (practical, no rewrite needed).
    - **HU C1 & B2 direction (updated 2026-12-24):** User decided to **keep both 36-unit `culture` tracks untouched** and focus pre-launch on a **core-only surgical redo** (HU B2 core 36 units + HU C1 core 36 units + `content/hu/tests/c1-test.json`). Remaining `*(sign-off)*` before editing HU content/skills: (1) approve 6 HU B2 core replacements + 9 HU C1 core replacements + 27 HU C1 reframes (trimming vocab from ~49 → ~25–30, stripping PhD/linguistics jargon, adding listening) vs. a lighter C1 pass; (2) add the 7 new C1 grammar skills to `skills/hu.json` + `skills/frozen-hu.json`; (3) listening audio cap (~10–12% full vs. 1 item/lesson to stay inside Chirp 3: HD's 1M char/month free cap); (4) broaden `content/hu/tests/c1-test.json` beyond 4× *jogállamiság* (200–250 words writing).
    - **State:** Full 15-level core/track audit run 2026-12-24: ES A1–C1 structurally clean (ES B2 Units 32–36 Spanish-numbered titles in `es-es` + `es-latam` fixed, refrozen, manifests rebuilt, `validate-content.py --changed` passed; uncommitted); HU A2 core (0.8% list) & HU B1 core (0.0% list) have a listening-modality gap only; HU C1 core averages 49.0 voc/unit (42–68) with 0% listening and 19.5% C1 grammar drills; 6 `taught_in` skill anchors live inside proposed replaced core units and MUST be re-taught on the matching screens so frozen `culture` tracks stay valid (`agentless-constructions` `b2-15-01-a-gr`, `contrastive-discourse-markers` `b2-16-02-a-gr`, `diplomatic-softening` `b2-29-01-a-gr`, `b2-cleft-identification` `b2-33-01-a-gr`, `evaluative-stance` `c1-12-02-a-gr`, `epistemic-modality` `c1-22-01-a-gr`).
    - **Next (fresh-chat model playbook):** (1) **Phase 1 — Gemini Carbon (High):** lock the 6 HU B2 + 9 HU C1 core replacement map preserving all 6 `taught_in` anchors, add the 7 new HU C1 grammar skills (`skills/hu.json` + `skills/frozen-hu.json`), run `python scripts/build_skill_registry.py`. (2) **Phase 2 Pilot (Hard Stop) — Gemini Neon (Medium) + Carbon (High) review:** unfreeze & run 2 HU C1 units (`syntactic-compression` reframe + `computational-linguistics` replace preserving `epistemic-modality`), check Hungarian naturalness in browser. (3) **Phase 3 Batched Core Redo — Gemini Neon (Medium) or Orchestrator (Neon):** HU B2 core first (6 replace + 30 polish/listening), then HU C1 core (9 replace + 27 reframe) + `c1-test.json`, max 2 concurrent subagents, `validate-content.py --changed` + `check-content.py --changed` + `lock_tags.py` + `freeze_unit.py` per batch. (4) **Phase 4 Sync — Gemini Helium (Medium):** `python build-manifest.py`, `audit_scenario_vocabulary.py`, `test-diagnostic-engine.js`, `audit-exercise-audio.js`, `walk_lessons.js hu b2|c1`.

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
