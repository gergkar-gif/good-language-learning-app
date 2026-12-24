# Hungarian B2 Curriculum Audit (2026-12-22)

**Related roadmap item:** `ROADMAP.md` Item 168 (Parked while lesson content is closed).  
**Companion audit:** `docs/hu-c1-redesign-proposal.md` (HU C1 vs. ES C1).  
**Audited on disk:** `content/hu/curriculum/units/b2.json` (72 units, 432 lessons, 5,294 exercises), `content/es-es/curriculum/units/b2.json` (36 units, 216 lessons, 1,448 exercises), `skills/hu.json`, `skills/es.json`, all B2 vocabulary files (`content/hu/vocabulary/b2/*-voc.json`), and `content/{hu,es-es}/tests/b2-test.json`.

---

## 1. Verdict

Hungarian B2 exhibits the **same structural and thematic drift** as Hungarian C1 (72-unit bloat, core units mirroring intellectual-history culture essays, 0% listening exercises, almost no spoken/colloquial register, and heavy B2↔C1 topic duplication), though it is **healthier than HU C1** on grammar drilling (28.8% vs. 13.2%), core vocabulary register (minimal linguistics metalanguage), and its level test (`b2-test.json`).

---

## 2. Comparative Audit Summary (HU B2 vs. HU C1 vs. ES B2)

| Dimension | Hungarian B2 (`hu`) | Hungarian C1 (`hu`) | Spanish B2 (`es-es`) |
| :--- | :--- | :--- | :--- |
| **Units / Lessons / Exercises** | **72 units** (36 core + 36 culture), 432 lessons, 5,294 exercises | 72 units (36 core + 36 culture), 432 lessons, 3,694 exercises | 36 units (core only), 216 lessons, 1,448 exercises |
| **Listening / Reading** | **0 listening (0%)**, 304 reading (5.7%; 108 core + 196 culture) | **0 listening (0%)**, 45 reading (1.2%) | **174 listening (12.0%)**, 94 reading (6.5%) |
| **Level grammar skills** | 23 B2 skills | 15 C1 skills | 59 B2 skills |
| **Level grammar drill share** | **1,525 / 5,294 (28.8%)**; 22.4% (1,187) recycle A1–B1 | 486 / 3,694 (13.2%); 39.0% recycle A1–B2 | 615 / 1,448 (42.5%); 33.6% (487) recycle A1–B1 |
| **Units with 0 level-grammar drills** | **20 / 72** (9 core + 11 culture) | Heavy skew | 2 / 36 |
| **Spoken / colloquial units** | **2 / 72** (`slang-register`, `youth-culture`) | 2–3 / 72 | Woven across registers + dedicated variation unit |
| **Vocab entries per unit** | Core avg **28.8** (25–44; 967 unique); Culture avg **91.3** (49–134; 3,119 unique) | Heavy PhD/linguistics jargon | Core avg **22.7** (817 total) |
| **Level test (`b2-test.json`)** | **Practical & balanced** (26 grammar items across 22 B2 skills; apartment renovation reading; moving-to-Szeged listening; council letter writing 120–150w; neighbourhood-change speaking) | 4× *jogállamiság*, under-length writing | Practical & balanced (31 grammar items, 4-day workweek reading, moving listening, work proposal letter) |

---

## 3. Shared Drift Findings (Same Root Cause as HU C1)

1. **Core track mirrors the 36 intellectual-history culture units 1-to-1.**
   - Examples: `psychoanalysis` → Core U11 `unconscious-dreams-inner-conflict`; `three-ts-censorship` → Core U15 `censorship-ambiguity-indirect-expression`; `urbanists-populists` → Core U16 `ideological-debates-public-polemics`; `political-thought` (Széchenyi/Eötvös/Polányi/Bibó) → Core U33 `political-philosophy` (*"Political Philosophy, Freedom & Historical Hysteria"*).
   - **Missing everyday B2 domains:** Standard ECL / Origó / CEFR B2 life domains — workplace & career interviews, renting/tenancy, consumer complaints & services, healthcare/doctor interactions, travel/living abroad, and everyday interpersonal conflict — are largely absent from core or buried inside historical essays.
   - **B2↔C1 topic duplication:** B2 already devotes full unit pairs to constitutional law (`law-justice-constitutional-principles` + `constitutional-history`), ombudsman/public administration (`civic-participation-advocacy-public` + `ombudsman-civic-rights`), Visegrád geopolitics (`diplomacy-alliances-sovereignty` + `visegrad-geopolitics`), rhetoric/framing (`rhetoric-framing-mass-persuasion`), irony/satire (`irony-satire` + `pesti-humor`), and social mobility/demographics — overlapping heavily with HU C1.
2. **Zero listening exercises (0 / 5,294).** Identical blind spot to HU C1 (vs. 12.0% in ES B2).
3. **Culture-track vocabulary bloat (4.5× the 20-word/unit guideline).** Culture units average **91.3** vocabulary entries/unit (min 49, max 134; 3,119 unique lemmas, average overlap with paired core unit only 2.6 lemmas), heavily skewed toward archival/historical lexicon (*kutyanyelv, kefelenyomat, nagybirtokrendszer, zsellér, uradalmi cseléd, Ratkó-korszak, Szent Korona-tan, táncdalfesztivál, amerikás, kitántorog*).
4. **Minimal spoken/colloquial coverage.** Only `slang-register` (core) and `youth-culture` (culture) address spoken register; ~95% of B2 is literary, essayistic, or historical prose.

---

## 4. Where HU B2 Is Healthier Than HU C1

- **All 23 B2 grammar skills are actively drilled** (28.8% of all exercises; lowest counts are `sag-seg-nouns` at 8 and `b2-contrastive-topic` at 11).
- **The 9 zero-B2-grammar core units still teach B2/upper-intermediate grammar on their screens**, but their exercises map to A2/B1 skill slugs (`mediopassive-verbs-odik`, `kellett-volna`, `future-participle-ando`, `participle-actions`, `evidentials`, `nominalization`):
  - `aesthetics-vision-creative-obsession` (`-va/-ve`, `-ván/-vén`, stative vs. mediopassive)
  - `scientific-discovery-hypothesis` (`amennyiben`, `minél ... annál ...`)
  - `medicine-ethics-responsibility` (`kellett volna`, `-hatott/-hetett volna`)
  - `unconscious-dreams-inner-conflict` (valency pairs `-ít/-tat` vs. `-ul/-ül/-ódik`)
  - `ingenuity-design` (`-andó/-endő`, `révén/útján/által`)
  - `visual-storytelling-perspective-time` (`amint, mihelyt, alighogy`, `valahányszor`)
  - `ecology-infrastructure-stewardship` (purposive/causal postpositions `végett, érdekében, következtében`)
  - `pluralism-heritage-minority-perspectives` (reciprocal `egymás iránt/mellett`, distributive `-onként`)
  - `civic-participation-advocacy-public` (verbal case government `hozzájárul -hoz`, `eltekint -tól`, `hivatkozik -ra`)
- **Core vocabulary is mostly usable formal Hungarian**, not PhD linguistics metalanguage — the main exception is Unit 36 `mastery-voice` (*fókuszpozíció, hangsúlyeltolódás, mondatszerkezet, szórend*) plus isolated terms (*politikai hisztéria, paradigmaváltás, morfológiai elemző*).
- **`content/hu/tests/b2-test.json` requires no rewrite.**

---

## 5. Decisions Deferred Until Content Reopens `*(sign-off)*`

1. Whether to consolidate HU B2 from 72 units to a single 36-unit core track (matching ES B2 and the proposed HU C1 structure) and de-duplicate B2 vs. C1 topics.
2. Whether to add ~12% listening exercises to HU B2 alongside any future HU C1 redesign.
3. Whether to trim culture-track vocabulary bloat (if the culture track is retained) and replace metalanguage lemmas in Unit 36 `mastery-voice`.
