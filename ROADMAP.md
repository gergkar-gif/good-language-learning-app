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
    - **WCAG 2.2 AA leftovers, not launch blockers (ACHIEVED.md 157):** no real screen-reader pass (NVDA or VoiceOver) on a lesson and sign-in; untagged language of parts in the Hungarian verb studio tables, bracketed translations ("[¿Cuál era…?]"), mixed `.hce-row-inline` counts, and `___` multiple-choice questions with an English frame (`markTargetLanguage` in `engine/lessons.js`); bare unaccented options ("como", "kutya") stay untagged by design.

154. **Practice offers: what is left after "known" (added 2026-10-12; the known/seen split is done, ACHIEVED.md 154, 2026-12-04).** Unknown words within a sentence (≤10%, needs a lemmatiser; `word-lesson-index.json` is keyed by lemma); what to do with backfill sentences (1531 es-latam, 1208 hu, never offered by engine launches); scoring candidates instead of fixed precedence, `outcomeStats()` down-ranking, a "why this" line *(sign-off)*. Possible tightening once there is data: a lesson stops being known when one of its recycle cards turns weak.

161. **Onboarding notes: new visual language (decided with the user 2026-12-04, grill session).** The live margin note is styled like the lesson TIP box (a `workshop.css` override), has no pointer and covers the next row. Replace it with the pencilled margin note specified in `docs/feature-guidance-copy.md` § "New look": a frameless italic note, an ochre disc on the target, the margin on desktop and a docked cream strip on phones, never over content. Apply the same language to the end-of-lesson invitation and the About Parlour modal (open rows instead of room cards). Prototype built 2026-12-04, **awaiting the user's sign-off**: in `docs/overhaul-prototype` the screens "Note: first speaker", "Note: first reading passage", "Note: arriving in Decks" and "Lesson complete: invitation" (the prototype's About screen already uses open rows). The note uses the margin form only when the column it annotates leaves 260px free to its right, which `placeNotes()` measures, so a 1280px laptop gets the docked form in lessons and the margin in the Reader. After sign-off: port to `engine/guide.js` and the CSS, remove the `.pl-note` override in `styles/workshop.css`, turn the About modal's room cards into open rows, and update DESIGN.md.

163. **Personal FSRS weights (split from 162, 2026-12-05).** Fit FSRS-6 weights per learner from the review log (`engine/reviewLog.js`, spec `docs/srs-spec.md` § Phase 2) once learners have enough ratings, a few thousand reviews; until then the default weights stay. Not started; low priority until there are real logs to fit.

164. **Feature-by-feature completion audit for Spanish (`es-es`, `es-latam`) and Hungarian (`hu`) (added 2026-12-07).** Systematic 18-slice vertical audit and completion programme covering Web PWA + Capacitor Android, non-lesson content, and core Roadmap items (#104, #131, #154, #160, #161), keeping A1–C1 lessons frozen. Master plan, 6-axis rubric, status table, and cross-chat handover protocol live in `docs/feature-completion-plan.md`.
    - `State:` **F5 complete (2026-12-07)** — 5/18 features complete (`docs/feature-completion-plan.md`). Hardened `Recycle` (`_lessonJsonCache` course-switch & failure eviction, null-safe `addRecycleExercises`, multi-track isolation across levels, storage `try/catch`); hardened `Curriculum` (404-only course fallback so offline keeps chosen course, offline retry on grammar/vocab guides, fixed 1-lesson unit `openUnitBtn` crash, `language-changed` resets, search a11y/empty state); fixed `Lessons` (`contentCache` offline eviction, offline toast + `.is-loading` cleanup, `Enter` in `<textarea>`, async grader staleness guards + offline tip, `lessonSkipSpeaking` stats/sound, `lessonPlayUserAudio` stopping `ParlourTTS`, `lessonCheckOrder` unpick/guard, `lessonCheckBuild` alt-solution/empty guard, ARIA live/labels); wired `#learn` `.level-back` in `init.js` `_handleAppBack()`.
    - `Next:` Open a fresh chat and run Step 1 (read-only audit) for **F6: Placement Diagnostic & Level Tests** (`engine/diagnostic.js`, `engine/leveltest.js`, `content/<lang>/tests/diagnostic-test.json`, `scripts/validate-content.py`, ROADMAP #160).

---

## 2. Next, after launch (ranked)

131. **Skill map (added 2026-10-04; the post-launch headline, user 2026-12-04).** Like Kwiziq's Brainmap, with vocabulary too: one cell per fine skill, grouped by family × level, coloured by the learner model's states (not seen, weak, developing, strong) plus "mislearned" from `distractor_skills`; a cell opens its `taught_in` screen or the unit's words; level scores add up the cells; `requires` allows testing out. Likely home: Journey; design it against `home-screen-spec` and DESIGN.md first. Prerequisite (`LearnerModel` recording `distractor_skills` on choice misses in lessons and Grammar Driller, synced via `distractorErrors`) shipped in F4 (2026-12-07).

160. **Small engine and test fixes (added 2026-12-04, from item 155).** The placement diagnostic and the level tests share `readingScores[level]` (a 2/2 there blocks a later 7/8; nothing reads the key yet); `tests/drills/test-diagnostic-test.js` tests a copy of the placement logic instead of the real one; `validate-content.py` skips `diagnostic-test.json`.

---

## 3. Parked

104. **C1 exam prep (added 2026-09-28; the rest is built, ACHIEVED.md 104).** **PARKED with all content work (user, 2026-12-04).** DELE A1–B2, ECL A1–B2, CCSE and the Hungarian cultural exam exist (audited 2026-11-26). Open: DELE C1 (es-es, es-latam) and ECL C1 (hu), on the same `engine/cefr-exam.js` shell and pass rules.

149. **New lesson courses (one-button course generation).** **PARKED by the user 2026-12-04 until launch data shows demand.** Italian, French, Czech, Polish and Slovak exist as Workshop-only courses (dictionaries, morphology, drillers, exam prep; ACHIEVED.md "course integration" entries). A full lesson course would follow `docs/course-generation-brief.md` and `docs/unit-pipeline-log.md` (Sonnet regeneration was the cheapest route in the 2026-10-10 pilot, `imports/review/pilot-results.md`), start with a reviewed dry run on a small slice of Italian A1, and set up AGENTS.md § "Adding a new course" before any content.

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
