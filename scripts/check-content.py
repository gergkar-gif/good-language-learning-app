#!/usr/bin/env python3
"""Every mechanical content check in one pass (ROADMAP 149, audit § 5).

    python scripts/check-content.py <course> [level] [unit id]   # report
    python scripts/check-content.py <course> [level] --summary   # counts per check
    python scripts/check-content.py --changed                    # gate (pre-push)

What it checks is listed in CHECKS below; the rules behind them are in
docs/course-generation-brief.md (§ numbers in the descriptions).

Gate policy (audit § 6, decision 3). The existing courses (hu, es-es,
es-latam) were written before these rules, so a report on them never fails.
`--changed` compares the units a change touches with origin/master and fails
only on findings the change introduces: editing an exercise that was already
flagged doesn't block, adding a new problem does. A course not in
LEGACY_COURSES is new and held to everything: every finding fails, and the
lesson-shape checks (brief § 2) run on it too (`--shape` forces them on an
existing course, for testing).

Frozen units (ROADMAP 153). A unit listed in content/<course>/frozen-units.json
(written by scripts/freeze_unit.py) is finished: its accepted findings (checked
by a reader and kept, each with a reason) are not reported again, and
`--changed` blocks any edit to it unless the same change unfreezes it (and
may freeze it again: a changed freeze record counts).

Not covered here: schemas, tags and skill rules (validate-content.py), and
everything a reader has to judge (brief § 8.2).
"""
import atexit
import json
import re
import subprocess
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

# Content has Hungarian and Spanish accents, which the default Windows console encoding cannot represent.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import course_variants  # noqa: E402
import challenge_people  # noqa: E402
LEGACY_COURSES = {"hu", "es-es", "es-latam"}
LEVELS = ["a1", "a2", "b1", "b2", "c1", "c2"]
CHOICE = ("multiple-choice", "dialogue-complete", "listening-choice")
RENDERED = {"multiple-choice", "matching", "fill-blank", "sentence-builder", "sentence-order",
            "dialogue-complete", "structured-writing", "listening-choice", "dictation", "substitution"}
NEW_COURSE_TYPES = RENDERED - {"substitution"}  # brief § 6.1: it renders, but new lessons don't use it
LENGTH_RATIO = 1.3          # brief § 6.3 rule 4
LENGTH_MIN_DIFF = 4         # characters; keeps "sí"/"no"-sized options out of it

CHECKS = {
    # people in challenges (scripts/challenge_people.py; ES B2, 2026-11-13)
    "character-role": "a family member of the course's characters is given another role (colleague, friend…)",
    "character-extra": "a challenge names a person who is not a course character",
    # ES B2 batches 15-30, 2026-11-13: agents kept padding texts about a work with talk
    # about the text itself, though the brief forbids it (four batches running)
    "story-meta": "a classic text talks about itself, the course or its reader instead of the work",
    "story-quote": "a non-fiction (world) text puts six or more words in quotation marks: the generator invents witnesses and quotations; keep a quotation only if it is real and sourced (ES B2 latam 2026-11-25: invented speeches given to real people)",
    "story-attribution": "a classic with an `author` and neither `about` nor `inspired`: the Library says \"Adapted from <work> by <author>\", but the text names its author near the start (so it is about them) or the author died less than 70 years ago (an in-copyright work is not adapted; the text is about it or inspired by it). Mark `about`/`inspired`, or rewrite (HU C1 2026-11-18: 36 texts about writers said \"Adapted from\")",
    # ES B2, 2026-11-14: "Fuentes quería que el lector…", "Algunos lectores señalaron…" in items
    "item-reader": "an item or challenge (B2+, Spanish) says what unnamed readers or critics think or do",
    # options (brief § 6.3)
    "choice-index": "`correct` is not a valid option index",
    "duplicate-options": "two options are the same",
    "length-giveaway": f"the correct option is the longest, over {LENGTH_RATIO}x the longest wrong one",
    "slash-giveaway": "only the correct option joins two phrases with ' / '",
    "tell-time-word": "a time word only in wrong options",
    "tell-absolute": "an absolute only in wrong options",
    "tell-opener": "an opener only on the correct option, or on every wrong one but not the correct",
    "tell-punctuation": "the correct option alone differs in final punctuation or first-letter case",
    "option-language": "options mix English and the target language",
    "dont-know-option": "'I don't know' as a wrong reply (it answers anything)",
    # prompts and answers (§ 6.2, § 6.4)
    "blank-count": "a fill-blank without exactly one blank",
    "blank-appended": "the blank comes after a complete sentence",
    "blank-letters-repeated": "the answer repeats letters printed next to the blank",
    "hint-is-answer": "the hint contains the answer",
    "hint-person": "a person-marked answer, but no person in the hint, sentence or English line",
    "answer-in-prompt": "the answer is printed in the prompt",
    "exchange-reference": "the question refers to an exchange that isn't shown",
    "reply-as-option": "a 'which line comes before the reply' item offers the reply itself",
    "missing-english": "a fill-blank or sentence-builder without `english`",
    "english-in-target": "English inside a target-language line (an instruction before a colon, a bracketed stage direction, a scene line before ' / '): TTS reads it in the target voice; put it in `hint` (user, 2026-10-16)",
    "question-answer-type": "the correct option doesn't answer the question word (number, yes/no)",
    # language appendices (§ 9)
    "hu-case-noun": "an -n/-ra/-ról noun with -ban/-ba/-ból",
    "hu-archaic": "an archaic -tatik/-tetik passive",
    "latam-vosotros": "a vosotros form in es-latam",
    # lessons and units (§ 2, § 4, § 6.2, § 7)
    "non-rendering-type": "a lesson uses an exercise type lessons don't render",
    "adjacent-repeat": "two adjacent exercises share a question line",
    "unit-copy": "an exercise copies one from an earlier lesson of the unit",
    "consolidation-copy": "a consolidation item copies a lesson item of its unit verbatim (vary the words)",
    "taught-later": "a grammar skill is used before the lesson whose screen teaches it",
    "vocab-unused": "a vocabulary word no exercise of its lesson uses",
    "vocab-duplicate": "a vocabulary list has the same lemma twice",
    # ES C1 pilot, 2026-11-18: parallel writers can't see each other's lists, and five
    # two-option items (a coin toss) were written; both ES C1 only, new content
    "vocab-relisted": "ES C1: a lemma already listed in an earlier C1 lesson is listed again (use it, don't re-list it)",
    "few-options": "ES C1: a choice item with fewer than 3 options",
    # ES C1 Units 18-19, 2026-11-19: two unit texts of ~350 words against the brief's 400-600
    "c1-text-length": "ES C1: the unit text on lesson 05 is outside 400-600 Spanish words",
    # ES C1 Units 25-26, 2026-11-19: challenge cues that quote the Spanish target give it away
    "cue-quotes-target": "ES C1: a challenge cue repeats 5+ consecutive words of the target (cues say what to include, never the words; naming a short construction is fine)",
    # ES C1 Units 8-12, 2026-11-19: three reads running rewrote listening wrong options that
    # were unrelated sentences or changed several details; a word-count heuristic, so a suspect
    "listening-many-changes": "ES C1: a listening wrong option differs from the right one in 10+ words (change ONE detail: a number, más/menos, the subject)",
    "ds-on-answer": "distractor_skills names the right option",
    "ds-own-skill": "distractor_skills names the skill the exercise teaches (a wrong form of the tested skill gets none)",
    "reported-question": "a question in reported speech ('asks Meg where she is going') lets a third-person option fit; quote the direct question",
    "hova-variant": "HU fill-blank answering Hová without also accepting Hova (both spellings are standard)",
    "article-blank": "HU fill-blank: 'a ____' before an answer starting with a vowel, or 'az ____' before a consonant",
    "ik-first-person": "HU: an -ik verb's 'I' form with -k (eszek, iszok, dolgozok) as a right answer; the course teaches -m",
    "take-gloss": "HU fill-blank: English 'take' for a kér-/vesz- answer, so both verbs fit (write 'have'/'ask for' or 'buy')",
    "hint-suffix": "A1–B2 fill-blank whose hint spells out the tested ending (*buli + -ra* for *bulira*, *összevet -> -va/-ve*): name the word and its role instead (*buli, for*)",
    "glued-blank": "HU: a blank glued to a stem ending in -a/-e whose answer is a suffix (hálószoba____ + ban teaches *hálószobaban*); ES: any blank glued to a stem (simpátic__ + a): blank the whole word, hint the base (es A1 units 3-4 had 9)",
    "self-third-person": "ES dialogue: a speaker talks about themselves in the third person (Carlos asks '¿Cómo es Carlos?', or Meg answers 'Meg es…'); es A1 units 2-4 had 4",
    "story-questions-copy": "a story's comprehension questions are word for word another story's (placeholder questions the story can't answer; es-latam A1 had one set in 26 stories, es A1 units 6-11)",
    "course-variant": "a word of the other Spanish course (es-latam *coche, billete, camarero, el salón*; es-es *jugo, carro, mesero, la sala*): each course uses its own (user, 2026-10-16; scripts/course_variants.py, fixer scripts/fix_variant_vocab.py)",
    "answers-alternatives": "a fill-blank accepts different words (answers: trabajo, estudio, cocino…) while its `english` fits one: es A1 units 6-11 had 5 (*I work at home* accepting *estudio*)",
    "story-voice-gender": "a story's narration gives a recurring character the wrong voice gender (Daniela 'male' in es A1 stories a1-06, a1-07: TTS reads her in a man's voice)",
    "story-key-vocab": "a story's keyVocabulary word doesn't occur in the story (the conocer/intercambio placeholder; es A1 units 6-11 readers found it in 5 stories)",
    "infinitive-reply": "ES: a wrong option is the right option with its verb in the infinitive (*Descansa y toma agua.* / *Descansar y tomar agua.*, *Leo en casa.* / *Leer en casa.*): an infinitive is a natural elliptical reply or written instruction, so a second right answer; make the wrong option another person (es A1 units 14, 20, 23 readers fixed 20)",
    "reading-generic": "a reading question about 'the character' or the text type ('What kind of text is the story?', 'the diary'): placeholder questions the story can't answer; ask about what its people say and do (es A1 units 16-18 and 14 had 13, all real; none elsewhere in es or hu)",
    "perfecto-marker": "ES: a right answer, sentence or prompt line in the pretérito perfecto with a finished-past marker (*Ayer he comido*, *He viajado más que el año pasado*, *ha comprado el día anterior*): Spain uses the preterite there, Latin America too, so it is wrong Spanish; use a perfecto marker (*hoy*, *esta mañana*, *este año*) or wait for the preterite (es A2 units 1, 2, 6 readers fixed 9)",
    "table-repeat": "the same table on three or more grammar screens of one unit: each screen restates the first instead of teaching its own point (es A2 units 3-6, 8-10 readers rewrote 20)",
    "checklist-you": "a checklist line 'I can say what you have …': the learner talks about themselves ('what I have done'); es A2 units 2-4 had 8",
    "checklist-shared": "a checklist line another lesson of the course also has (each lesson gets its own)",
    "unmet-word": "a word the learner hasn't met by this lesson (scripts/unmet-words.js)",
    "recap-unmarked": "a grammar screen repeats 2+ example sentences from an earlier unit's screens without saying they are known ('You know …')",
    # shape, new courses only (§ 2)
    "shape-groups": "a teaching lesson's exercise groups differ from the brief's shape",
    "shape-types": "a lesson uses fewer than 5 exercise types",
    "shape-stage": "an exercise has no `stage`, or one that isn't its group",
    "shape-goal": "a lesson has not 2-4 goal items",
    "shape-consolidation": "a consolidation differs from the brief's shape",
    "shape-story": "the unit story is outside the level's length band",
}
# Patterns a reader confirms: always printed, never gated. Every other check is an error.
# Hungarian suffixes before which a final -a/-e lengthens (szoba -> szobában, szobát)
# (accent-free, compared with fold(answer))
LENGTHENING_SUFFIXES = set(
    "ban ben ba be bol bol rol ra re n nak nek val vel hoz hez tol ig "
    "t k m d nk tok tek ul ert va ve".split())
IK_K = re.compile(r"\b(eszek|iszok|dolgozok|lakok|reggelizek|játszok|focizok|teniszezek|találkozok|alszok|úszok)\b", re.I)
SUSPECTS = {"story-quote", "cue-quotes-target", "listening-many-changes", "character-role", "character-extra", "story-meta", "story-attribution", "item-reader", "table-repeat", "perfecto-marker", "checklist-you", "infinitive-reply", "reading-generic", "course-variant", "answers-alternatives", "story-key-vocab", "story-questions-copy", "hova-variant", "hint-suffix", "article-blank", "reported-question", "consolidation-copy", "take-gloss", "glued-blank", "self-third-person", "tell-opener", "tell-punctuation", "option-language", "question-answer-type",
            "answer-in-prompt", "hu-case-noun", "vocab-unused", "unmet-word", "recap-unmarked"}
# unmet-word runs where the vocabulary lists are complete enough to define "met":
# A1-A2. Spanish lists leave out function words (en, que, con): unmet-words.js
# counts those as met (FUNCTION_WORDS) and cuts the English Spanish exercises
# put inside target text (2026-10-16). From B1 the lists don't try to cover
# every word.
UNMET_WORD = {"hu": {"a1", "a2"}, "es-es": {"a1", "a2"}, "es-latam": {"a1", "a2"}}

ENGLISH = set(("the an to are was were of and in on at for with my your his her its it i you she we they do does did "
               "not this that have what which who how why will would can could should there their from by or but if "
               "than then them these those our us am been being very only because").split())

LANG = {
    "hu": {
        "time": r"\b(tegnap|holnap|tegnapelőtt|holnapután|tavaly|jövőre)\b",
        "absolute": r"\b(kizárólag|teljesen|soha|sohasem|mindig|mindenki|senki|semmi|semmilyen|egyáltalán|abszolút|örökre)\b",
        "openers": {"sajnos", "mert", "de", "hát", "persze", "természetesen", "talán", "igazából", "szerintem", "ó", "jaj"},
        "yesno": r"^(igen|nem)\s*([,.!]|$)",
        "dont_know": {"nem tudom", "nem értem", "fogalmam sincs"},
        "qwords": {"number": r"^(hány|mennyi)\b", "open": r"^(hány|mennyi|miért|mikor|hol|honnan|hová|hova|ki|kit|kivel|kinek|mi|mit|milyen|melyik|hogyan|hogy)\b"},
        "numbers": r"\d|\b(egy|kettő|két|három|négy|öt|hat|hét|nyolc|kilenc|tíz|tizen|húsz|huszon|harminc|negyven|ötven|hatvan|hetven|nyolcvan|kilencven|száz|ezer|fél|sok|kevés|néhány|pár|semennyi|egyik)",
        "articles": {"a", "az", "egy"},
        "function": set(("az egy és nem van vagyok vagy vagyunk hogy meg ki fel ez azt ami mi én ő nagyon már még csak "
                         "de ha akkor itt ott nincs kell lehet volt lesz igen szeretnék kérek köszönöm jó").split()),
    },
    "es": {
        "time": r"\b(ayer|anteayer|anoche|pasado mañana)\b",
        "absolute": r"\b(nunca|jamás|siempre|totalmente|completamente|exclusivamente|absolutamente|nadie|ninguno|ninguna)\b",
        "openers": {"porque", "pues", "bueno", "claro", "vaya", "lamentablemente", "desgraciadamente", "quizás", "quizá", "oye", "mira"},
        "yesno": r"^(sí|no)\s*([,.!]|$)",
        "dont_know": {"no sé", "no lo sé", "no entiendo", "ni idea"},
        "qwords": {"number": r"^¿?\s*(cuántos|cuántas|cuánto|cuánta)\b", "open": r"^¿?\s*(cuántos|cuántas|cuánto|cuánta|por qué|cuándo|dónde|adónde|de dónde|quién|quiénes|qué|cómo|cuál|cuáles)\b"},
        "numbers": r"\d|\b(un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\w*|veint\w*|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|mil|media|medio|muchos|muchas|mucho|pocos|pocas|poco|varios|varias|algunos|algunas|ninguno|ninguna|nada)\b",
        "articles": {"el", "la", "los", "las", "un", "una", "unos", "unas", "lo"},
        "function": set(("el la los las un una unos unas de del al que y en es son está están me te se nos lo le les mi "
                         "mis tu tus su sus por para con muy yo tú él ella ellos ellas hay ser estar soy eres somos tengo "
                         "tiene quiero voy va vamos hace pero también cuando donde como porque este esta estos estas ese "
                         "esa aquí allí ya sí").split()),
    },
}

HU_ON_NOUNS = r"(posta|állomás|pályaudvar|piac|egyetem|repülőtér|repülőtere|munkahely|sziget|strand|Budapest|Magyarország|koncert|előadás|tanfolyam|meccs|kirándulás|konferencia|értekezlet)"
HU_CASE = re.compile(r"\b" + HU_ON_NOUNS + r"(ba|be|ban|ben|ból|ből)\b", re.I)
# Only back-vowel -tatik: front-vowel -tetik is also the ordinary definite 3rd plural of a
# -tet verb (egyeztetik, késztetik), so a -tetik passive needs the read.
HU_ARCHAIC = re.compile(r"\w+tatik\b", re.I)
VOSOTROS = re.compile(r"\b(vosotros|vosotras|vuestro|vuestra|vuestros|vuestras|os)\b|\b\w+(áis|(?<!s)éis)\b", re.I)  # not dieciséis


def vosotros_hit(text):
    """The first vosotros form, skipping capitalised words mid-sentence (*Monsiváis*, Portuguese *Os Mutantes*)."""
    for m in VOSOTROS.finditer(text):
        w = m.group(0)
        if w[0].isupper() and m.start() > 0 and not re.search(r"[.!?¡¿«\"]\s*$", text[:m.start()]):
            continue
        return w
    return None
EXCHANGE = re.compile(r"\b((starts?|begins?|opens?|continues?|follows?|ends?|finishes) (this|the|that) (exchange|conversation|dialogue)|this exchange)\b", re.I)
ES_PERSON = re.compile(r"\b(yo|t[uú]|[eé]l|ella|usted|nosotros|nosotras|vosotros|vosotras|ellos|ellas|ustedes|I|you|he|she|we|they)\b", re.I)
ES_AUX = {"he", "has", "ha", "hemos", "habéis", "han"}
BLANK = re.compile(r"_{2,}")
REPLY_BEFORE = re.compile(r"\b(comes?|said|line) (just )?before\b|\bbefore the (reply|answer)\b", re.I)
QUOTED = re.compile(r"[“\"„]([^”\"]+)[”\"]")
COPY_KEYS = ("question", "sentence", "options", "pairs", "solution", "prompt", "template", "answer", "answers",
             "correct", "text", "english", "words", "tiles", "sentences", "solutions", "hint")
NOT_TEXT = {"id", "teaches", "type", "category", "stage", "english", "explanation", "hint", "distractor_skills", "audio"}


# --- reading files, from the working tree or a git revision ----------------

class Source:
    def __init__(self, rev=None):
        self.rev, self.cache, self._cat = rev, {}, None

    def close(self):
        proc, self._cat = self._cat, None
        if proc is not None:
            for stream in (proc.stdin, proc.stdout):
                if stream:
                    stream.close()
            proc.wait()

    def _cat_read(self, rel):
        if "\n" in rel or "\r" in rel:
            return None
        if self._cat is None:
            self._cat = subprocess.Popen(
                ["git", "cat-file", "--batch"], cwd=ROOT,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            )
            atexit.register(self.close)
        self._cat.stdin.write(f"{self.rev}:{rel}\n".encode("utf-8"))
        self._cat.stdin.flush()
        hdr = self._cat.stdout.readline()
        if not hdr or hdr.rstrip(b"\r\n").endswith((b" missing", b" ambiguous")):
            return None
        parts = hdr.split()
        if len(parts) < 3 or not parts[2].isdigit():
            return None
        data = self._cat.stdout.read(int(parts[2]))
        self._cat.stdout.readline()  # drain trailing newline
        return data if parts[1] == b"blob" else None

    def read(self, rel):
        rel = rel.replace("\\", "/")
        if rel not in self.cache:
            try:
                if self.rev:
                    raw = self._cat_read(rel)
                    self.cache[rel] = json.loads(raw.decode("utf-8")) if raw is not None else None
                else:
                    p = ROOT / rel
                    self.cache[rel] = json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None
            except json.JSONDecodeError:
                self.cache[rel] = None
        return self.cache[rel]


# --- helpers ---------------------------------------------------------------

def words(t):
    return re.findall(r"[^\W\d_]+", (t or "").lower())


def fold(t):
    t = unicodedata.normalize("NFD", (t or "").lower())
    return "".join(c for c in t if unicodedata.category(c) != "Mn")


def texts(x):
    if isinstance(x, str):
        yield x
    elif isinstance(x, list):
        for y in x:
            yield from texts(y)
    elif isinstance(x, dict):
        for k, v in x.items():
            if k not in NOT_TEXT:
                yield from texts(v)


def answer_text(e):
    opts = e.get("options") or []
    k = e.get("correct")
    if isinstance(k, int) and 0 <= k < len(opts) and isinstance(opts[k], str):
        return opts[k]
    a = e.get("answers") or e.get("answer")
    return (a[0] if isinstance(a, list) and a else a) if a else ""


def prompt_text(e):
    if e.get("type") == "dialogue-complete":
        return " ".join(l.get("text", "") for l in e.get("prompt") or [] if "_" not in l.get("text", ""))
    return e.get("sentence") or e.get("question") or ""


def question_line(e):
    """The question a choice item asks, in the target language if it is one."""
    if e.get("type") == "dialogue-complete":
        lines = [l.get("text", "") for l in e.get("prompt") or []]
        for i, t in enumerate(lines):
            if BLANK.search(t) and i:
                return lines[i - 1]
        return lines[-1] if lines else ""
    return e.get("question") or ""


GLOSS = re.compile(r"\s*\[[^\]]*\]")
TARGET_MARKS = {"hu": r"[áéíóöőúüű]", "es": r"[áéíóúñ¿¡]"}


def looks_english(t):
    w = words(GLOSS.sub("", t))
    n = len([x for x in w if x in ENGLISH])
    return n >= 1 and n * 3 >= len(w)


LOANWORDS = {"café", "cafés", "cliché", "résumé", "naïve", "fiancé", "fiancée", "déjà", "señor", "piñata", "jalapeño"}


def looks_target(t, lang):
    """Positive evidence the text is in the course language: its accents or function words."""
    s = GLOSS.sub("", t)
    L = LANG.get(lang)
    if not L:
        return False
    # Accents in a name or an English loanword are no evidence: "In a small
    # old inn in Óbuda.", "a big shop with a café" (HU B1 19-29, 2026-10-23,
    # five false hits). Capitalised words (in options of more than one word) and the loanwords
    # are left out of the accent test.
    toks = s.split()
    keep = [w for w in toks if not (len(toks) > 1 and w[:1].isupper()) and w.strip(".,;:!?()\"'").lower() not in LOANWORDS]
    if re.search(TARGET_MARKS[lang], " ".join(keep), re.I):
        return True
    # A function word or two in a long English option prove nothing: *me*
    # ("María sent me a message about the gift.") or quoted words in an
    # explanation ("Because nem stands before the verb, so meg moves after
    # it"). Count them only when they are at least a quarter of the words.
    ws = words(s)
    fn = sum(w in L["function"] for w in ws)
    return fn >= 1 and fn * 4 >= len(ws)


def string_options(e):
    o = e.get("options")
    return o if isinstance(o, list) and len(o) > 1 and all(isinstance(x, str) for x in o) else None


# --- exercise checks --------------------------------------------------------

INSTRUCTION_WORDS = {"complete", "choose", "fill", "translate", "write", "read", "answer", "match", "listen"}
STAGE_WORDS = {"about", "own", "answers", "asks", "says", "talking", "someone"}  # stage directions


def english_text(s):
    """Plain English (no target-language letters; an instruction word first, or
    English function words: a third of 3+ words, a fifth of 5+)."""
    ts = re.findall(r"[A-Za-z]+", s.lower())
    if not ts or re.search(r"[À-ɏ¿¡]", s) or "_" in s:
        return False
    n = sum(w in ENGLISH or w in STAGE_WORDS for w in ts)
    return ts[0] in INSTRUCTION_WORDS or (len(ts) >= 3 and n * 3 >= len(ts)) or (len(ts) >= 5 and n * 5 >= len(ts))


_SPANISH = []


def spanish_words():
    """Headwords of the Spanish dictionary (112k), loaded once, to tell a bracket hint (yo) from English (older)."""
    if not _SPANISH:
        try:
            _SPANISH.append({k.lower() for k in json.loads((ROOT / "imports/dictionary/spanish-en.json").read_text(encoding="utf-8"))})
        except (OSError, ValueError):
            _SPANISH.append(set())
    return _SPANISH[0]


def bracket_english(b, lang):
    """A bracketed bit in a Spanish line none of whose lowercase words is Spanish: '(older)', '(brothers)'."""
    if lang != "es" or re.search(r"[À-ɏ¿¡_]", b):
        return False
    ts = [w.lower() for w in re.findall(r"[A-Za-z]+", b) if not w[0].isupper()]
    known = spanish_words()
    return bool(ts) and bool(known) and not any(w in known for w in ts)


PERFECTO = re.compile(r"\b(?:he|has|ha|hemos|habéis|han)\s+(?:[a-záéíóúñ]+[aií]do|hecho|visto|puesto|dicho|escrito|vuelto|roto|abierto|_{2,})\b", re.I)
PAST_MARKER = re.compile(r"(?<!desde )(?<!que )(?<!como )(?<!_ )\b(?:ayer|anoche|anteayer|(?:el|la)\s+(?:año|mes|semana|lunes|martes|miércoles|jueves|viernes|sábado|domingo|fin de semana|verano|invierno)\s+pasad[oa]|el día anterior|(?<!desde )hace\s+(?:\w+\s+)?(?:días?|semanas?|meses|mes|años?)|en (?:19|20)\d\d)\b", re.I)


def perfecto_marker(text):
    """The first clause of `text` with a pretérito perfecto and a finished-past
    marker, or None. One clause at a time (*He aprendido mucho y la clase
    terminó ayer* is right); a marker after *desde* (*desde el año pasado*), a
    blank (*__ el mes pasado*) or compared with *que*/*como* (*Este año he
    viajado más que el año pasado*) is too."""
    for sent in re.split(r"(?<=[.?!])\s+|[,;:«»—]\s*|\s+(?:y|pero|porque|cuando|mientras)\s+", str(text)):
        if PERFECTO.search(sent) and PAST_MARKER.search(sent):
            return sent
    return None


def check_exercise(e, course, lang):
    out = []

    def hit(check, msg=""):
        out.append((check, msg))

    L = LANG.get(lang)
    t = e.get("type")
    opts = string_options(e)
    if lang == "es" and t == "fill-blank" and e.get("english") and isinstance(e.get("answers"), list):
        # spelling variants (Hová/Hova) fold together; different words don't
        forms = {fold(str(a)).strip(" .!?") for a in e["answers"] if a}
        if len(forms) > 1 and len({f[:3] for f in forms}) > 1:
            hit("answers-alternatives", ", ".join(map(str, e["answers"]))[:60] + f" for {e['english'][:40]!r}")
    q = str(e.get("question") or "")
    if (lang == "es" and t in CHOICE and opts and isinstance(e.get("correct"), int) and 0 <= e["correct"] < len(opts)
            and "_" not in q and not re.search(r"\bmeans?\b|\bsays?( this| that)\b|translat|how do you say", q, re.I)
            and not any("_" in str(l.get("text", "")) and str(l.get("text", "")).strip(" _") for l in (e.get("prompt") or []) if isinstance(l, dict))):
        def toks(o):
            return re.findall(r"[a-záéíóúüñ]+", str(o).lower())
        right = toks(opts[e["correct"]])
        for i, o in enumerate(opts):
            w = toks(o)
            if i == e["correct"] or len(w) != len(right) or not w:
                continue
            diff = [(a, b) for a, b in zip(right, w) if a != b]
            if (diff and diff[0][1] == w[0] and str(o)[:1].isupper() and w[0] not in ("estar", "ser", "haber")
                    and all(re.fullmatch(r"[a-záéíóúñ]{2,}(ar|er|ir)(se)?", b) and b[:2] == a[:2]
                            and not re.fullmatch(r"[a-záéíóúñ]+(ar|er|ir)", a) for a, b in diff)):
                hit("infinitive-reply", str(o)[:60])
                break
    if lang == "es":
        pm_texts = [str(e.get(k)) for k in ("sentence", "answer") if isinstance(e.get(k), str)]
        pm_texts += [str(a) for a in e.get("answers") or [] if isinstance(a, str)]
        if opts and isinstance(e.get("correct"), int) and 0 <= e["correct"] < len(opts):
            pm_texts.append(str(opts[e["correct"]]))
        pm_texts += [str(l.get("text", "")) for l in e.get("prompt") or [] if isinstance(l, dict)]
        pm_texts += [str(x.get("answer", "")) for x in e.get("template") or [] if isinstance(x, dict)]
        if isinstance(e.get("solution"), list):
            pm_texts.append(" ".join(map(str, e["solution"])))
        for x in pm_texts:
            sent = perfecto_marker(x)
            if sent:
                hit("perfecto-marker", sent[:60])
                break
    if e.get("category") == "reading" and re.search(
            r"\bthe (main )?characters?\b|\bwhat kind of text\b|\btype of (text|obligation)\b|\bthe diary\b",
            e.get("question") or "", re.I):
        hit("reading-generic", (e.get("question") or "")[:60])
    if t in CHOICE and opts and re.search(r"\basks\b[^.?“\"]*\b(what|where|whether|if|when|how|who|why)\s+(she|he|they)\b", e.get("question") or "", re.I):
        hit("reported-question", (e.get("question") or "")[:60])
    if lang == "hu":
        right = []
        if opts and isinstance(e.get("correct"), int) and 0 <= e["correct"] < len(opts):
            right.append(opts[e["correct"]])
        right += [str(x) for x in (e.get("answers") or [e.get("answer")]) if x and not isinstance(x, (dict, list))]
        right.append(" ".join(map(str, e.get("solution") or [])))
        m = IK_K.search(" ".join(right))
        if m:
            hit("ik-first-person", m.group(0))
    if lang == "hu" and t == "fill-blank":
        answers = [str(x) for x in (e.get("answers") or [e.get("answer")]) if x]
        low = {fold(x) for x in answers}
        if any(x.strip().lower() == "hová" for x in answers) and "hova" not in {x.strip().lower() for x in answers}:
            hit("hova-variant", "add Hova to answers")
        m = re.search(r"(?:^|[\s(“\"])(a|az)\s+_{2,}", e.get("sentence") or "", re.I)
        if m and answers:
            vowel = fold(answers[0])[:1] in "aeiou"
            if (m.group(1).lower() == "a") == vowel:
                hit("article-blank", f"{m.group(1)} ____ + {answers[0]}")
    if lang == "hu" and t == "fill-blank":
        # only where the learner types the verb: in a choice item the options decide
        gloss = " ".join(str(e.get(k) or "") for k in ("english", "question"))
        if re.search(r"\btak(e|es|ing|en)\b", gloss, re.I):
            said = " ".join(str(x) for x in (e.get("answers") or [e.get("answer")]) if x).lower()
            kinds = {v for v, pat in (("kér", r"\bkér"), ("vesz", r"\b(vesz|vegy|ves)")) if re.search(pat, said)}
            if len(kinds) == 1:
                hit("take-gloss", gloss[:60])
    if t == "fill-blank" and lang == "hu":
        # a final -a/-e lengthens before a suffix (szoba -> szobában), so a blank glued
        # to such a stem whose answer starts with a consonant teaches a misspelling
        m = re.search(r"([^\W\d_]*[ae])_{2,}", e.get("sentence") or "", re.I)
        answers = e.get("answers") or [e.get("answer") or ""]
        if m and any(fold(str(a)).strip() in LENGTHENING_SUFFIXES for a in answers):
            hit("glued-blank", f"{m.group(1)}____ + {answers[0]}")
    if t == "fill-blank" and lang == "es":
        m = re.search(r"([^\W\d_]+)_{2,}", e.get("sentence") or "")
        if m:
            hit("glued-blank", f"{m.group(1)}__")
    if lang == "es":
        turns = [(l.get("speaker") or "", l.get("text") or "") for l in e.get("prompt") or [] if isinstance(l, dict)]
        if not turns and re.search(r"^\s*\w+:\s.*\s/\s\w+:", e.get("question") or ""):
            turns = [tuple(x.split(":", 1)) for x in re.split(r"\s+/\s+", e["question"]) if ":" in x]
        right = answer_text(e)
        for i, (who, said) in enumerate(turns):
            if i and BLANK.search(said) and re.search(rf"\b(es|son)\s+{re.escape(who.strip())}\b", turns[i - 1][1]) and who.strip():
                hit("self-third-person", f"{who.strip()} is asked about {who.strip()}")
                break
            who = who.strip()
            if not who or not who[0].isupper():
                continue
            said = right if BLANK.search(said) else said
            if re.search(rf"\b(es|son)\s+{re.escape(who)}\b|\b{re.escape(who)}\s+(es|son)\b|\b{re.escape(who)}\s+y\b|\by\s+{re.escape(who)}\b", said or ""):
                hit("self-third-person", f"{who}: {said[:50]}")
                break
    if t == "fill-blank" and re.match(r"(a1|a2|b1|b2)-", str(e.get("id") or "")):
        # the hint names the base word, never the ending the item tests (units 45-47
        # had six); C1 word-formation hints give the suffix on purpose, so A1-B2 only.
        # The B2 generator writes it as an arrow, "összevet -> -va/-ve" (HU B2 batch 5-15)
        h = e.get("hint")
        if isinstance(h, str) and re.search(r"(\+|->)\s*-\w", h):
            hit("hint-suffix", h[:40])
    if t in CHOICE and opts:
        k = e.get("correct")
        if not isinstance(k, int) or not 0 <= k < len(opts):
            hit("choice-index")
        else:
            right, wrong = opts[k], [x for j, x in enumerate(opts) if j != k]
            ds = e.get("distractor_skills") if isinstance(e.get("distractor_skills"), dict) else {}
            if str(k) in ds:
                hit("ds-on-answer", ds[str(k)])
            own = [v for v in ds.values() if v in (e.get("teaches") or [])]
            if own:
                hit("ds-own-skill", own[0])
            if len({o.strip() for o in opts}) < len(opts):  # case kept: "el Doce de Mayo" can be the wrong one
                hit("duplicate-options")
            bare = [GLOSS.sub("", x).strip() for x in opts]
            b_right, b_wrong = bare[k], [x for j, x in enumerate(bare) if j != k]
            longest = max(len(x) for x in b_wrong)
            if len(b_right) > LENGTH_RATIO * longest and len(b_right) - longest >= LENGTH_MIN_DIFF:
                hit("length-giveaway", f"{len(b_right)} vs {longest} characters")
            if " / " in right and not any(" / " in x for x in wrong):
                hit("slash-giveaway")
            stem = prompt_text(e) + " " + question_line(e)
            if L:
                for check, pat in (("tell-time-word", L["time"]), ("tell-absolute", L["absolute"])):
                    hits = [m.group(0) for x in wrong for m in [re.search(pat, x, re.I)] if m]
                    # a prompt that sets up the time contrast itself ("¿Qué harás mañana?") is not a tell
                    if hits and not re.search(pat, right, re.I) and not (check == "tell-time-word" and re.search(pat + r"|\b(mañana|holnap)\b", stem, re.I)):
                        hit(check, hits[0])
                first = lambda s: (words(s) or [""])[0]
                why = re.search(r"\b(miért|por qué|why)\b", stem, re.I)
                if len(opts) >= 3 and all(len(words(x)) >= 3 for x in bare) and not why:
                    if first(right) in L["openers"] and not any(first(x) == first(right) for x in wrong):
                        hit("tell-opener", first(right))
                    elif all(first(x) in L["openers"] for x in wrong) and first(right) not in L["openers"]:
                        hit("tell-opener", first(wrong[0]))
                if t == "dialogue-complete" and any(fold(x).strip(" .!?¡¿") in {fold(d) for d in L["dont_know"]} for x in wrong):
                    hit("dont-know-option")
            if len(opts) >= 3:
                # "?" against "." is a question against a statement: meaning, not a tell
                end = lambda s: s[-1:] if s[-1:] in ".!…" else ""
                cap = lambda s: s[:1].isupper()
                if len({end(x) for x in b_wrong}) == 1 and end(b_right) != end(b_wrong[0]) and not any(x.endswith("?") for x in bare):
                    hit("tell-punctuation", "final punctuation")
                elif len({cap(x) for x in b_wrong}) == 1 and cap(b_right) != cap(b_wrong[0]):
                    hit("tell-punctuation", "first-letter case")
            if L:
                eng = [looks_english(x) and not looks_target(x, lang) for x in opts]
                tgt = [looks_target(x, lang) and not looks_english(x) for x in opts]
                if any(eng) and any(tgt):
                    hit("option-language", next(x for x, en in zip(opts, eng) if en)[:40])
            if L and t != "listening-choice":
                q = fold(question_line(e)).strip(" ¿¡\"'«")
                bare_reply = t != "dialogue-complete" or any(BLANK.fullmatch(l.get("text", "").strip()) for l in e.get("prompt") or [])
                if q and bare_reply and not BLANK.search(q) and not looks_english(q):
                    qw = {k2: re.compile(fold(v)) for k2, v in L["qwords"].items()}
                    if qw["open"].search(q) and re.search(fold(L["yesno"]), fold(right).strip(" ¿¡\"'«")):
                        hit("question-answer-type", "yes/no reply to an open question")
                    elif qw["number"].search(q) and not re.search(fold(L["numbers"]), fold(right)):
                        hit("question-answer-type", "no number in the answer to a how-many question")

    if t == "multiple-choice" and EXCHANGE.search(e.get("question") or ""):
        hit("exchange-reference")
    if t == "multiple-choice" and opts and REPLY_BEFORE.search(e.get("question") or ""):
        quoted = {fold(q).strip() for q in QUOTED.findall(e.get("question") or "")}
        if any(fold(o).strip() in quoted for o in opts):
            hit("reply-as-option")

    if t == "fill-blank":
        s = e.get("sentence") or ""
        blanks = BLANK.findall(s)
        if len(blanks) != 1:
            hit("blank-count", f"{len(blanks)} blanks")
        elif re.search(r"[.!?][\"”»']?\s+_{2,}\s*[.!?]?\s*$", s):
            hit("blank-appended")
        answers = [a for a in (e.get("answers") or [e.get("answer")]) if isinstance(a, str) and a]
        m_pre, m_suf = re.search(r"(\w+)_{2,}", s), re.search(r"_{2,}(\w+)", s)
        for a in answers:
            if m_pre and fold(a).startswith(fold(m_pre.group(1))):
                hit("blank-letters-repeated", f"{m_pre.group(1)}____ + {a}")
                break
            if m_suf and fold(a).endswith(fold(m_suf.group(1))):
                hit("blank-letters-repeated", f"____{m_suf.group(1)} + {a}")
                break
        h = e.get("hint") if isinstance(e.get("hint"), str) else ""
        if h and any(re.search(r"(?<!\w)" + re.escape(a.lower()) + r"(?!\w)", h.lower()) for a in answers if len(a) > 1):
            hit("hint-is-answer", h)
        ans = answers[0] if answers else ""
        last = (words(ans) or [""])[-1]
        # Hungarian person endings can't be told from noun endings (egyetem, barátok) without a
        # morphology lookup, so only the Spanish haber case is checked (brief § 6.4 "Pin the person").
        if lang == "es" and last in ES_AUX and not ES_PERSON.search(" ".join([h, e.get("english") or "", s])):
            hit("hint-person", ans)

    ans, ptxt = answer_text(e), prompt_text(e)
    aw = words(ans)
    # dialogue-complete is left out: a reply echoing the line before it (Jó reggelt! → Jó reggelt!) is natural
    if len("".join(aw)) >= 4 and t in ("fill-blank", "multiple-choice") and ptxt:
        pw = words(ptxt)
        if any(pw[i:i + len(aw)] == aw for i in range(len(pw) - len(aw) + 1)):
            hit("answer-in-prompt", ans)

    if t in ("fill-blank", "sentence-builder") and not e.get("english"):
        hit("missing-english")

    lines = [e.get("sentence")] + [p.get("text") for p in e.get("prompt") or [] if isinstance(p, dict)]
    for line in (x for x in lines if isinstance(x, str)):
        m = re.match(r"^([^:/()]{2,80}):\s+\S", line)
        bits = ([m.group(1)] if m else []) + re.findall(r"\(([^)]*)\)", line)
        segs = re.split(r"\s+/\s+", line)
        bits += segs if len(segs) > 1 else []
        bad = next((b for b in bits if english_text(b) or (b in re.findall(r"\(([^)]*)\)", line) and bracket_english(b, lang))), None)
        if bad:
            hit("english-in-target", bad[:50])
            break
    # a choice question with a blank is a Spanish line too: only its brackets are checked, since an
    # English instruction before it ("Choose the correct answer: …") is the item format ("Tengo dos __. (brothers)" was missed)
    q = e.get("question")
    if isinstance(q, str) and BLANK.search(q) and out[-1:] != [("english-in-target", "")]:
        b = next((b for b in re.findall(r"\(([^)]*)\)", q) if bracket_english(b, lang)), None)
        if b and not any(c == "english-in-target" for c, _ in out):
            hit("english-in-target", b[:50])

    body = " ".join(texts(e))
    if lang == "hu":
        m = HU_CASE.search(body)
        if m:
            hit("hu-case-noun", m.group(0))
        m = HU_ARCHAIC.search(body)
        if m:
            hit("hu-archaic", m.group(0))
    if course == "es-latam":
        w = vosotros_hit(body)
        if w:
            hit("latam-vosotros", w)
    return out


# --- lesson and unit checks -------------------------------------------------

def unmet_words(src, course, level):
    """{stem: [(id, word, first stem)]} from scripts/unmet-words.js, for the working
    tree only (it reads the files itself; a git revision gets none)."""
    key = ("unmet", course, level)
    if key not in src.cache:
        found = defaultdict(list)
        if not src.rev and level in UNMET_WORD.get(course, ()):
            out = subprocess.run(["node", str(ROOT / "scripts/unmet-words.js"), course, level],
                                 cwd=ROOT, capture_output=True)
            if out.returncode == 0:
                for x in json.loads(out.stdout.decode("utf-8") or "[]"):
                    found[x["stem"]].append((x["id"], x["word"], x["first"]))
        src.cache[key] = found
    return src.cache[key]


ES_IRREGULAR_STEMS = {
    "decir": ["dig", "dic", "dij", "dir", "dich"], "hacer": ["hag", "hic", "hiz", "har", "hech"],
    "tener": ["teng", "tien", "tuv", "tendr"], "venir": ["veng", "vien", "vin", "vendr"],
    "poder": ["pued", "pud", "podr"], "poner": ["pong", "pus", "pondr", "pues"],
    "querer": ["quier", "quis", "querr"], "saber": ["sep", "sup", "sabr"], "salir": ["salg", "saldr"],
    "ir": ["voy", "vas", "va", "vam", "van", "fui", "fue", "iba", "vay"], "ser": ["soy", "eres", "es", "som", "son", "fui", "fue", "era", "sea"],
    "estar": ["estoy", "est"], "dar": ["doy", "di", "dio", "dier", "das", "da", "dam", "dan"], "ver": ["veo", "ves", "ve", "vi", "vist"],
    "traer": ["traig", "traj"], "conducir": ["conduzc", "conduj"], "conocer": ["conozc"], "oir": ["oig", "oy"],
}


def es_verb_stems(verb):
    """Other stems a Spanish verb shows in inflected text: the stem change of
    its last e/o (*quier-*, *sient-*, *duerm-*, *pid-*) and irregular stems
    (*dij-*, *hic-*). vocab-unused flagged *querer*, *sentir*, *decir* in
    lessons that used *quiero*, *siento*, *dijo* (es A2 units 25, 27)."""
    stem = verb[:-2]
    out = list(ES_IRREGULAR_STEMS.get(verb, []))
    m = re.match(r"^(.*)([eo])([^aeiou]*)$", stem)
    if m:
        a, v, b = m.groups()
        out += [a + ("ie" if v == "e" else "ue") + b] + ([a + "i" + b] if v == "e" else []) + ([a + "u" + b] if v == "o" else [])
    return [x for x in out if len(x) >= 2]


def stem_words(lemma, articles):
    """Prefixes that stand for a lemma in an inflected text. A "(Madrid)" note is
    dropped, and of "a / b" alternatives the first is taken."""
    lemma = re.sub(r"\([^)]*\)", " ", lemma).split(" / ")[0]
    ws = [w for w in words(fold(lemma)) if w not in {fold(a) for a in articles}]
    return [w[:max(3, len(w) - 2)] if len(w) > 4 else w for w in ws if len(w) >= 2]


def checklist_lines(src, course):
    """{folded checklist line: [stems]} over every lesson of the course."""
    key = ("checklists", course)
    if key not in src.cache:
        lines = defaultdict(list)
        for level in LEVELS:
            for u in units_of(src, course, level):
                for stem in u.get("stems", []):
                    for sec in (src.read(f"content/{course}/lessons/{level}/{stem}.json") or {}).get("sections", []):
                        if sec.get("type") == "checklist":
                            for it in sec.get("items") or []:
                                if isinstance(it, str) and it.strip():
                                    lines[fold(it).strip()].append(stem)
        src.cache[key] = lines
    return src.cache[key]


def lesson_groups(lesson):
    return [s for s in lesson.get("sections", []) if s.get("type") == "exercise-group"]


SHAPE_TEACH = {"a1": [("Introduce", 2), ("Controlled", 4), ("Practice", 5), ("Dialogue", 2), ("Production", 2), ("Check", 2)]}
SHAPE_TEACH_UP = [("Introduce", 2), ("Controlled", 4), ("Practice", 4), ("Listening", 2), ("Dialogue", 2), ("Production", 2), ("Check", 2)]
SHAPE_CONSOL = [("Recognize", 5), ("Recall", 5), ("In Context", 5), ("Produce", 5)]
STORY_BAND = {"a1": (80, 150), "a2": (120, 200), "b1": (300, 400)}


RECAP_WORDS = re.compile(r"\b(you know|you have met|you met|as you know|again|remember|recap|review|already|earlier|you learned|you've)\b", re.I)
def screen_items(src, course, level):
    """Every grammar screen up to `level` in course order, with its example
    sentences and table rows of 2+ words: [(unit id, screen, items, text)]."""
    key = ("screens", course, level)
    if key not in src.cache:
        rows = []
        for lv in LEVELS[:LEVELS.index(level) + 1]:
            for u in units_of(src, course, lv):
                for stem in u.get("stems", []):
                    for ab in "ab":
                        g = src.read(f"content/{course}/grammar/{lv}/{stem}-{ab}-gr.json")
                        if not isinstance(g, dict):
                            continue
                        its, text = set(), []
                        for sec in g.get("sections", []):
                            if sec.get("type") == "table":
                                its |= {r[0] for r in sec.get("rows") or [] if r and isinstance(r[0], str)}
                            elif sec.get("type") == "examples":
                                its |= {i.get("spanish", "") for i in sec.get("items") or [] if isinstance(i, dict)}
                            else:
                                text.append(sec.get("content") or "")
                        its = {n for n in (re.sub(r"[\s.?!,–-]+", " ", x).strip().lower() for x in its) if len(n.split()) >= 2}
                        rows.append((f"{lv}/{u.get('id')}", f"{stem}-{ab}-gr", its, " ".join(text)))
        src.cache[key] = rows
    return src.cache[key]


def table_repeat(src, course, level, unit):
    """Grammar screens of `unit` that carry the same table as two or more
    other screens of the unit (the bulk-generated A2 units copied one table
    onto every screen)."""
    tables = defaultdict(list)
    for stem in unit.get("stems", []):
        for sec in (src.read(f"content/{course}/lessons/{level}/{stem}.json") or {}).get("sections", []):
            if sec.get("type") != "grammar" or not sec.get("ref"):
                continue
            g = src.read(f"content/{course}/{sec['ref']}") or {}
            for t in g.get("sections", []) if isinstance(g, dict) else []:
                if t.get("type") == "table" and t.get("rows"):
                    tables[json.dumps(t["rows"], ensure_ascii=False)].append(sec["ref"])
    out = []
    for refs in tables.values():
        refs = list(dict.fromkeys(refs))
        if len(refs) >= 3:
            for r in refs[1:]:
                out.append(("table-repeat", Path(r).stem, f"same table as {Path(refs[0]).stem} (+{len(refs) - 2} more)", f"content/{course}/{r}"))
    return out


def recap_unmarked(src, course, level, unit):
    """Screens of `unit` that reuse 2+ sentences an earlier unit's screens
    showed, with no 'You know'-style wording (a recap presented as new)."""
    out, first, me = [], {}, f"{level}/{unit.get('id')}"
    for uid, name, its, text in screen_items(src, course, level):
        if uid == me:
            old = sorted(x for x in its if x in first)
            if len(old) >= 2 and not RECAP_WORDS.search(text):
                shown = "; ".join(f"{x} ({first[x]})" for x in old[:3])
                out.append(("recap-unmarked", name, f"{len(old)} sentences from earlier units: {shown}",
                            f"content/{course}/grammar/{level}/{name}.json"))
        else:
            for x in its:
                first.setdefault(x, name)
        if uid == me and name.endswith("-b-gr") and name.startswith(unit["stems"][-1]):
            break
    return out


# Recurring characters' voices (narration.speakers[...].gender), by course language.
CHARACTER_GENDER = {
    "es": {"Meg": "female", "Carlos": "male", "Daniela": "female", "Lauren": "female", "Kaylee": "female",
           "Ana": "female", "Andreas": "male"},
    "hu": {"Meg": "female", "Károly": "male"},
}


def story_question_sets(src, course):
    """{tuple of folded comprehension questions: [story refs]} over the course's lesson stories."""
    key = ("story-questions", course)
    if key not in src.cache:
        sets = defaultdict(list)
        for level in LEVELS:
            for u in units_of(src, course, level):
                for stem in u.get("stems", []):
                    for sec in (src.read(f"content/{course}/lessons/{level}/{stem}.json") or {}).get("sections", []):
                        if sec.get("type") == "story" and sec.get("ref"):
                            story = src.read(f"content/{course}/{sec['ref']}") or {}
                            qs = tuple(fold(q.get("question", "")).strip() for q in
                                       ((story.get("narration") or {}).get("pedagogical") or {}).get("comprehensionQuestions") or [])
                            if qs and sec["ref"] not in sets[qs]:
                                sets[qs].append(sec["ref"])
        src.cache[key] = sets
    return src.cache[key]


ITEM_READER = re.compile(r"\b(?:el|un|una|los|unos|algunos|muchos|cada|todos los) (?:lector|lectores|lectora|lectoras|criticos)\b|\bquer[ií]a que el lector\b")
# talk about the text, the course or the reader (folded, accent-free); "este libro" is fine
STORY_META = re.compile(r"\b(este texto|estos textos|otros textos|este curso|este resumen|resumamos|recordemos|"
                        r"vamos a (?:dar|ver|presentar|empezar|hablar|contar)|usted ya (?:conoce|sabe)|el lector|la lectora|un lector|cada lector|muchos lectores|algunos lectores|muchos criticos|"
                        r"quien (?:ya )?(?:hubiera|haya) leido|quienquiera que lea|(?:en )?la unidad \d|de este curso|"
                        r"quien (?:lea|conozca) (?:este|estos|esta)|antes de abrir el libro)\b")


# Hungarian (folded): talk about the text, the course or its reader (HU C1 core 9-16, 2026-11-14: "Az olvasó számára",
# "Az olvasó azt veheti észre", "a tanuló, aki ... kutatja", "a szöveg szerint" inside the story itself)
# "a tanulók" (school stories), "ez a szöveg" (a preamble) and level names (a story about learning) are real content in B2
STORY_META_HU = re.compile(r"\b(az olvaso(?:k)? (?:szamara|azt|ugy|is|most|itt)|az olvasonak|a mai olvaso|"
                           r"a szoveg szerint|ebben a szovegben|a lecke|ebben a leckeben|a kurzus|ebben a kurzusban|a magyar nyelv legmagasabb|"
                           # a reader's doubt written into the text (HU C1 culture 1-8, 2026-11-17)
                           r"parafrazis, nem idezet|nem szo szerinti idezet|ez a tortenet bizonytalan|de ez a tortenet bizonytalan|ellenorizendo)\b")


# Death years of writers whose works may still be in copyright (EU: 70 years
# after the author's death). Add a writer when a classic by them is written;
# an unlisted one is treated as public domain, so keep this list complete.
AUTHOR_DIED = {
    "marai sandor": 1989, "szabo magda": 2007, "ottlik geza": 1990, "orkeny istvan": 1979,
    "veres peter": 1970, "tamasi aron": 1966, "suto andras": 2006, "nemeth laszlo": 1975,
    "meszoly miklos": 2001, "kertesz imre": 2016, "illyes gyula": 1983, "fust milan": 1967,
    "fekete istvan": 1970, "esterhazy peter": 2016, "dery tibor": 1977, "bibo istvan": 1979,
    "konrad gyorgy": 2019, "kornai janos": 2021, "pilinszky janos": 1981, "szucs jeno": 1988,
    "erdei ferenc": 1971, "polanyi mihaly": 1976, "solyom laszlo": 2023, "kalmar laszlo": 1976,
    "szent-gyorgyi albert": 1986, "nagy lajos": 1954, "molnar ferenc": 1952, "weores sandor": 1989,
    "kaan karoly": 1940, "neumann janos": 1957,
}
CURRENT_YEAR = 2026


def _author_key(name):
    """'Kálmán Mikszáth' and 'Mikszáth Kálmán' give the same key."""
    words = sorted(fold(name).replace("baro ", "").split())
    for k in AUTHOR_DIED:
        if sorted(k.split()) == words:
            return k
    return " ".join(words)


def story_attribution(story):
    """Why a classic's "Adapted from" line is doubtful, or None."""
    if story.get("type") not in ("classic", "classics") or not story.get("author"):
        return None
    if story.get("about") or story.get("inspired"):
        return None
    reasons = []
    for part in re.split(r"\s*(?:&|/|,| és )\s*", story["author"]):
        died = AUTHOR_DIED.get(_author_key(part))
        if died and CURRENT_YEAR - died < 70:
            reasons.append(f"{part.strip()} died {died}: work in copyright")
    head = fold(" ".join(p.get("text", "") for p in story.get("paragraphs", []) if p.get("lang") != "en")[:600])
    surnames = {w for part in re.split(r"\s*(?:&|/|,| és )\s*", story["author"]) for w in fold(part).split() if len(w) > 3}
    named = [w for w in surnames if re.search(rf"\b{re.escape(w)}\b", head)]
    if named:
        reasons.append(f"the text names {named[0]} in its opening")
    return "; ".join(reasons) or None


# quoted spans: «…», “…”, "…", and '…' (not an apostrophe inside a word)
STORY_QUOTE = re.compile(r"«([^»]+)»|“([^”]+)”|\"([^\"]+)\"|(?<![\w])'([^']+)'(?![\w])")


def check_story(src, course, level, ref, L):
    """Placeholder content in a lesson's story: copied comprehension questions, key words it doesn't use."""
    out, rel = [], f"content/{course}/{ref}"
    story = src.read(rel) or {}
    ped = (story.get("narration") or {}).get("pedagogical") or {}
    qs = tuple(fold(q.get("question", "")).strip() for q in ped.get("comprehensionQuestions") or [])
    others = [r for r in story_question_sets(src, course).get(qs, []) if r != ref] if qs else []
    if others:
        out.append(("story-questions-copy", Path(ref).stem, f"same questions as {', '.join(Path(r).stem for r in others[:3])}" + (f" (+{len(others) - 3})" if len(others) > 3 else ""), rel))
    genders = CHARACTER_GENDER.get(course.split("-")[0], {})
    for name, spk in ((story.get("narration") or {}).get("speakers") or {}).items():
        want = genders.get(name)
        if want and isinstance(spk, dict) and spk.get("gender") not in (None, want):
            out.append(("story-voice-gender", Path(ref).stem, f"{name} is {want}, voice says {spk.get('gender')}", rel))
    # B2 and up: B1's one hit is a retelling of Martí's essay ("En este texto, Martí dice")
    if course.startswith("es-") and story.get("type") == "classic" and level not in ("a1", "a2", "b1"):
        for p in story.get("paragraphs", []):
            m = STORY_META.search(fold(p.get("text", ""))) if p.get("lang") != "en" else None
            if m:
                out.append(("story-meta", Path(ref).stem, m.group(0), rel))
    if course == "hu" and story.get("type") in ("classic", "classics", "world") and level not in ("a1", "a2", "b1"):
        for p in story.get("paragraphs", []):
            m = STORY_META_HU.search(fold(p.get("text", ""))) if p.get("lang") != "en" else None
            if m:
                out.append(("story-meta", Path(ref).stem, m.group(0), rel))
    if story.get("type") == "world" and level not in ("a1", "a2"):
        for p in story.get("paragraphs", []):
            for m in STORY_QUOTE.finditer(p.get("text", "")):
                q = next(g for g in m.groups() if g)
                if len(q.split()) >= 6:
                    out.append(("story-quote", Path(ref).stem, q[:60], rel))
    why = story_attribution(story)
    if why:
        out.append(("story-attribution", Path(ref).stem, why, rel))
    if course.startswith("es-"):
        for p in story.get("paragraphs", []):
            sent = perfecto_marker(p.get("text", "")) if p.get("lang") != "en" else None
            if sent:
                out.append(("perfecto-marker", Path(ref).stem, sent[:60], rel))
    hay = set(re.findall(r"\w+", fold(" ".join(p.get("text", "") for p in story.get("paragraphs", []) if p.get("lang") != "en"))))
    # A1-A2: B1+ key phrases are long and paraphrased (*el Desastre del 98 (1898)*)
    for kv in ped.get("keyVocabulary") or [] if level in ("a1", "a2") else []:
        # *levantarse* is in the text as *te levantas*: stem the verb, not the -se form
        sw = stem_words(re.sub(r"(ar|er|ir)se$", r"\1", kv.get("lemma", "")), L.get("articles", ()))
        if sw and not any(any(h.startswith(x) for h in hay) for x in sw):
            out.append(("story-key-vocab", Path(ref).stem, f"{kv.get('lemma')} is not in the story", rel))
    return out


def check_unit(src, course, level, unit, shape):
    """Findings for one unit: [(check, id, msg, file)]."""
    lang = course.split("-")[0]
    L = LANG.get(lang, {})
    out = []
    skills = (src.read(f"skills/{lang}.json") or {}).get("skills", {})
    order, screen = unit_positions(src, course, level)
    seen = {}
    stems = unit["stems"]
    es_c1 = course in ("es-es", "es-latam") and level == "c1"
    first_listed = {}            # folded lemma -> first C1 stem listing it (ES C1)
    if es_c1:
        for st in sorted(order, key=order.get):
            if st in stems:
                break
            for w in (src.read(f"content/{course}/vocabulary/{level}/{st}-voc.json") or {}).get("words", []) or []:
                first_listed.setdefault(fold(w.get("lemma", "")), st)
    for stem in stems:
        ex_rel = f"content/{course}/exercises/{level}/{stem}-ex.json"
        data = src.read(ex_rel) or {}
        exs = data.get("exercises", []) if isinstance(data, dict) else []
        by_id = {e.get("id"): e for e in exs}
        consolidation = "consolidation" in stem
        for eid, word, first in unmet_words(src, course, level).get(stem, []):
            out.append(("unmet-word", eid, f"*{word}* " + (f"is first taught at {first}" if first else "is in no vocabulary list"), ex_rel))
        for e in exs:
            eid = e.get("id")
            for check, msg in check_exercise(e, course, lang):
                out.append((check, eid, msg, ex_rel))
            if es_c1 and isinstance(e.get("options"), list) and len(e["options"]) < 3:
                out.append(("few-options", eid, f"{len(e['options'])} options", ex_rel))
            if es_c1 and e.get("type") == "listening-choice" and isinstance(e.get("options"), list) \
                    and isinstance(e.get("correct"), int) and 0 <= e["correct"] < len(e["options"]):
                right = Counter(re.findall(r"[\w']+", str(e["options"][e["correct"]]).lower()))
                for i, o in enumerate(e["options"]):
                    if i != e["correct"]:
                        w = Counter(re.findall(r"[\w']+", str(o).lower()))
                        d = sum(((right - w) + (w - right)).values())
                        if d >= 10:
                            out.append(("listening-many-changes", eid, f"option {i}: {d} words differ", ex_rel))
            if course in ("es-es", "es-latam") and level not in ("a1", "a2", "b1"):
                hit = next((t for t in texts(e) if ITEM_READER.search(fold(t))), None)
                if hit:
                    out.append(("item-reader", eid, hit[:60], ex_rel))
            if course in ("es-es", "es-latam"):
                found = [w for t in texts(e) for w in course_variants.find(t, course)]
                if found:
                    out.append(("course-variant", eid, ", ".join(dict.fromkeys(found))[:80], ex_rel))
            key = json.dumps({k: e.get(k) for k in COPY_KEYS if k in e}, ensure_ascii=False, sort_keys=True)
            key = re.sub(r"\s*\((?:Lesson|Lecke|Lección) ?\d+\)", "", key)
            if not consolidation:
                if key in seen:
                    out.append(("unit-copy", eid, f"copy of {seen[key]}", ex_rel))
                else:
                    seen[key] = eid
            elif key in seen:
                # a review may revisit a point, but a verbatim copy reviews nothing new
                out.append(("consolidation-copy", eid, f"copy of {seen[key]}", ex_rel))
            for slug in e.get("teaches") or []:
                sk = skills.get(slug) or {}
                if sk.get("kind") == "grammar" and sk.get("level", "").lower() == level:
                    where = order.get(screen.get(sk.get("taught_in")))
                    if where is not None and stem in order and where > order[stem]:
                        out.append(("taught-later", eid, f"{slug} is taught at {sk['taught_in']}", ex_rel))

        ch_rel = f"content/{course}/curriculum/challenges.json"
        ch_entry = ((src.read(ch_rel) or {}).get("challenges") or {}).get(stem)
        if es_c1 and ch_entry:
            tw = re.findall(r"[\wáéíóúüñ]+", str(ch_entry.get("target", "")).lower())
            grams = {" ".join(tw[i:i + 5]) for i in range(len(tw) - 4)}
            for cue in ch_entry.get("cues") or []:
                cw = re.findall(r"[\wáéíóúüñ]+", str(cue).lower())
                if any(" ".join(cw[i:i + 5]) in grams for i in range(len(cw) - 4)):
                    out.append(("cue-quotes-target", stem, str(cue)[:60], ch_rel))
        if ch_entry:
            for check, cid, msg in challenge_people.findings(course, {stem: ch_entry}):
                out.append((check, cid, msg, ch_rel))

        lesson_rel = f"content/{course}/lessons/{level}/{stem}.json"
        lesson = src.read(lesson_rel)
        if not lesson:
            continue
        shared = checklist_lines(src, course)
        for sec in lesson.get("sections", []):
            if sec.get("type") == "checklist":
                for it in sec.get("items") or []:
                    others = [x for x in shared.get(fold(it).strip(), []) if x != stem] if isinstance(it, str) else []
                    if isinstance(it, str) and re.match(r"I can (say|describe|talk about|tell|explain|list)\b[^.]*\b(what|where|how|why) you (?!know|have to)", it.strip()) and not re.search(r"\bI (am|have|was)\b", it):
                        out.append(("checklist-you", stem, it.strip()[:60], lesson_rel))
                    if others:
                        out.append(("checklist-shared", stem, f"{it.strip()[:60]!r} also in {', '.join(others[:3])}", lesson_rel))
        groups = lesson_groups(lesson)
        refs = [r for g in groups for r in g.get("exerciseRefs") or []]
        prev = None
        for r in refs:
            e = by_id.get(r)
            if not e:
                continue
            if e.get("type") not in RENDERED:
                out.append(("non-rendering-type", r, e.get("type"), lesson_rel))
            q = (e.get("question") or "").strip()
            if q and prev and q == prev:
                out.append(("adjacent-repeat", r, q[:60], lesson_rel))
            prev = q
        vocab_ref = next((s.get("ref") for s in lesson.get("sections", []) if s.get("type") == "vocabulary"), None)
        if vocab_ref:
            voc = src.read(f"content/{course}/{vocab_ref}") or {}
            hay = fold(" ".join(" ".join(texts(e)) for e in exs))
            hay_words = set(re.findall(r"\w+", hay))
            seen_lemmas = set()
            for w in voc.get("words", []) if isinstance(voc, dict) else []:
                lemma = fold(w.get("lemma", ""))
                if lemma in seen_lemmas:
                    out.append(("vocab-duplicate", stem, w.get("lemma"), f"content/{course}/{vocab_ref}"))
                seen_lemmas.add(lemma)
                if es_c1:
                    if lemma in first_listed and first_listed[lemma] != stem:
                        out.append(("vocab-relisted", stem, f"{w.get('lemma')} (listed in {first_listed[lemma]})", f"content/{course}/{vocab_ref}"))
                    first_listed.setdefault(lemma, stem)
                # ES *lavarse* is used as *me lavo*: stem the verb, not the -se form
                sw = stem_words(re.sub(r"(ar|er|ir)se$", r"\1", w.get("lemma", "")) if lang == "es" else w.get("lemma", ""), L.get("articles", ()))
                verb = fold(re.sub(r"(ar|er|ir)se$", r"\1", w.get("lemma", "")))
                alts = es_verb_stems(verb) if lang == "es" and re.fullmatch(r"[a-zñ]+(ar|er|ir)", verb) else []
                if sw and not all(any(h.startswith(s) for h in hay_words) for s in sw) \
                        and not any(h.startswith(a) for a in alts for h in hay_words):
                    out.append(("vocab-unused", stem, w.get("lemma"), f"content/{course}/{vocab_ref}"))

        for sec in lesson.get("sections", []):
            if sec.get("type") == "story" and sec.get("ref"):
                out += check_story(src, course, level, sec["ref"], L)
                if es_c1:
                    story = src.read(f"content/{course}/{sec['ref']}") or {}
                    n = sum(len(re.findall(r"[\wáéíóúüñÁÉÍÓÚÜÑ]+", p.get("text", "")))
                            for p in story.get("paragraphs", []) if isinstance(p, dict) and p.get("lang", "es") != "en")
                    if not 400 <= n <= 600:
                        out.append(("c1-text-length", stem, f"{n} words", f"content/{course}/{sec['ref']}"))
            if course == "es-latam" and sec.get("type") in ("grammar", "vocabulary", "story") and sec.get("ref"):
                # exercises are checked item by item (check_exercise); screens and stories here
                w = vosotros_hit(" ".join(texts(src.read(f"content/{course}/{sec['ref']}") or {})))
                if w:
                    out.append(("latam-vosotros", stem, f"{sec['type']}: {w}", f"content/{course}/{sec['ref']}"))
            if course in ("es-es", "es-latam") and sec.get("type") in ("grammar", "vocabulary", "story") and sec.get("ref"):
                found = [w for t in texts(src.read(f"content/{course}/{sec['ref']}") or {}) for w in course_variants.find(t, course)]
                if found:
                    out.append(("course-variant", stem, f"{sec['type']}: " + ", ".join(dict.fromkeys(found))[:80], f"content/{course}/{sec['ref']}"))
        if shape:
            out += check_shape(src, course, level, stem, lesson, lesson_rel, groups, by_id, consolidation)
    out += recap_unmarked(src, course, level, unit)
    out += table_repeat(src, course, level, unit)
    return out


def check_shape(src, course, level, stem, lesson, lesson_rel, groups, by_id, consolidation):
    out = []
    goal = lesson.get("goal") or []
    if not 2 <= len(goal) <= 4:
        out.append(("shape-goal", stem, f"{len(goal)} goal items", lesson_rel))
    want = SHAPE_CONSOL if consolidation else SHAPE_TEACH.get(level, SHAPE_TEACH_UP)
    have = [(g.get("title"), len(g.get("exerciseRefs") or [])) for g in groups if g.get("title") != "Reading"]
    if have != want:
        out.append(("shape-consolidation" if consolidation else "shape-groups", stem,
                    "has " + ", ".join(f"{t} {n}" for t, n in have), lesson_rel))
    refs = [r for g in groups for r in g.get("exerciseRefs") or []]
    types = {by_id[r].get("type") for r in refs if r in by_id}
    if len(types) < 5:
        out.append(("shape-types", stem, f"{len(types)} types", lesson_rel))
    for r in refs:
        if r in by_id and by_id[r].get("type") not in NEW_COURSE_TYPES:
            out.append(("shape-types", r, f"{by_id[r].get('type')} is not used in new lessons", lesson_rel))
    if consolidation:
        tags = {s for r in refs if r in by_id for s in by_id[r].get("teaches") or []}
        if len(tags) < 6:
            out.append(("shape-consolidation", stem, f"{len(tags)} different teaches tags (6 needed)", lesson_rel))
    for g in groups:
        stage = (g.get("title") or "").lower()
        for r in g.get("exerciseRefs") or []:
            e = by_id.get(r)
            if e and e.get("stage") != stage and not consolidation:
                out.append(("shape-stage", r, f"stage {e.get('stage')!r}, group {stage!r}", lesson_rel))
    story_ref = next((s.get("ref") for s in lesson.get("sections", []) if s.get("type") == "story"), None)
    if story_ref and level in STORY_BAND:
        story = src.read(f"content/{course}/{story_ref}") or {}
        n = sum(len(words(p.get("text", ""))) for p in story.get("paragraphs", []) if p.get("lang", course) != "en")
        lo, hi = STORY_BAND[level]
        if not lo <= n <= hi:
            out.append(("shape-story", stem, f"{n} words, band {lo}-{hi}", f"content/{course}/{story_ref}"))
    return out


def unit_positions(src, course, level):
    """stem -> position in the unit table; grammar screen id -> first stem that shows it."""
    key = (course, level)
    if key not in src.cache:
        order, screen = {}, {}
        for u in src.read(f"content/{course}/curriculum/units/{level}.json") or []:
            for stem in u.get("stems", []):
                order[stem] = len(order)
                for sec in (src.read(f"content/{course}/lessons/{level}/{stem}.json") or {}).get("sections", []):
                    if sec.get("type") == "grammar" and sec.get("ref"):
                        screen.setdefault(Path(sec["ref"]).stem, stem)
        src.cache[key] = (order, screen)
    return src.cache[key]


# --- driving ----------------------------------------------------------------

def units_of(src, course, level):
    return src.read(f"content/{course}/curriculum/units/{level}.json") or []


def frozen_units(src, course):
    """{"<level>/<unit id>": entry} from content/<course>/frozen-units.json."""
    return (src.read(f"content/{course}/frozen-units.json") or {}).get("units", {})


def run(src, course, levels, unit_id=None, shape=False):
    found = []
    frozen = frozen_units(src, course)
    for level in levels:
        for u in units_of(src, course, level):
            if unit_id and u.get("id") != unit_id:
                continue
            accepted = {(a["check"], a["id"]) for a in frozen.get(f"{level}/{u.get('id')}", {}).get("accepted", [])}
            for check, eid, msg, f in check_unit(src, course, level, u, shape):
                if (check, eid) not in accepted:
                    found.append((course, level, u.get("id"), check, eid, msg, f))
    return found


def story_units(src, course):
    """{story ref ("stories/original/a1/a1-05.json"): {(course, level, unit id)}} from the lessons' story sections."""
    key = ("story-units", course)
    if key not in src.cache:
        refs = defaultdict(set)
        for level in LEVELS:
            for u in units_of(src, course, level):
                for stem in u.get("stems", []):
                    for sec in (src.read(f"content/{course}/lessons/{level}/{stem}.json") or {}).get("sections", []):
                        if sec.get("type") == "story" and sec.get("ref"):
                            refs[sec["ref"]].add((course, level, u.get("id")))
        src.cache[key] = refs
    return src.cache[key]


def changed_units(head=None, base=None):
    """{(course, level, unit id)} for every content file that differs from origin/master."""
    names = set()
    for args in (["diff", "--name-only", "origin/master"], ["diff", "--name-only", "origin/master...HEAD"],
                 ["ls-files", "--others", "--exclude-standard", "content"]):
        r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)
        names |= {n for n in r.stdout.split() if n.startswith("content/")}
    own_base = base is None
    head, base = head or Source(), base or Source("origin/master")
    try:
        out = set()
        for n in names:
            parts = n.split("/")
            if len(parts) < 4:
                continue
            course = parts[1]
            if parts[2] in ("curriculum",) and parts[-1].endswith(".json") and parts[3] == "units":
                # only the rows that differ: appending a new unit doesn't touch the frozen ones
                level = parts[-1][:-5]
                before = {u.get("id"): u for u in units_of(base, course, level)}
                out |= {(course, level, u.get("id")) for u in units_of(head, course, level)
                        if before.get(u.get("id")) != u}
                continue
            if parts[2] == "stories":
                # a story file is named by story (a1-05.json), not by lesson stem: map it
                # through the lessons that show it, or a frozen unit's story could be
                # edited without unfreezing it (found 2026-10-16)
                out |= story_units(head, course).get("/".join(parts[2:]), set())
                continue
            level = parts[3] if len(parts) > 4 else None
            stem = re.sub(r"(-ex|-voc|-gr|-[ab]-gr)?\.json$", "", parts[-1])
            for lv in ([level] if level in LEVELS else LEVELS):
                for u in units_of(head, course, lv):
                    if any(stem == s or stem.startswith(s + "-") for s in u.get("stems", [])):
                        out.add((course, lv, u.get("id")))
        return out
    finally:
        if own_base:
            base.close()


def gate():
    head, base = Source(), Source("origin/master")
    new, blocked = [], []
    try:
        for course, level, uid in sorted(changed_units(head, base)):
            key = f"{level}/{uid}"
            was, now = frozen_units(base, course).get(key), frozen_units(head, course).get(key)
            if was is not None and was == now:  # still frozen and not re-frozen in this change
                blocked.append(f"{course} {key}")
            is_new = course not in LEGACY_COURSES
            now = run(head, course, [level], uid, shape=is_new)
            before = set() if (is_new or not now) else {(c, i) for *_, c, i, _m, _f in run(base, course, [level], uid)}
            new += [x for x in now if (x[3], x[4]) not in before]
    finally:
        base.close()
    show(new)
    if blocked:
        print("\ncheck-content: these units are frozen (content/<course>/frozen-units.json) and were edited: "
              + ", ".join(blocked) + ". Unfreeze first: `python scripts/freeze_unit.py --unfreeze <course> <level> "
              "<unit> --reason ...`, in the same change. Push blocked.")
        return 1
    errors = [x for x in new if x[3] not in SUSPECTS]
    if errors:
        print(f"\ncheck-content: {len(errors)} new error(s) in the changed units; push blocked. "
              f"The rule behind each check is in docs/course-generation-brief.md.")
        return 1
    print(f"check-content: no new errors in the changed units"
          + (f" ({len(new)} new suspect(s) above: fix them or say why they stay)" if new else ""))
    return 0


def show(found):
    for course, level, uid, check, eid, msg, f in sorted(found, key=lambda x: (x[3] in SUSPECTS, x[6], x[4] or "")):
        print(f"{'suspect' if check in SUSPECTS else 'ERROR':7}  {check:22} {eid}  {msg}  ({f})")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = {a for a in sys.argv[1:] if a.startswith("--")}
    if "--changed" in flags:
        sys.exit(gate())
    if not args:
        sys.exit(__doc__)
    course = args[0]
    levels = [args[1].lower()] if len(args) > 1 else [lv for lv in LEVELS if (ROOT / "content" / course / "curriculum" / "units" / f"{lv}.json").is_file()]
    unit_id = args[2] if len(args) > 2 else None
    is_new = course not in LEGACY_COURSES
    found = run(Source(), course, levels, unit_id, shape=is_new or "--shape" in flags)
    if "--summary" in flags:
        counts = Counter((x[1], x[3]) for x in found)
        lvls = sorted({x[1] for x in found}, key=LEVELS.index)
        print(f"{'check':24}" + "".join(f"{lv:>7}" for lv in lvls) + "   total")
        for check in CHECKS:
            row = [counts[(lv, check)] for lv in lvls]
            if any(row):
                print(f"{check + (' ?' if check in SUSPECTS else ''):24}" + "".join(f"{n:>7}" for n in row) + f"{sum(row):>8}")
        print(f"{'all':24}" + "".join(f"{sum(counts[(lv, c)] for c in CHECKS):>7}" for lv in lvls) + f"{len(found):>8}")
        print("(? = suspect: a pattern a reader confirms, never gated)")
    else:
        show(found)
    errors = [x for x in found if x[3] not in SUSPECTS]
    print(f"{len(errors)} error(s), {len(found) - len(errors)} suspect(s)"
          + ("" if is_new else " (existing course: a report, nothing fails; --changed gates new findings)"))
    sys.exit(1 if is_new and errors else 0)


if __name__ == "__main__":
    main()
