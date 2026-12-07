# Parlour Feature-by-Feature Audit & Completion Plan (Spanish & Hungarian)

Approved by the user on **2026-12-07** (tracked in `ROADMAP.md` item **164**).

## Locked Scope & Constraints

- **Courses:** `es-es`, `es-latam`, and `hu` (all three audited for parity; Workshop-only languages `cs/fr/it/pl/sk` untouched except where shared engine code changes).
- **Platforms:** **Web PWA** (desktop + mobile viewport) **and Capacitor Android** (`android/`, `scripts/build-mobile.js`, Worker CORS/auth/audio bridges).
- **Content boundary:** **A1–C1 lessons remain frozen** (engine/wiring bugs only). **Non-lesson content is in scope**: DELE C1 & ECL C1 exams, Workshop drill pools, speaking/writing scenarios, dictionaries, songs/videos.
- **Net-new scope:** Existing features + core `ROADMAP.md` items: **#104** (DELE/ECL C1), **#131** (Skill Map), **#154** (Practice offers), **#160** (Diagnostic/test fixes), **#161** (Onboarding notes). No unscoped Ideas unless needed to fix a glaring gap.
- **Budget:** **£0/month** on free tiers (Chirp 3: HD 1M chars/mo, Cloudflare Workers free tier, offline fallbacks).
- **Accessibility:** Automated WCAG 2.2 AA (`a11y_audit.js`, `a11y_audit_screens.js`), keyboard navigation, and `lang` tags enforced per feature; **one real screen-reader pass (NVDA + TalkBack)** at F18.
- **Execution loop:** Dependency-ordered vertical slices:
  1. **Audit (read-only):** Inspect engine JS, CSS, Worker, non-lesson JSON, existing tests; run tests + headless browser check across desktop & mobile viewports.
  2. **Gap Report (user checkpoint):** Present a blunt, ranked defect & gap list across the 6 rubric axes + exact proposed fixes. Wait for user sign-off.
  3. **Implement & Verify:** Apply fixes, bump `?v=` and `sw.js` `CACHE_VERSION` when assets change, run targeted + regression tests.
  4. **Record & Close:** Update this file's status table + handover notes, update `ROADMAP.md` (`State:` / `Next:`), archive any finished Roadmap items in `ACHIEVED.md`, and output a 1-line starter prompt for the next fresh chat.

## Standard 6-Axis Audit Rubric ("Definition of Complete")

1. **Top-of-the-Market UX & Pedagogy:** Zero dead ends, clear error feedback, smooth mobile ergonomics, competitive with focused category leaders (Kwiziq / LingQ / Anki / official DELE & ECL specs) within Parlour's calm, non-gamified stance.
2. **Course Parity (`es-es`, `es-latam`, `hu`):** Zero `vosotros` leaks in `es-latam`, accurate regional vocabulary, full Hungarian morphology/vowel harmony/diacritic support, balanced non-lesson content depth.
3. **Offline & Free-Tier Resilience (£0/mo):** Works offline or degrades gracefully with explicit UI; respects Chirp 3: HD & Worker free-tier quotas; zero console errors; state survives reload & sync.
4. **Web PWA + Capacitor Android Parity:** Responsive 360px–1440px layouts, `interactive-widget=resizes-content` keyboard handling, `Capacitor.isNativePlatform()` paths (CORS `https://localhost`, AudioFocus, native STT/auth, safe areas).
5. **Design & Accessibility:** Strictly follows `DESIGN.md` (Composed Room: white cards, no shadows/hover lifts, 2px `--radius-sm`, bottom sheets, semantic tokens, light + dark themes) and automated WCAG 2.2 AA (`axe`, keyboard focus, `lang` attributes).
6. **Tests & Contracts:** Automated unit/integration/browser tests pass; new non-trivial logic gets a focused test; content validators pass.

## Cross-Chat Handover Protocol

- **Starting a fresh chat for F*N*:** Read `docs/feature-completion-plan.md`, `ROADMAP.md`, and check `git status -s` / `git log -n 5 --oneline`.
- **Ending a chat for F*N*:**
  1. Verify all tests/validators on disk.
  2. Update the Status Table & Handover Log below.
  3. Update `ROADMAP.md` item 164 (`State:` / `Next:`) and move any finished Roadmap items to `ACHIEVED.md`.
  4. Give the user a 1-line copy-paste prompt to start F*N+1* in a fresh chat.

---

## Feature Status Table (F1–F18)

| ID | Phase | Feature | Roadmap Tie-ins | Status | Key Files & Automated Checks |
|---|---|---|---|---|---|
| **F1** | P0 | App Shell, Offline PWA, Capacitor Android Bridge & Boot | #157 (Capacitor) | `Complete (2026-12-07)` | `index.html`, `sw.js`, `manifest.webmanifest`, `engine/init.js`, `ui.js`, `content-loader.js`, `theme.js`, `page-header.js`, `scripts/build-mobile.js`, `android/`, `cloudflare-worker/*.js` · `tests/pwa/*` |
| **F2** | P0 | Auth, Cloud Sync & Bug Reports | #157 (Auth/Links) | `Complete (2026-12-07)` | `engine/sync.js`, `progress.js`, `bugreport.js`, `cloudflare-worker/sync-worker.js`, `bug-report-proxy.js` · `tests/sync/*` |
| **F3** | P0 | Audio, TTS & Speech Recognition Pipeline | #157 (AudioFocus/STT) | `Complete (2026-12-07)` | `engine/tts.js`, `exercise-audio.js`, `sound.js`, `speech.js`, `speech-input.js`, `cloudflare-worker/tts-worker.js`, `stt-worker.js` · `tests/speech/*`, `tests/lessons/*` |
| **F4** | P0 | Learner Model, Taught Words, Morphology & Lexicon Contracts | Prereq #131, #154 | `Complete (2026-12-07)` | `engine/learnerModel.js`, `learnerPath.js`, `taughtWords.js`, `lexicon.js`, `lang.js`, `morphology/spanish.js`, `hungarian.js`, `production-check.js` · `test-lexicon-contracts.js`, `test-lang-guess.js`, `drills/test-learner-signals.js`, `drills/test-skill-reach-gating.js`, `drills/test-f4-learner-contracts.js` |
| **F5** | P1 | Lessons Engine, Curriculum Path & Recycle | — | `Complete (2026-12-07)` | `engine/lessons.js`, `curriculum.js`, `recycle.js`, `init.js` · `lessons/test-f5-lessons-recycle.js`, `scripts/walk_lessons.js`, `drills/test-track-isolation.js`, `test-challenge-tier.js`, `test-fill-blank-hints.js`, `test-pedagogical-feedback.js` |
| **F6** | P1 | Placement Diagnostic & Level Tests | **#160** | `Complete (2026-12-07)` | `engine/diagnostic.js`, `leveltest.js`, `init.js`, `styles/components.css`, `content/<lang>/tests/*`, `content/<lang>/schemas/diagnostic-test.schema.json`, `scripts/validate-content.py` · `test-f6-assessments.js`, `test-diagnostic*.js`, `test-leveltest-*.js`, `drills/test-diagnostic-test.js` |
| **F7** | P1 | Home, Recommendations, Study Plan & Onboarding Notes | **#154**, **#161** | `Complete (2026-12-07)` | `engine/home.js`, `recommend.js`, `recommendationEngine.js`, `studyPlan.js`, `studyPlanRunner.js`, `guide.js`, `init.js`, `styles/components.css` · `drills/test-f7-home-plan-guide.js`, `drills/test-home-recommendation-profiles.js`, `drills/test-study-plan.js`, `drills/test-onboarding-guide.js` |
| **F8** | P2 | Library, Graded Reader, EPUB / My Texts & AI Gloss | — | `Not Started` | `engine/library.js`, `reader.js`, `gloss-ai.js`, `cloudflare-worker/gloss-worker.js` · `tests/reader/*`, `scripts/audit-reader-coverage.js` |
| **F9** | P2 | Decks, FSRS-6 Spaced Repetition & Review Modes | — | `Not Started` | `engine/decks.js`, `decks/*`, `srs.js`, `fsrs.js`, `reviewLog.js` · `tests/decks/*` |
| **F10** | P3 | Workshop Hub, Grammar Driller & Vocabulary Driller | — | `Not Started` | `engine/workshop.js`, `drills/grammar*.js`, `drills/vocabulary.js`, `drillHistory.js`, `drillInfo.js` · `drills/test-grammar-driller-catalogue.js`, `test-vocabulary-surface-matching.js`, `test-driller-notes.js` |
| **F11** | P3 | Spanish Verb Driller & Spanish Grammar Studio | — | `Not Started` | `engine/verbs.js`, `verbs/*`, `drills/es-grammar-studio.js`, `content/es-*/drills/` · `test-verb-engine-nonlesson.js`, `drills/test-studios.js` |
| **F12** | P3 | Hungarian Verb Studio & Morphology Drills | #157 (HU lang tags) | `Not Started` | `engine/drills/hu-verb-studio.js`, `hu-verb.js`, `hu-suffix.js`, `hu-prefix.js`, `hu-morphology.js` · `drills/test-studios.js`, `reader/test-hu-verb-harmony.js` |
| **F13** | P3 | Listening Studio, Music & Video | — | `Not Started` | `engine/drills/listening*.js`, `music.js`, `video.js`, `content/<lang>/listening-tasks.json`, `songs.json`, `videos.json` · `test-listening-studio.js`, `drills/test-video-driller.js`, `reader/test-hu-music-song-lookup.js` |
| **F14** | P3 | Speaking Studio & Conversation Scenarios | — | `Not Started` | `engine/drills/speaking*.js`, `grader/*`, `cloudflare-worker/grader-worker.js`, `content/<lang>/speaking-prompts.json`, `conversation-scenarios.json` · `drills/test-conversation-scenarios.js`, `test-scenario-learner-path.js`, `grader/test-oral-grader.js`, `test-conversation-grader.js`, `scripts/audit_scenario_vocabulary.py` |
| **F15** | P3 | Writing Studio, Exchanges & Translation | — | `Not Started` | `engine/drills/writing.js`, `translation*.js`, `grader/*`, `content/<lang>/writing-prompts.json`, `writing-exchanges.json` · `drills/test-writing-exchanges.js`, `grader/test-cloudflare.js`, `test-resilience.js`, `grader-live/*` |
| **F16** | P4 | CEFR Exams (DELE A1–C1, ECL A1–C1) & Cultural Exams | **#104** | `Not Started` | `engine/cefr-exam.js`, `ccse-exam.js`, `cultural-exam.js`, `content/<lang>/*-exam.json` · `test-cefr-exam-production.js`, `test-cefr-exams-nonlesson.js`, `drills/test-cefr-exam.js`, `test-ccse-exam.js` |
| **F17** | P5 | Journey, XP v2, Social / Friends & Skill Map | **#131** | `Not Started` | `engine/journey.js`, `xp.js`, `social.js`, `canDoPrompt.js` · `tests/xp/*`, `tests/social/*`, `drills/test-cando-prompt.js` |
| **F18** | P5 | Cross-App Release Gate: WCAG 2.2 AA, DESIGN.md, Live Walk & Play Gate | #157 (final gate) | `Not Started` | `scripts/a11y_audit*.js`, `scripts/walk_lessons.js`, `PRODUCT.md`, `docs/google-play-release.md`, real NVDA + TalkBack + Android device smoke pass |

---

## Handover Log & Deferred Device Checks

### F1 — App Shell, Offline PWA, Capacitor Android Bridge & Boot (Complete 2026-12-07)
- **Fixes applied:**
  - `scripts/build-mobile.js`: added `imports/verbs` (1,607 files copied into `dist/imports/verbs/`) and excluded non-runtime `backfill_prompts`, `reference`, `frozen-units.json`.
  - `sw.js`: added 6 missing `index.html` scripts (`engine/drillInfo.js`, `engine/taughtWords.js`, `engine/drills/listening-studio.js`, `engine/drills/music.js`, `engine/drills/video.js`, `engine/cultural-exam.js`) to `PRECACHE_ASSETS` (136 total) and bumped `CACHE_VERSION` to `v2026-12-07-f1-shell`.
  - `tests/pwa/test-service-worker-manifest.js`: added `index.html` ↔ `sw.js` precache parity check, `build-mobile.js` `imports/verbs` check, and `_initOnlineStatus` / `_initCapacitorBridge` checks.
  - `engine/init.js`: extracted `_initOnlineStatus()` out of `_initServiceWorker()` so the offline banner works on Capacitor Android (`https://localhost`); added `_initCapacitorBridge()` (`Capacitor.isNativePlatform()` → `App.addListener('backButton')` wired to `_handleAppBack()` / `exitApp()`, and `App.addListener('appUrlOpen')` forwarding `?verify=`/`?friend=`/`?lang=`/`?minigame=` query strings).
  - `engine/theme.js`: synced `Capacitor.Plugins.StatusBar` style & background colour (`#0C1B2B` / `#F5F1E8`) on native platforms.
  - `index.html` & `styles/layout.css`: replaced `<div class="nav-brand" onclick>` with semantic `<button type="button" class="nav-brand">`, added `env(safe-area-inset-top, 0px)` to `.app`, and bumped `?v=2026-12-07f1` on modified assets.
- **Verified:** `npm run build:mobile` (`dist/imports/verbs/verb-list.js` present), `tests/pwa/test-service-worker-manifest.js`, `tests/pwa/test-worker-hardening.js`, `tests/pwa/test-seo-discovery.js`, `tests/audit/test-audit-remediations.js` — all PASS.
- **Deferred / Device checks:**
  - Run `npm run cap:sync` and smoke-test on a real Android device: hardware Back button, App Links (`?verify=` / `?friend=`), StatusBar light/dark sync, top notch inset, and offline banner.
  - `playwright` is not installed in `node_modules/`, so `scripts/a11y_audit.js` was not run here (deferred to when Playwright is available / F18).
  - Native Turnstile on `https://localhost` (`sync-worker.js`, `bug-report-proxy.js`) is queued for **F2**.

### F2 — Auth, Cloud Sync & Bug Reports (Complete 2026-12-07)
- **Fixes applied:**
  - `cloudflare-worker/sync-worker.js` (`2026-12-07b`): wrapped `verifySession()` signature decoding/verification in `try/catch` so malformed Bearer tokens return `401` instead of `500`.
  - `cloudflare-worker/bug-report-proxy.js` (`2026-12-07a`): moved `verifyTurnstile()` ahead of `checkRateLimit()` so failed bot checks cannot exhaust the global 25/hour cap; added `503` fail-closed guard when `GITHUB_TOKEN` is missing.
  - `engine/sync.js`: gated Web GIS behind `!Capacitor.isNativePlatform()` (with native plugin hook); surfaced Turnstile failure messages in `requestLink()`; added missing sync keys (`competencyRecords`, `diagnosticResult`, `diagnosticOnboardingDismissed`, `readingScores`, `listeningScores`, `deckBlastBest`, `deckSessionLimits`, `parlour_es_ccse_exam_v1`, `parlour_hu_cultural_exam_v1`, `parlour_cefr_v1_*`) + merge rules; added magic-link `completeVerify()` toast feedback; added `online` reconnect flush; added dialog ARIA, `Escape` close, `Enter` submit, and in-flight button disable.
  - `engine/bugreport.js` & `engine/init.js`: added Web/Android platform line in `formatBody()`, offline fast-fail before Turnstile, dialog ARIA + `aria-label` + `type="button"` + `Escape` close, and `#br-overlay` dismissal in `_handleAppBack()`.
  - `engine/journey.js` & `styles/components.css`: added confirmation bottom sheet before destructive **Restore from cloud**, replaced inline styles / `--accent` text violation with semantic `.jr-account-expired` (`--danger`) and `.jr-account-sub` classes, added dialog ARIA on delete/restore sheets, `Enter` submit, and in-flight button disabling.
  - `index.html` & `sw.js`: bumped modified assets to `?v=2026-12-07f2` and `CACHE_VERSION` to `v2026-12-07-f2-auth`.
  - Tests: added `tests/sync/test-bugreport.js` and new regression assertions in `tests/sync/test-two-way-sync.js` (Test 13) and `tests/pwa/test-worker-hardening.js`.
- **Verified:** `tests/sync/test-two-way-sync.js`, `tests/sync/test-google-signin.js`, `tests/sync/test-bugreport.js`, `tests/pwa/test-worker-hardening.js`, `tests/pwa/test-service-worker-manifest.js`, `tests/audit/test-audit-remediations.js` — all PASS.
- **Deferred / External steps (manual):**
  - Paste updated `cloudflare-worker/sync-worker.js` (`2026-12-07b`) and `cloudflare-worker/bug-report-proxy.js` (`2026-12-07a`) into the Cloudflare dashboard, and add `localhost` to the Cloudflare Turnstile widget's allowed hostnames for native Android builds.
  - Populate `.well-known/assetlinks.json` with Play Console App Signing + Upload SHA-256 fingerprints after first `.aab` upload (`docs/google-play-release.md`), and install a native Android Credential Manager plugin once the Android OAuth Client ID is created.

### F3 — Audio, TTS & Speech Recognition Pipeline (Complete 2026-12-07)
- **Fixes applied:**
  - `cloudflare-worker/stt-worker.js`: added in-memory per-IP sliding-window rate limit (30 req / 10 min → `429` `RATE_LIMITED`) to protect the 10k neurons/day Workers AI free tier; synced French/Italian `WHISPER_HALLUCINATION_PATTERNS` with `engine/speech-input.js`.
  - `cloudflare-worker/tts-worker.js`: scoped `Károly` and `mind` → `minnd` phonetic/homograph rewrites to `hu-HU` only; kept `es-latam` sharing `es-ES` R2 cache per user sign-off.
  - `engine/tts.js`: added FIFO eviction (60 entries) on in-memory `cache`/`bufferCache` and opportunistic IndexedDB pruning (500 entries oldest-first) on `parlour_tts_cache`; added `visibilitychange` stop; cross-stopped `Speech.stopFile()`; invoked `onEnded` on `audio.onerror`; added `aria-busy="true"` during loading.
  - `engine/speech.js` & `engine/drills/speaking.js`: scoped `Károly`/`mind` rewrites in `sayable()` to `hu`; wired `utterance.onerror` to `onEnd` (single-fire guard); added `Speech.stopFile()` and cross-stopped `ParlourTTS` in `playFile()`; fixed `speaking.js` fallback call `Speech.speak(text, { rate: 0.9 })`.
  - `engine/exercise-audio.js`: guarded `TARGET[family(lang)]` in `score()` so non-ES/HU languages do not throw `TypeError`.
  - `engine/speech-input.js` & `engine/init.js`: gated `isCloudSttAvailable()` on `navigator.onLine !== false`; added `visibilitychange` and Capacitor `App.addListener('appStateChange')` audio/mic teardown; added guarded `Capacitor.Plugins.SpeechRecognition` native STT adapter; synced `WHISPER_HALLUCINATION_PATTERNS`.
  - `styles/components.css`, `index.html`, `sw.js`: disabled infinite `.speak-btn` scale animations under `@media (prefers-reduced-motion: reduce)`; bumped modified assets to `?v=2026-12-07f3` and `CACHE_VERSION` to `v2026-12-07-f3-audio`.
  - Tests: extended `tests/speech/test-stt-worker.js` (per-IP 429) and `tests/speech/test-tts-preload-cache.js` (`aria-busy`, `onerror` → `onEnded`, offline `isCloudSttAvailable()`, `ExerciseAudio` non-ES/HU guard).
- **Verified:** All 14 tests pass (`tests/speech/*`, `tests/lessons/test-exercise-audio.js`, `tests/lessons/test-lesson-story-voices.js`, `tests/pwa/test-service-worker-manifest.js`, `tests/pwa/test-worker-hardening.js`, `tests/audit/test-audit-remediations.js`).
- **Deferred / External steps (manual):**
  - Paste updated `cloudflare-worker/stt-worker.js` and `cloudflare-worker/tts-worker.js` into the Cloudflare dashboard.
  - Real Android device smoke test for mic permission (`BridgeWebChromeClient`), backgrounding (`appStateChange`), and optional `@capacitor-community/speech-recognition` install if offline native Android STT is desired.

### F4 — Learner Model, Taught Words, Morphology & Lexicon Contracts (Complete 2026-12-07)
- **Fixes applied:**
  - `engine/learnerPath.js`: scoped `_reachedLessons()` linear `reachedUpTo` sweep to core-track units (keeping completed electives individually) and scoped `nextStep()`'s most-recent anchor to core lessons so completing an elective lesson never inflates reached core lessons or snaps Continue/`currentLevel()` back to A1; cleared failed offline fetches from `_pairCache`; wrapped `lastActivityAt()` in `try/catch`.
  - `engine/learnerModel.js`, `engine/lessons.js`, `engine/drills/grammar.js`, `engine/sync.js`: implemented ROADMAP #131 prerequisite — `recordDistractorError()` / `mislearnedSkills()` + `skillState().mislearned`, wired choice misses in `lessons.js` (with `shuffledOptions().origIndices` remapping) and `grammar.js`, and added `distractorErrors` to `sync.js` `COURSE_KEYS`; stopped caching failed offline fetches in `_prereqs()`, `loadCompetenciesIndex()`, and `migrateProductionAliases()`; capped `wordLookups` at 500 most-recent entries.
  - `engine/lexicon.js`: cleared `_verbExtra` on `language-changed`; guarded `load()` against mid-fetch course switches and cleared `_loadPromise` on offline dictionary failure; used prototype-less `Object.create(null)` in `.catch()`; guarded `typeof HungarianMorphology !== 'undefined'` in `lookupHungarianKey()`; fixed `encliticStems()` for `yendo` (`yéndose`), accented `-ír` lemmas (`reírse` → `reír`), and added `encliticImperativeForms()` (`dime`, `siéntate`, `dímelo`, `hazlo`, `vámonos`); added accent-folded fallback matching in `Lexicon.search()` (`avion` → `avión`, `kerdes` → `kérdés`).
  - `engine/taughtWords.js`: gated Spanish-only `_variants()` rules (`ny -> ñ`, `ACCENTED_IR`, `-se`/`ar|er|ir`) to Spanish courses; added Spanish article stripping in `_inKnownOrSrs()`; stopped caching empty `_index = {}` on offline failure.
  - `engine/lang.js`: added explicit `paradigm` (`hasVosotros: true`) to `PROFILES['es-es']` and `C1` `discourseConnectors` (with `B2` fallback) for `es-latam`, `es-es`, and `hu`.
  - `index.html` & `sw.js`: bumped modified assets to `?v=2026-12-07f4` and `CACHE_VERSION` to `v2026-12-07-f4-learner`.
  - Tests: extended `tests/test-lexicon-contracts.js` to cover `es-latam`, `es-es`, and `hu`; added `tests/drills/test-f4-learner-contracts.js`.
- **Verified:** All 14 tests pass (`test-lexicon-contracts.js`, `drills/test-f4-learner-contracts.js`, `test-lang-guess.js`, `drills/test-learner-signals.js`, `drills/test-skill-reach-gating.js`, `test-leveltest-production.js`, `test-cefr-exam-production.js`, `reader/test-hu-accentless-lookup.js`, `reader/test-hu-verb-harmony.js`, `drills/test-vocabulary-surface-matching.js`, `drills/test-track-isolation.js`, `sync/test-two-way-sync.js`, `pwa/test-service-worker-manifest.js`, `audit/test-audit-remediations.js`).

### F5 — Lessons Engine, Curriculum Path & Recycle (Complete 2026-12-07)
- **Fixes applied:**
  - `engine/recycle.js`: cleared `_lessonJsonCache` on `language-changed` (preventing cross-course `lesson.a1.01.01` collisions) and evicted null/failed fetches; null-guarded `file` in `addRecycleExercises()`; scoped `collectRecyclePool()` to the current lesson's track (and matching/`core` track in `prevLevelData`) so multi-track levels never cross-pollinate Core and Elective pools; wrapped `saveRecycleSchedule()` in `try/catch`.
  - `engine/curriculum.js`: fixed `openUnitBtn.classList.add('is-loading')` typo (`open` was `null`); restricted `loadCurriculumData()` default-course reset to HTTP `404` so offline errors never wipe the user's chosen language; added null/offline retry guards in `collectUnitGrammarTopics()`, `buildGlobalGrammarIndex()`, `collectUnitVocabTopics()`, and `_loadScenariosIndex()`; reset `openGlobalGrammarGuide` and `openCulturalExam` on `language-changed`; added `aria-label` to `#gg-search-input`, 0-match `#gg-search-empty` state, and `type="button"` on curriculum buttons.
  - `engine/lessons.js` & `index.html`: marked offline fallback placeholders `_missing: true` and evicted them from `contentCache` so reconnect retries succeed; surfaced an offline toast in `startLesson()` and cleared stuck `#learn-content .is-loading` states; allowed plain `Enter` newlines in `<textarea>` (`Ctrl/Cmd+Enter` submits); added lesson/step staleness guards to async grader calls (`lessonGetWritingFeedback`, `lessonCheckChallenge`, `_lessonCheckSpeakingCEFR`) + `_localChallengeTip()` on grader errors; fixed `lessonSkipSpeaking()` to advance without `solveStep()` chime/accuracy inflation; called `ParlourTTS.stop()` in `lessonPlayUserAudio()`; guarded incomplete `lessonCheckOrder()` + enabled unpicking/renumbering in `lessonPickOrder()`; added empty feedback + matched alternative solution display in `lessonCheckBuild()`; re-disabled Check when `#lesson-challenge-input` is cleared; added `role="status" aria-live="polite"` to `#step-feedback`, `aria-label`s to inputs & `.lsn-srs-toggle`, and `type="button"` to lesson buttons.
  - `engine/init.js`: added `#learn` `.level-back` stepping in `_handleAppBack()` so Android/browser Back steps cleanly through Grammar Guide, Word Bank, Unit Detail, and Level Path.
  - `index.html` & `sw.js`: bumped modified assets to `?v=2026-12-07f5` and `CACHE_VERSION` to `v2026-12-07-f5-lessons`.
  - Tests: added `tests/lessons/test-f5-lessons-recycle.js`.
- **Verified:** All 10 tests pass (`lessons/test-f5-lessons-recycle.js`, `drills/test-track-isolation.js`, `drills/test-challenge-tier.js`, `drills/test-fill-blank-hints.js`, `drills/test-pedagogical-feedback.js`, `lessons/test-lesson-story-voices.js`, `lessons/test-exercise-audio.js`, `drills/test-f4-learner-contracts.js`, `pwa/test-service-worker-manifest.js`, `audit/test-audit-remediations.js`).
- **Deferred:** Live headless Chromium walk (`scripts/walk_lessons.js` / `a11y_audit.js`) deferred to F18 (`playwright` not installed in `node_modules/`).

### F6 — Placement Diagnostic & Level Tests (Complete 2026-12-07; closes ROADMAP #160)
- **Fixes applied:**
  - `engine/leveltest.js`: tracked `loadedLang` + `language-changed` listener to prevent cross-course test bleed; unified `resetSittingState()` (clearing `writingText`/`speakingTranscript` and revoking `speakingAudioUrl` `blob:` URLs on level/course switch and retake); replaced hardcoded Spanish listening TFNS labels with `Lang.examLabels(lang).trueFalseNotStated` (fixing Hungarian B1–C1 listening tests); stopped blocking "Check & Grade Assessment" on optional feedback-only writing/speaking tasks and trimmed `answers[k]` consistently; added NFC + whitespace-collapsed accent-sensitive `normTyped()`; loaded `indexes/grammar-titles.json` for readable "Topics to revisit" titles; added `UI.diacriticsBarHtml` on `text-input` and writing/speaking inputs; cancelled inter-turn `listeningTurnTimer` and added `listeningPlayGen` + `isOpen` guards against stale audio/recording callbacks; added explicit offline message when uncached; passed `{ fromPopstate: true }` in `closeTest()`; added `type="button"`, `role="radiogroup"`/`role="radio"`/`aria-checked`, `aria-label`, `for` link, `aria-live="polite"`, and target `lang` attributes; scoped Part 1 option binding to `.lt-opt-btn[data-q]`.
  - `engine/diagnostic.js` & `engine/init.js`: removed `readingScores[level]` write from `diagnostic.js` (ROADMAP #160 — `diagnosticResult.tierResults` already stores reading counts and `leveltest.js` owns `readingScores`); added explicit offline toast when uncached; passed `{ fromPopstate: true }` from `_handleAppBack()` into `LevelTest.close()` / `DiagnosticTest.close()`; added `aria-expanded`/`aria-controls` on the review drawer toggle and target `lang` attributes.
  - `styles/components.css`: aligned `.lt-select` and `.lt-input` border radius to `var(--radius-sm)`; disabled `.lt-mic-btn.recording` infinite animation under `@media (prefers-reduced-motion: reduce)`.
  - Content & validation (ROADMAP #160): mapped all 23 unregistered ad-hoc `teaches` slugs in `es-es` and `es-latam` A1/A2 level tests to canonical `skills/es.json` slugs; added adapted Latin American `listeningSection` blocks to `content/es-latam/tests/a2-test.json` and `b1-test.json` (zero `vosotros`, full 5-level listening parity across all 3 courses); added `content/{es-es,es-latam,hu}/schemas/diagnostic-test.schema.json` and wired `tests/diagnostic-test.json` into `scripts/validate-content.py` (removing it from `SKIP`); updated `docs/assessment-rules.md`.
  - `index.html` & `sw.js`: bumped modified assets to `?v=2026-12-07f6` and `CACHE_VERSION` to `v2026-12-07-f6-assessments`.
  - Tests: rewrote `tests/drills/test-diagnostic-test.js` to test the real `DiagnosticTest._determinePlacement()` across all 3 courses (ROADMAP #160); added `tests/test-f6-assessments.js`.
- **Verified:** All 9 test suites pass (`test-f6-assessments.js`, `test-diagnostic-engine.js`, `test-diagnostic-feedback.js`, `test-diagnostic.js`, `drills/test-diagnostic-test.js`, `test-leveltest-listening.js`, `test-leveltest-production.js`, `pwa/test-service-worker-manifest.js`, `audit/test-audit-remediations.js`), `python scripts/validate-content.py --changed` passes, and `python scripts/check-content.py --changed` reports 0 new errors.
- **Deferred:** Live headless Chromium viewport/axe walk deferred to F18 (`playwright` not installed); real Android mic/AudioFocus recording smoke test deferred to device pass.

### F7 — Home, Recommendations, Study Plan & Onboarding Notes (Complete 2026-12-07; closes ROADMAP #161, partial #154)
- **Fixes applied:**
  - `engine/home.js`: fixed dead `goTab('lessons')` → `goTab('learn')` on the Daily Trio Learn chip; added `_renderGen` concurrency staleness guard and `!rec || !rec.primary` fallback in `render()`; removed unused `reviewAlert()` dead code; added `type="button"` across card buttons and target `lang` attribute on `.hm-title-alt` bilingual lesson titles.
  - `engine/recommendationEngine.js`: fixed double dead link on reading recommendations (`Reader.openStory` / `'library'` tab → `showTab('reader')` + `Reader.loadStory(storyId)`); passed `{ skipReviewReset: true }` on `welcome-back` and `_openSrs()` review launches; stopped caching failed offline `Content.json()` responses (`_scenariosCache`, `_exchangesCache`, `_grammarTitlesCache`, `_registryCache`, `_skillUnitCache`); replaced hardcoded `c.spanish === lemma` in `_missedWords()` with `Lang.targetLemma(c)` (HU/ES parity); added lightweight ROADMAP #154 `outcomeStats()` down-ranking (`_effectivePriority`: −15 priority when an offer type has `>= 3` skips and `< 25%` take rate); aligned `mountNextAction()` selectors with `StudyPlanRunner`; exported `humanizeSkill` and `ensureGrammarTitles`.
  - `engine/studyPlan.js`, `engine/studyPlanRunner.js`, `engine/init.js`: warmed `grammar-titles.json` in `StudyPlan.build()` and used `RecommendationEngine.humanizeSkill()` in `StudyPlanRunner.itemLine()`; passed `autoStart: true` on grammar blocks and `{ skipReviewReset: true }` on review blocks; pushed nav state in `StudyPlanRunner.open()` and reordered `_handleAppBack()` in `init.js` so `#study-plan-screen` is checked before `#lesson-screen` (no longer hijacked by `body.in-lesson`); added dialog ARIA, `Escape` cleanup, and `type="button"` to the budget picker and Study Plan screens.
  - `engine/guide.js`, `styles/components.css`, `DESIGN.md`, `docs/feature-guidance-copy.md` (ROADMAP #161): ported the pencilled margin note (8px `--ochre` disc on `.pl-note-target`, frameless desktop margin when `>= 260px` is free, bottom-docked cream strip with `body.has-pl-note-docked` spacing on mobile/narrow viewports, 200ms fade-in with `prefers-reduced-motion: reduce`); converted About Parlour room cards to open hairline rows (`.pl-guide-room-row`), removed inline styles, and fixed the `_modalEscHandler` listener leak in `closeOverviewModal()`.
  - `index.html` & `sw.js`: bumped modified assets to `?v=2026-12-07f7` and `CACHE_VERSION` to `v2026-12-07-f7-home`.
  - Tests: updated `tests/drills/test-onboarding-guide.js` for the pencilled margin note & open rows; added `tests/drills/test-f7-home-plan-guide.js`.
- **Verified:** All 9 test suites pass (`drills/test-f7-home-plan-guide.js`, `drills/test-home-recommendation-profiles.js`, `drills/test-study-plan.js`, `drills/test-onboarding-guide.js`, `drills/test-f4-learner-contracts.js`, `lessons/test-f5-lessons-recycle.js`, `test-f6-assessments.js`, `pwa/test-service-worker-manifest.js`, `audit/test-audit-remediations.js`).
- **Deferred:** Live headless Chromium viewport/axe check deferred to F18 (`playwright` not installed); remaining ROADMAP #154 items (weighted scoring, "why this" line, ≤10% unknown words via lemmatiser, backfill sentences) deferred until post-launch usage data.
