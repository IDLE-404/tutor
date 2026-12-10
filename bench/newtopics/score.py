"""Снимает слепоту: python bench/newtopics/score.py bench/newtopics/key.json bench/newtopics/judge_*.json"""
import json
import sys

key = json.load(open(sys.argv[1], encoding="utf-8"))
judges = [json.load(open(p, encoding="utf-8")) for p in sys.argv[2:]]
for path, j in zip(sys.argv[2:], judges):
    tot = {}
    for rid, labels in key.items():
        for label, arm in labels.items():
            s, g = j[rid][label]
            t = tot.setdefault(arm, [0, 0, 0, 0])
            t[0] += s
            t[1] += s == 2
            t[2] += g
            t[3] += 1
    print(path)
    for arm in ("full", "verdict", "off"):
        s, right, garbled, n = tot[arm]
        print(f"  {arm:8} баллы {s}/{2 * n}  верный диагноз {right}/{n}  ломаный текст {garbled}/{n}")
if len(judges) == 2:
    same = sum(judges[0][r][l][0] == judges[1][r][l][0] for r in key for l in key[r])
    print("совпадение оценок судей:", same, "из", sum(len(v) for v in key.values()))
