# Hungarian B2 & C1 Core-Only Surgical Redo — Locked Map & Spec (2026-12-24)

**Signed off by user:** 2026-12-24 (`ROADMAP.md` Item 168). **COMPLETED 2026-12-31** (36/36 HU B2 core + 36/36 HU C1 core + `content/hu/tests/c1-test.json` + Phase 4 HU Sync & audio audit).  
**Scope:** HU B2 `core` (36 units) + HU C1 `core` (36 units) + `content/hu/tests/c1-test.json`. Both 36-unit `culture` tracks remain frozen and untouched.  
**Listening audio cap (signed off 2026-12-24):** **1 listening item per lesson** (`listening-choice` / `dictation` alternating) across HU B2 core (216 items) and HU C1 core (216 items; 10.2% share in C1; ~34.5k chars one-time R2 `TTS_CACHE` synthesis = 3.5% of Chirp 3: HD's 1M char/month free tier).

---

## 1. Execution Rules for Phase 3 Batches

1. **Atomic swap for replaced units:** Never commit a replacement `b2-<new-id>-vocab` or `c1-<new-id>-vocab` skill to `skills/hu.json` before updating `curriculum/units/{B2,C1}.json` and rewriting/retagging the unit's exercises. For each replacement unit:
   - Unfreeze the old unit (`python scripts/freeze_unit.py --unfreeze hu <level> <old-id> --reason "..."`).
   - Rewrite grammar, vocabulary (~25–28 unique non-colliding lemmas, 0 metalanguage, every lemma used in its lesson's exercises), story (removing any unreferenced old story file so 0 Reader orphans remain), lessons, exercises (1 listening item/lesson, all choice options within `1.29x` length ratio), and `curriculum/challenges.json` (`canDo == lesson.goal[0]`).
   - Swap `"id"` and `"title"` in `curriculum/units/{b2,c1}.json`, swap the unit's `*-vocab` key in `skills/hu.json` and `skills/frozen-hu.json` (keeping both numeric and old-slug aliases), clean old exercise/unit keys out of `content/hu/indexes/tags.lock.json`, and run `python scripts/build_skill_registry.py`.
   - Lock tags (`python scripts/lock_tags.py hu <level>/<new-id> --reason "..."`), regenerate HU manifests and derived indexes (`python build-manifest.py hu`, `python scripts/build_grammar_index.py hu`, `python scripts/build_grammar_guide_index.py hu`, `python scripts/build_translation_index.py hu`), verify `validate-content.py --changed`, `check-content.py hu <level> <new-id>`, `check_unit_refs.py hu <level> <new-id> --bare`, and `check_unused_exercises.py hu --level <level> --strict`, then freeze (`python scripts/freeze_unit.py hu <level> <new-id> --reason "..."`).
2. **Formatting & Hungarian rules caught in Phase 2 Pilot:**
   - Never put `*asterisks*` in lesson `title`, `goal`, `checklist`, or `intro` strings (they render as literal `*...*` in the UI; only grammar `text` and `tip` parse `*...*`).
   - Never put inner parentheses `(...)` inside a `fill-blank` `hint` (the engine already wraps `hint` in `(...)`) or leave a space before punctuation (`_____,` not `_____ ,`).
   - Respect `taught-later`: a C1 exercise may only tag a C1 grammar skill whose `taught_in` screen appears at or before that lesson in `C1.json` order.

---

## 2. HU B2 Core Locked Map (6 Replacements + 30 Polish/Listening)

### 2A. 6 Replaced HU B2 Core Units (**ALL 6 DONE 2026-12-26**)

| Slot | Old `id` | New Permanent `id` & Title | Status | Preserved `taught_in` Anchor & Constraints Verified |
| :-: | :--- | :--- | :---: | :--- |
| **U11** (`b2-11`) | `unconscious-dreams-inner-conflict` | **`healthcare-medical-consultations`** — *Healthcare, Specialist Visits & Everyday Wellbeing* | **DONE 2026-12-26** | Retained `magától` (`diagnostic-test.json`); 26 lemmas; 71 ex (76.5% B2 gr, 6 listening); `b2-11-szakrendeles.json`; frozen. |
| **U15** (`b2-15`) | `censorship-ambiguity-indirect-expression` | **`consumer-complaints-services`** — *Consumer Complaints, Repairs & Everyday Services* | **DONE 2026-12-26** | Preserved **`agentless-constructions`** @ `b2-15-01-a-gr` + `*-ásra/-ésre kerül*` & `*-ra/-re kerül*`; 26 lemmas; 71 ex (75.0% B2 gr, 6 listening); `b2-15-garancia.json`; frozen. |
| **U16** (`b2-16`) | `ideological-debates-public-polemics` | **`workplace-career-interviews`** — *Job Interviews, Workplace Decisions & Career Growth* | **DONE 2026-12-26** | Preserved **`contrastive-discourse-markers`** @ `b2-16-02-a-gr` + 8 contrast connectors + `csakhogy` (diagnostic); 26 lemmas; 71 ex (72.1% B2 gr, 6 listening); `b2-16-allasinterju.json`; frozen. |
| **U25** (`b2-25`) | `law-justice-constitutional-principles` | **`renting-tenancy-contracts`** — *Renting, Tenancy Agreements & Housing Rights* | **DONE 2026-12-26** | Preserved `*alapján*`, `*összhangban*`, `*jogosult*`, `*köteles*`, `*-andó/-endő*`; 26 lemmas; 71 ex (67.6% B2 gr, 6 listening); `b2-25-berleti-szerzodes.json`; frozen. |
| **U29** (`b2-29`) | `diplomacy-alliances-sovereignty` | **`interpersonal-conflict-mediation`** — *Interpersonal Conflict, Tact & Resolving Disputes* | **DONE 2026-12-26** | Preserved **`diplomatic-softening`** @ `b2-29-01-a-gr` + `*indokolt volna*`, `*célszerű lenne*`, `*kívánatosnak tartaná*`, `*méltányos volna*` + `udvariasan` (diagnostic); 26 lemmas; 71 ex (73.5% B2 gr, 6 listening); `b2-29-bekites.json`; frozen. |
| **U33** (`b2-33`) | `political-philosophy` | **`travel-living-abroad`** — *Travel Complications, Living Abroad & Relocation* | **DONE 2026-12-26** | Preserved **`b2-cleft-identification`** @ `b2-33-01-a-gr` + `*nem más, mint*`, `*éppen az, ami*`, `*nem az a kérdés, hogy …, hanem az, hogy …*`, `*abból adódóan, hogy*`; 26 lemmas; 71 ex (75.0% B2 gr, 6 listening); `b2-33-kulfoldi-koltozes.json`; frozen. |

### 2B. 30 Kept & Polished HU B2 Core Units (**ALL 30 DONE 2026-12-27**)
- **16 active B2-grammar units** (`b2-01, 02, 04, 05, 09, 10, 18..23, 27, 28, 31, 32`): added 1 listening item/lesson (96 items); boosted `b2-contrastive-topic` in `b2-01..06`, `concessive-indefinites` in `b2-04`, and `mintha` in `b2-31`; cleared pre-existing `vocab-unused` suspects in `b2-18-04`, `b2-23-05`, `b2-28-05`, `b2-31-05`, `b2-32-05`; all 19 `taught_in` anchors and culture-recapped forms preserved; tag-locked and refrozen.
- **5 thin-B2-grammar active units** (`b2-03, 13, 17, 34, 35`): added 1 listening item/lesson (30 items) and rebalanced surplus `vocab`/A1–B1 items to genuine B2 grammar exercises (`b2-03` `sag-seg-nouns` `4 → 24`, B2gr `30.6%`; `b2-13` `discourse-particles` `10 → 27`, B2gr `33.7%`; `b2-17` B2gr `3 → 33` [`33.7%`]; `b2-34` `twin-words-colloquial` `4 → 26`, B2gr `37.8%`; `b2-35` B2gr `11 → 35` [`35.7%`]); tag-locked and refrozen.
- **8 former zero-B2-grammar units** (`b2-06, 07, 08, 12, 14, 24, 26, 30`): added 1 listening item/lesson (48 items) and replaced 24 surplus B1/vocab items per unit with genuine B2 grammar exercises taught at or before each unit (`0% → 30.6%` B2 grammar in every unit; required scenario lemma `felelősség` preserved in `b2-08`; `b2-24` vocab trimmed `44 → 27` practical ecology/infrastructure lemmas); tag-locked and refrozen.
- **1 capstone unit (`b2-36` `mastery-voice`)**: stripped all 10 linguistics metalanguage lemmas (*fókuszpozíció, hangsúlyeltolódás, mondatszerkezet, szórend, melléknévi igenév, névszói szerkezet, szintaktikai sűrítés, mellékmondat, stíluseszköz, szövegkörnyezet*) and 10 A1/A2 filler words (`44 → 26` practical B2 expression/debate lemmas), added 6 listening items, and synthesized across 18 distinct B2 grammar skills (`B2gr: 13 → 66 / 98 = 67.3%`); tag-locked and refrozen.
- **HU B2 Core Total Status (2026-12-27):** **36 / 36 core units DONE & FROZEN** (`hu b2: 72 / 72 frozen` incl. untouched 36-unit `culture` track; **216 / 216** lessons have 1 listening item; **0** zero-B2-grammar units; every B2 core unit `30.6%–76.5%` B2 grammar).

---

## 3. HU C1 Core Locked Map (9 Replacements + 27 Reframes)

*(7 new C1 grammar skills already added to `skills/hu.json` + `skills/frozen-hu.json` on 2026-12-24: `definite-indefinite-complex` @ `c1-08-04-a-gr`, `non-finite-stylistics-c1` @ `c1-02-02-a-gr`, `preverb-nuance-c1` @ `c1-20-01-a-gr`, `productive-word-formation` @ `c1-14-05-a-gr`, `register-shifting-c1` @ `c1-12-01-a-gr`, `spoken-discourse-particles` @ `c1-25-01-a-gr`, `verb-case-governance-c1` @ `c1-13-01-a-gr`.)*

### 3A. 9 Replaced HU C1 Core Units (**ALL 9 DONE 2026-12-31**)

| Slot | Old `id` | New Permanent `id` & Title | Status | C1 Grammar & Anchors / Constraints |
| :-: | :--- | :--- | :---: | :--- |
| **U12** (`c1-12`) | `civic-resistance` | **`negotiation-conflict`** — *Workplace Negotiation, Feedback & Diplomatic Disagreement* | **DONE 2026-12-31** | Preserved **`evaluative-stance` @ `c1-12-02-a-gr`** (`*lelkiismereti okból*`, `*meggyőződéstől vezérelve*`); teaches **`register-shifting-c1` @ `c1-12-01-a-gr`**; 26 lemmas; 59 ex (86.0% C1gr, 7 C1 skills, 6 listening); `c1-12-targyalas.json`; frozen. |
| **U20** (`c1-20`) | `drying-alfold` | **`spoken-preverbs-aspect`** — *Everyday Spoken Aspect & Abstract Preverbs* | **DONE 2026-12-31** | Teaches **`preverb-nuance-c1` @ `c1-20-01-a-gr`**; 26 lemmas; 59 ex (87.7% C1gr, 6 C1 skills, 6 listening); `c1-20-igekotok.json`; frozen. |
| **U22** (`c1-22`) | `computational-linguistics` | **`wishes-hypotheticals`** — *Wishes, Warnings & Deliberation in Everyday Speech* | **DONE 2026-12-24** | Preserved `epistemic-modality` @ `c1-22-01-a-gr` + `*vitathatatlanul*`; drills `optative-subjunctive`; 6 listening items; frozen. |
| **U25** (`c1-25`) | `separation-of-powers` | **`conversation-particles`** — *Spoken Discourse Markers & Conversational Flow* | **DONE 2026-12-31** | Teaches **`spoken-discourse-particles` @ `c1-25-01-a-gr`**; 26 lemmas; 59 ex (89.5% C1gr, 7 C1 skills, 6 listening); `c1-25-kavezo.json`; frozen. |
| **U27** (`c1-27`) | `epidemiology` | **`mental-health-lifestyle`** — *Mental Health, Burnout & Modern Lifestyle* | **DONE 2026-12-31** | Drills `verb-case-governance-c1`, `evaluative-stance`, `epistemic-hedging`; 26 lemmas; 59 ex (89.5% C1gr, 8 C1 skills, 6 listening); `c1-27-kieges.json`; frozen. |
| **U30** (`c1-30`) | `east-west-geopolitics` | **`family-generations`** — *Modern Families, Aging & Generational Shifts* | **DONE 2026-12-31** | Drills `conclusive-markers`, `definite-indefinite-complex`, `evaluative-stance`; 26 lemmas; 59 ex (89.5% C1gr, 6 C1 skills, 6 listening); `c1-30-generaciok.json`; frozen. |
| **U32** (`c1-32`) | `fundamental-rights` | **`register-shifting`** — *Switching Registers: Formal Ön vs. Natural Spoken Te* | **DONE 2026-12-31** | Drills `register-shifting-c1`, `spoken-discourse-particles`, `official-register`; 26 lemmas; 59 ex (89.5% C1gr, 8 C1 skills, 6 listening); `c1-32-tegezes.json`; frozen. |
| **U35** (`c1-35`) | `digital-ethics` | **`public-speaking-presentations`** — *Presentations, Speeches & Structured Monologues* | **DONE 2026-12-31** | Drills `essay-oratory-style`, `rhetorical-questions`, `rhetorical-argument`; 26 lemmas; 59 ex (89.5% C1gr, 8 C1 skills, 6 listening); `c1-35-eloadas.json`; frozen. |
| **U36** (`c1-36`) | `democratic-tradition` | **`own-voice-c1-hu`** — *Synthesis: Your Own Voice in C1 Hungarian* | **DONE 2026-12-31** | Full **22 / 22** C1 grammar skill synthesis; 26 lemmas; 59 ex (89.5% C1gr, 6 listening); `c1-36-sajathang.json`; frozen. |

### 3B. 27 Reframed HU C1 Core Units (**ALL 27 / 27 DONE 2026-12-31 — 36 / 36 HU C1 Core Complete & Frozen!**)
Permanent `id` and `c1-<id>-vocab` retained; trim vocab from ~49 → 25–30 practical lemmas, strip PhD/linguistics metalanguage, add 1 listening item/lesson, and drill C1 grammar skills >= 30%:
- **DONE (2026-12-24):** `U02 syntactic-compression` (*Concise Formal Writing & Participial Style*, teaches `non-finite-stylistics-c1` @ `c1-02-02-a-gr`, 26 lemmas, 6 listening items, frozen).
- **DONE (2026-12-31, Batch 1):**
  - `U01 argument-cohesion` → *Building a Clear Argument & Logical Cohesion* (26 lemmas, 59 ex, 6 listening, `54.4%` C1gr; preserves `rhetorical-argument` @ `c1-01-03-a-gr`, `essay-oratory-style` @ `c1-01-05-a-gr`, `*jóllehet/noha/ámbár/holott*`, `*egyfelől … másfelől*`, `*nemhogy … de még … is*`, `*mindebből következően*`; frozen).
  - `U03 hedging-evidentials` → *The Press, Sources & Unconfirmed Reports* (26 lemmas, 59 ex, 6 listening, `75.4%` C1gr; preserves `epistemic-hedging` @ `c1-03-02-a-gr`, `*aligha*`, `*minden bizonnyal*`, `*feltehetőleg*`, `*nem zárható ki, hogy*`; frozen).
  - `U04 polemics-refutation` → *Persuasion, Counter-Arguments & Refutation* (26 lemmas, 59 ex, 6 listening, `78.9%` C1gr; preserves `rhetorical-questions` @ `c1-04-04-a-gr`, `*bárki*`/`*bármilyen*` B2 Unit 4 recap; frozen).
  - `U05 irony-understatement` → *Irony, Understatement & Everyday Hungarian Wit* (26 lemmas, 59 ex, 6 listening, `73.7%` C1gr; preserves `litotes-understatement` @ `c1-05-02-a-gr`, `satire-parody` @ `c1-05-04-a-gr`; frozen).
  - `U06 metaphor-idiom` → *Everyday Idioms, Proverbs & Figurative Speech* (26 lemmas, 59 ex, 6 listening, `82.5%` C1gr; preserves `metaphor` @ `c1-06-01-a-gr`; frozen).
  - `U07 legal-language` → *Formal Letters, Complaints & Official Appeals* (26 lemmas, 59 ex, 6 listening, `59.6%` C1gr; preserves `felteve-hogy-kiveve-ha` @ `c1-07-03-a-gr`, `*feltéve, hogy*`, `*kivéve, ha*`; frozen).
  - `U08 passive-avoidance` → *Dealing with Institutions & Public Administration* (26 lemmas, 59 ex, 6 listening, `66.7%` C1gr; preserves `official-register` @ `c1-08-03-a-gr`; **teaches `definite-indefinite-complex` @ `c1-08-04-a-gr`**, 19 exercises; frozen).
- **DONE (2026-12-31, Batch 2):**
  - `U09 bioethics` → *Modern Healthcare, Patient Rights & Bioethics* (26 lemmas, 59 ex, 6 listening, `86.0%` C1gr; frozen).
  - `U10 contracts-negotiation` → *Agreements, Conditions & Practical Contracts* (26 lemmas, 59 ex, 6 listening, `84.2%` C1gr; preserves `*köteles*` on `c1-10-04-a-gr`; frozen).
  - `U11 human-rights-law` → *Civic Rights, Institutions & Active Citizenship* (26 lemmas, 59 ex, 6 listening, `87.7%` C1gr; frozen).
  - `U13 macroeconomics` → *Economy, Prices, Consumerism & Financial Decisions* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; **teaches `verb-case-governance-c1` @ `c1-13-01-a-gr`**, 27 ex; fixed `c1-13-04` `*ami*` A2 Unit 12 ref; frozen).
  - `U14 energy-transition` → *Climate, Energy & Environmental Responsibility* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; preserves `*-va/-ve*` on `c1-14-01-a-gr`; **teaches `productive-word-formation` @ `c1-14-05-a-gr`**, 14 ex; frozen).
  - `U15 artificial-intelligence` → *AI, Automation & Practical Technology* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; preserves `*nem annyira … mint inkább*` on `c1-15-03-a-gr`; frozen).
  - `U16 public-sphere` → *Public Forums, Framing & Community Debate* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; preserves `*-va/-ve*` on `c1-16-05-a-gr`; frozen).
- **DONE (2026-12-31, Batch 3):**
  - `U17 regional-geopolitics` → *Hungary in Europe, Migration & Regional Ties* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; preserves `*miként … akként*` on `c1-17-05-a-gr`; frozen).
  - `U18 digital-sovereignty` → *Digital Privacy, Online Security & Living Language* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; **preserves `*elengedhetetlen*` on `c1-18-02-a-gr`** for 3 frozen culture recaps; frozen).
  - `U19 social-stratification` → *Social Mobility, Data Trends & Demographics* (26 lemmas, 59 ex, 6 listening, `87.7%` C1gr; **preserves `scalar-adverbs` @ `c1-19-05-a-gr`**, 12 ex, 0 in `01..04`; frozen).
  - `U21 labour-economics` → *Work, Career Changes & Workplace Dynamics* (26 lemmas, 59 ex, 6 listening, `86.0%` C1gr; preserves `*szembeötlően*` on `c1-21-04-a-gr`; frozen).
  - `U23 urban-preservation` → *Cities, Housing & Neighbourhood Life* (26 lemmas, 59 ex, 6 listening, `86.0%` C1gr; preserves `*míg … addig*` on `c1-23-03-a-gr`; frozen).
  - `U24 academic-autonomy` → *Education, Universities & Lifelong Learning* (26 lemmas, 59 ex, 6 listening, `86.0%` C1gr; frozen).
  - `U26 press-freedom` → *Opinion Pieces, Editorials & Media Literacy* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; fixed pre-existing `c1-26-04` A2 Unit 21 recap ref; frozen).
  - `U28 railway-modernization` → *Commuting, Public Transport & Regional Mobility* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; frozen).
  - `U29 museums-monuments` → *Contemporary Hungarian Film, Theatre & Visual Arts* (26 lemmas, 59 ex, 6 listening, `89.5%` C1gr; frozen).
  - `U31 historical-trauma` → *History, Collective Memory & Public Debate* (26 lemmas, 59 ex, 6 listening, `87.7%` C1gr; frozen).
  - `U33 literary-modernism` → *Discussing Books, Essays & Literature Naturally* (26 lemmas, 59 ex, 6 listening, `87.7%` C1gr; frozen).
  - `U34 philosophy-of-science` → *Science, Research & Explaining Complex Ideas* (26 lemmas, 59 ex, 6 listening, `87.7%` C1gr; frozen).
- **HU C1 Core Total Status (2026-12-31):** **36 / 36 core units DONE & FROZEN** (`hu c1: 72 / 72 frozen` incl. untouched 36-unit `culture` track; **216 / 216** lessons have 1 listening item; **0** zero-C1-grammar units; every C1 core unit `43.9%–89.5%` C1 grammar).

---

## 4. Pre-Approved Atomic Vocab Skill Entries for Remaining 8 HU C1 Replacements

*(All 6 HU B2 replacement `*-vocab` entries + `c1-wishes-hypotheticals-vocab` are already live in `skills/hu.json` and `skills/frozen-hu.json`.)*

```json
  "c1-conversation-particles-vocab": {
   "kind": "vocabulary", "level": "C1", "family": ["language", "relationships"],
   "title": "Spoken Discourse Markers & Conversational Flow", "unit": "conversation-particles",
   "aliases": ["c1-25-vocab", "c1-separation-of-powers-vocab"], "track": "core"
  },
  "c1-family-generations-vocab": {
   "kind": "vocabulary", "level": "C1", "family": ["relationships"],
   "title": "Modern Families, Aging & Generational Shifts", "unit": "family-generations",
   "aliases": ["c1-30-vocab", "c1-east-west-geopolitics-vocab"], "track": "core"
  },
  "c1-mental-health-lifestyle-vocab": {
   "kind": "vocabulary", "level": "C1", "family": ["health", "feelings-character"],
   "title": "Mental Health, Burnout & Modern Lifestyle", "unit": "mental-health-lifestyle",
   "aliases": ["c1-27-vocab", "c1-epidemiology-vocab"], "track": "core"
  },
  "c1-negotiation-conflict-vocab": {
   "kind": "vocabulary", "level": "C1", "family": ["work", "relationships"],
   "title": "Workplace Negotiation, Feedback & Diplomatic Disagreement", "unit": "negotiation-conflict",
   "aliases": ["c1-12-vocab", "c1-civic-resistance-vocab"], "track": "core"
  },
  "c1-own-voice-c1-hu-vocab": {
   "kind": "vocabulary", "level": "C1", "family": ["language", "ideas"],
   "title": "Synthesis: Your Own Voice in C1 Hungarian", "unit": "own-voice-c1-hu",
   "aliases": ["c1-36-vocab", "c1-democratic-tradition-vocab"], "track": "core"
  },
  "c1-public-speaking-presentations-vocab": {
   "kind": "vocabulary", "level": "C1", "family": ["language", "work"],
   "title": "Presentations, Speeches & Structured Monologues", "unit": "public-speaking-presentations",
   "aliases": ["c1-35-vocab", "c1-digital-ethics-vocab"], "track": "core"
  },
  "c1-register-shifting-vocab": {
   "kind": "vocabulary", "level": "C1", "family": ["language", "daily-life"],
   "title": "Switching Registers: Formal Ön vs. Natural Spoken Te", "unit": "register-shifting",
   "aliases": ["c1-32-vocab", "c1-fundamental-rights-vocab"], "track": "core"
  },
  "c1-spoken-preverbs-aspect-vocab": {
   "kind": "vocabulary", "level": "C1", "family": ["language", "daily-life"],
   "title": "Everyday Spoken Aspect & Abstract Preverbs", "unit": "spoken-preverbs-aspect",
   "aliases": ["c1-20-vocab", "c1-drying-alfold-vocab"], "track": "core"
  }
```
