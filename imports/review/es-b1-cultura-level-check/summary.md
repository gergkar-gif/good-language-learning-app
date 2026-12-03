# ES B1 `cultura` track: level checklist (es-es, 2026-12-03), and the culture tracks shown

The pipeline doc's "Before calling a level done" list, run over the 36 cultura units after Unit 36 was
frozen. Then, on the user's word (2026-12-03), the three finished culture tracks were shown:
`HIDDEN_TRACKS` in build-manifest.py is now empty (es-es `cultura` B1, es-latam `latam` B1 and B2).

| Step | Result |
|---|---|
| `freeze_unit.py --status` | es-es B1 76/76 frozen (core 40, cultura 36) |
| `check-content.py`, per cultura unit | 0 errors; 0 unaccepted suspects (8 accepted: 5 `answers-alternatives` true alternatives, 2 `vocab-unused` on inflected or clitic forms, 1 `course-variant` on the name *Camarón*) |
| `check-content.py es-es b1` (whole level, tracks shown) | 0 errors; 4 suspects, all `story-attribution` on B1 core classics (b1-07, b1-11, b1-28, b1-29): open from the latam checklist, outside this track |
| `unmet-words.js --with-hidden` over all 216 cultura stems | **~30 words found that the batch runs had missed** (first listed in a later unit: *resolver*, *el conflicto*, *gobernar*, *principal*, *el tribunal*, *la votación*, *el alcalde*, *crear*, *el hospital*, *la radio* …): listed in the lesson that first uses them (14 lessons, 13 units unfrozen and refrozen) or, in 3 wrong options, replaced. Left: names (*Guardia Civil*, *Policía Nacional*, *Doñana*, *Vigo*, *Ibiza*, *Las Palmas*, *Renfe*, *Miguel*, *Federico*, *Alfonso*, *visigodos*, *Nieto*) and *concertados* (plural of the listed *concertado*). Why each batch's own run missed them is not established |
| `check_later_forms.py`, per unit | 3 hits, all false (a deliberate wrong option *si … negaría*; *válido por* read as a passive; an indirect *y si*). Script tightened: *si* + imperfect subjunctive within 3 words; *si +* on screens |
| `check_past_subjunctive.py`, per unit | 2 hits, both *fuera* the adverb; *separan* now skipped |
| `check_es_c1_forms.py --track cultura` | 0 |
| `check_unit_refs.py --named` | 13 flags, all false (a skill's unit against the bare word's first use: *primero*, *fue*, *existía*, *luego* …) |
| `reader_orphans.py es-es b1` | 0 on the track (29 B1 core classics listed: outside this pass) |
| Story metadata | normalised: the 180 lesson stories now have the latam shape (`id`, `title`, `paragraphs`, `level`, `narration.pedagogical`); stale audio timings, summaries and old grammar labels removed (no recorded audio exists; the Reader reads paragraph by paragraph). The 36 combined unit readings got new English summaries built from their five lesson titles (the old ones were half Spanish and partly wrong: "cuatro climas", "Title III …") |
| `walk_lessons.js` over the 216 cultura lessons | 216/216 OK, challenges included (after the edits above); after unhiding, a latam sample (B1 Unit 1, B2 Unit 1) walked 12/12 |

Not covered: speaking steps, spoken challenge answers, wrong-answer paths, a native speaker's read,
live audio. Facts: checked by the reviewer against sources where each batch's `reviewer-facts.md` says
so; the rest are standard facts read in every text.

## For the user

1. **Native read:** the track has had no native speaker's read.
2. **B1 core, outside this pass:** the 4 `story-attribution` suspects were fixed 2026-12-03 (b1-07, b1-11,
   b1-28, b1-29 in both courses marked `about`: texts about a writer or work, not adaptations; sources
   rewritten; units 7, 11, 28, 29 refrozen, lessons walked). Still open: 29 core classics with no unit
   (`reader_orphans.py`).
3. **Done 2026-12-03:** the combined readings' `grammar` field on all three culture tracks (es-es `cultura` B1, es-latam `latam` B1 and B2; 108 units) regenerated from each unit's five lesson skills (the registry titles); all 108 units refrozen with their accepted findings.
