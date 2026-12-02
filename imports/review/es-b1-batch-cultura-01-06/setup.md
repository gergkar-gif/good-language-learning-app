# ES B1 cultura batch: es-b1-batch-cultura-01-06

Started 2026-12-02T00:27:09Z from origin/master a9f430c5. Two Sonnet edit-in-place agents; es-es only (the track has no es-latam copy), nothing mirrored.

- A (/home/user/parlour-read-a): cultura Units 1–3 constitution-1978, crown-head-of-state, cortes-generales
- B (/home/user/parlour-read-b): cultura Units 4–6 government-administration, judiciary-constitutional-court, regional-local-institutions

Brief = header.txt + units-<a|b>.txt + scripts/templates/edit-spanish-cultura-b1-track.txt (new; adapted from the latam B1 brief for the user's 2026-12-02 decisions, imports/review/es-b1-cultura/decisions.md).

## Baseline check-content (errors / suspects) and unmet words

| Unit | errors / suspects | unmet |
|---|---|---|
| constitution-1978 | 22 / 1 | 163 |
| crown-head-of-state | 15 / 1 | 125 |
| cortes-generales | 25 / 4 | 135 |
| government-administration | 24 / 6 | 103 |
| judiciary-constitutional-court | 20 / 3 | 89 |
| regional-local-institutions | 20 / 1 | 91 |

Resume a stopped agent with SendMessage to its id; never start a new one. Save each worktree's diff to agent-<a|b>.patch before resuming.

## Agents (edit-in-place, Sonnet), started 2026-12-02

- A (cultura Units 1–3; /home/user/parlour-read-a): agent abd7bb5e72b7fbc60
- B (cultura Units 4–6; /home/user/parlour-read-b): agent a229b375a6e54fce5
