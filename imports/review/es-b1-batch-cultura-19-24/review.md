# ES B1 cultura batch 19–24 (2026-12-02): Opus at low effort (user), measured against Sonnet

Two Opus edit-in-place agents at effort low, three units each, same brief and notes format as the Sonnet
batches. B (Units 22–24: history and literature, the heaviest units for facts) ran in one go: 291,886
tokens (~97k a unit), 19 minutes, 55 tool calls. A (Units 19–21) stopped at the usage limit near the end;
its resumed run reported 264,943 tokens for 2 tool calls in 26 seconds (the figure reflects reloading its
context, not work), and the first run's usage was lost: A's cost is unknown.

| Unit (app) | check-content before → on return | unmet on return | later forms |
|---|---|---|---|
| Spain 19 mediterranean-regions | 7 / 13 → 0 / 0 | 0 (own run) | 0 |
| Spain 20 central-southern-regions | 9 / 23 → 0 / 0 | 0 | 0 |
| Spain 21 ceuta-melilla-municipalities | 12 / 26 → 0 / 0 | 0 | 0 |
| Spain 22 history-hispania-golden-age | 12 / 22 → 0 / 0 | 0 | 0 |
| Spain 23 contemporary-history-transition | 10 / 21 → 0 / 0 | 0 | 0 |
| Spain 24 spanish-literature | 4 / 18 → 0 / 1 (accepted: *que*/*quien* both correct, literatura-04.ex05) | 0 | 0 |

Cross-unit unmet check after merging: *mil* (a wrong option) and *grave* (unmet; "el peor atentado"),
plus names (*Ibiza*, *Nieto*, *Miguel*, *visigodos*: left). Walk 36/36. **Six units frozen** (cultura 24/36).

## Reviewer edits

- Caused by my notes (2): the War of the Spanish Succession given as 1701–1713 (it ended in Spain in
  1714); *en primer lugar* (first listed at B2) and *por otra parte* (B1 Unit 32) named as known argument
  markers for Unit 23: replaced with *primero*, *por otro lado* in text, screen, items and challenge; recap
  rewritten. Same class of note error as batch 13–18: unmet-words.js does not catch multi-word phrases.
- Agents' (3): La Palma 2021 "la gente salió a tiempo" (overclaim) → "miles de personas tuvieron que dejar
  sus casas"; *grave* unmet → *peor*; *ocho mil* unmet in a wrong option → *ochenta*.
- Kept after checking: the amnesty line (both views attributed; the 2022 Democratic Memory Act did not
  repeal the 1977 law); Vargas Llosa in the past (died April 2025); "la universidad más antigua de España
  que todavía funciona" (Salamanca: the standard claim); every UNESCO date in Units 19–21.

## Quality notes

The history units were the cleanest of the track so far: every contested matter attributed in one line
(the Reconquista name, convivencia, 1492, the amnesty, the Transition as consensus with the conflicts
named), no death tolls, no invented quotations, no narrator judgement; texts 215–297 words.
