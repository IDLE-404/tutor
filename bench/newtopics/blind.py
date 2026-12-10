"""Слепой файл для судьи: на каждую неверную запись три диагноза под метками A/B/C в случайном порядке.
python bench/newtopics/blind.py bench/newtopics/answers.jsonl bench/newtopics/newtopics.csv bench/newtopics/blind.md bench/newtopics/key.json"""
import csv
import json
import random
import sys

random.seed(7)
recs = [json.loads(line) for line in open(sys.argv[1], encoding="utf-8")]
rows = {r["id"]: r for r in csv.DictReader(open(sys.argv[2], encoding="utf-8"))}
by_id = {}
for r in recs:
    by_id.setdefault(r["id"], {})[r["arm"]] = r
md, key = [], {}
for i, arms in by_id.items():
    row = rows[i]
    if row["is_correct"] == "true":
        continue
    order = list(arms)
    random.shuffle(order)
    key[i] = dict(zip("ABC", order))
    md.append(f"## Запись {i} ({row['language']})\nЗадача: {row['task']}\nВерный ответ: {row['correct_answer']}. "
              f"Ответ ученика: {row['student_answer']}.\nНастоящая ошибка ученика: {row['error']}\n")
    for label, arm in key[i].items():
        a = arms[arm]["answer"]
        md.append(f"{label}. Диагноз: {a['diagnosis']}\n   Шаги: {' | '.join(a['hint_steps'])}\n   Вопрос: {a['check_question']}\n")
open(sys.argv[3], "w", encoding="utf-8").write("\n".join(md))
json.dump(key, open(sys.argv[4], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(key), "записей")
