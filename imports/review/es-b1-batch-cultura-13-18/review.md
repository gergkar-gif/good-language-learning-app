# ES B1 cultura batch 13–18 (2026-12-02)

Two Sonnet edit-in-place agents, three units each; both stopped at the usage limit before any edit
and were resumed after the reset (so the resumed runs are near-full runs). A 399,360 tokens (~133k a
unit, 30 min); B 366,147 (~122k a unit, 22 min). Rolling start: B's units were frozen first and the
Opus run of batch 19–24 started in its slot.

| Unit (app) | check-content before → after | unmet after |
|---|---|---|
| Spain 13 fundamental-rights | 13 / 14 → 0 / 0 | 0 |
| Spain 14 gender-equality | 6 / 24 → 0 / 0 | 0 |
| Spain 15 civic-duties-taxes | 9 / 20 → 0 / 0 | 0 |
| Spain 16 constitutional-guarantees-ombudsman | 14 / 24 → 0 / 0 | 0 |
| Spain 17 physical-geography | 10 / 15 → 0 / 0 | 0 |
| Spain 18 northern-regions | 5 / 14 → 0 / 0 | 0 |

Later forms 0 on return. Walk 36/36. **Six units frozen** (cultura 18/36).

## Facts

Checked before launch (reviewer-facts.md): national parks 16; Teide given as "más de 3.700 metros";
060 not free; nationality by residence unchanged in 2026; the 2026 regularisation left out; VAT 21/10/4;
drink-drive limit still 0.5/0.3 (0.2 only a bill). Agents' added claims checked and kept: 016 leaves no
trace on the phone bill and serves many languages; equal birth leave for both parents; DNI compulsory from
14; Lugo wall (2000) and Tower of Hercules (2009) on the UNESCO list.

## Reviewer edits

- Overclaims: foreigners have "casi los mismos derechos" (the Constitution: under the treaties and the
  law); "servicios digitales accesibles" narrowed to public administration websites (text and screen); an
  unsupported "muchos expertos creen que el deber de trabajar es sobre todo un principio general" cut.
- Art. 14's *nacimiento* is birth status, not "el lugar donde nació".
- Order and logic: a reversed "Por eso" (freedom of expression limits), a misplaced "Eso quiere decir"
  (progressive taxes); the drink-drive line dated ("en 2026 todavía es la misma").
- Fair trial "público y rápido" → "no debe tener retrasos sin motivo".
- Kept: derechos-04's flagged hypothetical ("Piensa en un caso") for reported speech; no real people.

## For the reviewer's own notes

- My notes for derechos-05 called *en primer lugar … por último* B1 Unit 13; the B1 Unit 13 screen teaches
  *en resumen*, *lo más importante es que*, *destaca que*. The agent caught it. Check a note's example
  against the screen, not only the skill title (the latam lesson, again).
- `check_later_forms.py` now skips *lo más importante es* (a fixed phrase of B1 Unit 13).
