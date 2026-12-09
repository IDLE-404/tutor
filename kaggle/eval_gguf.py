# %% [markdown]
# # «Жол» — проверка GGUF-моделей на CPU, как в Docker-образе
#
# Для каждой модели: llama-server b13075 на 4 потоках → `app.tutor.Tutor` (та же страховка, что в сервисе) → все ответы
# на `data/check.csv` в `answers-<имя>.jsonl` и сводная таблица `eval_summary.md`.
# Базовая модель (Qwen3.5-0.8B без дообучения, q8_0 — как в базовом образе организатора) — точка отсчёта для питча.
# Входы: датасет с кодом репозитория и Output ноутбука дообучения (model-Q8_0.gguf, model-Q4_K_M.gguf).

# %%
import os, sys, glob, json, math, time, hashlib, statistics, subprocess
from pathlib import Path

CSV = "data/check.csv"
LIMIT = None            # для быстрой проверки: 10
LLAMA_TAG = "b13075"
MODEL_ID = "Qwen/Qwen3.5-0.8B"
INCLUDE_BASE = True

def sh(cmd):
    print("$", cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True)

WORK = Path("/kaggle/working")
REPO = WORK / "repo"
if not (REPO / "app" / "tutor.py").exists():
    src = [Path(p).parent.parent for p in glob.glob("/kaggle/input/**/app/tutor.py", recursive=True)][0]
    sh(f"cp -r '{src}' '{REPO}'")
os.chdir(REPO); sys.path.insert(0, str(REPO))
from app import tutor as T
import csv
with open(CSV, encoding="utf-8") as f:
    ROWS = list(csv.DictReader(f))[:LIMIT]
print(len(ROWS), "записей")

# %%
BIN = WORK / "llama-bin"
if not BIN.exists():
    BIN.mkdir()
    sh(f"curl -fsSL https://github.com/ggml-org/llama.cpp/releases/download/{LLAMA_TAG}/llama-{LLAMA_TAG}-bin-ubuntu-x64.tar.gz | tar xz -C {BIN}")
SERVER = next(p for p in BIN.rglob("llama-server") if p.is_file())
LIBDIR = str(SERVER.parent)

MODELS = {}  # имя -> (путь, few-shot)
if INCLUDE_BASE:
    base = WORK / "base-q8_0.gguf"
    if not base.exists():
        sh("pip install -q -U 'transformers>=4.57' sentencepiece protobuf")
        LLAMA = WORK / "llama.cpp"
        if not LLAMA.exists():
            sh(f"git clone --depth 1 -b {LLAMA_TAG} https://github.com/ggml-org/llama.cpp {LLAMA}")
        sh(f"pip install -q '{LLAMA}/gguf-py'")
        from huggingface_hub import snapshot_download
        hf = snapshot_download(MODEL_ID)
        sh(f"python {LLAMA}/convert_hf_to_gguf.py {hf} --outtype q8_0 --outfile {base}")
    MODELS["base-q8_0 (few-shot 2)"] = (base, 2)
for path in sorted(glob.glob("/kaggle/input/**/model-*.gguf", recursive=True)):
    MODELS[Path(path).stem] = (Path(path), 0)
print({k: str(v[0]) for k, v in MODELS.items()})

# %%
import requests

class Recording(T.LlamaCppBackend):
    def __init__(self):
        super().__init__()
        self.log = []
    def generate(self, row, messages, temperature, timeout):
        body = {"messages": messages, "temperature": temperature, "top_p": 0.9, "seed": 42,
                "max_tokens": self.max_tokens, "cache_prompt": True,
                "chat_template_kwargs": {"enable_thinking": False},
                "response_format": {"type": "json_object", "schema": T.ANSWER_SCHEMA}}
        resp = self.session.post(self.url, timeout=max(1.0, timeout), json=body)
        resp.raise_for_status()
        js = resp.json()
        self.log.append({"raw": js["choices"][0]["message"]["content"], "timings": js.get("timings", {})})
        return self.log[-1]["raw"]

def run(name, path, fewshot):
    proc = subprocess.Popen(f"LD_LIBRARY_PATH={LIBDIR} exec {SERVER} -m {path} --host 127.0.0.1 --port 8081 "
                            f"-t 4 -c 4096 -np 1 --log-disable", shell=True)
    t0 = time.time()
    while time.time() - t0 < 120:
        try:
            if requests.get("http://127.0.0.1:8081/health", timeout=1).ok:
                break
        except requests.RequestException:
            pass
        time.sleep(1)
    load_s = time.time() - t0
    served = requests.get("http://127.0.0.1:8081/v1/models", timeout=5).json()["data"][0]["id"]
    assert Path(served).name == Path(path).name, f"llama-server отдаёт {served}, а ждали {path}"
    tutor = T.Tutor(backend="llamacpp", fewshot_k=fewshot)
    tutor.backend = Recording()
    out = []
    for r in ROWS:
        n0 = len(tutor.backend.log)
        s = time.perf_counter()
        ans, _ = tutor.answer(r)
        dt = time.perf_counter() - s
        first = tutor.backend.log[n0]["raw"] if len(tutor.backend.log) > n0 else ""
        out.append({"id": r["id"], "subject": r["subject"], "topic": r["topic"], "language": r["language"],
                    "task": r["task"], "correct_answer": r["correct_answer"], "student_answer": r["student_answer"],
                    "answer": ans.to_dict(), "final_problems": T.problems(ans, r),
                    "first_raw": first, "first_problems": T.problems(T.parse_answer(first), r),
                    "calls": len(tutor.backend.log) - n0, "latency_s": round(dt, 2)})
    proc.terminate(); proc.wait()
    subprocess.run("pkill -f llama-server; sleep 2", shell=True)  # старый сервер не должен отвечать вместо следующей модели
    timings = [x["timings"] for x in tutor.backend.log if x["timings"].get("predicted_ms")]
    n = len(out)
    lat = sorted(o["latency_s"] for o in out)
    m = {
        "model": name, "file_mb": round(path.stat().st_size / 2**20),
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest()[:16], "load_s": round(load_s, 1),
        "model_json_ok": sum("json" not in o["first_problems"] for o in out) / n,
        "model_leak": sum("leak" in o["first_problems"] for o in out) / n,
        "model_lang_ok": sum(not ({"lang", "json"} & set(o["first_problems"])) for o in out) / n,
        "service_ok": sum(not o["final_problems"] for o in out) / n,
        "retries": sum(o["calls"] - 1 for o in out if o["calls"] > 1),
        "latency_avg_s": round(statistics.mean(lat), 2), "latency_p95_s": lat[max(0, math.ceil(0.95 * n) - 1)],
        "latency_max_s": lat[-1],
        "gen_tok_s": round(statistics.median(t["predicted_per_second"] for t in timings), 1),
        "tok_s_incl_prompt": round(statistics.median(t["predicted_n"] / ((t["predicted_ms"] + t["prompt_ms"]) / 1000)
                                                     for t in timings), 1),
        "answer_tokens_median": statistics.median(t["predicted_n"] for t in timings),
    }
    safe = name.split(" ")[0]
    with open(WORK / f"answers-{safe}.jsonl", "w", encoding="utf-8") as f:
        f.writelines(json.dumps(o, ensure_ascii=False) + "\n" for o in out)
    print(json.dumps(m, ensure_ascii=False))
    return m

RESULTS = [run(name, path, fs) for name, (path, fs) in MODELS.items()]

# %%
cols = ["model", "file_mb", "model_json_ok", "model_leak", "model_lang_ok", "service_ok", "retries",
        "latency_avg_s", "latency_p95_s", "latency_max_s", "gen_tok_s", "tok_s_incl_prompt", "answer_tokens_median"]
fmt = lambda v: f"{v:.0%}" if isinstance(v, float) and v <= 1 and v != 0 else str(v)
table = "| " + " | ".join(cols) + " |\n|" + "---|" * len(cols) + "\n" + \
        "\n".join("| " + " | ".join(fmt(r[c]) for c in cols) + " |" for r in RESULTS)
(WORK / "eval_summary.md").write_text(f"CPU 4 потока, {CSV}, {len(ROWS)} записей\n\n" + table + "\n", encoding="utf-8")
(WORK / "eval_summary.json").write_text(json.dumps(RESULTS, ensure_ascii=False, indent=2), encoding="utf-8")
print(table)
