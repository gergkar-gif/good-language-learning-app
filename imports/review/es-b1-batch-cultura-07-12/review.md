# ES B1 cultura batch 7–12 (2026-12-02)

Two Sonnet edit-in-place agents, three units each; no usage-limit stop. A 492,764 tokens (~164k a unit),
B 458,566 (~153k a unit), both full runs.

| Unit (app) | check-content before → after | unmet after |
|---|---|---|
| Spain 7 elections-participation | 9 / 13 → 0 / 0 | 0 |
| Spain 8 armed-forces-security | 8 / 9 → 0 / 2 (accepted: *sin embargo* / *no obstante*, seguridad-03.ex04, consolidation.ex09) | 0 |
| Spain 9 spain-in-the-eu | 3 / 13 → 0 / 0 | 0 |
| Spain 10 state-symbols | 7 / 11 → 0 / 0 | 0 |
| Spain 11 co-official-languages | 11 / 15 → 0 / 0 | 0 |
| Spain 12 instituto-cervantes | 5 / 20 → 0 / 0 | 0 |

`check_later_forms.py` 0 in every unit on return (it was in the brief from the start). Walk 36/36.
**Six units frozen** (cultura 12/36).

## Facts

Checked during the wait (reviewer-facts.md): ASALE 24 academies; Asturian not official (2025 reform
failed); CCSE format; voting age 18 (16 only a proposal); X CILE Arequipa 2025; Cervantes network given
without a figure. Agents' added facts checked and kept: Spain's and Portugal's 1977 applications to the
EC; 2004 signing of the European Constitution treaty; the ECB as an EU institution; Charles III's naval
flag of 1785; the Congress's open day around 6 December; Ramon Llull 2002.

## Reviewer edits

- *para que* + present subjunctive after a past verb (Schuman "hizo una propuesta para que … trabajen"):
  rewritten without the subjunctive. First seen here; scripted if it recurs.
- "Beethoven es … de Alemania" → "fue un compositor alemán"; "los ministros que van cambian" (broken) →
  "los ministros cambian según el tema"; an illogical "Por eso" in the euro paragraph; Schengen "sin ningún
  control" → "normalmente sin control"; "los guardias civiles viven … en cuarteles" (most do not).
- "No es una lengua indoeuropea, como el castellano…" read as if Castilian were not Indo-European:
  rewritten. "los partidos en que juega España" (preposition + *que*, B1 Unit 20) rephrased.
- Smaller: "un acuerdo" → acuerdos; D'Hondt "y así otra vez" → etc.; passport line.
- Challenge lenguas-03: "Los lingüistas creen" → "Muchos lingüistas creen" (as the text).

## For the user

- Nothing to decide. Batch 1's leftover empty challenge files were copied by mistake into this folder and
  removed (the worktrees' intent-to-add entries survive `git clean`; the next setup resets the index).
