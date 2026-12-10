"""A/B улик на новых темах: full (как в образе), verdict (без строки «Улика»), off (FORENSICS=0).
Из корня репо при запущенном llama-server: python bench/newtopics/ab.py bench/newtopics/newtopics.csv bench/newtopics/answers.jsonl"""
import csv
import json
import os
import sys
import time

sys.path.insert(0, ".")
os.environ.setdefault("TUTOR_BACKEND", "llamacpp")
os.environ.setdefault("FEWSHOT_K", "0")

import app.tutor as tutor
from app.forensics import clues as full_clues

ARMS = {
    "full": (True, full_clues),
    "verdict": (True, lambda row: full_clues(row)[:1]),
    "off": (False, full_clues),
}

rows = list(csv.DictReader(open(sys.argv[1], encoding="utf-8")))
out = open(sys.argv[2], "w", encoding="utf-8")
t = tutor.Tutor(backend="llamacpp", fewshot_k=0)
calls = []
orig = t.backend.generate


def counted(*a, **k):
    calls.append(1)
    return orig(*a, **k)


t.backend.generate = counted
for arm, (on, fn) in ARMS.items():
    tutor.FORENSICS, tutor.clues = on, fn
    for row in rows:
        calls.clear()
        start = time.monotonic()
        ans, raw = t.answer(row)
        dt = time.monotonic() - start
        first_ok = len(calls) == 1 and not tutor.problems(tutor.parse_answer(raw), row)
        rec = dict(arm=arm, id=row["id"], language=row["language"], topic=row["topic"],
                   correct=row["correct_answer"], student=row["student_answer"],
                   clue=full_clues(row)[1:] if row["is_correct"] == "false" else [],
                   answer=ans.to_dict(), calls=len(calls), first_ok=first_ok,
                   problems=tutor.problems(ans, row), seconds=round(dt, 2))
        out.write(json.dumps(rec, ensure_ascii=False) + "\n")
        out.flush()
        print(arm, row["id"], len(calls), rec["problems"], round(dt, 1), flush=True)
