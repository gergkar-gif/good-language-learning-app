# C1 Curriculum Audit & Hungarian C1 36-Unit Redesign Proposal (2026-12-22)

**Related roadmap item:** `ROADMAP.md` Item 168 (Parked while lesson content is closed).  
**Audited on disk:** `content/hu/curriculum/units/c1.json` (72 units, 432 lessons, 3,694 exercises), `content/es-{es,latam}/curriculum/units/c1.json` (36 units, 216 lessons, 1,980 exercises each), `skills/hu.json`, `skills/es.json`, sampled lessons/vocab, and `content/*/tests/c1-test.json`.  
**External benchmarks:** ECL Hungarian C1, ELTE Origó C1, BME/Euroexam C1, DELE C1 / PCIC C1, and CEFR C1 descriptors.

---

## 1. Comparative Audit Summary (HU C1 vs. ES C1)

| Dimension | Hungarian C1 (`hu`) | Spanish C1 (`es-es` / `es-latam`) |
| :--- | :--- | :--- |
| **Units / Lessons / Exercises** | 72 units (36 core + 36 culture), 432 lessons, 3,694 exercises | 36 units (core only), 216 lessons, 1,980 exercises |
| **Listening / Reading** | **0 listening (0%)**, 45 reading (1.2%) | **245 listening (12.4%)**, 108 reading (5.5%) |
| **B2 + C1 grammar skills** | 23 B2 + 15 C1 = **38** | 59 B2 + 20 C1 = **79** |
| **C1 grammar exercise share** | **486 / 3,694 (13.2%)**; 39.0% recycle A1–B2 (incl. 26 A1 `-t` drills) | **244 / 1,980 (12.3%)**; 61.1% recycle A1–B2 (none of the 20 C1 skills in top 20) |
| **Spoken / colloquial C1** | 2–3 early units, then ~90% formal essay | 9 dedicated units (Units 17–25) |
| **Vocabulary register** | Heavy PhD/linguistics metalanguage (*balra ágazó, melléknévi igenév, evidencialitás, episztemológia, falszifikálhatóság, poétikai szemiotika, hermeneutikai horizont, ontológiai határ*) | Practical high-register + idiomatic Spanish (*respaldar, tomar el pelo, de una sentada, acercar posturas, el socio, la cuota*) |
| **Thematic skew** | Over half of 72 units cluster in constitutional law (12), AI/cyber (8), epistemology/science philosophy (5), media/rhetoric (6), geopolitics (4); last 12 culture units are `"..., 2010–2026"` policy essays | Balanced across formal/civic/professional, spoken/idiomatic, and society/culture |
| **Level test (`c1-test.json`)** | All 4 sections revolve around *jogállamiság* (rule of law); writing 120–180 words (ECL/Origó expects 200–250) | Everyday civic C1 (public services opinion piece, neighbour mediation debate, local library reading, radio interview); writing 150–200 words (DELE C1 expects 220–250) |

### Spanish C1 polish items (no structural rewrite needed)
1. **Rebalance exercise weight:** Increase drills on the 20 C1 grammar skills (currently ~12 exercises/skill, 12.3% total) and reduce B1/B2 recycling (61.1%).
2. **Add PCIC C1 grammar gaps:** Complex prepositional governance (*régimen preposicional*: *consistir en, desconfiar de, compadecerse de, optar por, atenerse a, prescindir de*) and advanced reporting verbs (*alegar, insinuar, recalcar, refutar, desmentir*).
3. **Minor DELE C1 thematic gaps:** Mental health / interpersonal psychology and formal consumer/service complaints.
4. **`es-latam` parity:** Currently 0 unit diffs vs. `es-es`; `language-variation` foregrounds peninsular *leísmo/laísmo*.

---

## 2. Community Reviewer Brief (Hungarian C1 Redesign)

> We are redesigning Parlour's Hungarian C1 course from 72 overly academic/political-science units down to **36 practical, exam-ready C1 units** (216 lessons). Before we rewrite a single lesson, please review the 36-unit plan below and answer these **4 specific questions**:
> 1. **Academic fluff:** Which proposed units or topics still feel too theoretical, niche, or "university seminar" rather than real-world C1 Hungarian?
> 2. **Missing real-life C1:** What everyday high-register Hungarian situation (work, bureaucracy, debate, media, social life, humour) is missing?
> 3. **Grammar priorities:** Looking at the 22 C1 grammar targets in Section 4, which ones actually trip up B2→C1 learners in real Hungarian, and which are low-value?
> 4. **Order & balance:** Does the 3-block split (16 formal/civic/professional → 9 spoken/idiomatic → 11 society/culture/synthesis) match what a C1 speaker actually needs?

---

## 3. Proposed 36-Unit Hungarian C1 Target Syllabus

**Design rules:**
- Zero linguistics or philosophy-of-science metalanguage as learner vocabulary.
- Target modality mix per unit (matching ES C1): ~40–45% grammar (>=30% testing C1 skills), ~20% vocabulary, ~12% listening, ~10% dialogue, ~7% writing, ~6% reading.
- Single 36-unit core track (Hungarian cultural context woven into the units).

### Block 1: Formal, Civic, Professional & Analytical Hungarian (Units 1–16)

| # | Proposed Unit ID | Proposed Title | Primary C1 Grammar Focus | Source (Old HU C1 Units) |
| :-: | :--- | :--- | :--- | :--- |
| **1** | `argument-cohesion` | Building a Clear Argument & Logical Cohesion | `conclusive-markers`, formal concession (*jóllehet, noha, holott*) | Reframe #1 (`argument-cohesion`) |
| **2** | `formal-style-conciseness` | Concise Formal Writing & Participial Style | `non-finite-stylistics-c1` *(NEW)*, participial compression | Reframe #3 (`syntactic-compression`) — strip linguistics jargon |
| **3** | `science-plain-language` | Science, Research & Explaining Complex Ideas | `productive-word-formation` *(NEW)* | Merge #6 (`paradigm-shifts`) + #67 (`philosophy-of-science`) |
| **4** | `press-unconfirmed-news` | The Press, Sources & Unconfirmed Reports | `epistemic-hedging` (*állítólag, úgy hírlik, feltehetőleg*) | Reframe #5 (`hedging-evidentials`) — strip *evidencialitás* |
| **5** | `opinion-editorial` | Opinion Pieces, Framing & Taking a Stand | `framing-markers`, `evaluative-stance` | Merge #31 + #32 + #51 |
| **6** | `formal-correspondence` | Formal Letters, Complaints & Appeals | `official-register`, practical *-andó/-endő* | **NEW** (absorbs practical core of #13 `legal-language`) |
| **7** | `institutions-bureaucracy` | Dealing with Institutions & Public Administration | `definite-indefinite-complex` *(NEW)*, agentless constructions | Merge #15 + #16 |
| **8** | `data-trends` | Talking About Data, Trends & Demographics | `scalar-adverbs`, proportional comparisons | Reframe #25 data lessons + demographics |
| **9** | `economy-personal-finance` | Economy, Prices, Consumerism & Financial Decisions | `verb-case-governance-c1` *(NEW)* | Merge #25 + #26 + consumerism |
| **10** | `workplace-career` | Work, Career Changes & Workplace Dynamics | `verb-case-governance-c1` *(NEW)*, `preverb-nuance-c1` *(NEW)* | Reframe #41 + #42 into practical workplace Hungarian |
| **11** | `debate-counterargument` | Persuasion, Counter-Arguments & Refutation | `rhetorical-argument`, `rhetorical-questions` | Merge #7 + #8 |
| **12** | `contracts-agreements` | Agreements, Conditions & Exceptions | `felteve-hogy-kiveve-ha` | Reframe #19 + #20 |
| **13** | `health-bioethics` | Modern Healthcare, Patient Rights & Bioethics | `epistemic-modality` | Merge #17 + #18 + #54 |
| **14** | `environment-climate` | Climate, Energy & Environmental Responsibility | `productive-word-formation` *(NEW)*, causal clauses | Merge #27 + #28 + #39 + #40 |
| **15** | `ai-digital-life` | AI, Automation & Digital Privacy | `epistemic-modality`, hedging | Merge #29 + #30 + #35 + #69 |
| **16** | `cities-housing-transit` | Cities, Housing, Commuting & Urban Life | `preverb-nuance-c1` *(NEW)* | Merge #45 + #46 + #55 |

### Block 2: Spoken, Idiomatic & Pragmatic C1 Hungarian (Units 17–25)

| # | Proposed Unit ID | Proposed Title | Primary C1 Grammar Focus | Source (Old HU C1 Units) |
| :-: | :--- | :--- | :--- | :--- |
| **17** | `spoken-preverbs-aspect` | Everyday Spoken Aspect & Abstract Preverbs | `preverb-nuance-c1` *(NEW)* (*ad → kiad, megad, felad, átad…* + focus splitting) | **NEW** |
| **18** | `conversation-particles` | Spoken Discourse Markers & Conversational Flow | `spoken-discourse-particles` *(NEW)* (*ugyebár, tulajdonképpen, na mármost, végül is*) | **NEW** |
| **19** | `wishes-hypotheticals` | Wishes, Warnings & Deliberation in Speech | `optative-subjunctive` (*hadd, bár, nehogy*) | **NEW** |
| **20** | `register-shifting` | Switching Registers: Formal *Ön* vs. Natural Spoken *Te* | `register-shifting-c1` *(NEW)* | **NEW** |
| **21** | `irony-understatement` | Irony, Understatement & Reading Between the Lines | `litotes-understatement` | Keep & reframe #9 (`irony-understatement`) |
| **22** | `humour-satire` | Hungarian Humour, Parody & Everyday Wit | `satire-parody` | Reframe #10 (`urban-satire`) |
| **23** | `idioms-proverbs` | Everyday Idioms, Proverbs & Figurative Speech | `metaphor` (+ everyday *szólások*) | Merge #11 + #12 — drop "conceptual blending" |
| **24** | `negotiation-conflict` | Workplace Negotiation, Feedback & Diplomatic Disagreement | `register-shifting-c1` *(NEW)*, polite hedging | **NEW** |
| **25** | `language-variation-hu` | Spoken Varieties, Slang vs. Standard & Living Hungarian | `definite-indefinite-complex` *(NEW)*, spoken vs. literary norms | Reframe #2 (`language-worldview`) into living usage |

### Block 3: Society, Culture, Contemporary Life & Synthesis (Units 26–36)

| # | Proposed Unit ID | Proposed Title | Primary C1 Grammar Focus | Source (Old HU C1 Units) |
| :-: | :--- | :--- | :--- | :--- |
| **26** | `mental-health-lifestyle` | Mental Health, Burnout & Modern Lifestyle | `verb-case-governance-c1` *(NEW)* | **NEW** |
| **27** | `family-generations` | Modern Families, Aging & Generational Shifts | `conclusive-markers`, stance | **NEW** |
| **28** | `social-mobility-inequality` | Social Mobility, City vs. Countryside & Opportunity | `evaluative-stance`, `scalar-adverbs` | Merge #37 + #38 |
| **29** | `education-lifelong-learning` | Education, Universities & Lifelong Learning | `non-finite-stylistics-c1` *(NEW)* | Merge #47 + #48 + #68 — drop epistemology |
| **30** | `civic-rights-democracy` | Civic Rights, Institutions & Active Citizenship | `official-register`, `rhetorical-argument` | Merge #14 + #21 + #22 + #71 + #72 |
| **31** | `history-collective-memory` | History, Collective Memory & Public Debate | `epistemic-hedging`, reported framing | Merge #61 + #62 |
| **32** | `hungary-in-europe` | Hungary in Europe, Migration & Regional Ties | `framing-markers`, `felteve-hogy-kiveve-ha` | Merge #33 + #34 + #59 |
| **33** | `contemporary-arts-film` | Contemporary Hungarian Film, Theatre & Visual Arts | `evaluative-stance` | Reframe #57 (`museums-monuments`) — drop *museology* |
| **34** | `books-essays-reading` | Discussing Books, Essays & Literature Naturally | `essay-oratory-style`, `metaphor` | Merge #4 + #65 — drop *semiotics/hermeneutics* |
| **35** | `public-speaking-presentations` | Presentations, Speeches & Structured Monologues | `essay-oratory-style`, `rhetorical-questions` | **NEW** |
| **36** | `own-voice-c1-hu` | Synthesis: Your Own Voice in C1 Hungarian | Full C1 grammar & register synthesis | **NEW** |

---

## 4. Proposed 7 New HU C1 Grammar Skills (15 → 22) `*(sign-off)*`

Keep all 15 existing C1 grammar skills in `skills/hu.json` and add:
1. `verb-case-governance-c1` (`case-governance`): advanced verb and adjective case governance (*meggyőz vkit vmiről, tartózkodik vmitől, eltekint vmitől*).
2. `preverb-nuance-c1` (`aspect`): abstract verbal prefixes and focus splitting (*kiad/megad/felad/átad* + splitting under focus/negation/modals).
3. `definite-indefinite-complex` (`conjugation`): definite and indefinite conjugation in complex embedded `hogy`-clauses, infinitive chains, and relative clauses.
4. `non-finite-stylistics-c1` (`non-finite`): formal `-ván/-vén` participles and personal infinitives (*nem érdemes vitatkoznunk*).
5. `productive-word-formation` (`word-formation`): productive Hungarian suffixes for abstract vocabulary (`-sít, -atlan, -hatatlan, -szerű`).
6. `spoken-discourse-particles` (`discourse-markers`): spoken discourse particles like *ugyebár, tulajdonképpen, na mármost, végül is*.
7. `register-shifting-c1` (`register-style`): shifting between formal and colloquial Hungarian registers.

---

## 5. Complete 72-Unit Disposition Map (Existing `content/hu/curriculum/units/c1.json`)

- **KEEP & REFRAME (11):** `#1 argument-cohesion` → U1; `#2 language-worldview` → U25; `#3 syntactic-compression` → U2; `#5 hedging-evidentials` → U4; `#9 irony-understatement` → U21; `#10 urban-satire` → U22; `#13 legal-language` → U6; `#19 contracts-negotiation` → U12; `#25 macroeconomics` → U8/U9; `#41 labour-economics` → U10; `#57 museums-monuments` → U33.
- **MERGE (45 → 18 target units):** `#4+#65` → U34; `#6+#67` → U3; `#7+#8` → U11; `#11+#12` → U23; `#14+#21+#22+#71+#72` → U30; `#15+#16` → U7; `#17+#18+#54` → U13; `#20` → U12; `#26` → U9; `#27+#28+#39+#40` → U14; `#29+#30+#35+#69` → U15; `#31+#32+#51` → U5; `#33+#34+#59` → U32; `#37+#38` → U28; `#42` → U10; `#45+#46+#55` → U16; `#47+#48+#68` → U29; `#61+#62` → U31.
- **CUT (16):** `#23 civic-resistance`, `#24 civil-disobedience`, `#36 cyber-warfare`, `#43 computational-linguistics`, `#44 small-language-ai`, `#49 separation-of-powers`, `#50 constitutional-breakdown`, `#52 media-capture`, `#53 epidemiology`, `#56 railway-decay`, `#58 cultural-policy`, `#60 pendulum-politics`, `#63 fundamental-rights`, `#64 judicial-independence`, `#66 literary-canon`, `#70 pegasus-scandal`.

---

## 6. Decisions Requiring User Sign-Off `*(sign-off)*`

1. Single 36-unit HU C1 core track (matching ES C1) vs. keeping a separate `culture` track.
2. Unfreezing HU C1 after community review (content currently closed as of 2026-12-04).
3. Adding the 7 new C1 grammar skills to `skills/hu.json` and `skills/frozen-hu.json`.
4. Broadening `content/hu/tests/c1-test.json` beyond 4× *jogállamiság* and raising writing target to 200–250 words.
