#!/usr/bin/env python3
"""List forms of grammar skills a unit has not met yet (ES B1 cultura, 2026-12-02).

    python scripts/check_later_forms.py <course> <level> <unit id> [<unit id> ...] [--challenges file.json ...]

The cultura track is interleaved with core (cultura Unit N comes after core Unit N), so its early
units know little B1 grammar. In batch 1-6 the agents' texts used *si* + indicative (`si-clauses`,
B1 Unit 8), *dejar de* + infinitive (B1 Unit 12), *quien* (B1 Unit 5) and the subjunctive after
*ayudar a que* (B1 Unit 4) in Units 1-2, where the knowledge sheet lists them as later. check-content
sees later skills only in tags; this reads the words.

For each unit, a skill is "later" when its `taught_in` stem is a B1 core lesson `b1-NN-…` with NN
greater than the number of core units placed before the unit in content/<course>/curriculum/units/
<level>.json (A1/A2 skills are always met). Each later skill has a few surface patterns; a hit is a
report for reading, not proof (*si* may be *sí* misspelt, *quien* may be a question). Scans the
unit's lesson files, the files they reference (texts, screens, exercises, vocabulary), and any
challenges files given. English fields are skipped. Exits 1 when it finds any.
CHECK_ROOT=<worktree> runs it on a reader's worktree.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__import__("os").environ.get("CHECK_ROOT") or Path(__file__).resolve().parent.parent)
SKIP = ("english", "id", "teaches", "category", "type", "ref", "distractor_skills", "canDo",
        "scenario", "prompt", "cues", "title_en", "explanation", "question", "goal", "checklist")

# skill -> surface patterns (lower-case text). Imperfect subjunctive form for "si" exclusion.
IMPF = r"(?:\w+(?:aras?|aran|ieras?|ieran|ases?|asen|ieses?|iesen)|fuera|fueran|hubiera|hubieran)"
PATTERNS = {
    "si-clauses": [r"\bsi\b(?!\s+(?:\w+\s+){0,3}" + IMPF + r"\b)(?!\s*\+)"],
    "hypothetical-structures": [r"\bsi\s+(?:\w+\s+){0,3}" + IMPF + r"\b"],
    "dejar-de-infinitivo": [r"\bdej\w*\s+de\s+\w+(?:ar|er|ir)\b"],
    "relative-clauses": [r"(?<!¿)\bquien(?:es)?\b"],
    "relativo-posesivo-cuyo": [r"\bcuy[oa]s?\b"],
    "relativas-preposicion-el-que": [r"\b(?:en|de|con|por|para|sin|sobre|a)\s+(?:el|la|los|las|lo)\s+que\b", r"\blo\s+que\b"],
    "ser-passive": [r"\b(?:fue|fueron|es|son|era|eran|será|serán|sido)\s+\w+(?:ad|id)[oa]s?\s+por\b"],
    "subjunctive-influence": [r"\b(?:pid\w*|pide\w*|pedir|recomiend\w*|aconsej\w*|exig\w*|ayud\w*\s+a|permit\w*|prohíb\w*)\s+que\b"],
    "subjuntivo-de-finalidad-para-que": [r"\bpara\s+que\b"],
    "giving-opinions": [r"\b(?:creo|creemos)\s+que\b", r"\bme\s+parece\s+que\b"],
    "opinion-verbs-mood": [r"\bno\s+(?:creo|cree|creen|creemos)\s+que\b"],
    "superlatives": [r"\b(?:el|la|los|las)\s+(?:\w+\s+)?(?:más|menos)\s+\w+\s+(?:de|del)\b", r"\b\w+ísim[oa]s?\b",
                     r"\b(?:el|la|los|las)\s+(?:mejor|peor)(?:es)?\b", r"\b(?:el|la|los|las)\s+\w+\s+más\s+\w+\s+(?:del|de\s+(?:españa|europa|todos|todas|la|el))\b"],
    "sino-vs-pero": [r"\bsino\b"],
    "habitos-soler": [r"\b(?:suel\w+|soler|solía\w*)\b"],
    "futuro-perfecto": [r"\bhabr(?:á|án|é|emos)\s+\w+(?:ad|id)o\b"],
    "verbs-of-change": [r"\b(?:se\s+convirti\w+|se\s+convierte\w*|se\s+volvi\w+|llegó\s+a\s+ser)\b"],
    "conditional-conjunctions": [r"\b(?:con\s+tal\s+de\s+que|a\s+menos\s+que|en\s+caso\s+de\s+que|siempre\s+y\s+cuando)\b"],
    "correlativos-no-solo-sino": [r"\bno\s+solo\b.{0,60}\bsino\b"],
    "lo-neutro-abstraccion": [r"\blo\s+(?:más\s+)?(?:importante|mejor|peor|bueno|malo|interesante|difícil|fácil|normal|curioso)\b"],
    "prepositional-phrases": [r"\b(?:mediante|a\s+través\s+de|en\s+cuanto\s+a|de\s+acuerdo\s+con|conforme\s+a|en\s+virtud\s+de|respecto\s+a)\b"],
    "formal-cause-connectors": [r"\b(?:debido\s+a|a\s+raíz\s+de|dado\s+que|puesto\s+que)\b"],
    "deber-vs-tener-que": [r"\bdeb(?:e|en|es|emos|ía|ían|ió|ieron|erá|erán)\s+\w+(?:ar|er|ir)\b"],
    "estilo-indirecto": [r"\b(?:dijo|dijeron|explicó|explicaron|afirmó|afirmaron)\s+que\b"],
    "subjunctive-doubt": [r"\b(?:quizás?|tal\s+vez|dud\w+\s+que|es\s+posible\s+que|es\s+probable\s+que)\b"],
    "pasiva-refleja": [r"\bse\s+(?:aprob\w+|eligen?|elegía|vota\w*|firm\w+|public\w+|celebr\w+|habla\w*|reparten?|repartía|crea\w*|cre[óa]|nombr\w+|convoc\w+|constru\w+|llam\w+|conoce\w*|conoci\w+|usa\w*|usó|paga\w*|pagó)\b"],
}


# indirect questions (*decide si…*, A2 `preguntas-indirectas`) and *estar de acuerdo con* are met
INDIRECT = re.compile(r"(?:decid\w*|decide\w*|sab\w*|sé|pregunt\w*|ver|comprob\w*|comprueb\w*|dec\w+|dic\w+|qué|dud\w*)\s+$")
ACUERDO = re.compile(r"(?:est\w+|no)\s+$")


def false_positive(slug, low, m):
    before = low[max(0, m.start() - 30):m.start()]
    if slug == "si-clauses":
        after = low[m.end():m.end() + 40]
        # an indirect question, the word named on a screen (*si*), or a blank for the verb (a fill-blank
        # or choice item on si + imperfect subjunctive)
        if INDIRECT.search(before) or low[m.start() - 1:m.start()] == "*" or re.match(r"(?:\s+\w+){0,3}\s+_{2,}", after) \
                or low.strip() == "si":
            return True
    if slug == "prepositional-phrases" and m.group(0).startswith("de acuerdo") and ACUERDO.search(before):
        return True
    # *lo más importante es que* is taught as a fixed phrase on the B1 Unit 13 screen (b1-13-05), long
    # before the neuter *lo* of B1 Unit 40 (cultura batch 13-18)
    if slug == "lo-neutro-abstraccion" and re.match(r"lo\s+más\s+importante\s+es\b", low[m.start():m.end() + 4]):
        return True
    return False


def strings(x, key=None):
    if isinstance(x, str):
        if key not in SKIP:
            yield x
    elif isinstance(x, dict):
        for k, v in x.items():
            yield from strings(v, k)
    elif isinstance(x, list):
        for v in x:
            yield from strings(v, key)


def core_number(taught_in):
    m = re.match(r"b1-(\d\d)-", taught_in or "")
    return int(m.group(1)) if m else None


def main():
    args = sys.argv[1:]
    challenge_files = []
    if "--challenges" in args:
        i = args.index("--challenges")
        challenge_files = args[i + 1:]
        args = args[:i]
    if len(args) < 3:
        sys.exit(__doc__)
    course, level, uids = args[0], args[1].lower(), args[2:]
    lang = "es" if course.startswith("es") else course
    reg = json.loads((ROOT / f"skills/{lang}.json").read_text(encoding="utf-8"))
    skills = reg.get("skills", reg)
    units = json.loads((ROOT / f"content/{course}/curriculum/units/{level}.json").read_text(encoding="utf-8"))
    pos = {u["id"]: i for i, u in enumerate(units)}
    found = 0
    for uid in uids:
        if uid not in pos:
            sys.exit(f"unknown unit {uid}")
        u = units[pos[uid]]
        own_core = 1 if u.get("track") == "core" else 0
        core_before = sum(1 for x in units[:pos[uid]] if x.get("track") == "core") + own_core
        later = {}
        for slug in PATTERNS:
            t = skills.get(slug, {}).get("taught_in")
            if isinstance(t, list):
                t = t[0] if t else None
            n = core_number(t)
            if n and n > core_before:
                later[slug] = n
        files = []
        for stem in u["stems"]:
            lp = ROOT / f"content/{course}/lessons/{level}/{stem}.json"
            les = json.loads(lp.read_text(encoding="utf-8"))
            files.append(lp)
            files += [ROOT / f"content/{course}/{s['ref']}" for s in les.get("sections", []) if s.get("ref")]
        files += [Path(c) if Path(c).is_absolute() else ROOT / c for c in challenge_files]
        print(f"## {uid} (after core Unit {core_before}); later skills checked: {len(later)}")
        for f in dict.fromkeys(files):
            if not f.is_file():
                continue
            data = json.loads(f.read_text(encoding="utf-8"))
            if f in challenge_files or f.name.startswith("challenges"):
                data = {k: v for k, v in data.items() if any(k.startswith(s) for s in u["stems"])}
            for s in strings(data):
                low = s.lower()
                for slug, n in later.items():
                    for p in PATTERNS[slug]:
                        for m in re.finditer(p, low):
                            if false_positive(slug, low, m):
                                continue
                            found += 1
                            a, b = max(0, m.start() - 50), m.end() + 50
                            print(f"{f.relative_to(ROOT) if f.is_relative_to(ROOT) else f}  {slug} (B1 Unit {n})  | …{s[a:b]}…")
    print(f"{found} possible later form(s)")
    sys.exit(1 if found else 0)


if __name__ == "__main__":
    main()
