# ES B1 Latin America track: level checklist (es-latam, 2026-12-01)

The pipeline doc's "Before calling a level done" list, run over the 36 latam units after the last
batch. The track stays hidden (`HIDDEN_TRACKS`) until all the culture tracks are ready (user,
2026-11-25: es-latam `latam` B1 and B2, es-es `cultura` B1).

| Step | Result |
|---|---|
| `freeze_unit.py --status` | es-latam B1 76/76 frozen (core 40, latam 36) |
| `check-content.py`, per latam unit | 0 errors; 0 unaccepted suspects (4 `answers-alternatives` accepted: true alternatives) |
| `validate-content.py --warnings` | none on the track; 4 in `b1-subjuntivo-practica-ex.json`, outside it |
| `unmet-words.js --with-hidden`, per unit | 0 apart from names (Bolívar, Ayacucho, Rivera, Videla, Argentina…) and *asesinado* (participle of listed *asesinar*) |
| `check_es_c1_forms.py --track latam` | 0 on B1 |
| `check_past_subjunctive.py`, per unit | 1 hit, false (*que dejaba fuera*, the adverb) |
| `volver a` / `llegar a` + infinitive (B2) | removed from Units 19, 23, 30, 34 at this checklist (my notes had suggested *volvió a*) |
| `check_unit_refs.py --named` | 7 flags; 1 real (23-05 credited *en primer lugar* to A2 Unit 28: fixed), 6 false (a skill's unit vs the bare word's first use) |
| `reader_orphans.py es-latam b1` | 0 on the track (28 B1 core classics listed: outside this pass) |
| `walk_lessons.js` over the 216 latam lessons | 216/216 OK, challenges included |

Not covered: speaking steps, spoken challenge answers, wrong-answer paths, a native speaker's
read, live audio. Facts: checked by the reviewer against sources where `reviewer-facts.md` of each
batch says so; the rest are standard dates stated from knowledge, read in every text.

## For the user

1. **Unhiding:** the B1 and B2 latam tracks are both read; es-es `cultura` B1 is not. Per your
   2026-11-25 decision all three stay hidden until it is. Decide whether to unhide the two latam
   tracks now, or read `cultura` first.
2. **B1 core, outside this pass:** 4 `story-attribution` suspects on core classics (b1-07 Rousseau,
   b1-11, b1-28 and b1-29 Martí), from a check added after core was frozen.
3. **Cognates at B1:** kept the B1 rule (no cognate allowance); agents listed many cognates
   (*territorio*, *sistema*) in vocabulary lists. Open if you want the allowance from B1.
