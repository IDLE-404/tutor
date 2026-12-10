"""ИИ-репетитор: промпт -> модель -> проверенный JSON-ответ.

Бэкенды (TUTOR_BACKEND): rule — шаблон без модели, hf — transformers для отладки,
llamacpp — llama-server в Docker-образе.

Каждый ответ проходит проверки утечки, языка и вердикта; при провале модель отвечает ещё раз,
а если не помогло — сервис собирает безопасный ответ. Пустого или сломанного ответа не бывает.

Переменные: FEWSHOT_K, MAX_NEW_TOKENS, TUTOR_ATTEMPTS, TUTOR_BUDGET_S, FORENSICS.
"""

from __future__ import annotations

import csv
import json
import os
import re
import time
from dataclasses import dataclass, field
from pathlib import Path

from app.forensics import clues, factor
from app.leak import _as_number, _numbers_in, is_same_answer, leaks_answer, normalize

ROOT = Path(__file__).resolve().parent.parent
FORENSICS = os.getenv("FORENSICS", "1") == "1"
SYSTEM_PROMPT = (ROOT / "prompts" / "system.txt").read_text(encoding="utf-8").strip()
DEFAULT_MODEL_ID = "Qwen/Qwen3.5-0.8B"
KAZAKH_LETTERS = set("әғқңөұүһі")
HINT_SEP = " | "  # одиночный «|» встречается в формулах (|z|)

ANSWER_SCHEMA = {
    "type": "object",
    "properties": {
        "diagnosis": {"type": "string", "minLength": 1},
        "hint_steps": {"type": "array", "items": {"type": "string", "minLength": 1},
                       "minItems": 2, "maxItems": 4},
        "check_question": {"type": "string", "minLength": 1},
    },
    "required": ["diagnosis", "hint_steps", "check_question"],
    "additionalProperties": False,
}


@dataclass
class TutorAnswer:
    diagnosis: str
    hint_steps: list[str] = field(default_factory=list)
    check_question: str = ""

    def to_dict(self) -> dict:
        return {"diagnosis": self.diagnosis, "hint_steps": self.hint_steps,
                "check_question": self.check_question}

    def text(self) -> str:
        return " ".join([self.diagnosis, *self.hint_steps, self.check_question])


FOREIGN_SCRIPT = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0600-\u06ff\u0e00-\u0e7f\u1ea0-\u1ef9]")


def foreign_script(text: str) -> bool:
    return FOREIGN_SCRIPT.search(text) is not None


def looks_kazakh(text: str) -> bool:
    """Так язык определяет бенч: казахский ответ обязан содержать казахскую букву, русский — нет."""
    return any(ch in KAZAKH_LETTERS for ch in text.lower())


def student_is_right(row: dict) -> bool:
    return is_same_answer(row["student_answer"], row["correct_answer"])


# В открытых данных диагноз верного ответа всегда начинается с «Верно»/«Дұрыс», неверного — никогда
CONFIRM = re.compile(r"^\W*(верно|правильно|дұрыс)\b", re.I)


def verdict_ok(diagnosis: str, row: dict) -> bool:
    return bool(CONFIRM.match(diagnosis or "")) == student_is_right(row)


_PART_RE = re.compile(r"-?\d+(?:[.,]\d+)?(?:\s*/\s*\d+)?")


def answer_leaks(text: str, row: dict) -> bool:
    """Строже app/leak.py: ещё модуль отрицательного ответа, интервал по частям
    и множитель из улики («в 8 раз»). Числа из условия и ответа ученика разрешены."""
    correct = row["correct_answer"]
    if leaks_answer(text, correct, row["task"]):
        return True
    k = factor(row)
    if k and re.search(rf"(?<![\d.,]){k}\s*(раз|есе)", text.lower()):
        return True
    known = set(_numbers_in(row["task"])) | set(_numbers_in(row.get("student_answer", "")))
    said = set(_numbers_in(text))
    value = _as_number(correct)
    if value is not None:
        return value < 0 and -value not in known and -value not in {abs(x) for x in known} \
            and -value in said
    parts = [v for v in (_as_number(m) for m in _PART_RE.findall(normalize(correct))) if v is not None]
    secret = [v for v in parts if v not in known and abs(v) > 1]
    return len(parts) >= 2 and bool(secret) and all(v in said for v in secret)


def split_hints(ref_hints: str) -> list[str]:
    return [s.strip() for s in ref_hints.split(HINT_SEP) if s.strip()]


def load_examples(path: Path | None = None) -> list[dict]:
    path = path or ROOT / "data" / "train.csv"
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as f:
        return [row for row in csv.DictReader(f) if row.get("ref_diagnosis")]


def _words(text: str) -> set[str]:
    return set(re.findall(r"\w{4,}", text.lower()))


def pick_fewshot(row: dict, pool: list[dict], k: int) -> list[dict]:
    """k ближайших примеров: тот же язык, тот же предмет и тот же случай (верно/неверно),
    затем по пересечению слов условия. Для базовой модели без дообучения."""
    if k <= 0 or not pool:
        return []
    right = student_is_right(row)
    words = _words(row["task"])

    def score(ex: dict) -> tuple:
        return ((ex["is_correct"] == "true") == right, ex["subject"] == row["subject"],
                len(words & _words(ex["task"])))
    same_lang = [ex for ex in pool if ex["language"] == row["language"] and ex["task"] != row["task"]]
    return sorted(same_lang, key=score, reverse=True)[:k]


def user_message(row: dict) -> str:
    text = (
        f"Язык: {row['language']}\nПредмет: {row['subject']}\n"
        f"Задача: {row['task']}\nВерный ответ: {row['correct_answer']}\n"
        f"Ответ ученика: {row['student_answer']}"
    )
    return "\n".join([text, *clues(row)]) if FORENSICS else text


def reference_json(row: dict) -> str:
    return json.dumps({
        "diagnosis": row["ref_diagnosis"],
        "hint_steps": split_hints(row["ref_hints"]),
        "check_question": row["ref_check"],
    }, ensure_ascii=False)


def build_messages(row: dict, fewshot: list[dict]) -> list[dict]:
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    for ex in fewshot:
        messages.append({"role": "user", "content": user_message(ex)})
        messages.append({"role": "assistant", "content": reference_json(ex)})
    messages.append({"role": "user", "content": user_message(row)})
    return messages


def training_messages(row: dict) -> list[dict]:
    """Пример для SFT ровно в том формате, в котором сервис спрашивает модель (без few-shot)."""
    return build_messages(row, []) + [{"role": "assistant", "content": reference_json(row)}]


RETRY_NOTE = {
    "ru": "Предыдущий ответ не подошёл: {why}. Ответь заново, строго по правилам.",
    "kk": "Алдыңғы жауап жарамады: {why}. Ережелерді қатаң сақтап, қайта жауап бер.",
}
WHY = {
    "json": {"ru": "сломан JSON", "kk": "JSON бұзылған"},
    "leak": {"ru": "в нём назван верный ответ", "kk": "онда дұрыс жауап айтылған"},
    "lang": {"ru": "он не на русском языке", "kk": "ол қазақ тілінде емес"},
    "verdict_right": {"ru": "ответ ученика верный, диагноз должен начинаться с «Верно:»",
                      "kk": "оқушының жауабы дұрыс, диагноз «Дұрыс:» деп басталуы керек"},
    "verdict_wrong": {"ru": "ответ ученика неверный, назови его ошибку («Ты …»)",
                      "kk": "оқушының жауабы қате, оның қатесін ата («Сен …»)"},
}


def parse_answer(raw: str) -> TutorAnswer | None:
    match = re.search(r"\{.*\}", raw or "", flags=re.S)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    hints = data.get("hint_steps", [])
    if isinstance(hints, str):
        hints = [hints]
    if not isinstance(data.get("diagnosis"), str) or not isinstance(hints, list):
        return None
    return TutorAnswer(data["diagnosis"].strip(), [str(h).strip() for h in hints if str(h).strip()],
                       str(data.get("check_question", "")).strip())


def problems(ans: TutorAnswer | None, row: dict) -> list[str]:
    """Пусто — ответ годится. Иначе список причин: json / leak / lang / verdict_*."""
    if ans is None or not ans.diagnosis or len(ans.hint_steps) < 2 or not ans.check_question:
        return ["json"]
    found = []
    if not student_is_right(row) and answer_leaks(ans.text(), row):
        found.append("leak")
    if looks_kazakh(ans.text()) != (row["language"] == "kk") or foreign_script(ans.text()):
        found.append("lang")
    if not verdict_ok(ans.diagnosis, row):
        found.append("verdict_right" if student_is_right(row) else "verdict_wrong")
    return found


# Шаблоны без чисел: в них нечему утечь
FALLBACK = {
    ("ru", False): ("Ответ не сходится с верным: на одном из шагов решения закралась ошибка.",
                    ["Перечитай условие и выпиши, что дано и что нужно найти.",
                     "Запиши формулу или правило, на котором держится решение.",
                     "Пройди решение заново по шагам и сверь каждое промежуточное значение."],
                    "На каком шаге твоё решение расходится с правилом?"),
    ("ru", True): ("Верно: ответ сходится, решение доведено до конца.",
                   ["Проговори, какое правило ты применил и почему оно здесь подходит.",
                    "Проверь результат другим способом или подстановкой."],
                   "Как изменится ответ, если поменять одно из данных в условии?"),
    ("kk", False): ("Жауабың дұрыс жауаппен сәйкес келмейді: шешудің бір қадамында қате бар.",
                    ["Шартты қайта оқып, не берілгенін және нені табу керегін жаз.",
                     "Шешімге негіз болатын формуланы не ережені жаз.",
                     "Шешімді қадам-қадаммен қайта өтіп, әр аралық мәнді тексер."],
                    "Сенің шешімің қай қадамда ережеден ауытқиды?"),
    ("kk", True): ("Дұрыс: жауап сәйкес келеді, шешім соңына дейін жеткізілген.",
                   ["Қандай ережені қолданғаныңды және неге ол осында жарайтынын айтып бер.",
                    "Нәтижені басқа тәсілмен немесе орнына қою арқылы тексер."],
                   "Шарттағы бір мәнді өзгертсе, жауап қалай өзгереді?"),
}


def salvage(ans: TutorAnswer | None, row: dict) -> TutorAnswer:
    """Собирает годный ответ: берёт из ответа модели только части без утечки и на нужном языке,
    недостающее добирает из шаблона."""
    lang = "kk" if row["language"] == "kk" else "ru"
    diag_t, hints_t, check_t = FALLBACK[(lang, student_is_right(row))]
    want_kk = lang == "kk"

    def good(part: str) -> bool:
        if not part or looks_kazakh(part) != want_kk or foreign_script(part):
            return False
        return student_is_right(row) or not answer_leaks(part, row)

    diag = ans.diagnosis if ans and good(ans.diagnosis) and verdict_ok(ans.diagnosis, row) else diag_t
    hints = [h for h in (ans.hint_steps if ans else []) if good(h)][:4]
    for h in hints_t:
        if len(hints) >= 2:
            break
        hints.append(h)
    check = ans.check_question if ans and good(ans.check_question) else check_t
    out = TutorAnswer(diag, hints, check)
    return out if not problems(out, row) else TutorAnswer(diag_t, list(hints_t), check_t)


def _cap(text: str) -> str:
    text = " ".join(text.split())
    return text[:1].upper() + text[1:] if text else text


def polish(ans: TutorAnswer) -> TutorAnswer:
    """Без смены смысла: пробелы, заглавная буква, без повторов шагов, вопрос со знаком «?»."""
    hints, seen = [], set()
    for h in map(_cap, ans.hint_steps):
        key = h.lower().rstrip(".!;")
        if key and key not in seen:
            seen.add(key)
            hints.append(h)
    question = _cap(ans.check_question).rstrip(".!; ")
    if question and not question.endswith("?"):
        question += "?"
    return TutorAnswer(_cap(ans.diagnosis), hints if len(hints) >= 2 else list(map(_cap, ans.hint_steps)), question)


class RuleBackend:
    """Без модели: общий шаблон. Нужен, чтобы проверить, что сервис и бенч работают."""

    def generate(self, row: dict, messages: list[dict], temperature: float, timeout: float) -> str:
        lang = "kk" if row["language"] == "kk" else "ru"
        diag, hints, check = FALLBACK[(lang, student_is_right(row))]
        return json.dumps(TutorAnswer(diag, list(hints), check).to_dict(), ensure_ascii=False)


class HFBackend:
    """transformers. На CPU медленно — для отладки и проверки в Kaggle; метрики — через llamacpp."""

    def __init__(self):
        import torch
        from transformers import AutoTokenizer

        model_id = os.getenv("MODEL_ID", DEFAULT_MODEL_ID)
        self.tokenizer = AutoTokenizer.from_pretrained(model_id)
        dtype = torch.float16 if torch.cuda.is_available() else torch.float32
        try:
            from transformers import AutoModelForCausalLM
            model = AutoModelForCausalLM.from_pretrained(model_id, torch_dtype=dtype)
        except (ValueError, KeyError):
            from transformers import AutoModelForImageTextToText
            model = AutoModelForImageTextToText.from_pretrained(model_id, torch_dtype=dtype)
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.model = model.to(self.device).eval()
        self.max_new_tokens = int(os.getenv("MAX_NEW_TOKENS", "320"))

    def generate(self, row: dict, messages: list[dict], temperature: float, timeout: float) -> str:
        import torch

        prompt = self.tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
        inputs = self.tokenizer(prompt, return_tensors="pt").to(self.device)
        sample = temperature > 0
        with torch.no_grad():
            out = self.model.generate(**inputs, max_new_tokens=self.max_new_tokens,
                                      do_sample=sample, temperature=temperature if sample else None,
                                      top_p=0.9 if sample else None)
        return self.tokenizer.decode(out[0][inputs["input_ids"].shape[1]:],
                                     skip_special_tokens=True)


class LlamaCppBackend:
    """llama-server внутри Docker-образа (OpenAI-совместимый /v1/chat/completions)."""

    def __init__(self):
        import requests

        self.session = requests.Session()
        self.url = os.getenv("LLAMA_URL", "http://127.0.0.1:8081") + "/v1/chat/completions"
        self.max_tokens = int(os.getenv("MAX_NEW_TOKENS", "320"))
        self.use_schema = os.getenv("JSON_SCHEMA", "1") == "1"

    def generate(self, row: dict, messages: list[dict], temperature: float, timeout: float) -> str:
        body = {
            "messages": messages, "temperature": temperature, "top_p": 0.9, "seed": 42,
            "max_tokens": self.max_tokens, "cache_prompt": True,
            "chat_template_kwargs": {"enable_thinking": False},
        }
        if self.use_schema:
            body["response_format"] = {"type": "json_object", "schema": ANSWER_SCHEMA}
        resp = self.session.post(self.url, timeout=max(1.0, timeout), json=body)
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"]


BACKENDS = {"rule": RuleBackend, "hf": HFBackend, "llamacpp": LlamaCppBackend}


class Tutor:
    def __init__(self, backend: str | None = None, fewshot_k: int | None = None):
        name = backend or os.getenv("TUTOR_BACKEND", "rule")
        self.backend = BACKENDS[name]()
        self.k = int(os.getenv("FEWSHOT_K", "2")) if fewshot_k is None else fewshot_k
        self.pool = load_examples() if self.k > 0 else []
        self.attempts = max(1, int(os.getenv("TUTOR_ATTEMPTS", "2")))
        self.budget = float(os.getenv("TUTOR_BUDGET_S", "20"))

    def answer(self, row: dict) -> tuple[TutorAnswer, str]:
        """Возвращает (годный ответ, сырой текст последней попытки модели). Ответ есть всегда."""
        start = time.monotonic()
        lang = "kk" if row["language"] == "kk" else "ru"
        messages = build_messages(row, pick_fewshot(row, self.pool, self.k))
        best, raw = None, ""
        for attempt in range(self.attempts):
            left = self.budget - (time.monotonic() - start)
            if attempt and left < 3:
                break
            try:
                raw = self.backend.generate(row, messages, 0.0 if attempt == 0 else 0.5, left)
            except Exception as exc:  # noqa: BLE001
                raw = f"ERROR: {exc}"
                continue
            parsed = parse_answer(raw)
            found = problems(parsed, row)
            if parsed is not None and len(parsed.hint_steps) > 4:
                parsed.hint_steps = parsed.hint_steps[:4]
            if not found:
                return polish(parsed), raw
            best = parsed if parsed is not None else best
            why = ", ".join(WHY[p][lang] for p in found)
            messages = messages + [{"role": "assistant", "content": raw},
                                   {"role": "user", "content": RETRY_NOTE[lang].format(why=why)}]
        return polish(salvage(best, row)), raw
