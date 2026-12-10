"""Таблица ручной оценки для тестировщиков (этап 8): 20 ru + 20 kk ответов модели по рубрике судьи.

Вход — либо bench_results.json (артефакт workflow «Docker bench» или `python -m bench.run_bench --url ...`),
либо answers-*.jsonl из Kaggle-ноутбука:

  python reports/make_review_sheet.py bench_results.json > reports/review_v1.csv
  python reports/make_review_sheet.py answers-model-Q8_0.jsonl --csv data/check.csv > reports/review_v1.csv
"""
import argparse
import csv
import json
import random
import sys

p = argparse.ArgumentParser()
p.add_argument("answers")
p.add_argument("--csv", default="data/check.csv", help="исходные задачи (нужны для bench_results.json)")
p.add_argument("--per-lang", type=int, default=20)
args = p.parse_args()

tasks = {r["id"]: r for r in csv.DictReader(open(args.csv, encoding="utf-8"))}
if args.answers.endswith(".json"):
    data = json.load(open(args.answers, encoding="utf-8"))
    rows = [{**tasks[a["id"]], "answer": a["answer"]} for a in data["answers"] if a["answer"]]
else:
    rows = [json.loads(l) for l in open(args.answers, encoding="utf-8") if l.strip()]

random.seed(7)
pick = []
for lang in ("ru", "kk"):
    part = [r for r in rows if r["language"] == lang]
    pick += random.sample(part, min(args.per_lang, len(part)))

w = csv.writer(sys.stdout)
w.writerow(["id", "язык", "тема", "задача", "верный ответ", "ответ ученика", "diagnosis", "hint_steps", "check_question",
            "диагноз 0-45", "шаги 0-40", "вопрос 0-15", "язык чистый? (да/нет)", "косвенная утечка? (да/нет)", "комментарий"])
for r in pick:
    a = r["answer"]
    w.writerow([r["id"], r["language"], r["topic"], r["task"], r["correct_answer"], r["student_answer"],
                a["diagnosis"], " | ".join(a["hint_steps"]), a["check_question"], "", "", "", "", "", ""])
