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
| 19–24 | A Opus low | 19–21 | (running) | | | | |
| 19–24 | B Opus low | 22–24 | (running; started ~14:40 UTC) | | | | |

Caveat: units differ (19–21 regions and municipalities, 22–24 history and literature: history is the
heaviest for facts), so the comparison is indicative, not controlled. Token counts are not cost: Opus
tokens cost more than Sonnet's.
