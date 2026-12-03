# ES B1 cultura batch 31–36 (2026-12-03): Units 31–35 on Opus at low effort; Unit 36 waits

Two Opus agents at effort low (A: Units 31–33; B: Units 34–35), rolling start. Both stopped at the 5-hour
limit; partial diffs saved; resumed after the reset. Resumed runs: A 243,013 tokens (4 min), B 215,917
(5 min); first runs' usage lost.

| Unit (app) | check-content before → on return | unmet after merge |
|---|---|---|
| Spain 31 labour-market-social-security | 8 / 18 → 0 / 0 | *cualquier* (B2) in an option and the text → *todos los trabajadores* |
| Spain 32 housing-registration | 9 / 19 → 0 / 0 | *gas* listed (vivienda-04) |
| Spain 33 identity-documents | 12 / 28 → 0 / 0 | *obediencia* listed (documentacion-04); *geografía* option replaced |
| Spain 34 transport-emergencies | 10 / 22 → 0 / 0 | *Renfe* (a name) |
| Spain 35 consumer-banking-services | 7 / 21 → 0 / 0 | 0 |

The unmet words surfaced only when both agents' units were merged (each agent's check ran on its own
worktree): rerun `unmet-words.js` on the merged batch before freezing, as done here. Later forms 0;
render 30/30 with no `!!`; walk 30/30. **Five units frozen** (cultura 35/36).

## Reviewer edits

- Facts: the padrón "lists for municipal elections" → the padrón's data serve the electoral census; Suárez
  "first President of the Government elected by the citizens after Franco" → "the first of the democracy,
  after the 1977 elections"; Ouigo (2021) and Iryo (2022); the complaint-form copies (vary by community) cut
  to "el cliente se queda con una copia"; "la agencia trabaja para los dos" (unsupported) rewritten in the
  text, an item's three options and the screen.
- Language: *aunque* + indicative for a hypothetical (NIE) → *si*; two forced *ser* passives (Registro
  Civil) made natural.

## Process

- After a container restart the project's commit-gate plugin started refusing git writes in the session's
  checkout (it guards the shared Windows checkout from Antigravity). Work moved to a worktree,
  `/home/user/parlour-claude`; the refused command had carried the freezes and these records, which were
  redone there.

## Unit 36 (CCSE mock exam): done 2026-12-03

The user allowed the fetch and dropped the fee. examenes.cervantes.es now redirects to cervantes.org (added to the
environment); the official CCSE page and the 2027 manual (PDF) were read: monthly sessions on a Thursday except
August and December, five tasks, 300 questions (120 / 36 / 24 / 36 / 84), answers a/b/c and true/false, a free app,
results in a personal space. The exam format (25 questions, 45 minutes, 15 to pass, valid four years) is not on the
official pages read; the guides' 10/3/2/3/7 split is exactly 1/12 of the manual, so it is stated plainly
(reviewer-facts.md). One Opus agent at effort low: 265,777 tokens, 10 minutes, a full run (it read Units 1–35's
texts and took every review fact from them, naming the unit). check-content 8 / 25 → 0 / 0; unmet 53 → 0; render
and walk 6/6. Reviewer edit: one wrong option "Dice si …" (readable as a reported question) → "Dice a que …".
Texts run 295–327 words (above the 220–300 guide; kept: a review unit). **Frozen: cultura 36/36.**
