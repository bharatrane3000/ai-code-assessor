import os
import sys
import unittest

ANALYZER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "analyzers"))
if ANALYZER_DIR not in sys.path:
    sys.path.insert(0, ANALYZER_DIR)

from python_analyzer import analyze_python


class PythonAnalyzerTests(unittest.TestCase):
    def test_detects_syntax_security_and_bugs_and_improves(self):
        code = (
            'API_KEY = "sk-live-1234567890abcdef"\n'
            "def fetch(user_id, items=[]):\n"
            '    cursor.execute(f"SELECT * FROM users WHERE id = {user_id}")\n'
            "    if user_id == None:\n"
            "        return items\n"
            "    try:\n"
            "        return eval(user_id)\n"
            "    except:\n"
            "        return None\n"
        )
        result = analyze_python(code, "demo.py")
        rule_ids = {i["ruleId"] for i in result["issues"]}

        self.assertIn("PY_HARDCODED_SECRET", rule_ids)
        self.assertIn("PY_MUTABLE_DEFAULT", rule_ids)
        self.assertIn("PY_SQL_INJECTION", rule_ids)
        self.assertIn("PY_NONE_EQUALITY" if "PY_NONE_EQUALITY" in rule_ids else "PY_IDENTITY_COMPARE", rule_ids)
        self.assertIn("PY_CODE_INJECTION", rule_ids)
        self.assertIn("PY_BARE_EXCEPT", rule_ids)

        improved = result["improvedCode"]
        self.assertIn("os.environ.get", improved)
        self.assertIn("items=None", improved)
        self.assertIn("is None", improved)
        self.assertIn("ast.literal_eval", improved)
        self.assertIn("except Exception as exc:", improved)
        self.assertIn("?", improved)
        self.assertIn('"""Perform fetch."""', improved)

        # Silent except: pass and missing docstrings should be auto-fixed cleanly
        silent_code = (
            "def risky(x):\n"
            "    a = x + 1\n"
            "    b = a + 2\n"
            "    c = b + 3\n"
            "    try:\n"
            "        return c\n"
            "    except ValueError:\n"
            "        pass\n"
        )
        silent_res = analyze_python(silent_code, "silent.py")
        self.assertIn("import logging", silent_res["improvedCode"])
        self.assertIn("logging.exception", silent_res["improvedCode"])
        self.assertIn('"""Perform risky."""', silent_res["improvedCode"])
        recheck = analyze_python(silent_res["improvedCode"], "silent.py")
        self.assertEqual(recheck["issues"], [])

    def test_detects_and_repairs_syntax_error_with_extra_ast_findings(self):
        code = (
            "def check(x)\n"
            '    if x["flag"] = True:\n'
            "        return x / 0\n"
        )
        result = analyze_python(code, "broken.py")
        categories = [i["category"] for i in result["issues"]]
        rule_ids = {i["ruleId"] for i in result["issues"]}

        self.assertIn("syntax", categories)
        self.assertIn("PY_SYNTAX_ERROR", rule_ids)
        self.assertIn("PY_ZERO_DIVISION", rule_ids)
        self.assertIn("def check(x):", result["improvedCode"])
        self.assertIn('if x["flag"] == True:', result["improvedCode"])

    def test_clean_python_code_scores_high(self):
        code = (
            '"""Clean helper."""\n\n'
            "def add_numbers(a: int, b: int) -> int:\n"
            '    """Return the sum of two integers."""\n'
            "    return a + b\n"
        )
        result = analyze_python(code, "clean.py")
        self.assertEqual(result["issues"], [])
        self.assertEqual(result["improvedCode"], code)


if __name__ == "__main__":
    unittest.main()
