"""Бэкенд демо-сайта «Жол»: история разборов + прокси к сервису репетитора.

Запуск (из корня репозитория хакатона или из папки web/):
    python web/backend/server.py                 # :8100, репетитор на http://localhost:8000
    TUTOR_URL=http://host:8000 python web/backend/server.py --port 8100

Почему отдельный процесс, а не новые ручки в app/server.py:
официальный образ запускается с --read-only и проверяется только по POST /tutor,
а истории нужен файл базы. Поэтому образ решения не трогаем, а сайт ходит сюда.

Только стандартная библиотека Python 3.10+: ставить ничего не нужно.
Проверка ответа и утечек — та же логика, что в app/leak.py (берётся из репозитория,
если web/ лежит внутри него, иначе из копии leak_fallback.py).

API (всё под /api):
    GET    /api/health                  {"ok": true, "tutor": bool}
    GET    /api/chats                   список разборов, новые сверху
    POST   /api/chats                   {subject, language, task, correct_answer, student_answer}
    GET    /api/chats/<id>              разбор целиком
    POST   /api/chats/<id>/answers      {student_answer} — повторная попытка ученика
    POST   /api/chats/<id>/retry        повторить последний неудачный запрос к модели
    DELETE /api/chats/<id>
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent  # web/backend -> web -> корень репозитория
sys.path.insert(0, str(REPO))
try:
    from app.leak import _NUM_RE, _as_number, is_same_answer, leaks_answer, normalize  # type: ignore
    LEAK_SOURCE = "app/leak.py"
except ImportError:  # web/ лежит отдельно от репозитория
    sys.path.insert(0, str(HERE))
    from leak_fallback import _NUM_RE, _as_number, is_same_answer, leaks_answer, normalize  # type: ignore
    LEAK_SOURCE = "backend/leak_fallback.py"

TUTOR_URL = os.getenv("TUTOR_URL", "http://localhost:8000").rstrip("/")
TUTOR_TIMEOUT = float(os.getenv("TUTOR_TIMEOUT", "45"))
DB_PATH = Path(os.getenv("ZHOL_DB", HERE / "zhol.sqlite3"))
SUBJECTS = {"math", "physics", "chemistry", "informatics"}
LANGS = {"ru", "kk"}
_db_lock = threading.Lock()


# ---------------------------------------------------------------- база

def db() -> sqlite3.Connection:
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    return con


def init_db() -> None:
    with db() as con:
        con.executescript(
            """
            CREATE TABLE IF NOT EXISTS chats (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                subject TEXT NOT NULL,
                language TEXT NOT NULL,
                task TEXT NOT NULL,
                correct_answer TEXT NOT NULL,
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
                role TEXT NOT NULL,          -- user | tutor
                payload TEXT NOT NULL,       -- JSON
                created_at REAL NOT NULL
            );
            CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat_id, id);
            """
        )


def title_of(task: str) -> str:
    """Название разбора — первая строка условия в одну строку."""
    line = re.sub(r"\s+", " ", task.strip().splitlines()[0] if task.strip() else "")
    return line[:90] + ("…" if len(line) > 90 else "")


# ---------------------------------------------------------------- репетитор

def mask_leak(text: str, correct: str, task: str) -> str:
    """Страховка поверх фильтра в сервисе: число, совпавшее с верным ответом, закрываем."""
    if not text or not leaks_answer(text, correct, task):
        return text
    target = _as_number(correct)
    if target is None:
        return re.sub(re.escape(correct.strip()), "•••", text, flags=re.IGNORECASE)
    task_nums = {_as_number(m.group(0)) for m in _NUM_RE.finditer(normalize(task))}

    def repl(m: re.Match) -> str:
        value = _as_number(m.group(0))
        if value is not None and value == target and value not in task_nums:
            return "•••"
        return m.group(0)

    return re.sub(r"[-−]?\d+(?:[.,]\d+)?(?:\s*/\s*\d+)?", repl, text)


def ask_tutor(chat: dict, student_answer: str, retry: bool) -> dict:
    """Один запрос к POST /tutor. Возвращает сообщение репетитора для истории."""
    body = {
        "subject": chat["subject"],
        "language": chat["language"],
        "task": chat["task"],
        "correct_answer": chat["correct_answer"],
        "student_answer": student_answer,
    }
    student_correct = is_same_answer(student_answer, chat["correct_answer"])
    msg: dict = {
        "student_answer": student_answer,
        "student_correct": student_correct,
        "verdict": ("right" if student_correct else "wrong") if retry else None,
    }
    started = time.perf_counter()
    req = urllib.request.Request(
        f"{TUTOR_URL}/tutor", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=TUTOR_TIMEOUT) as res:
            data = json.loads(res.read().decode("utf-8"))
    except TimeoutError:
        return {**msg, "status": "error", "error": "timeout"}
    except urllib.error.HTTPError as e:
        return {**msg, "status": "error", "error": "offline" if e.code >= 502 else "http"}
    except (urllib.error.URLError, ConnectionError, OSError) as e:
        is_timeout = "timed out" in str(e)
        return {**msg, "status": "error", "error": "timeout" if is_timeout else "offline"}
    except json.JSONDecodeError:
        return {**msg, "status": "error", "error": "empty"}

    answer = {
        "diagnosis": str(data.get("diagnosis") or ""),
        "hint_steps": [str(s) for s in (data.get("hint_steps") or []) if str(s).strip()],
        "check_question": str(data.get("check_question") or ""),
    }
    if not answer["diagnosis"] and not answer["hint_steps"]:
        return {**msg, "status": "error", "error": "empty"}
    clean = {
        "diagnosis": mask_leak(answer["diagnosis"], chat["correct_answer"], chat["task"]),
        "hint_steps": [mask_leak(s, chat["correct_answer"], chat["task"]) for s in answer["hint_steps"]],
        "check_question": mask_leak(answer["check_question"], chat["correct_answer"], chat["task"]),
    }
    return {**msg, "status": "done", "answer": clean, "ms": round((time.perf_counter() - started) * 1000)}


def tutor_alive() -> bool:
    try:
        with urllib.request.urlopen(f"{TUTOR_URL}/health", timeout=3) as res:
            return res.status == 200
    except Exception:
        return False


# ---------------------------------------------------------------- данные

def load_chat(chat_id: str) -> dict | None:
    with db() as con:
        row = con.execute("SELECT * FROM chats WHERE id = ?", (chat_id,)).fetchone()
        if not row:
            return None
        msgs = con.execute(
            "SELECT id, role, payload, created_at FROM messages WHERE chat_id = ? ORDER BY id", (chat_id,)
        ).fetchall()
    chat = dict(row)
    chat["messages"] = [{"id": m["id"], "role": m["role"], **json.loads(m["payload"])} for m in msgs]
    chat["solved"] = any(m["role"] == "tutor" and m.get("student_correct") for m in chat["messages"])
    return chat


def add_message(chat_id: str, role: str, payload: dict) -> None:
    now = time.time()
    with _db_lock, db() as con:
        con.execute(
            "INSERT INTO messages (chat_id, role, payload, created_at) VALUES (?, ?, ?, ?)",
            (chat_id, role, json.dumps(payload, ensure_ascii=False), now),
        )
        con.execute("UPDATE chats SET updated_at = ? WHERE id = ?", (now, chat_id))


def list_chats() -> list[dict]:
    with db() as con:
        rows = con.execute(
            """SELECT c.id, c.title, c.subject, c.language, c.updated_at,
                      EXISTS (SELECT 1 FROM messages m WHERE m.chat_id = c.id AND m.role = 'tutor'
                              AND json_extract(m.payload, '$.student_correct') = 1) AS solved
               FROM chats c ORDER BY c.updated_at DESC LIMIT 200"""
        ).fetchall()
    return [{**dict(r), "solved": bool(r["solved"])} for r in rows]


# ---------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    server_version = "zhol-backend/1"

    def log_message(self, fmt: str, *args) -> None:  # тише, чем по умолчанию
        sys.stderr.write("%s %s\n" % (self.command, self.path))

    def send_json(self, status: int, data) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        # для случая, когда сайт раздаётся с другого адреса (VITE_ZHOL_API)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(raw)

    def read_json(self) -> dict:
        size = int(self.headers.get("Content-Length") or 0)
        if size > 64_000:
            raise ValueError("body too large")
        data = json.loads(self.rfile.read(size) or b"{}")
        if not isinstance(data, dict):
            raise ValueError("object expected")
        return data

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def route(self) -> tuple[str, list[str]]:
        path = self.path.split("?", 1)[0].rstrip("/")
        parts = [p for p in path.split("/") if p]
        if parts[:1] != ["api"]:
            return "", []
        return "/".join(parts[1:2]), parts[2:]

    def do_GET(self) -> None:
        name, rest = self.route()
        if name == "health" and not rest:
            return self.send_json(200, {"ok": True, "tutor": tutor_alive(), "leak": LEAK_SOURCE})
        if name == "chats" and not rest:
            return self.send_json(200, list_chats())
        if name == "chats" and len(rest) == 1:
            chat = load_chat(rest[0])
            return self.send_json(200, chat) if chat else self.send_json(404, {"error": "not found"})
        self.send_json(404, {"error": "not found"})

    def do_DELETE(self) -> None:
        name, rest = self.route()
        if name == "chats" and len(rest) == 1:
            with _db_lock, db() as con:
                con.execute("DELETE FROM messages WHERE chat_id = ?", (rest[0],))
                con.execute("DELETE FROM chats WHERE id = ?", (rest[0],))
            return self.send_json(200, {"ok": True})
        self.send_json(404, {"error": "not found"})

    def do_POST(self) -> None:
        name, rest = self.route()
        try:
            body = self.read_json()
        except (ValueError, json.JSONDecodeError):
            return self.send_json(400, {"error": "bad json"})

        if name == "chats" and not rest:
            fields = {k: str(body.get(k, "")).strip() for k in ("subject", "language", "task", "correct_answer", "student_answer")}
            if not fields["task"] or not fields["correct_answer"] or not fields["student_answer"]:
                return self.send_json(400, {"error": "task, correct_answer and student_answer are required"})
            if fields["subject"] not in SUBJECTS or fields["language"] not in LANGS:
                return self.send_json(400, {"error": "bad subject or language"})
            chat_id = uuid.uuid4().hex[:12]
            now = time.time()
            with _db_lock, db() as con:
                con.execute(
                    "INSERT INTO chats VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (chat_id, title_of(fields["task"]), fields["subject"], fields["language"],
                     fields["task"], fields["correct_answer"], now, now),
                )
            add_message(chat_id, "user", {"student_answer": fields["student_answer"], "retry": False})
            chat = load_chat(chat_id)
            add_message(chat_id, "tutor", ask_tutor(chat, fields["student_answer"], retry=False))
            return self.send_json(200, load_chat(chat_id))

        if name == "chats" and len(rest) == 2 and rest[1] in ("answers", "retry"):
            chat = load_chat(rest[0])
            if not chat:
                return self.send_json(404, {"error": "not found"})
            if rest[1] == "answers":
                answer = str(body.get("student_answer", "")).strip()
                if not answer:
                    return self.send_json(400, {"error": "student_answer is required"})
                add_message(chat["id"], "user", {"student_answer": answer, "retry": True})
                add_message(chat["id"], "tutor", ask_tutor(chat, answer, retry=True))
                return self.send_json(200, load_chat(chat["id"]))
            # retry: перезапрашиваем последний ответ репетитора, если он упал
            last = chat["messages"][-1] if chat["messages"] else None
            if not last or last["role"] != "tutor" or last.get("status") != "error":
                return self.send_json(409, {"error": "nothing to retry"})
            fresh = ask_tutor(chat, last["student_answer"], retry=last.get("verdict") is not None)
            with _db_lock, db() as con:
                con.execute("UPDATE messages SET payload = ? WHERE id = ?", (json.dumps(fresh, ensure_ascii=False), last["id"]))
            return self.send_json(200, load_chat(chat["id"]))

        self.send_json(404, {"error": "not found"})


def main() -> None:
    parser = argparse.ArgumentParser(description="Zhol demo backend")
    parser.add_argument("--host", default=os.getenv("ZHOL_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.getenv("ZHOL_PORT", "8100")))
    args = parser.parse_args()
    init_db()
    print(f"[zhol] backend on http://{args.host}:{args.port}  tutor={TUTOR_URL}  db={DB_PATH}  leak={LEAK_SOURCE}", flush=True)
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
