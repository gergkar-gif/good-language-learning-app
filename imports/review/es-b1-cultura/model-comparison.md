# Sonnet vs Opus (low effort) on the cultura track (user, 2026-12-02)

The user asked to run batch 19–24 with Opus at low effort and measure it against Sonnet. Same brief
template, same notes format, three units per agent, two agents, same reviewer procedure.

## What is measured, per agent (three units)

| Measure | How |
|---|---|
| tokens per unit | the completion notice's `subagent_tokens` / 3 (full runs only; a limit stop makes the first run's usage unknown) |
| minutes | `duration_ms` of the notice |
| check-content on return | errors / suspects per unit, before the reviewer touches anything |
| unmet words and `check_later_forms.py` hits on return | rerun by the reviewer on the agent's diff |
| texts under 200 words | count |
| reviewer edits | counted by kind: fact, later form, language (wrong or unnatural Spanish), challenge target, other |
| walk | lessons OK / total |

## Sonnet baseline

| Batch | Agent | Units | tokens (per unit) | minutes | errors / suspects on return | later-form hits | reviewer edits (fact / later / language / challenge / other) |
|---|---|---|---|---|---|---|---|
| 7–12 | A Sonnet | 7–9 | 492,764 (~164k) | 28 | 0/0, 0/2, 0/0 | 0 | 0 / 1 (*para que* after past) / 6 / 0 / 2 |
| 7–12 | B Sonnet | 10–12 | 458,566 (~153k) | 29 | 0/0, 0/0, 0/0 | 0 | 0 / 1 (*en que*) / 1 / 1 / 0 |
| 13–18 | A Sonnet | 13–15 | 399,360 (~133k; resumed after a stop before any edit) | 30 | 0/0, 0/0, 0/0 | 1 false positive (fixed phrase) | 0 / 0 / 3 / 0 / 4 (overclaims 3, misread term 1); texts 222–269 |
| 13–18 | B Sonnet | 16–18 | 366,147 (~122k; resumed, the first run stopped before any edit) | 22 | 0/0, 0/0, 0/0 | 0 | 0 / 0 / 1 (fair-trial wording) / 0 / 0; texts 202–214 words (all ≥ 200, below the 220 target) |

Batch 1–6 is left out: both agents were stopped by the usage limit and the brief lacked the later-forms check.

## Opus low

| Batch | Agent | Units | tokens (per unit) | minutes | errors / suspects on return | later-form hits | reviewer edits |
|---|---|---|---|---|---|---|---|
| 19–24 | A Opus low | 19–21 | unknown (limit stop near the end; first run's usage lost; resumed run 264,943 for 2 tool calls) | unknown | 0/0, 0/0, 0/0 | 0 | 1 / 0 / 0 / 0 / 1 (La Palma overclaim; *mil* unmet in an option); texts 215–297 |
| 19–24 | B Opus low | 22–24 | 291,886 (~97k) | 19 | 0/0, 0/0, 0/1 (deliberate) | 0 | 0 / 0 / 1 (*grave* unmet) / 0 / 0, plus 2 caused by my notes (1714; *en primer lugar*) |

Caveat: units differ (19–21 regions and municipalities, 22–24 history and literature: history is the
heaviest for facts), so the comparison is indicative, not controlled. Token counts are not cost: Opus
tokens cost more than Sonnet's.

## Result (2026-12-02)

On the one full Opus run (B, Units 22–24: the history and literature units, the heaviest of the track),
Opus at low effort used **~97k tokens a unit against Sonnet's ~122–164k**, finished in **19 minutes
against 22–30**, came back with every check clean, and needed **1 reviewer edit of its own against
Sonnet's 2–9 per agent**. Its history texts were the cleanest of the track (contested matters attributed,
no figures, no invented quotes). Opus A's numbers are incomplete (usage lost at a limit stop) but its
output needed 2 small edits.

What this does not show: cost. Tokens are not price, and Opus uses up the plan's usage limit faster per
token than Sonnet (both Opus agents ran into the 5-hour limit, as Sonnet agents did in batches 1–6 and
13–18). One batch of six units is a small sample, and the two models did different units.

## Batch 25–30 (Opus low, chosen by the user after the comparison)

| Agent | Units | tokens (per unit) | minutes | errors / suspects on return | later forms | reviewer edits (own) |
|---|---|---|---|---|---|---|
| A Opus low | 25–27 | unknown (container restart; resumed run 265,759) | unknown | 0/0, 0/1 (name), 0/0 | 0 | 2 (a broken sentence; an attributed but weak line); rendered only 3 of 18 lessons |
| B Opus low | 28–30 | 279,074 (~93k, full redo after the restart) | 11 | 0/1 (inflection), 0/0, 0/0 | 0 | 1 (health-card overclaim) |

Both full Opus runs so far: ~93–97k a unit. Both agents caught an error in my notes (steel vs iron; PAU).

## Batch 31–35 (Opus low)

Both agents stopped at the usage limit, so their token counts are resumed runs only (A 243k for three
units, B 216k for two). Own reviewer edits: A 5 (padrón/census, agency claim, *aunque*, two passives), B 3
(Suárez, Iryo date, complaint copies), plus 4 unmet words seen only after merging the two agents' units.
Over the track, the Opus agents needed fewer edits than Sonnet's and caught several errors in my notes;
every Opus batch hit the 5-hour limit at least once.



## Unit 36 (Opus low)

One agent, one unit, a full run: 265,777 tokens in 10 minutes (it read all 35 earlier units' texts to take its
review facts from them); 1 reviewer edit (an ambiguous wrong option).

