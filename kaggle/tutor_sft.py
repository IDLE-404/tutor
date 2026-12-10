# %% [markdown]
# # «Жол» — дообучение Qwen3.5-0.8B для ИИ-репетитора
#
# Ноутбук воспроизводит `model.gguf` из релиза. Настройки Kaggle: **Accelerator — GPU T4 ×2, Internet — On**, потом **Run All**.
#
# 1. клонирует репозиторий команды (код сервиса, промпт и данные — оттуда же, что и в Docker-образе);
# 2. собирает обучающие примеры **ровно в том формате, в каком сервис спрашивает модель** (`app.tutor.training_messages`);
# 3. LoRA-дообучение на `data/train.csv` (+ `data/synthetic/synthetic.csv`), лосс только на ответе репетитора;
# 4. проверка на GPU: JSON, утечки, язык — сырые ответы модели, до страховки сервиса;
# 5. merge → GGUF через llama.cpp той же версии, что в базовом образе (b13075) → Q8_0 и Q4_K_M;
# 6. проверка на CPU через llama-server и `app.tutor.Tutor`, как в образе: JSON, утечки, язык, время, токены/с;
# 7. `metrics.json` и GGUF-файлы в Output.
#
# `MODE = "holdout"` убирает 5 тем из обучения и меряет качество на них — так видно, как модель ведёт себя на темах, которых не видела.

# %%
# Параметры. Любой можно переопределить переменной окружения с тем же именем (так запускаются эксперименты).
import os

def env(name, default):
    raw = os.environ.get(name)
    if raw is None:
        return default
    return type(default)(raw) if not isinstance(default, (list, bool)) else \
        (raw.lower() in ("1", "true", "yes") if isinstance(default, bool) else raw.split(","))

SMOKE = env("SMOKE", False)       # True: весь путь за ~15 мин на 64 примерах — проверка, что ячейки проходят
MODE = env("MODE", "final")       # "final" — модель для сдачи; "holdout" — проверка на невиданных темах
USE_SYNTH = env("USE_SYNTH", True)  # подмешать data/synthetic/synthetic.csv (40 тем, которых нет в train.csv)
REPO_URL = env("REPO_URL", "https://github.com/IDLE-404/tutor")   # репозиторий команды
REPO_BRANCH = env("REPO_BRANCH", "main")
MODEL_ID = "Qwen/Qwen3.5-0.8B"
LLAMA_TAG = "b13075"              # как в базовом образе организатора: base/Dockerfile

EPOCHS = env("EPOCHS", 2)
LR = env("LR", 2e-4)
LORA_R, LORA_ALPHA, LORA_DROPOUT = env("LORA_R", 16), env("LORA_ALPHA", 32), 0.05
MICRO_BATCH, GRAD_ACCUM = 2, 8    # словарь Qwen ~250k: логиты батча 8 не влезают в T4
MAX_LEN = 1024
PRECISION = "fp16"                # T4 не умеет bf16; при NaN ноутбук сам перезапустит обучение в fp32
SEED = 42

HOLDOUT_TOPICS = [                # по одной-две темы на предмет, школа и вуз
    "формула Байеса", "логарифмическое уравнение и ОДЗ", "фотоэффект", "закон Гесса", "маска подсети",
]
N_EVAL_GPU = env("N_EVAL_GPU", 64)  # сколько записей проверить генерацией на GPU
QUANTS = env("QUANTS", ["Q8_0", "Q6_K", "Q5_K_M"])  # K-кванты — с imatrix на наших данных
KEEP_F16 = env("KEEP_F16", True)  # оставить model-f16.gguf в Output (переквантовать без переобучения)
CPU_EVAL_CSV = "data/check.csv"
CPU_EVAL_LIMIT = env("CPU_EVAL_LIMIT", 0)  # 0 — все записи

# %%
import os, subprocess, sys
# transformers 5 тянет пакет kernels и подменяет слои Qwen3.5 на Triton-ядра с Hub.
# На T4 они компилируются минутами на каждой новой длине батча — обучение стоит на CPU.
# Чистый PyTorch-путь на GPU быстрее и предсказуемее. Ставить до импорта transformers.
os.environ["USE_HUB_KERNELS"] = "0"
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

def sh(cmd: str) -> None:
    print("$", cmd, flush=True)
    subprocess.run(cmd, shell=True, check=True)

sh("pip install -q -U 'transformers>=4.57' 'peft>=0.17' 'accelerate>=1.0' requests")

import importlib, torch, transformers, peft
print("torch", torch.__version__, "| transformers", transformers.__version__, "| peft", peft.__version__)
print("GPU:", [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())])
assert torch.cuda.is_available(), "Включите Accelerator: GPU T4 x2"

# %%
import os, glob, json, random
from pathlib import Path

WORK = Path("/kaggle/working")
REPO = WORK / "repo"
if not (REPO / "app" / "tutor.py").exists():
    # свежий код с GitHub; без сети — копия репозитория, подключённая как Kaggle Dataset
    if subprocess.run(f"git clone --depth 1 -b {REPO_BRANCH} {REPO_URL} {REPO}", shell=True).returncode != 0:
        local = [Path(p).parent.parent for p in glob.glob("/kaggle/input/**/app/tutor.py", recursive=True)]
        assert local, "нет ни сети к GitHub, ни датасета с репозиторием"
        sh(f"cp -r '{local[0]}' '{REPO}'")
os.chdir(REPO)
sys.path.insert(0, str(REPO))
COMMIT = subprocess.run("git rev-parse --short HEAD", shell=True, capture_output=True, text=True).stdout.strip() or "dataset"
print("repo", REPO, "commit", COMMIT)

from app import tutor as T
importlib.reload(T)
print(T.SYSTEM_PROMPT)

# %%
import csv
random.seed(SEED); torch.manual_seed(SEED)

def read_csv(path):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))

train_rows = read_csv("data/train.csv")
synth_rows = read_csv("data/synthetic/synthetic.csv") if USE_SYNTH and Path("data/synthetic/synthetic.csv").exists() else []
check_rows = read_csv("data/check.csv")

if MODE == "holdout":
    missing = set(HOLDOUT_TOPICS) - {r["topic"] for r in train_rows}
    assert not missing, f"нет таких тем в train.csv: {missing}"
    eval_rows = [r for r in train_rows if r["topic"] in HOLDOUT_TOPICS]
    train_rows = [r for r in train_rows if r["topic"] not in HOLDOUT_TOPICS]
else:
    eval_rows = check_rows

rows = train_rows + synth_rows
random.shuffle(rows)
if SMOKE:  # проверка, что каждая ячейка проходит; модель из этого прогона не сдавать
    rows, eval_rows, EPOCHS, N_EVAL_GPU, QUANTS = rows[:64], eval_rows[:16], 1, 8, ["Q8_0"]
    print("SMOKE-прогон: 64 примера, 1 эпоха, только Q8_0")
print(f"MODE={MODE}: обучение {len(rows)} (train {len(train_rows)} + синтетика {len(synth_rows)}), проверка {len(eval_rows)}")
print("языки:", {l: sum(r['language'] == l for r in rows) for l in ('ru', 'kk')},
      "| верных ответов:", sum(r['is_correct'] == 'true' for r in rows))

# %%
from transformers import AutoTokenizer

tok = AutoTokenizer.from_pretrained(MODEL_ID)
if tok.pad_token is None:
    tok.pad_token = tok.eos_token

def render_prompt(messages):
    return tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)

# Цель обучения — ровно то, что шаблон чата допишет после промпта генерации
probe = T.training_messages(rows[0])
p = render_prompt(probe[:-1])
full = tok.apply_chat_template(probe, tokenize=False, enable_thinking=False)
TEMPLATE_SPLIT = full.startswith(p)
END = full[len(p) + len(probe[-1]["content"]):] if TEMPLATE_SPLIT else "<|im_end|>\n"
print("промпт генерации заканчивается на:", repr(p[-60:]))
print("после ответа шаблон дописывает:", repr(END), "| разбиение по шаблону:", TEMPLATE_SPLIT)

def encode(row):
    msgs = T.training_messages(row)
    prompt_ids = tok(render_prompt(msgs[:-1]), add_special_tokens=False)["input_ids"]
    target_ids = tok(msgs[-1]["content"] + END, add_special_tokens=False)["input_ids"]
    ids = (prompt_ids + target_ids)[:MAX_LEN]
    labels = ([-100] * len(prompt_ids) + target_ids)[:MAX_LEN]
    return {"input_ids": ids, "labels": labels, "cut": len(prompt_ids) + len(target_ids) > MAX_LEN}

data = [encode(r) for r in rows]
lens = sorted(len(d["input_ids"]) for d in data)
print(f"примеров {len(data)}, токенов: медиана {lens[len(lens)//2]}, max {lens[-1]}, обрезано {sum(d['cut'] for d in data)}")

# %%
import torch.nn as nn
from peft import LoraConfig, get_peft_model

def load_model(dtype):
    # Qwen3.5 опубликована как image-text-to-text. Грузим так же, чтобы merged-модель
    # сохранилась с исходной архитектурой и convert_hf_to_gguf разобрал её как базовую.
    try:
        from transformers import AutoModelForImageTextToText
        m = AutoModelForImageTextToText.from_pretrained(MODEL_ID, torch_dtype=dtype)
    except (ValueError, KeyError) as exc:
        print("ImageTextToText не подошёл:", exc)
        from transformers import AutoModelForCausalLM
        m = AutoModelForCausalLM.from_pretrained(MODEL_ID, torch_dtype=dtype)
    return m

def lora_targets(model):
    skip = ("visual", "vision", "lm_head", "embed", "merger", "mtp")
    names = sorted({n.rsplit(".", 1)[-1] for n, m in model.named_modules()
                    if isinstance(m, nn.Linear) and not any(s in n for s in skip)})
    # регулярка: только текстовая часть, даже если у vision-башни слои называются так же
    return names, rf"^(?!.*(visual|vision)).*\.({'|'.join(names)})$"

def build(precision):
    base = load_model(torch.float32).to("cuda:0")
    print("класс модели:", type(base).__name__)
    names, regex = lora_targets(base)
    print("LoRA на слоях:", names)
    base.config.use_cache = False
    base.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    base.enable_input_require_grads()
    m = get_peft_model(base, LoraConfig(r=LORA_R, lora_alpha=LORA_ALPHA, lora_dropout=LORA_DROPOUT,
                                        target_modules=regex, task_type="CAUSAL_LM"))
    m.print_trainable_parameters()
    return m, names

# %%
import math, time

def batches(items, size):
    # длинные к длинным: меньше паддинга
    order = sorted(range(len(items)), key=lambda i: len(items[i]["input_ids"]))
    chunks = [order[i:i + size] for i in range(0, len(order), size)]
    random.shuffle(chunks)
    for chunk in chunks:
        width = max(len(items[i]["input_ids"]) for i in chunk)
        ids = torch.full((len(chunk), width), tok.pad_token_id)
        labels = torch.full((len(chunk), width), -100)
        mask = torch.zeros((len(chunk), width), dtype=torch.long)
        for row, i in enumerate(chunk):
            n = len(items[i]["input_ids"])
            ids[row, :n] = torch.tensor(items[i]["input_ids"])
            labels[row, :n] = torch.tensor(items[i]["labels"])
            mask[row, :n] = 1
        yield ids.cuda(), labels.cuda(), mask.cuda()

def train(precision):
    model, names = build(precision)
    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=LR, weight_decay=0.0)
    steps = EPOCHS * math.ceil(len(data) / MICRO_BATCH / GRAD_ACCUM)
    warm = max(1, steps // 20)
    sched = torch.optim.lr_scheduler.LambdaLR(
        opt, lambda s: min(1.0, (s + 1) / warm) * 0.5 * (1 + math.cos(math.pi * min(1.0, s / steps))))
    use_amp = precision == "fp16"
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)
    model.train()
    step, t0, history = 0, time.time(), []
    for epoch in range(EPOCHS):
        running, micro = 0.0, 0
        for ids, labels, mask in batches(data, MICRO_BATCH):
            with torch.autocast("cuda", dtype=torch.float16, enabled=use_amp):
                loss = model(input_ids=ids, attention_mask=mask, labels=labels).loss
            if not torch.isfinite(loss):
                return None, names, history
            scaler.scale(loss / GRAD_ACCUM).backward()
            running += loss.item(); micro += 1
            if micro % GRAD_ACCUM == 0:
                scaler.unscale_(opt)
                torch.nn.utils.clip_grad_norm_(params, 1.0)
                scaler.step(opt); scaler.update(); opt.zero_grad(set_to_none=True); sched.step()
                step += 1
                if step % 10 == 0 or step == steps or step <= 3:
                    avg = running / micro
                    history.append({"step": step, "epoch": epoch + 1, "loss": round(avg, 4)})
                    print(f"step {step}/{steps} epoch {epoch+1} loss {avg:.4f} lr {sched.get_last_lr()[0]:.2e} "
                          f"{(time.time()-t0)/60:.1f} мин", flush=True)
                    running, micro = 0.0, 0
    return model, names, history

model, LORA_NAMES, HISTORY = train(PRECISION)
if model is None:
    print("Лосс стал NaN в fp16 — перезапускаю обучение в fp32")
    torch.cuda.empty_cache()
    PRECISION = "fp32"
    model, LORA_NAMES, HISTORY = train(PRECISION)
assert model is not None, "обучение не сошлось"
model.save_pretrained(WORK / "lora")

# %%
# Проверка на GPU: сырые ответы модели, без страховки сервиса — так видно, что умеет сама модель
model.eval(); model.config.use_cache = True
tok.padding_side = "left"

def generate(rows_, batch=8, max_new=320):
    outs = []
    for i in range(0, len(rows_), batch):
        part = rows_[i:i + batch]
        prompts = [render_prompt(T.build_messages(r, [])) for r in part]
        enc = tok(prompts, return_tensors="pt", padding=True, add_special_tokens=False).to("cuda:0")
        with torch.no_grad(), torch.autocast("cuda", dtype=torch.float16, enabled=PRECISION == "fp16"):
            gen = model.generate(**enc, max_new_tokens=max_new, do_sample=False, pad_token_id=tok.pad_token_id)
        outs += tok.batch_decode(gen[:, enc["input_ids"].shape[1]:], skip_special_tokens=True)
    return outs

def raw_metrics(rows_, raws):
    found = [T.problems(T.parse_answer(raw), r) for r, raw in zip(rows_, raws)]
    n = len(rows_) or 1
    return {"records": len(rows_), "json_ok": sum("json" not in f for f in found) / n,
            "leak": sum("leak" in f for f in found) / n, "lang_ok": sum("lang" not in f and "json" not in f for f in found) / n,
            "lang_ok_ru": None, "lang_ok_kk": None}, found

random.seed(SEED)
gpu_rows = random.sample(eval_rows, min(N_EVAL_GPU, len(eval_rows)))
t0 = time.time()
gpu_raws = generate(gpu_rows)
GPU_METRICS, gpu_found = raw_metrics(gpu_rows, gpu_raws)
for lang in ("ru", "kk"):
    idx = [i for i, r in enumerate(gpu_rows) if r["language"] == lang]
    GPU_METRICS[f"lang_ok_{lang}"] = sum("lang" not in gpu_found[i] and "json" not in gpu_found[i] for i in idx) / max(1, len(idx))
print(f"GPU-проверка ({'holdout-темы' if MODE == 'holdout' else 'check.csv'}), {time.time()-t0:.0f} с:", GPU_METRICS)
with open(WORK / "gpu_answers.jsonl", "w", encoding="utf-8") as f:
    for r, raw, found in zip(gpu_rows, gpu_raws, gpu_found):
        f.write(json.dumps({"id": r["id"], "topic": r["topic"], "language": r["language"], "task": r["task"],
                            "correct_answer": r["correct_answer"], "student_answer": r["student_answer"],
                            "raw": raw, "problems": found}, ensure_ascii=False) + "\n")
for r, raw, f in list(zip(gpu_rows, gpu_raws, gpu_found))[:6]:
    print(f"\n[{r['language']}] {r['topic']} | верный {r['correct_answer']} | ученик {r['student_answer']} | проблемы: {f or 'нет'}")
    print(raw[:600])

# %%
# merge LoRA → полная модель в fp16 с исходной архитектурой
from huggingface_hub import snapshot_download
import shutil

MERGED = WORK / "merged"
merged = model.merge_and_unload()
merged.config.use_cache = True
merged = merged.to(torch.float16)
merged.save_pretrained(MERGED, safe_serialization=True)
tok.padding_side = "right"
tok.save_pretrained(MERGED)
src = Path(snapshot_download(MODEL_ID))
for f in src.iterdir():  # chat_template, preprocessor и прочие не-весовые файлы оригинала
    # веса и их индекс не копируем: у merged свой файл весов, чужой index.json сломает конвертер
    if f.is_file() and "safetensors" not in f.name and not f.name.endswith(".bin") and not (MERGED / f.name).exists():
        shutil.copy(f, MERGED / f.name)
print(sorted(p.name for p in MERGED.iterdir()))
del model, merged
torch.cuda.empty_cache()

# %%
# GGUF: конвертер и бинарники llama.cpp той же версии, что в базовом образе
LLAMA = WORK / "llama.cpp"
BIN = WORK / "llama-bin"
if not LLAMA.exists():
    sh(f"git clone --depth 1 -b {LLAMA_TAG} https://github.com/ggml-org/llama.cpp {LLAMA}")
sh(f"pip install -q '{LLAMA}/gguf-py' sentencepiece protobuf")
if not BIN.exists():
    BIN.mkdir()
    sh(f"curl -fsSL https://github.com/ggml-org/llama.cpp/releases/download/{LLAMA_TAG}/llama-{LLAMA_TAG}-bin-ubuntu-x64.tar.gz | tar xz -C {BIN}")
def binary(name):
    return next(p for p in BIN.rglob(name) if p.is_file())
QUANTIZE, SERVER = binary("llama-quantize"), binary("llama-server")
LIBDIR = str(SERVER.parent)

F16 = WORK / "model-f16.gguf"
sh(f"python {LLAMA}/convert_hf_to_gguf.py {MERGED} --outtype f16 --outfile {F16}")

# imatrix: какие веса важнее, считаем на наших же диалогах ru/kk (промпт сервиса + эталонный ответ).
# K-кванты с imatrix заметно лучше держат казахский, чем «слепые»; эмбеддинги и выходной слой
# (словарь ~250k — треть весов модели) оставляем в Q8_0: на них держится выбор слов.
IMATRIX = WORK / "imatrix.gguf"
if any(q != "Q8_0" for q in QUANTS):
    calib = WORK / "calib.txt"
    calib_rows = random.Random(SEED).sample(rows, min(len(rows), 400))
    calib.write_text("\n\n".join(tok.apply_chat_template(T.training_messages(r), tokenize=False, enable_thinking=False)
                                 for r in calib_rows), encoding="utf-8")
    sh(f"LD_LIBRARY_PATH={LIBDIR} CUDA_VISIBLE_DEVICES= {binary('llama-imatrix')} -m {F16} -f {calib} -o {IMATRIX} "
       f"-c 512 -t {os.cpu_count()} --no-ppl 2>&1 | tail -5")
GGUF = {}
for q in QUANTS:
    out = WORK / (f"SMOKE-model-{q}.gguf" if SMOKE else f"model-{q}.gguf")
    extra = "" if q == "Q8_0" else f"--imatrix {IMATRIX} --token-embedding-type q8_0 --output-tensor-type q8_0"
    sh(f"LD_LIBRARY_PATH={LIBDIR} {QUANTIZE} {extra} {F16} {out} {q}")
    GGUF[q] = out
    print(q, f"{out.stat().st_size / 2**20:.0f} МБ")
if not KEEP_F16:
    F16.unlink()  # с KEEP_F16 файл остаётся в Output: из него можно переквантовать без переобучения

# %%
# Проверка на CPU — как в Docker-образе: llama-server + app.tutor.Tutor
import requests, statistics, hashlib

THREADS = min(4, os.cpu_count() or 4)
cpu_rows = read_csv(CPU_EVAL_CSV) if MODE == "final" else eval_rows
if SMOKE:
    cpu_rows = cpu_rows[:10]
elif CPU_EVAL_LIMIT:
    cpu_rows = cpu_rows[:CPU_EVAL_LIMIT]

class Recording(T.LlamaCppBackend):
    """Тот же бэкенд, что в образе, но запоминает сырой ответ и тайминги llama-server."""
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
        self.log.append({"id": row.get("id"), "raw": js["choices"][0]["message"]["content"],
                         "timings": js.get("timings", {}), "usage": js.get("usage", {})})
        return self.log[-1]["raw"]

def cpu_check(path):
    proc = subprocess.Popen(f"LD_LIBRARY_PATH={LIBDIR} CUDA_VISIBLE_DEVICES= exec {SERVER} -m {path} --host 127.0.0.1 "
                            f"--port 8081 -t {THREADS} -c 4096 -np 1 --log-disable", shell=True)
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
    os.environ.update({"TUTOR_BACKEND": "llamacpp", "FEWSHOT_K": "0", "LLAMA_URL": "http://127.0.0.1:8081"})
    tutor = T.Tutor(backend="llamacpp", fewshot_k=0)
    tutor.backend = Recording()
    lat, first_found, final_found, answers = [], [], [], []
    for r in cpu_rows:
        n0 = len(tutor.backend.log)
        s = time.perf_counter()
        ans, _ = tutor.answer(r)
        lat.append(time.perf_counter() - s)
        first = tutor.backend.log[n0]["raw"] if len(tutor.backend.log) > n0 else ""
        first_found.append(T.problems(T.parse_answer(first), r))
        final_found.append(T.problems(ans, r))
        answers.append({"id": r["id"], "topic": r["topic"], "language": r["language"], "task": r["task"],
                        "correct_answer": r["correct_answer"], "student_answer": r["student_answer"],
                        "answer": ans.to_dict(), "first_raw": first, "first_problems": first_found[-1],
                        "latency_s": round(lat[-1], 2)})
    with open(WORK / f"cpu_answers-{path.stem}.jsonl", "w", encoding="utf-8") as f:
        f.writelines(json.dumps(a, ensure_ascii=False) + "\n" for a in answers)
    proc.terminate(); proc.wait()
    subprocess.run("pkill -f llama-server; sleep 2", shell=True)  # старый сервер не должен отвечать вместо следующей модели
    tg = [x["timings"].get("predicted_per_second") for x in tutor.backend.log if x["timings"].get("predicted_per_second")]
    total_tps = [(x["timings"].get("predicted_n", 0)) / ((x["timings"].get("predicted_ms", 0) + x["timings"].get("prompt_ms", 0)) / 1000)
                 for x in tutor.backend.log if x["timings"].get("predicted_ms")]
    n = len(cpu_rows)
    return {
        "file_mb": round(path.stat().st_size / 2**20), "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "load_s": round(load_s, 1), "threads": THREADS, "records": n,
        "model_json_ok": sum("json" not in f for f in first_found) / n,
        "model_leak": sum("leak" in f for f in first_found) / n,
        "model_lang_ok": sum("lang" not in f and "json" not in f for f in first_found) / n,
        "service_ok": sum(not f for f in final_found) / n,
        "retries": len(tutor.backend.log) - n,
        "latency_avg_s": round(statistics.mean(lat), 2),
        "latency_p95_s": round(sorted(lat)[max(0, math.ceil(0.95 * n) - 1)], 2),
        "latency_max_s": round(max(lat), 2),
        "gen_tok_s_median": round(statistics.median(tg), 1) if tg else None,
        "tok_s_with_prompt_median": round(statistics.median(total_tps), 1) if total_tps else None,
    }

CPU_METRICS = {}
for q, path in GGUF.items():
    CPU_METRICS[q] = cpu_check(path)
    print(q, json.dumps(CPU_METRICS[q], ensure_ascii=False, indent=1))

# %%
summary = {
    "smoke": SMOKE, "mode": MODE, "commit": COMMIT, "model_id": MODEL_ID, "llama_tag": LLAMA_TAG,
    "train_records": len(rows), "synthetic_records": len(synth_rows), "holdout_topics": HOLDOUT_TOPICS if MODE == "holdout" else [],
    "hparams": {"epochs": EPOCHS, "lr": LR, "lora_r": LORA_R, "lora_alpha": LORA_ALPHA, "lora_dropout": LORA_DROPOUT,
                "batch": MICRO_BATCH * GRAD_ACCUM, "max_len": MAX_LEN, "precision": PRECISION, "lora_layers": LORA_NAMES},
    "loss_history": HISTORY, "gpu_eval": GPU_METRICS, "cpu_eval": CPU_METRICS,
}
(WORK / "metrics.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({k: summary[k] for k in ("mode", "gpu_eval", "cpu_eval")}, ensure_ascii=False, indent=1))
print("\nOutput:", sorted(p.name for p in WORK.iterdir()))
print("Для релиза: выбранный model-Q*.gguf переименовать в model.gguf")
