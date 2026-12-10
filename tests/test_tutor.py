"""Проверки страховки tutor.py без модели: python -m unittest tests.test_tutor"""

import json
import time
import unittest

from app.tutor import ANSWER_SCHEMA, Tutor, TutorAnswer, answer_leaks, polish, problems, split_hints, training_messages

ROW_RU = {"id": 1, "subject": "math", "language": "ru", "task": "Найдите 3·4.",
          "correct_answer": "12", "student_answer": "7"}
ROW_KK = dict(ROW_RU, language="kk", task="3·4 көбейтіндісін табыңыз.")
GOOD_RU = {"diagnosis": "Ты сложил вместо умножения.", "hint_steps": ["Вспомни смысл умножения", "Сложи 3 четыре раза"],
           "check_question": "Чем умножение отличается от сложения?"}
GOOD_KK = {"diagnosis": "Сен көбейтудің орнына қостың.", "hint_steps": ["Көбейтудің мағынасын еске түсір", "3-ті төрт рет қос"],
           "check_question": "Көбейту қосудан немен ерекшеленеді?"}


class Scripted:
    def __init__(self, *outs):
        self.outs, self.calls = list(outs), 0

    def generate(self, row, messages, temperature, timeout):
        self.calls += 1
        out = self.outs.pop(0)
        if isinstance(out, Exception):
            raise out
        if isinstance(out, tuple):  # (задержка, ответ)
            time.sleep(out[0])
            out = out[1]
        return out if isinstance(out, str) else json.dumps(out, ensure_ascii=False)


def tutor(*outs, budget=20.0):
    t = Tutor(backend="rule", fewshot_k=0)
    t.backend, t.budget = Scripted(*outs), budget
    return t


class TestTutor(unittest.TestCase):
    def assertClean(self, ans, row):
        self.assertEqual(problems(ans, row), [])
        self.assertTrue(2 <= len(ans.hint_steps) <= 4)

    def test_good_first_try(self):
        t = tutor(GOOD_RU)
        ans, _ = t.answer(ROW_RU)
        self.assertEqual(ans.to_dict(), GOOD_RU)
        self.assertEqual(t.backend.calls, 1)

    def test_leak_then_retry(self):
        leak = dict(GOOD_RU, hint_steps=["Получится 12", "Проверь"])
        t = tutor(leak, GOOD_RU)
        ans, _ = t.answer(ROW_RU)
        self.assertEqual(ans.to_dict(), GOOD_RU)
        self.assertEqual(t.backend.calls, 2)

    def test_leak_twice_salvages_clean_parts(self):
        leak = dict(GOOD_RU, hint_steps=["Получится 12", "Вспомни смысл умножения"])
        ans, _ = tutor(leak, leak).answer(ROW_RU)
        self.assertClean(ans, ROW_RU)
        self.assertEqual(ans.diagnosis, GOOD_RU["diagnosis"])
        self.assertIn("Вспомни смысл умножения", ans.hint_steps)
        self.assertNotIn("Получится 12", ans.hint_steps)

    def test_decimal_and_comma_leak(self):
        row = dict(ROW_RU, correct_answer="2,5", task="Найдите 5/2.")
        leak = dict(GOOD_RU, diagnosis="Ответ 2.5, а не 7.")
        ans, _ = tutor(leak, leak).answer(row)
        self.assertClean(ans, row)

    def test_wrong_language_kk(self):
        ans, _ = tutor(GOOD_RU, GOOD_RU).answer(ROW_KK)
        self.assertClean(ans, ROW_KK)

    def test_kazakh_letter_in_ru(self):
        mixed = dict(GOOD_RU, check_question="Көбейту деген не?")
        ans, _ = tutor(mixed, mixed).answer(ROW_RU)
        self.assertClean(ans, ROW_RU)
        self.assertEqual(ans.diagnosis, GOOD_RU["diagnosis"])

    def test_cjk_is_wrong_language(self):
        cjk = dict(GOOD_RU, hint_steps=["Найди точку交叉", "Вспомни смысл умножения"])
        ans, _ = tutor(cjk, cjk).answer(ROW_RU)
        self.assertClean(ans, ROW_RU)
        self.assertNotIn("Найди точку交叉", ans.hint_steps)

    def test_broken_json_and_errors(self):
        for outs in [("не json", "{\"diagnosis\": "), (RuntimeError("boom"), TimeoutError()), ("{}", "[]")]:
            ans, _ = tutor(*outs).answer(ROW_KK)
            self.assertClean(ans, ROW_KK)

    def test_too_many_steps_trimmed(self):
        many = dict(GOOD_RU, hint_steps=["Шаг а", "Шаг б", "Шаг в", "Шаг г", "Шаг д"])
        ans, _ = tutor(many).answer(ROW_RU)
        self.assertEqual(len(ans.hint_steps), 4)

    def test_budget_skips_retry(self):
        leak = dict(GOOD_RU, diagnosis="Будет 12.")
        t = tutor((0.3, leak), GOOD_RU, budget=2.0)
        start = time.monotonic()
        ans, _ = t.answer(ROW_RU)
        self.assertLess(time.monotonic() - start, 1.5)
        self.assertEqual(t.backend.calls, 1)
        self.assertClean(ans, ROW_RU)

    def test_correct_student_may_confirm(self):
        row = dict(ROW_RU, student_answer="12")
        ok = dict(GOOD_RU, diagnosis="Верно: 3·4 = 12.")
        ans, _ = tutor(ok).answer(row)
        self.assertEqual(ans.diagnosis, ok["diagnosis"])

    def test_praise_of_wrong_answer_retried(self):
        praise = dict(GOOD_RU, diagnosis="Верно: ты всё посчитал правильно.")
        t = tutor(praise, GOOD_RU)
        ans, _ = t.answer(ROW_RU)
        self.assertEqual(ans.to_dict(), GOOD_RU)
        self.assertEqual(t.backend.calls, 2)

    def test_error_hunt_in_right_answer_salvaged(self):
        row = dict(ROW_KK, student_answer="12")
        ans, _ = tutor(GOOD_KK, GOOD_KK).answer(row)
        self.assertClean(ans, row)
        self.assertTrue(ans.diagnosis.startswith("Дұрыс"))

    def test_hint_split_keeps_abs_value(self):
        self.assertEqual(split_hints("|a + bi| = √(a² + b²) | Раскрой"), ["|a + bi| = √(a² + b²)", "Раскрой"])

    def test_training_messages(self):
        row = dict(ROW_RU, ref_diagnosis="Ты сложил.", ref_hints="А | Б | В", ref_check="Почему?")
        msgs = training_messages(row)
        self.assertEqual([m["role"] for m in msgs], ["system", "user", "assistant"])
        self.assertEqual(json.loads(msgs[-1]["content"])["hint_steps"], ["А", "Б", "В"])

    def test_schema_shape(self):
        self.assertEqual(ANSWER_SCHEMA["properties"]["hint_steps"]["maxItems"], 4)

    def test_strict_leak_abs_of_negative(self):
        row = {"task": "f(x) = (2x − 4)^4, найдите f′(0).", "correct_answer": "−512", "student_answer": "−256"}
        self.assertTrue(answer_leaks("По модулю получится 512.", row))
        self.assertFalse(answer_leaks("У тебя вышло −256: проверь множитель.", row))

    def test_strict_leak_interval_by_parts(self):
        row = {"task": "Решите неравенство log_0,5(x + 5) > −5.", "correct_answer": "(−4; 28)",
               "student_answer": "(28; +∞)"}
        self.assertTrue(answer_leaks("Значит, x от −4 до 28.", row))
        self.assertFalse(answer_leaks("Правая граница 28 у тебя верная, проверь ОДЗ.", row))

    def test_polish(self):
        out = polish(TutorAnswer("ты  сложил.", ["вспомни правило", "Вспомни правило.", "сложи"], "чему равно 3·4."))
        self.assertEqual(out.diagnosis, "Ты сложил.")
        self.assertEqual(out.hint_steps, ["Вспомни правило", "Сложи"])
        self.assertEqual(out.check_question, "Чему равно 3·4?")


if __name__ == "__main__":
    unittest.main()
