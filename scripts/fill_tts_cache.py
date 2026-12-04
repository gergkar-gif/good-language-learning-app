"""Fill the TTS worker's R2 cache with every clip the lessons ask for (ROADMAP 159).

Free tier only (user, 2026-12-04): the worker's own daily character caps stay
the hard limit, so Google is never billed beyond what the caps allow. A clip
already in R2 is served before the cap is counted, so replaying one costs no
Google characters; the script still skips clips it has seen filled (in
imports/tts-fill/done.txt) to stay well inside the Workers free plan's
daily request limit.

Clip lists come from the lesson walk, which records the exact request body
the app sends (engine/tts.js), so the worker computes the same R2 key a
learner's request will:

    python scripts/dev-server.py 8131 &
    node scripts/walk_lessons.js hu a1 --tts-log imports/tts-fill/clips/hu-a1.jsonl

Then, once a day (each run stops at --max-chars of new synthesis, or at the
worker's 429 when its cap is reached):

    python scripts/fill_tts_cache.py [--max-chars 28000] [--dry-run]

Order: A1 first across courses, then A2, ... so the lessons most learners
reach are filled first. Commit imports/tts-fill/done.txt after each run.
"""
import argparse
import glob
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILL = os.path.join(ROOT, "imports", "tts-fill")
DONE = os.path.join(FILL, "done.txt")
ENDPOINT = "https://parlour-tts.gergkar.workers.dev/synthesize"
ORIGIN = "https://parlour.me.uk"
LEVELS = ["a1", "a2", "b1", "b2", "c1"]


def clip_id(payload):
    body = {k: v for k, v in payload.items() if k != "stem"}
    return hashlib.sha1(json.dumps(body, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()[:16]


def load_clips():
    files = glob.glob(os.path.join(FILL, "clips", "*.jsonl"))
    lvl = lambda f: LEVELS.index(os.path.basename(f).rsplit("-", 1)[1][:2]) if os.path.basename(f).rsplit("-", 1)[1][:2] in LEVELS else 9
    clips, seen = [], set()
    for f in sorted(files, key=lambda f: (lvl(f), f)):
        for line in open(f, encoding="utf-8"):
            if not line.strip():
                continue
            p = json.loads(line)
            cid = clip_id(p)
            if cid in seen:
                continue
            seen.add(cid)
            clips.append((cid, {k: v for k, v in p.items() if k != "stem"}))
    return clips


def post(payload):
    req = urllib.request.Request(ENDPOINT, data=json.dumps(payload).encode("utf-8"), method="POST",
                                 headers={"Content-Type": "application/json", "Origin": ORIGIN})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read())
        except Exception:
            return e.code, {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-chars", type=int, default=28000,
                    help="stop after this many characters of new synthesis (the worker's daily cap is 30000)")
    ap.add_argument("--dry-run", action="store_true", help="only report what is left")
    a = ap.parse_args()

    clips = load_clips()
    done = set(open(DONE).read().split()) if os.path.exists(DONE) else set()
    todo = [(cid, p) for cid, p in clips if cid not in done]
    left = sum(len(p.get("text", "")) for _, p in todo)
    print(f"{len(clips)} clips, {len(clips) - len(todo)} filled, {len(todo)} left ({left} characters at most;"
          f" clips already in R2 from learners cost nothing)")
    if a.dry_run or not todo:
        return 0

    spent = hits = new = 0
    with open(DONE, "a") as out:
        for cid, p in todo:
            n = len(p.get("text", ""))
            if spent + n > a.max_chars:
                break
            status, body = post(p)
            if status == 429:
                print(f"worker cap reached ({body.get('code')}); stopping")
                break
            if status != 200 or not body.get("audioContent"):
                print(f"  {status} {body.get('error', '')[:80]}: {p.get('text', '')[:40]!r}")
                time.sleep(1)
                continue
            if body.get("cached"):
                hits += 1
            else:
                new += 1
                spent += n
            out.write(cid + "\n")
            out.flush()
    print(f"this run: {new} synthesised ({spent} characters), {hits} already cached")
    return 0


if __name__ == "__main__":
    sys.exit(main())
