# SRS spec: Decks review, scheduling and progress

Decided with the user on 2026-12-05 (grill session after the Decks bug review).
ROADMAP item 162. This is the target design; `engine/srs.js` and
`engine/decks.js` are moved to it in three phases.

## Decisions

| Topic | Decision |
|---|---|
| Review on a deck | Due cards first, scheduled as usual. When none are left, offer "Practice the rest": it never changes a schedule. |
| Custom and imported decks | A word gets a card the first time it is rated in Review. Adding or importing only edits membership. |
| Algorithm | FSRS (current version) replaces SM-2. Existing cards are migrated. |
| New-word limit | Limited at review time: each day introduces at most N new cards. Adding words is never blocked, whatever path adds them. |
| Directions | Recognition (target → English) and production (English → target) get separate schedules on the same word. Production starts once recognition is stable. |
| Leeches | A leech leaves review and gets targeted help: example sentence from its lesson, a Learn round, or editing the translation. It then goes back with a fresh schedule. |
| Known words | Never shown in Review, whether marked by hand, credited by a level test or graduated. Practice modes (Match, Learn, Blast) may still use them. Graduation stays, restated in FSRS terms. |
| Grading | Type mode sets the grade from the answer: wrong = Again, right with a near miss (accent or typo) = Hard, right = Good, optional Easy. Flip mode keeps the four buttons. |
| Review log | Every rating is logged on the device. Sync carries a trimmed copy (the last 12 months, compacted). Used to fit personal FSRS weights, for a true retention figure in Journey, and for a forecast. |
| Backlog | A daily review ceiling. Due cards are shown lowest retrievability first (closest to being forgotten); the rest roll over. No new cards while the backlog is over a threshold. |
| Progress | Word states come from FSRS stability: new, learning, young, mature, known. The deck meter shows mature + known. Review count no longer defines "mastered". |

## Phase 1: fix the bugs found on 2026-12-05 (SM-2 stays)

**Done 2026-12-05** (ACHIEVED.md 162). As built: new words are limited to 20 a day (the existing `NEW_WORDS_DAILY_CAP`), and a practice round earns no XP and doesn't count as reviews.

1. **Deck review re-rates cards that aren't due.** `startReviewSession()` gets
   every deck word and `rateCard()` schedules `_original` whatever its due
   date. Three passes in a few seconds made *hola* "mastered" with a 6-day
   interval. Fix: a deck session serves the deck's due cards (and its
   never-rated words, under the daily new-card limit), then offers "Practice
   the rest", whose ratings go to the session stats only. Same rule as
   `creditPractice()` already applies to Match, Learn and Blast.
2. **Custom and imported decks never record progress.** Their words are
   ephemeral cards in Review, so nothing is saved and the deck stays "none
   added yet". Fix: rating an ephemeral card in Review creates its card
   (`clearSrsLemmaReset`, `newCardSchedule`, then `scheduleCard`). The "Add to
   deck" picker stops creating cards on add (`addWordToDeck`), so every add
   path behaves the same.
3. **Known words appear in deck review.** Fix: `reviewDeck()` leaves out
   words where `isKnown()` is true.
4. **The A–Z sort sorts by the article** ("el amigo" before "encantado").
   Fix: `orderedWords()` compares the lemma with `localeCompare(…, lang)`,
   and still displays it with its article.
5. **Imported words keep their article.** "el perro" from Quizlet is a custom
   word and never matches *perro*. Fix: `parseImportLines()` strips a leading
   article the course's morphology recognises, when the rest is a dictionary
   noun.
6. **Auto-detect splits a dash line on its comma** (`comer - to eat, to have
   lunch`), and CSV loses escaped quotes (`""`). Fix: in auto mode, choose one
   delimiter per file from the lines that have it, try the dash before the
   comma, and handle `""` in `_splitCsvLine()`.
7. **"Words to review" is one global setting** for every deck and course.
   Fix: store it per deck, under `Lang.key()`.
8. **Stale comments in `engine/decks.js`:** the picker says "membership only"
   (it creates cards) and the Review-button comment says Review activates
   words (it doesn't). Correct them with the fixes above.
9. **The new-word cap only covers the Reader** (`canAddNewWord()`); lessons,
   the picker and the Library's bulk add skip it. Fix: drop the add-time cap
   and limit new cards in the review queue instead (`getNewCards()`), N per
   day.

Tests: extend `tests/decks/test-deck-review-isolation.js` (it currently
asserts that a non-due card's review count goes up, which is bug 1) and
`tests/decks/test-import.js`.

## Phase 2: FSRS

**Built 2026-12-05 except personal weights** (ACHIEVED.md 162). As built:
FSRS-6 (user's choice over FSRS-7, 2026-12-05) in `engine/fsrs.js`, checked
step for step against ts-fsrs 6.0.1 (an npm dev dependency, never shipped;
`tests/decks/test-fsrs.js`). Cards keep `interval`, `reviews`, `nextReview`
and `lapses` and gain `stability` and `difficulty`; `ease` still moves by
`EASE_DELTA` but only as a struggle signal for the learner model and
recommendations. SM-2 cards convert once on load (fsrs-rs
`memory_state_from_sm2`, FSRS-6 branch, retention 0.9, so stability = old
interval). Same-day reviews use FSRS-6's short-term rule; elapsed time is
counted in local calendar days. The review log is `engine/reviewLog.js`:
`[word, minute, grade, answer time, source]` rows, two years on the device;
sync carries the newest year **within 400 KB per course**, because the whole
cloud state is capped at 1.8 MB (`MAX_STATE_BYTES`, sync-worker.js, raised
from 1 MB on 2026-12-05; D1 allows 2 MB a row); at about 20 bytes a row that
is roughly 20,000 ratings, a year for nearly anyone. Not yet logged: direction (phase 3)
and stability before the rating (recomputable from the history).
Still open: fitting personal weights, once learners have logs to fit (ROADMAP 163).

- Port the FSRS scheduler into `engine/srs.js` behind the existing
  `previewSchedule()` / `scheduleCard()` interface, so rating labels, fuzz and
  `creditPractice()` keep working. Card fields: `stability`, `difficulty`,
  `due`, `lastReviewed`, `lapses`, `state`.
- Use the published default weights at first. Target retention is a setting
  (default 0.9).
- Migrate SM-2 cards with the FSRS project's documented conversion from
  interval and ease. Read it from the project's source before implementing,
  not from memory.
- `creditPractice()`'s `weak` rating (a correct Match or Blast hit) maps to an
  FSRS Hard that only counts when the card is due, as now.
- Review log: `{lemma, dir, t, grade, ms, elapsed, stabilityBefore}` per rating,
  stored under `Lang.key('reviewLog')`. Sync (`engine/sync.js`, the Cloudflare
  Worker and D1) carries the last 12 months; check the payload size limits
  first.
- Fit personal weights on the device once there are enough logged reviews
  (threshold to set from the FSRS optimiser's own guidance).
- Graduation: stability ≥ 180 days and 5+ reviews (the current rule in
  stability terms).

## Phase 3: directions, leeches, backlog, progress

- **Directions (built 2026-12-05, ACHIEVED.md 162):** each word has `recog` and `prod` schedules. `prod` starts
  when `recog` stability reaches 3 days, so a new word costs one card on day
  one. The global direction toggle goes; a session mixes both. Typed answers
  belong to `prod`.
  As built: recognition stays on the card's own fields and production lives
  in `card.prod` (same field names; `ease` stays on the card as one struggle
  signal). Production unlocks due the next day. Review serves one direction
  of a word at a time, the more overdue first, and rating it moves the other
  to tomorrow if it is due today (Anki's "bury siblings"). Type mode types
  production cards only; recognition cards always flip. Match/Blast hits and
  all misses credit recognition; typed credits (Learn's strict stage,
  Vocabulary fill-blanks) credit production once it has started. A word's
  first production review is not a new word for the daily limit.
  Graduation needs both directions at 180 days' stability. Sync merges the
  two schedules separately, each keeping its newest review. The review log
  marks production rows. Migration: a card from before keeps its schedule as
  recognition; production gets a copy of it where the device reviewed
  English-first (the old default), otherwise it starts new when recognition
  is next due.
- **Grading from typed answers:** the near-miss check reuses the
  accent-sensitive `normalise()` rules (Hungarian keeps accents) and
  `generateAnswerDiff()`.
- **Leeches:** at 8 lapses the card is suspended and listed under "Trouble
  words" in the deck detail and Journey, each with a help action. Coming back
  resets the schedule, not the log.
  As built (2026-12-05, ACHIEVED.md 162): a "trouble word" is a card with 8+
  lapses in either direction (`isTroubleWord()`; no separate flag). Review
  and practice credits skip it. Decks shows "Trouble words" above a deck's
  word list with Example (a course sentence using the word, preferring its
  own lesson: `VocabularyDriller.exampleFor()`), Edit translation (the
  card's gloss), a Learn round over the deck's trouble words, and Back to
  review (`returnTroubleWord()`: a new card again, lapses 0, production
  restarts later; the log is kept, and it counts as a new word for the
  daily limit). Journey's vocabulary card names them and links to "All my
  words".
- **Backlog:** a daily review ceiling of 150, sorted
  by retrievability. New cards pause while more than 150 cards are due.
  As built (2026-12-05, ACHIEVED.md 162): `REVIEW_DAILY_CEILING` = 150 per
  course, counted in `Lang.key('reviewDay')` as answered reviews, one per
  word and direction (a new word's first rating is not one; an "Again"
  coming back takes no new slot; synced since 2026-12-05: the same day's
  lists join, otherwise the later day wins, so two devices share one 150).
  `dueQueue()` and Decks' `reviewPlan()` serve due reviews lowest FSRS
  recall chance first (`recallChance()`), up to what is left today, then new
  words. New words pause while more than 150 reviews are due
  (`newWordsPaused()`, inside `newCardsLeftToday()`). When the ceiling holds
  cards back or new words are paused, Review's summary, its empty panel and
  the deck detail say so in one line (`backlogNoteHtml()`).
- **Progress states:** new; learning (stability < 3 days); young (3–21
  days); mature (21+ days); known. Shown in the deck word list, the deck
  meter (mature + known) and Journey. Journey also shows true retention from
  the log and a 7-day forecast.
  As built (2026-12-05, ACHIEVED.md 162): `wordState()` in `engine/srs.js`
  reads the weaker schedule (`wordStability()`: recognition, or production
  once it has been reviewed), so a word is mature only when both directions
  it has are at 21+ days; "known" is a word in My Dictionary. Review count
  no longer defines mastered: "mastered" everywhere (deck meter, deck
  detail, Journey and its mastered milestones, the Reader's colours) means
  mature or known. Trouble words show as "trouble" in the word list.
  Retention (`retentionStats()`): share of Review ratings in the last 30
  days that were not "Again", counting only scheduled reviews: practice
  credits, a word's first rating (log rows carry a `first` flag from now
  on) and a second rating of the same word and direction on the same day
  are left out. Forecast (`reviewForecast()`): due reviews per day for the
  next seven days, both directions, overdue counted today, trouble and new
  words left out; the daily ceiling is not applied.

## Defaults (agreed with the user 2026-12-05)

| Setting | Value |
|---|---|
| New words introduced per day | 20 (`NEW_WORDS_DAILY_CAP`, live since phase 1); one count across all courses, kept in the XP store; sync keeps the higher count of a day |
| Daily review ceiling | 150 |
| New words pause | while more is due than one day's ceiling (150) |
| FSRS target retention | 0.9 |
