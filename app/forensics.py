"""Криминалистика ошибки: какой ошибочной операцией из верного ответа получен ответ ученика.

Подход «библиотеки багов» из BUGGY (Brown & Burton, 1978): типичная ошибка оставляет числовой след —
забытый множитель, перевёрнутая формула, данное вместо ответа. Найденное идёт в промпт уликой.
"""

from __future__ import annotations

import re
from fractions import Fraction

from app.leak import _as_number, _numbers_in, is_same_answer, normalize

FACTORS = (2, 3, 4, 5, 6, 8, 9, 10, 12, 16, 24, 60, 100, 1000, 3600)

TEXT = {
    "ru": {
        "right": "Вердикт: ответ ученика верный.",
        "wrong": "Вердикт: ответ ученика неверный.",
        "given": "Улика: ответ ученика совпадает с числом из условия — похоже, он принял данное за ответ.",
        "sign": "Улика: ответ ученика отличается от верного только знаком.",
        "recip": "Улика: ответ ученика — обратная величина к верному: похоже, перевёрнута формула.",
        "more": "Улика: ответ ученика ровно в {k} раз больше верного.",
        "less": "Улика: ответ ученика ровно в {k} раз меньше верного.",
        "units": " Возможна ошибка в единицах измерения.",
        "square": "Улика: ответ ученика — квадрат верного.",
        "root": "Улика: верный ответ — квадрат ответа ученика: похоже, ученик забыл возвести в квадрат.",
        "off": "Улика: ответ ученика отличается от верного на {d}: похоже, ошибка на единицу в счёте.",
        "zero": "Улика: ученик получил ноль — похоже, потерял слагаемое или множитель.",
        "about_more": "Улика: ответ ученика больше верного примерно в {k} раза.",
        "about_less": "Улика: ответ ученика меньше верного примерно в {k} раза.",
        "flip": "Улика: интервал ученика лежит по другую сторону общей границы — похоже, перевёрнут знак неравенства.",
        "bound": "Улика: одна граница интервала у ученика верная, ошибка в другой границе (часто — забыта ОДЗ).",
    },
    "kk": {
        "right": "Үкім: оқушының жауабы дұрыс.",
        "wrong": "Үкім: оқушының жауабы қате.",
        "given": "Белгі: оқушының жауабы шарттағы санмен сәйкес келеді — берілгенді жауап деп алған сияқты.",
        "sign": "Белгі: оқушының жауабы дұрыс жауаптан тек таңбасымен ерекшеленеді.",
        "recip": "Белгі: оқушының жауабы дұрыс жауапқа кері шама — формула төңкерілген сияқты.",
        "more": "Белгі: оқушының жауабы дұрыс жауаптан дәл {k} есе үлкен.",
        "less": "Белгі: оқушының жауабы дұрыс жауаптан дәл {k} есе кіші.",
        "units": " Өлшем бірліктерінде қате болуы мүмкін.",
        "square": "Белгі: оқушының жауабы — дұрыс жауаптың квадраты.",
        "root": "Белгі: дұрыс жауап — оқушы жауабының квадраты: квадратқа шығаруды ұмытқан сияқты.",
        "off": "Белгі: оқушының жауабы дұрыс жауаптан {d}-ге ерекшеленеді: санауда бірлік қатесі сияқты.",
        "zero": "Белгі: оқушы нөл алған — қосылғышты не көбейткішті жоғалтқан сияқты.",
        "about_more": "Белгі: оқушының жауабы дұрыс жауаптан шамамен {k} есе үлкен.",
        "about_less": "Белгі: оқушының жауабы дұрыс жауаптан шамамен {k} есе кіші.",
        "flip": "Белгі: оқушының аралығы ортақ шекараның арғы жағында — теңсіздік таңбасы төңкерілген сияқты.",
        "bound": "Белгі: оқушы аралығының бір шекарасы дұрыс, қате екіншісінде (көбіне МЖА ұмытылады).",
    },
}

_INTERVAL = re.compile(r"^\s*[(\[]\s*(.+?)\s*;\s*(.+?)\s*[)\]]\s*$")


def _bound(text: str) -> Fraction | float | None:
    t = normalize(text).replace(" ", "")
    if t in ("+∞", "∞", "+inf", "inf"):
        return float("inf")
    if t in ("-∞", "-inf"):
        return float("-inf")
    return _as_number(t)


def _interval(text: str) -> tuple | None:
    m = _INTERVAL.match(str(text))
    if not m:
        return None
    lo, hi = _bound(m.group(1)), _bound(m.group(2))
    return (lo, hi) if lo is not None and hi is not None else None


def _numeric(c: Fraction, s: Fraction, task: str) -> tuple[str, dict] | None:
    if s == c:
        return None
    if s in set(_numbers_in(task)):
        return "given", {}
    if s == 0:
        return "zero", {}
    if c == 0:
        return None
    if s == -c:
        return "sign", {}
    if s == 1 / c and abs(c) != 1:
        return "recip", {}
    r = s / c
    for k in FACTORS:
        if r == k:
            return "more", {"k": k}
        if r == Fraction(1, k):
            return "less", {"k": k}
    if s == c * c and abs(c) > 1:
        return "square", {}
    if c == s * s and abs(s) > 1:
        return "root", {}
    d = abs(s - c)
    if d in (1, 2) and abs(c) >= 4:
        return "off", {"d": int(d)}
    if r > 0:
        ratio = float(r) if r >= 1 else float(1 / r)
        if 1.3 <= ratio < 1000:
            k = f"{ratio:.1f}".rstrip("0").rstrip(".").replace(".", ",")
            return ("about_more" if r > 1 else "about_less"), {"k": k}
    return None


def _intervals(c: tuple, s: tuple) -> tuple[str, dict] | None:
    if c == s:
        return None
    if c[1] == s[0] or c[0] == s[1]:
        return "flip", {}
    if c[0] == s[0] or c[1] == s[1]:
        return "bound", {}
    return None


def clues(row: dict) -> list[str]:
    """Вердикт и, если найден, числовой след ошибки — на языке записи."""
    lang = "kk" if row.get("language") == "kk" else "ru"
    t = TEXT[lang]
    if is_same_answer(row["student_answer"], row["correct_answer"]):
        return [t["right"]]
    out = [t["wrong"]]
    found = None
    c, s = _as_number(row["correct_answer"]), _as_number(row["student_answer"])
    if c is not None and s is not None:
        found = _numeric(c, s, row.get("task", ""))
    else:
        ci, si = _interval(row["correct_answer"]), _interval(row["student_answer"])
        if ci and si:
            found = _intervals(ci, si)
    if found:
        key, args = found
        line = t[key].format(**args)
        if key in ("more", "less") and args["k"] in (10, 60, 100, 1000, 3600):
            line += t["units"]
        out.append(line)
    return out


def factor(row: dict) -> int | None:
    """Множитель «в k раз» из улики: его повтор в ответе — косвенная утечка."""
    c, s = _as_number(row["correct_answer"]), _as_number(row["student_answer"])
    if c is None or s is None or c == 0 or s == c:
        return None
    found = _numeric(c, s, row.get("task", ""))
    return found[1]["k"] if found and found[0] in ("more", "less") else None
