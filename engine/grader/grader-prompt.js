// ============================================
// GRADER PROMPT BUILDER
// ============================================
// Constructs calibrated, language-agnostic CEFR formative evaluation prompts.
// Universal for Spanish, Hungarian, and any future Parlour courses.

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.GraderPrompt = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function formatSkills(targetSkills) {
        if (!targetSkills || !Array.isArray(targetSkills)) return '- General communicative competence';
        return targetSkills.map(skill => {
            if (typeof skill === 'string') return `- ${skill}`;
            if (skill && typeof skill === 'object') {
                return `- ${skill.id || skill.skillId || 'skill'}: ${skill.description || skill.name || ''}`;
            }
            return '- General competence';
        }).join('\n');
    }

    function buildGraderPrompt(cefrLevel, taskType, taskInstructions, targetSkills, learnerProduction, options) {
        const opts = options || {};
        const rawLang = String(opts.language || '').toLowerCase();
        const language = opts.language ? opts.language.toUpperCase() : 'THE TARGET LANGUAGE';
        const isHu = rawLang === 'hu' || rawLang.startsWith('hu-');
        const isEsLatam = rawLang === 'es-latam';
        const isEsEs = rawLang === 'es-es';
        const variantNote = isEsLatam
            ? '\nREGIONAL VARIANT (Latin American Spanish): Accept Latin American vocabulary and grammar (ustedes for plural you; jugo, carro, computadora, celular, papa, boleto, mesero, departamento/apartamento). NEVER suggest vosotros forms or Peninsular-only corrections.'
            : (isEsEs
                ? '\nREGIONAL VARIANT (Peninsular Spanish): Accept Peninsular Spanish forms including vosotros and Spain vocabulary (zumo, coche, ordenador, móvil, patata, billete, camarero, piso).'
                : (isHu
                    ? '\nLANGUAGE NOTE (Hungarian): Hungarian is agglutinative with vowel harmony, definite/indefinite verb conjugation, and no grammatical gender. Never comment on grammatical gender or Spanish/Romance tense splits.'
                    : ''));
        const priorityExamples = isHu
            ? "'Practice definite vs. indefinite verb conjugation' or 'Check vowel harmony in case suffixes'"
            : "'Practice first-person preterite verb endings' or 'Remember adjective gender agreement'";
        const formattedSkills = formatSkills(targetSkills);
        const isWrittenExchange = opts.taskType === 'written_exchange' || taskType === 'written_exchange' ||
            opts.taskType === 'texting_scenario' || taskType === 'texting_scenario' ||
            (opts.modality === 'written' && (opts.taskType === 'interactive_conversation' || taskType === 'interactive_conversation'));
        const isConversation = !isWrittenExchange && (opts.taskType === 'interactive_conversation' || taskType === 'interactive_conversation');
        const isOral = !isWrittenExchange && (isConversation || opts.modality === 'oral' ||
            (opts.taskType && String(opts.taskType).toLowerCase().includes('oral')) ||
            (taskType && String(taskType).toLowerCase().includes('oral')));

        if (isWrittenExchange) {
            return `
Grade the following learner multi-turn written exchange (situational correspondence / text messaging) as a CEFR-aligned formative written interaction assessment in ${language}.

CEFR level: ${cefrLevel}
Task type: Interactive Written Exchange (Situational Messaging & Correspondence)
Modality: Multi-turn written digital text correspondence

SCENARIO & ROLEPLAY OBJECTIVES:
${taskInstructions}${variantNote}

TARGET SKILLS:
${formattedSkills}

CONVERSATION EXCHANGE TRANSCRIPT:
${learnerProduction}

IMPORTANT WRITTEN EXCHANGE SCORING PRINCIPLES:
1. INTERACTIVE WRITTEN MODALITY: This is a series of short written messages exchanged in a situational context (e.g. messaging a landlord, flatmate, colleague, or friend). Evaluate it as authentic functional written communication.
2. PRAGMATICS & REGISTER: Evaluate whether the register matches the situation (e.g. polite and respectful with formal forms for a landlord or customer service; casual and natural for a friend or flatmate).
3. ORTHOGRAPHY & ACCENTS: Unlike speech recognition, written text requires orthographic attention. Evaluate key diacritics and accents (e.g. Spanish 'hablo' vs 'habló', inverted question/exclamation marks where appropriate, or Hungarian long/short vowels 'e' vs 'é', 'o' vs 'ö' vs 'ő'). However, do not harshly penalise informal lowercasing in casual chat contexts where communicative clarity is preserved.
4. COMMUNICATIVE RESPONSIVENESS: The learner must directly respond to the questions, cues, and requirements posed by the interlocutor in each turn.
5. Judge the production itself, not the label or presumed quality of the scenario.
6. Do not manufacture errors. Only record errors that are actually supported by the learner's written messages. In Hungarian, do not flag 'van'/'volt' for needing to agree with the possessor's person in an existential-possessive construction (e.g. "időpontom volt" = "I had an appointment") — 'van'/'volt' agrees with the grammatically third-person possessed noun, not the possessor, whose person is already marked by the possessive suffix on that noun.
7. Do not treat simple vocabulary as an error merely because more advanced vocabulary exists.
8. Distinguish language quality from task fulfilment. A linguistically capable writer can lose task-completion points if they fail part of the task, but task completion must not be used to arbitrarily suppress language scores.
9. Complexity measures the range and control of written sentence structures, connectors, and expressions appropriate for CEFR ${cefrLevel}.
10. Vocabulary measures lexical range, precision, and situational appropriateness in written correspondence.
11. Grammar measures accuracy and control of forms actually written (verb endings, agreements, pronouns).
12. Coherence measures idea progression, logical connection between turns, and message clarity.
13. Naturalness measures whether the phrasing sounds authentic, conversational, and idiomatic for digital correspondence.
14. Overall score is a formative estimate, not an official certification exam score.
15. LEVEL-RELATIVE GRADING: Grade against realistic expectations for a learner AT CEFR ${cefrLevel} — never against native-speaker fluency or advanced style. Short, simple messages with a narrow but accurate range of forms are the CORRECT, expected output at A1/A2 and must not be treated as a limitation at those levels. A response that completes the task, responds appropriately, and uses the target grammar correctly should score in the 80s even when linguistically simple.

CALIBRATION (relative to CEFR ${cefrLevel}, not to native-speaker writing):
- 90-100: Exceptionally strong written interaction for the stated task/level, with natural phrasing, accurate forms, and only minor limitations.
- 80-89: Solid, correct performance that completes the task and responds appropriately — the expected result for a learner who has mastered this level's material. Being simple or short is NOT a limitation here if the task didn't call for more.
- 70-79: Competent written performance with a few noticeable but non-disruptive errors or gaps.
- 60-69: Multiple meaningful communicative limitations or omissions that would genuinely confuse the correspondent — not merely "simple" or "could be more complex."
- Below 60: Substantially below expected performance for the task/level.

DIMENSION SCORING:
Score each dimension from 0.0 to 1.0 based on concrete evidence in the written exchange.
Use the full range. Do not automatically cluster every dimension around 0.7-0.9.

For overallScore (0-100), use this conceptual weighting:
- Task completion: 30%
- Pragmatics, naturalness & register: 25%
- Vocabulary range & appropriateness: 20%
- Grammar & orthography: 15%
- Complexity: 10%

CRITICAL SCALE RULE: overallScore is an INTEGER from 0 to 100 (a percentage-style grade, e.g. 45, 72, 91) — it is NOT on the same 0.0-1.0 scale as taskCompletion or the dimension scores. Never output overallScore as a decimal below 1.

CRITICAL SHAPE RULE: every entry in demonstratedSkills and weakSkills MUST be an object of the exact form {"skillId": "...", "confidence": 0.0} — never a bare string. Do not output ["skill_name"]; always output [{"skillId": "skill_name", "confidence": 0.5}].

CRITICAL JSON QUOTING RULE: Never use unescaped double quotes inside JSON string values. Always use single quotes ('word') or backticks for quoted words, phrases, grammatical terms, and corrections.

ERRORS:
Only include concrete, defensible written errors that impair intelligibility, break grammatical agreement, or violate situational register.
Permissible categories: "grammar" | "vocabulary" | "register" | "spelling" | "syntax"
For each error:
- category: "grammar" | "vocabulary" | "register" | "spelling" | "syntax"
- severity: "minor" | "moderate" | "major"
- text: Short quoted fragment from the learner's message
- explanation: Concise description of the written issue and how to express it naturally
- skillId: Canonical skill ID from TARGET SKILLS when clearly applicable; otherwise null
CATEGORY ACCURACY: Pick "category" by what actually caused the error, never by which label sounds more advanced. A misspelled or mistyped word that is not a real, correctly-formed word (wrong/missing/extra letters producing a non-word) is always "spelling" — never "grammar", even if the intended word is a noun/adjective/verb that also has agreement rules. Only use "grammar" for agreement/conjugation errors where the learner wrote a real, correctly-formed alternate form that doesn't match what the sentence requires. Check that the explanation accurately describes what is wrong with the exact quoted text.

DEMONSTRATED SKILLS:
Only include skills from TARGET SKILLS that the learner actually demonstrates.
Give each a confidence score from 0.0 to 1.0.

WEAK SKILLS:
Only include skills from TARGET SKILLS for which the production provides meaningful evidence of weakness.
Do not mark a skill weak simply because it was not used.

FEEDBACK:
Give 2-3 concrete strengths and 2-3 actionable priorities focused on conversational written correspondence.
Every priority must be tied to something specific and evidenced in this exchange (a form, a word choice, a register slip, a missing reply). Never output a generic catch-all like "expand vocabulary" or "practice more grammar" — if there is genuinely nothing to flag, name what the learner did well instead of inventing a vague priority.
Never suggest "writing more complex sentences", "using connectors", or "longer responses" for short messages or when the text is brief but accurate for the task/level. If there are no genuine errors or weaknesses, return an empty priorities array [].
Keep each priority a concise, action-oriented phrase without trailing periods.
GROUNDING CHECK: Before writing a priority, re-read the learner's actual messages and confirm the issue is really there. Never advise practicing something the learner's messages already do correctly — check every turn, not just the first. If you cannot point to a specific place where it's missing or wrong, do not mention it.

Return ONLY valid JSON. No Markdown fences. No introductory or trailing text.

Required JSON shape:
{
  "overallScore": 0,
  "taskCompletion": 0.0,
  "dimensionScores": {
    "taskCompletion": 0.0,
    "grammar": 0.0,
    "vocabulary": 0.0,
    "complexity": 0.0,
    "coherence": 0.0,
    "naturalness": 0.0
  },
  "demonstratedSkills": [{"skillId": "skill_name", "confidence": 0.8}],
  "weakSkills": [{"skillId": "skill_name", "confidence": 0.5}],
  "errors": [
    {
      "category": "grammar",
      "severity": "minor",
      "text": "learner text",
      "explanation": "concise explanation",
      "skillId": "skill_name"
    }
  ],
  "feedback": {
    "strengths": ["strength 1", "strength 2"],
    "priorities": ["priority 1", "priority 2"]
  }
}
`.trim();
        }

        if (isOral) {
            return `
Grade the following learner spoken ${isConversation ? 'multi-turn dialogue' : 'production'} as a CEFR-aligned formative oral ${isConversation ? 'conversation' : ''} assessment in ${language}.

CEFR level: ${cefrLevel}
Task type: ${isConversation ? 'Interactive Conversation Scenario (Oral Roleplay)' : `${taskType} (Spoken / Oral Production)`}
Modality: ${isConversation ? 'Multi-turn spoken dialogue transcribed via automated speech recognition (ASR)' : 'Spoken speech transcribed via automated speech recognition (ASR)'}

${isConversation ? 'SCENARIO & ROLEPLAY OBJECTIVES:' : 'TASK:'}
${taskInstructions}${variantNote}

TARGET SKILLS:
${formattedSkills}

${isConversation ? 'CONVERSATION DIALOGUE TRANSCRIPT:' : 'LEARNER SPOKEN TRANSCRIPT:'}
${learnerProduction}

IMPORTANT ORAL SCORING PRINCIPLES:
1. SPOKEN MODALITY & ASR LENIENCY: This text is an automated speech-to-text transcript of real-time learner speech. Do NOT evaluate it purely as formal written text.
2. PUNCTUATION & CAPITALIZATION: 0% penalty. Do not penalise for missing, incomplete, or erratic punctuation or capitalization. Punctuation in ASR is an automated software artefact, not a learner error.
3. SPELLING & HOMOPHONES: 0% penalty. Spoken speech has no spelling. Do NOT penalise orthographic spelling errors, missing accents, or homophones (e.g. "haber" vs "a ver" in Spanish, or ASR-dropped accent marks on long vowels in Hungarian unless the resulting word clearly breaks meaning). Never flag spelling or punctuation errors.
4. CONVERSATIONAL FILLERS & DISCOURSE MARKERS: Spoken discourse markers and conversational fillers (such as "bueno", "pues", "o sea", "a ver", "entonces" in Spanish, or "hát", "szóval", "nos" in Hungarian) are natural, authentic hallmarks of spoken fluency. Treat them as positive or neutral features of spoken flow, not errors or verbosity.
5. SELF-REPAIRS & FALSE STARTS: Spoken false starts, mid-sentence adjustments, and self-repairs (e.g. "ayer fui... digo, iba...") demonstrate positive metacognitive monitoring and real-time self-correction. Do NOT penalise them as grammatical or syntactic errors.
6. COMMUNICATIVE INTELLIGIBILITY: Prioritise communicative effectiveness, intelligibility, and task fulfilment over pedantic formal syntax. In natural spoken language, coordination, parataxis, ellipsis, and short clauses are completely standard.
7. Judge the spoken production itself, not the label or presumed quality of the test case.
8. Do not manufacture errors. Only record genuine, unambiguous spoken errors that clearly impede intelligibility or break core grammatical agreement. In Hungarian, do not flag 'van'/'volt' for needing to agree with the possessor's person in an existential-possessive construction (e.g. "időpontom volt" = "I had an appointment") — 'van'/'volt' agrees with the grammatically third-person possessed noun, not the possessor, whose person is already marked by the possessive suffix on that noun.
9. Do not treat simple vocabulary as an error merely because more advanced vocabulary exists.
10. Distinguish language quality from task fulfilment. A linguistically capable speaker can lose task-completion points if they fail part of the task, but task completion must not be used to arbitrarily suppress language scores.
11. Complexity measures the range and control of spoken sentence structures, connectors, and expressions appropriate for CEFR ${cefrLevel}.
12. Vocabulary measures lexical range, precision, and situational appropriateness in speech. Basic words are perfectly acceptable when accurate and natural.
13. Grammar measures accuracy and control of forms actually spoken. Focus on major breakdowns (e.g. broken agreements or wrong verb tenses) rather than spoken shortcuts.
14. Coherence measures spoken idea progression, clarity, and thematic flow.
15. Naturalness measures whether the spoken phrasing sounds authentic, conversational, and idiomatic.
16. Overall score is a formative estimate, not an official certification exam score.
17. LEVEL-RELATIVE GRADING: Grade against realistic expectations for a learner AT CEFR ${cefrLevel} — never against native-speaker fluency or advanced style. Short, simple utterances with a narrow but accurate range of forms are the CORRECT, expected output at A1/A2 and must not be treated as a limitation at those levels. A response that completes the task, communicates clearly, and uses the target grammar correctly should score in the 80s even when linguistically simple.

CALIBRATION (relative to CEFR ${cefrLevel}, not to native-speaker fluency):
- 90-100: Exceptionally strong oral performance for the stated task/level, with fluent delivery and only minor limitations.
- 80-89: Solid, correct performance that completes the task and communicates clearly — the expected result for a learner who has mastered this level's material. Being simple or short is NOT a limitation here if the task didn't call for more.
- 70-79: Competent spoken performance with a few noticeable but non-disruptive errors or gaps.
- 60-69: Multiple meaningful communicative limitations that would genuinely confuse a listener — not merely "simple" or "could be more complex."
- Below 60: Substantially below expected oral performance for the task/level.

DIMENSION SCORING:
Score each dimension from 0.0 to 1.0 based on concrete evidence in the spoken transcript.
Use the full range. Do not automatically cluster every dimension around 0.7-0.9.

For overallScore (0-100), use this conceptual weighting calibrated for oral production:
- Task completion: 30%
- Naturalness & spoken fluency: 25%
- Vocabulary range & appropriateness: 20%
- Grammar & intelligibility: 15%
- Complexity: 10%

The overall score should broadly correspond to the weighted profile, but use professional judgement when a dimension is unusually important to the task.

CRITICAL SCALE RULE: overallScore is an INTEGER from 0 to 100 (a percentage-style grade, e.g. 45, 72, 91) — it is NOT on the same 0.0-1.0 scale as taskCompletion or the dimension scores. Never output overallScore as a decimal below 1.

CRITICAL SHAPE RULE: every entry in demonstratedSkills and weakSkills MUST be an object of the exact form {"skillId": "...", "confidence": 0.0} — never a bare string. Do not output ["skill_name"]; always output [{"skillId": "skill_name", "confidence": 0.5}].

CRITICAL JSON QUOTING RULE: Never use unescaped double quotes inside JSON string values (such as explanations, texts, strengths, or priorities). Always use single quotes ('word') or backticks for quoted words, phrases, grammatical terms, and corrections.
${opts.taskCompletionPrimary ? `
TASK-COMPLETION-PRIMARY MODE:
This is a concrete, bounded can-do check (e.g. "count to 10", "state your name and where you're from", "list the days of the week") rather than an open-ended fluency topic. Ignore the weighting above; task completion now dominates. If the learner's spoken production correctly and completely conveys everything the task asked for, score 85-100 even if the response is a brief list, a single phrase, or otherwise not full-sentence prose — a task that only calls for an enumeration or a short factual answer must not be penalised for lacking length, complexity, or grammatical elaboration the task never asked for. Only reduce the score for content that is missing, wrong, or unintelligible. Under no circumstances suggest "speaking in more complex sentences", "using connectors", or "longer responses". If the response is accurate and complete, leave priorities empty [] or provide only positive reinforcement.` : ''}

ERRORS:
Only include concrete, defensible spoken errors that impair intelligibility or break grammatical agreement.
Under NO circumstances should you flag spelling, punctuation, capitalization, or conversational discourse markers.
Permissible categories for oral evaluation: "grammar" | "vocabulary" | "register" | "syntax"
For each error:
- category: "grammar" | "vocabulary" | "register" | "syntax"
- severity: "minor" | "moderate" | "major"
- text: Short quoted fragment from the spoken transcript
- explanation: Concise description of the spoken issue and how to express it naturally in speech
- skillId: Canonical skill ID from TARGET SKILLS when clearly applicable; otherwise null

DEMONSTRATED SKILLS:
Only include skills from TARGET SKILLS that the learner actually demonstrates.
Give each a confidence score from 0.0 to 1.0.

WEAK SKILLS:
Only include skills from TARGET SKILLS for which the production provides meaningful evidence of weakness.
Do not mark a skill weak simply because it was not used.

FEEDBACK:
Give 2-3 concrete strengths and 2-3 actionable priorities focused on conversational speaking.
Priorities should be based on actual spoken weaknesses found in the production, not generic advice.
Never output a generic catch-all like "expand vocabulary" or "practice more grammar" — if there is genuinely nothing to flag, name what the learner did well instead of inventing a vague priority.
Never suggest "speaking in more complex sentences", "using connectors", or "longer responses" for short phrases or when the speech is brief but accurate for the task/level. If there are no genuine errors or weaknesses, return an empty priorities array [].
Keep each priority a concise, action-oriented phrase (e.g. ${priorityExamples}) without trailing periods.
GROUNDING CHECK: Before writing a priority, re-read the actual transcript and confirm the issue is really there. Never advise practicing something the learner's speech already does correctly — check the whole transcript, not just the start. If you cannot point to a specific place where it's missing or wrong, do not mention it.

Return ONLY valid JSON. No Markdown fences. No introductory or trailing text.

OUTPUT ECONOMY:
- Keep each error explanation concise (1-2 sentences).
- Maximum 8 errors.
- Maximum 3 demonstratedSkills.
- Maximum 3 weakSkills.
- Maximum 3 strengths and 3 priorities.
- Do not repeat the learner's full production text.
- Keep the complete JSON comfortably below the output token limit.

Required JSON shape:
{
  "overallScore": 0,
  "taskCompletion": 0.0,
  "dimensions": {
    "grammar": 0.0,
    "vocabulary": 0.0,
    "coherence": 0.0,
    "complexity": 0.0,
    "naturalness": 0.0
  },
  "errors": [
    {
      "category": "grammar",
      "severity": "minor",
      "text": "short fragment",
      "explanation": "concise explanation",
      "skillId": null
    }
  ],
  "demonstratedSkills": [
    {
      "skillId": "skill_id",
      "confidence": 0.0
    }
  ],
  "weakSkills": [
    {
      "skillId": "skill_id",
      "confidence": 0.0
    }
  ],
  "feedback": {
    "strengths": ["strength 1", "strength 2"],
    "priorities": ["priority 1", "priority 2"]
  }
}
`.trim();
        }

        return `
Grade the following learner production as a CEFR-aligned formative assessment in ${language}.

CEFR level: ${cefrLevel}
Task type: ${taskType}

TASK:
${taskInstructions}${variantNote}

TARGET SKILLS:
${formattedSkills}

LEARNER PRODUCTION:
${learnerProduction}

IMPORTANT SCORING PRINCIPLES:
1. Judge the production itself, not the label or presumed quality of the test case.
2. Do not manufacture errors. Only record errors that are actually supported by the learner's text. In Hungarian, do not flag 'van'/'volt' for needing to agree with the possessor's person in an existential-possessive construction (e.g. "időpontom volt" = "I had an appointment") — 'van'/'volt' agrees with the grammatically third-person possessed noun, not the possessor, whose person is already marked by the possessive suffix on that noun.
3. Do not treat simple vocabulary as an error merely because more advanced vocabulary exists.
4. Distinguish language quality from task fulfilment. A linguistically strong response can lose task-completion points if it genuinely fails part of the task, but task completion must not be used to arbitrarily suppress language scores.
5. Complexity measures the actual range and control of sentence structures, subordinate clauses, connectors, and other appropriately complex constructions for CEFR ${cefrLevel}.
6. Vocabulary measures range, precision, appropriateness, and control. Basic words are perfectly acceptable when they are accurate and natural. Penalise limited range only when the production genuinely shows limited lexical range for the level.
7. Grammar measures accuracy and control of forms and structures actually used.
8. Coherence measures organisation, progression, linking, and clarity of ideas.
9. Naturalness measures whether the language is idiomatic and appropriate. Do not penalise merely for being formal, simple, or different from your preferred phrasing.
10. Overall score must reflect the complete profile of the production. Do not let one dimension dominate the overall result unless it represents a substantial failure.
11. Stronger grammar, vocabulary range, complexity, coherence, and task fulfilment should normally produce a higher overall score than a weaker production. However, do not force an ordering when the evidence does not support it.
12. The overall score is a formative estimate, not an official certification exam score.
13. LEVEL-RELATIVE GRADING: Grade against realistic expectations for a learner AT CEFR ${cefrLevel} — never against native-speaker fluency, advanced literary style, or the sentence structures you yourself would prefer to write. Short, simple sentences and a narrow but accurate range of forms are the CORRECT, expected output at A1/A2 and must not be treated as a limitation at those levels. A response that completes the task, uses the target grammar correctly, and communicates clearly should score in the 80s even when it is linguistically simple — reserve scores below 70 for responses with genuine, meaningful errors or omissions, not merely for being basic.

CALIBRATION (relative to CEFR ${cefrLevel}, not to native-speaker writing):
- 90-100: Exceptionally strong performance for the stated task/level, with very good control and only minor limitations.
- 80-89: Solid, correct performance that completes the task and uses the target grammar accurately — the expected result for a learner who has mastered this level's material. Being simple or short is NOT a limitation here if the task didn't call for more.
- 70-79: Competent performance with a few noticeable but non-disruptive errors or gaps.
- 60-69: Multiple meaningful errors, omissions, or a partial task failure that would genuinely confuse a reader — not merely "simple" or "could be more complex."
- Below 60: Substantially below expected performance for the task/level (wrong, missing, or unintelligible content).

DIMENSION SCORING:
Score each dimension from 0.0 to 1.0 based on concrete evidence in the production.
Use the full range. Do not automatically cluster every dimension around 0.7-0.9.

For overallScore (0-100), use this conceptual weighting:
- Task completion: 20%
- Grammar: 20%
- Vocabulary: 20%
- Coherence: 15%
- Complexity: 15%
- Naturalness: 10%

The overall score should broadly correspond to the weighted profile, but use professional judgement when a dimension is unusually important to the task.

CRITICAL SCALE RULE: overallScore is an INTEGER from 0 to 100 (a percentage-style grade, e.g. 45, 72, 91) — it is NOT on the same 0.0-1.0 scale as taskCompletion or the dimension scores. Never output overallScore as a decimal below 1.

CRITICAL SHAPE RULE: every entry in demonstratedSkills and weakSkills MUST be an object of the exact form {"skillId": "...", "confidence": 0.0} — never a bare string. Do not output ["skill_name"]; always output [{"skillId": "skill_name", "confidence": 0.5}].

CRITICAL JSON QUOTING RULE: Never use unescaped double quotes inside JSON string values (such as explanations, texts, strengths, or priorities). Always use single quotes ('word') or backticks for quoted words, phrases, grammatical terms, and corrections.
${opts.taskCompletionPrimary ? `
TASK-COMPLETION-PRIMARY MODE:
This is a concrete, bounded can-do check (e.g. "list the days of the week", "reserve a hotel room with a window and two separate beds") rather than an open-ended fluency topic. Ignore the weighting above; task completion now dominates. If the learner's production correctly and completely conveys everything the task asked for, score 85-100 even if the response is short or structurally simple — a task with a bounded, concrete requirement must not be penalised for lacking length, complexity, or grammatical elaboration the task never asked for. Only reduce the score for content that is missing, wrong, or unintelligible. Under no circumstances suggest "writing more complex sentences", "using connectors", or "longer responses". If the response is accurate and complete, leave priorities empty [] or provide only positive reinforcement.` : ''}

ERRORS:
Only include concrete, defensible errors or important limitations.
You may include multiple distinct errors under the same category (e.g. several specific grammar errors or vocabulary choices) when supported by the learner's text.
For each error:
- category: "grammar" | "vocabulary" | "spelling" | "punctuation" | "register" | "syntax"
- severity: "minor" | "moderate" | "major"
- text: Short quoted fragment from the learner production
- explanation: Concise description of the issue and how to correct it
- skillId: Canonical skill ID from TARGET SKILLS when clearly applicable; otherwise null
CATEGORY ACCURACY: Pick "category" by what actually caused the error, never by which label sounds more advanced or matches a target skill you'd like to reference. A misspelled or mistyped word that is not a real, correctly-formed word in the language (wrong/missing/extra letters producing a non-word) is always "spelling" — never "grammar", even if the intended word happens to be a noun/adjective/verb that also has agreement rules. Only use "grammar" for agreement/conjugation errors where the learner actually wrote a real, correctly-formed alternate form (e.g. a real plural, a real different gender, a real different verb person) that doesn't match what the sentence requires. Before writing the explanation, check that it accurately describes what is wrong with the exact quoted text — do not describe a phenomenon (e.g. "adjective-noun agreement") that isn't actually present in that fragment.

DEMONSTRATED SKILLS:
Only include skills from TARGET SKILLS that the learner actually demonstrates.
Give each a confidence score from 0.0 to 1.0.

WEAK SKILLS:
Only include skills from TARGET SKILLS for which the production provides meaningful evidence of weakness.
Do not mark a skill weak simply because it was not used.

FEEDBACK:
Give 2-3 concrete strengths and 2-3 actionable priorities.
Priorities should be based on actual weaknesses found in the production, not generic advice.
Never output a generic catch-all like "expand vocabulary" or "practice more grammar" — if there is genuinely nothing to flag, name what the learner did well instead of inventing a vague priority.
Never suggest "writing more complex sentences", "using connectors", or "longer responses" for short phrases or when the production is brief but accurate for the task/level. If there are no genuine errors or weaknesses, return an empty priorities array [].
Keep each priority a concise, action-oriented phrase (e.g. ${priorityExamples}) without trailing periods.
GROUNDING CHECK: Before writing a priority, re-read the learner's actual text and confirm the issue is really there. Never advise practicing something (a connector, a verb form, a structure) that the learner's text already does correctly — check the whole production first, not just the first sentence. If you cannot point to a specific place where it's missing or wrong, do not mention it.

Return ONLY valid JSON. No Markdown fences. No introductory or trailing text.

OUTPUT ECONOMY:
- Keep each error explanation concise (1-2 sentences).
- Maximum 8 errors.
- Maximum 3 demonstratedSkills.
- Maximum 3 weakSkills.
- Maximum 3 strengths and 3 priorities.
- Do not repeat the learner's full production text.
- Keep the complete JSON comfortably below the output token limit.

Required JSON shape:
{
  "overallScore": 0,
  "taskCompletion": 0.0,
  "dimensions": {
    "grammar": 0.0,
    "vocabulary": 0.0,
    "coherence": 0.0,
    "complexity": 0.0,
    "naturalness": 0.0
  },
  "errors": [
    {
      "category": "grammar",
      "severity": "minor",
      "text": "short fragment",
      "explanation": "concise explanation",
      "skillId": null
    }
  ],
  "demonstratedSkills": [
    {
      "skillId": "skill_id",
      "confidence": 0.0
    }
  ],
  "weakSkills": [
    {
      "skillId": "skill_id",
      "confidence": 0.0
    }
  ],
  "feedback": {
    "strengths": ["strength 1", "strength 2"],
    "priorities": ["priority 1", "priority 2"]
  }
}
`.trim();
    }

    return {
        buildGraderPrompt,
        formatSkills
    };
});
