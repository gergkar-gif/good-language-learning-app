# ES B1 cultura batch 1–6 (2026-12-02): the first batch of the Spain culture and citizenship track

Two Sonnet edit-in-place agents, three units each (brief `scripts/templates/edit-spanish-cultura-b1-track.txt`
+ `header.txt` + `units-<a|b>.txt`); both stopped at the 5-hour limit, the container restarted, partial
diffs saved, the same agents resumed after the reset.

| Unit (app) | check-content before → after | unmet after |
|---|---|---|
| Spain 1 constitution-1978 | 22 / 1 → 0 / 2 (accepted: *sin embargo* / *no obstante* true alternatives, 02.ex04, consolidation.ex08) | 0 |
| Spain 2 crown-head-of-state | 15 / 1 → 0 / 0 | 0 |
| Spain 3 cortes-generales | 25 / 4 → 0 / 0 | 0 |
| Spain 4 government-administration | 24 / 6 → 0 / 0 | 0 |
| Spain 5 judiciary-constitutional-court | 20 / 3 → 0 / 0 | 0 |
| Spain 6 regional-local-institutions | 20 / 1 → 0 / 0 | 0 |

Resumed runs: A 379,886, B 385,759 tokens (first runs' usage lost at the limit stop). Walk 36/36.
**Six units frozen** (cultura 6/36).

## Facts (reviewer-facts.md)

- Fourth constitutional reform (art. 69.3, Formentera, BOE 20 May 2026): the old texts said three.
- General election of 29 November 2026: Government *en funciones*, new legislature; no results used,
  no Senate total.
- Agents' "less sure" claims checked and kept: the King appoints his Household without countersignature
  (arts. 56.3, 65.2); ministers' criminal liability before the Supreme Court (art. 102).

## Reviewer edits

- **Forms not yet met (the interleaved placement):** *si* + indicative, *dejar de*, *quien*, superlatives,
  *con los que*, *sino*, *ayudar a que* + subjunctive, *lo que* in Units 1–5. Sent to both agents mid-run;
  **scripted:** `scripts/check_later_forms.py` (added to the brief's checks).
- Unit 6: the regional *Consejo de Gobierno* was "elected" (the president appoints the councillors);
  "la primera … la última" for *órganos*; "*Xunta* means *junta* in Galicia" → in Galician; narrator's
  travel advice cut; mayor/president "tiene la mayoría" → "con el apoyo de la mayoría"; a paragraph's
  *Su trabajo* referent reordered.
- Unit 3: "Antes de entrar en vigor, el BOE la publica" (dangling subject) in the text, screen and a
  builder; "el dinero que el Estado gana" → recibe. The builder also carried an unmet word.
- Challenges: monarquia-03 said "the minister" countersigns a law (the President of the Government);
  monarquia consolidation target rewritten (awkward gerund).
- monarquia-04 screen: recap reworded so `check_unit_refs.py` finds the recapped form.

## For the user

- Story files now follow the latam model: old audio timings, `summary`, `keyVocabulary` removed as stale.
  No audio files existed for these stories.
- The text of cortes-03 and gobierno-05 says, dated, that a new legislature is starting after the 29
  November 2026 election and the Government is *en funciones*: it will need a line changed once the new
  Government takes office.
