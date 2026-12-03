# ES B1 cultura batch 25–30 (2026-12-02 → 12-03): Opus at low effort (user)

Two Opus edit-in-place agents at effort low. A container restart stopped both; A had finished about one
unit (partial diff saved) and was resumed; B had saved nothing and redid its three units from scratch.
A: resumed run 265,759 tokens, 8 minutes (first run's usage lost). B: 279,074 tokens (~93k a unit),
11 minutes, a full run.

| Unit (app) | check-content before → on return | unmet on return |
|---|---|---|
| Spain 25 painting-sculpture | 15 / 15 → 0 / 0 | 0 |
| Spain 26 music-dance-cinema | 1 / 20 → 0 / 1 (accepted: *Camarón*, a name, as course-variant) | 0 |
| Spain 27 festivals-traditions | 7 / 16 → 0 / 0 | 0 |
| Spain 28 spanish-gastronomy | 6 / 25 → 0 / 1 (accepted: *sano* used as *sanas*) | 0 |
| Spain 29 national-health-system | 4 / 24 → 0 / 0 | 0 |
| Spain 30 education-system | 10 / 23 → 0 / 0 | 0 |

Later forms 0; render 36/36 with no `!!` (A had rendered only 3 of its 18; the reviewer rendered all);
walk 36/36. **Six units frozen** (cultura 30/36).

## Reviewer edits

- My notes (2): the Peine del Viento is Cor-ten steel, not iron (the agent caught it and wrote *acero*);
  "se puede entrar en la universidad siempre que se apruebe la PAU" (the agent flagged it): the final
  entrance mark must reach 5 → text, screen, two items and a challenge.
- Agents' (3): "Velázquez, cuyo cuadro más conocido es Las meninas, lo pintó en 1656" (broken) →
  "El cuadro más conocido de Velázquez es Las meninas, de 1656"; Miró "pintaba como un niño" cut; health
  card on moving "puede recibir atención en cualquier centro público mientras tanto" cut (overclaim).
- `check_past_subjunctive.py` now skips *caras*; *fuera* (adverb) in gastronomia-03 stays a known
  false positive.

## For the level checklist

- Story metadata is not uniform on the track: Units 1–24 and 25–27 dropped the old audio timings,
  `summary` and `keyVocabulary`; B's Units 28–30 kept `summary`, `grammar`, `vocabularyTopics` and
  `narration` segments (re-cut to the new paragraphs, with stale `durationSeconds`). No audio files exist
  for these stories. Normalise once at the level checklist.
