#!/usr/bin/env python3
"""List exercises that no lesson uses (ROADMAP 158(e)).

A lesson shows an exercise only when one of its `exercise-group` sections names
it in `exerciseRefs`; an exercise that is in an exercise file but in no lesson's
refs is never seen by a learner. Whole exercise files no lesson points at are
listed separately.

    python scripts/check_unused_exercises.py [course ...] [--level b1] [--summary] [--strict]

--summary prints counts per course and level only. --strict exits 1 when
anything is unused (for a gate); without it the script only reports.
"""
import argparse
import glob
import json
import os
import sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LEVELS = ("a1", "a2", "b1", "b2", "c1")


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def courses():
    return sorted(d for d in os.listdir(os.path.join(ROOT, "content"))
                  if glob.glob(os.path.join(ROOT, "content", d, "lessons", "*", "*.json")))


def used_refs(course):
    """({exercise id}, {exercise file rel path}) named by the course's lessons."""
    ids, files = set(), set()
    for path in glob.glob(os.path.join(ROOT, "content", course, "lessons", "**", "*.json"), recursive=True):
        lesson = load(path) or {}
        for sec in lesson.get("sections", []) or []:
            if sec.get("type") != "exercise-group":
                continue
            if sec.get("ref"):
                files.add(sec["ref"].replace("\\", "/"))
            ids.update(sec.get("exerciseRefs") or [])
    return ids, files


def unused(course, level=None):
    """[(level, file rel path, exercise id, type)], [unreferenced file rel paths]."""
    ids, files = used_refs(course)
    rows, orphan_files = [], []
    for lv in (level,) if level else LEVELS:
        for path in sorted(glob.glob(os.path.join(ROOT, "content", course, "exercises", lv, "*.json"))):
            rel = os.path.relpath(path, os.path.join(ROOT, "content", course)).replace("\\", "/")
            data = load(path) or {}
            exs = data.get("exercises", []) if isinstance(data, dict) else []
            if rel not in files:
                orphan_files.append(rel)
            for ex in exs:
                if ex.get("id") and ex["id"] not in ids:
                    rows.append((lv, rel, ex["id"], ex.get("type", "?")))
    return rows, orphan_files


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("courses", nargs="*")
    ap.add_argument("--level", choices=LEVELS)
    ap.add_argument("--summary", action="store_true")
    ap.add_argument("--strict", action="store_true")
    args = ap.parse_args()
    total = 0
    for course in args.courses or courses():
        rows, orphan_files = unused(course, args.level)
        total += len(rows)
        if args.summary:
            per = defaultdict(int)
            for lv, *_ in rows:
                per[lv] += 1
            print(f"{course}: {len(rows)} unused exercise(s) "
                  f"({', '.join(f'{k} {v}' for k, v in sorted(per.items())) or 'none'}); "
                  f"{len(orphan_files)} file(s) no lesson uses")
            continue
        for f in orphan_files:
            print(f"{course}  file-unused  {f}")
        for lv, rel, eid, typ in rows:
            print(f"{course}  {lv}  {eid}  {typ}  ({rel})")
    if not args.summary:
        print(f"{total} unused exercise(s)")
    sys.exit(1 if args.strict and total else 0)


if __name__ == "__main__":
    main()
