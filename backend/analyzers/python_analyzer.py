import ast
import json
import re
import sys


SECRET_NAME_RE = re.compile(
    r"(password|passwd|pwd|secret|api_?key|access_?key|private_?key|jwt_secret|db_pass|^(?:auth_|access_|api_)?token$)",
    re.IGNORECASE,
)
SECRET_VALUE_RE = re.compile(
    r"^(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})"
)
PLACEHOLDER_VALUES = {
    "",
    "changeme",
    "your-api-key",
    "your_api_key",
    "placeholder",
    "xxx",
    "test",
    "none",
}
SQL_KEYWORD_RE = re.compile(
    r"\b(select|insert\s+into|update\s+\w+\s+set|delete\s+from|drop\s+table|where)\b",
    re.IGNORECASE,
)
SHADOWED_BUILTINS = {
    "list",
    "dict",
    "set",
    "str",
    "int",
    "float",
    "id",
    "type",
    "input",
    "open",
    "sum",
    "len",
    "min",
    "max",
    "filter",
    "map",
}
BLOCK_HEADER_RE = re.compile(
    r"^(\s*(?:async\s+)?(?:def|class|if|elif|else|for|while|try|except|finally|with)\b.*)$"
)
IF_ASSIGN_RE = re.compile(
    r"^(\s*(?:if|elif|while)\s+[^:=#]+?\s*)(?<![=!<>:])=(?!=)([^#]*)$"
)


def make_issue(
    rule_id,
    category,
    severity,
    line,
    title,
    simple_explanation,
    technical_explanation,
    why_it_matters,
    how_to_fix,
    lines,
    column=1,
    end_line=None,
    auto_fixable=False,
):
    safe_line = max(1, int(line or 1))
    safe_end = max(safe_line, int(end_line or safe_line))
    snippet = lines[safe_line - 1].strip() if 1 <= safe_line <= len(lines) else ""
    return {
        "id": f"{rule_id}-{safe_line}-{column}",
        "ruleId": rule_id,
        "category": category,
        "severity": severity,
        "line": safe_line,
        "endLine": safe_end,
        "column": max(1, int(column or 1)),
        "title": title,
        "simpleExplanation": simple_explanation,
        "technicalExplanation": technical_explanation,
        "whyItMatters": why_it_matters,
        "howToFix": how_to_fix,
        "snippet": snippet,
        "source": "static",
        "autoFixable": auto_fixable,
    }


def explain_syntax_error(err, lines):
    lineno = err.lineno or 1
    offset = err.offset or 1
    msg = (err.msg or "invalid syntax").strip()
    raw_line = lines[lineno - 1] if 1 <= lineno <= len(lines) else ""
    stripped = raw_line.strip()

    if isinstance(err, IndentationError):
        return (
            "Indentation error",
            f"Line {lineno} is indented unevenly compared to the surrounding code.",
            f"{type(err).__name__}: {msg}",
            "Python uses indentation (spaces) to decide which lines belong inside a function, loop, or if-block. Inconsistent spacing crashes the program before it runs.",
            "Use 4 spaces per indentation level consistently across the entire file and avoid mixing tabs and spaces.",
            False,
        )

    if IF_ASSIGN_RE.match(raw_line):
        return (
            "Used '=' instead of '==' in condition",
            f"On line {lineno}, '=' is trying to assign a value inside a condition instead of comparing two values.",
            f"SyntaxError: {msg} (assignment operator '=' inside conditional)",
            "In Python, '=' stores a value in a variable, whereas '==' checks whether two values are equal.",
            "Replace '=' with '==' when comparing values inside an if, elif, or while condition.",
            True,
        )

    if BLOCK_HEADER_RE.match(raw_line) and not stripped.endswith(":") and "#" not in stripped:
        return (
            "Missing colon ':' at end of block header",
            f"Line {lineno} starts a block (like def, if, for, or class) but is missing ':' at the end.",
            f"SyntaxError: expected ':' on line {lineno}",
            "Python requires a colon ':' after statements that introduce an indented code block; without it, Python cannot parse the file.",
            "Add a ':' at the very end of the header line.",
            True,
        )

    lower_msg = msg.lower()
    if "was never closed" in lower_msg or "eof" in lower_msg or "unterminated" in lower_msg:
        return (
            "Unclosed bracket or quote",
            f"Something opened near line {lineno} (like '(', '[', '{{', or quotes) was never closed.",
            f"SyntaxError: {msg}",
            "Python keeps reading until it finds the matching closing bracket or quotation mark, causing the file to fail parsing.",
            "Check brackets (), [], {} and quotes (' or \") starting at this line and add the missing closing character.",
            False,
        )

    if "missing parentheses in call to 'print'" in lower_msg:
        return (
            "Missing parentheses in print()",
            f"On line {lineno}, 'print' is written without parentheses, which is old Python 2 style.",
            f"SyntaxError: {msg}",
            "Modern Python 3 requires parentheses around the values passed to print(...).",
            "Wrap the printed value in parentheses, like print('hello').",
            True,
        )

    return (
        "Python syntax error",
        f"Python could not understand the syntax on line {lineno}: {msg}.",
        f"SyntaxError: {msg}",
        "A syntax error stops Python from running any part of the file.",
        "Inspect line {0} and the line just above it for typos, missing colons, extra symbols, or unmatched quotes/brackets.".format(
            lineno
        ),
        False,
    )


def try_repair_syntax(code):
    lines = code.splitlines()
    repaired = []
    fixes = []
    changed = False

    for idx, line in enumerate(lines, start=1):
        new_line = line
        m_assign = IF_ASSIGN_RE.match(new_line)
        if m_assign:
            new_line = f"{m_assign.group(1)}=={m_assign.group(2)}"
            fixes.append(f"Line {idx}: replaced '=' with '==' in condition.")
            changed = True

        stripped = new_line.strip()
        if (
            BLOCK_HEADER_RE.match(new_line)
            and not stripped.endswith(":")
            and "#" not in stripped
            and stripped.count("(") == stripped.count(")")
        ):
            new_line = new_line.rstrip() + ":"
            fixes.append(f"Line {idx}: added missing ':' at end of block header.")
            changed = True

        m_print = re.match(r"^(\s*)print\s+([^(].*)$", new_line)
        if m_print:
            new_line = f"{m_print.group(1)}print({m_print.group(2).strip()})"
            fixes.append(f"Line {idx}: updated print statement to print(...).")
            changed = True

        repaired.append(new_line)

    if not changed:
        return code, []
    return "\n".join(repaired) + ("\n" if code.endswith("\n") else ""), fixes


def get_call_name(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        parent = get_call_name(node.value)
        return f"{parent}.{node.attr}" if parent else node.attr
    return ""


def contains_sql_text(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return bool(SQL_KEYWORD_RE.search(node.value))
    if isinstance(node, ast.JoinedStr):
        text = "".join(
            part.value for part in node.values if isinstance(part, ast.Constant) and isinstance(part.value, str)
        )
        return bool(SQL_KEYWORD_RE.search(text))
    if isinstance(node, ast.BinOp):
        return contains_sql_text(node.left) or contains_sql_text(node.right)
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "format":
        return contains_sql_text(node.func.value)
    return False


def is_dynamic_sql(node):
    if isinstance(node, ast.JoinedStr):
        return any(isinstance(v, ast.FormattedValue) for v in node.values) and contains_sql_text(node)
    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Mod)):
        return contains_sql_text(node)
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "format":
        return contains_sql_text(node.func.value)
    return False


def is_zero_constant(node):
    return (
        isinstance(node, ast.Constant)
        and isinstance(node.value, (int, float))
        and not isinstance(node.value, bool)
        and node.value == 0
    )


class PythonAnalyzerVisitor(ast.NodeVisitor):
    def __init__(self, lines):
        self.lines = lines
        self.issues = []
        self.with_open_calls = set()
        self.imports = {}
        self.used_names = set()
        self.functions_count = 0
        self.classes_count = 0
        self.max_nesting = 0
        self.current_nesting = 0

    def add(self, *args, **kwargs):
        self.issues.append(make_issue(*args, lines=self.lines, **kwargs))

    def check_block_statements(self, stmts):
        terminated = False
        for stmt in stmts:
            if terminated:
                self.add(
                    "PY_UNREACHABLE",
                    "bug",
                    "medium",
                    stmt.lineno,
                    "Unreachable code detected",
                    f"Code starting on line {stmt.lineno} can never run because the block already exited right above it.",
                    "Statements following return, raise, break, or continue in the same control-flow branch are unreachable.",
                    "Dead code confuses readers and often signals a misplaced return statement or forgotten logic.",
                    "Remove the unreachable lines or move them before the return/raise/break statement.",
                    column=stmt.col_offset + 1,
                )
                break
            if isinstance(stmt, (ast.Return, ast.Raise, ast.Break, ast.Continue)):
                terminated = True

    def visit_Module(self, node):
        self.check_block_statements(node.body)
        self.generic_visit(node)
        for name, info in self.imports.items():
            if name not in self.used_names and not name.startswith("_"):
                self.add(
                    "PY_UNUSED_IMPORT",
                    "quality",
                    "low",
                    info["line"],
                    f"Unused import '{name}'",
                    f"'{name}' is imported on line {info['line']} but never used anywhere in the file.",
                    f"Imported symbol '{name}' has zero references in the module AST.",
                    "Unused imports clutter code, slow down startup, and make dependencies harder to track.",
                    f"Remove the unused import '{name}' or use it where intended.",
                    column=info["col"],
                    auto_fixable=True,
                )

    def visit_Import(self, node):
        for alias in node.names:
            bound = alias.asname or alias.name.split(".")[0]
            self.imports[bound] = {"line": node.lineno, "col": node.col_offset + 1}

    def visit_ImportFrom(self, node):
        for alias in node.names:
            if alias.name == "*":
                self.add(
                    "PY_WILDCARD_IMPORT",
                    "quality",
                    "medium",
                    node.lineno,
                    "Wildcard import 'import *'",
                    f"Line {node.lineno} imports everything from '{node.module or ''}' using '*'.",
                    "Wildcard imports pollute the local namespace and obscure variable origins.",
                    "Hidden name collisions can silently overwrite your functions or variables.",
                    "Import only the exact names you need, like 'from math import sqrt'.",
                    column=node.col_offset + 1,
                )
            else:
                bound = alias.asname or alias.name
                self.imports[bound] = {"line": node.lineno, "col": node.col_offset + 1}

    def visit_Name(self, node):
        if isinstance(node.ctx, ast.Load):
            self.used_names.add(node.id)
        self.generic_visit(node)

    def visit_Attribute(self, node):
        self.generic_visit(node)

    def visit_With(self, node):
        for item in node.items:
            if isinstance(item.context_expr, ast.Call) and get_call_name(item.context_expr.func) == "open":
                self.with_open_calls.add(id(item.context_expr))
        self.check_block_statements(node.body)
        self._enter_nested(node)

    def visit_AsyncWith(self, node):
        self.visit_With(node)

    def _enter_nested(self, node):
        self.current_nesting += 1
        self.max_nesting = max(self.max_nesting, self.current_nesting)
        if self.current_nesting == 5:
            self.add(
                "PY_DEEP_NESTING",
                "quality",
                "medium",
                node.lineno,
                "Deeply nested code block",
                f"Code on line {node.lineno} is nested {self.current_nesting} levels deep, making it hard to follow.",
                f"Control-flow nesting depth reached {self.current_nesting} levels.",
                "Deep nesting increases cognitive load and makes edge-case bugs easy to miss.",
                "Flatten nested checks using early returns ('if not valid: return') or helper functions.",
                column=node.col_offset + 1,
            )
        self.generic_visit(node)
        self.current_nesting -= 1

    def visit_If(self, node):
        self.check_block_statements(node.body)
        self.check_block_statements(node.orelse)
        self._enter_nested(node)

    def visit_For(self, node):
        self.check_block_statements(node.body)
        self.check_block_statements(node.orelse)
        self._enter_nested(node)

    def visit_AsyncFor(self, node):
        self.visit_For(node)

    def visit_While(self, node):
        self.check_block_statements(node.body)
        if isinstance(node.test, ast.Constant) and node.test.value is True:
            has_exit = any(
                isinstance(sub, (ast.Break, ast.Return, ast.Raise))
                or (
                    isinstance(sub, ast.Call)
                    and get_call_name(sub.func) in {"sys.exit", "exit", "quit"}
                )
                for sub in ast.walk(node)
            )
            if not has_exit:
                self.add(
                    "PY_INFINITE_LOOP",
                    "bug",
                    "high",
                    node.lineno,
                    "Possible infinite 'while True' loop",
                    f"The 'while True' loop on line {node.lineno} has no 'break', 'return', or 'raise' inside it.",
                    "Unconditional 'while True' block contains no detectable termination control-flow node.",
                    "Unless this is an intentional background server loop, the program will freeze forever.",
                    "Add a clear exit condition with 'break' or 'return', or replace 'while True' with a loop condition.",
                    column=node.col_offset + 1,
                )
        self._enter_nested(node)

    def visit_Try(self, node):
        self.check_block_statements(node.body)
        for handler in node.handlers:
            self.check_block_statements(handler.body)
            if handler.type is None:
                self.add(
                    "PY_BARE_EXCEPT",
                    "bug",
                    "medium",
                    handler.lineno,
                    "Bare 'except:' catches everything",
                    f"Line {handler.lineno} uses 'except:' without naming what error to catch.",
                    "Bare except clauses catch BaseException subclasses including KeyboardInterrupt and SystemExit.",
                    "It hides real bugs and makes it impossible to interrupt the program normally with Ctrl+C.",
                    "Catch a specific error (like 'except ValueError as exc:') or at minimum 'except Exception as exc:'.",
                    column=handler.col_offset + 1,
                    auto_fixable=True,
                )
            elif len(handler.body) == 1 and isinstance(handler.body[0], ast.Pass):
                self.add(
                    "PY_SILENT_EXCEPT",
                    "bug",
                    "medium",
                    handler.lineno,
                    "Error silently ignored with 'pass'",
                    f"The except block on line {handler.lineno} catches an error and immediately ignores it.",
                    "Empty exception handler suppresses runtime exceptions without logging or recovery.",
                    "Silent failures hide broken behavior and make debugging very difficult.",
                    "Log the error, raise a helpful message, or handle the fallback explicitly instead of 'pass'.",
                    column=handler.col_offset + 1,
                )
        self._enter_nested(node)

    def visit_ClassDef(self, node):
        self.classes_count += 1
        self.generic_visit(node)

    def visit_FunctionDef(self, node):
        self.functions_count += 1
        self.check_block_statements(node.body)

        # Check mutable default arguments
        all_args = list(node.args.posonlyargs) + list(node.args.args)
        defaults = node.args.defaults
        if defaults:
            offset = len(all_args) - len(defaults)
            for idx, default in enumerate(defaults):
                arg = all_args[offset + idx]
                if isinstance(default, (ast.List, ast.Dict, ast.Set)):
                    self.add(
                        "PY_MUTABLE_DEFAULT",
                        "bug",
                        "high",
                        node.lineno,
                        f"Mutable default value for '{arg.arg}'",
                        f"Parameter '{arg.arg}' in function '{node.name}' uses a list/dict/set directly as its default value.",
                        f"Mutable default literal ({type(default).__name__}) in function '{node.name}' is shared across calls.",
                        "Python creates the default list/dict only once! Every future call without that argument will keep modifying the same shared data.",
                        f"Use '{arg.arg}=None' in the function signature, then set '{arg.arg} = []' (or {{}}) inside the function.",
                        column=default.col_offset + 1,
                        auto_fixable=True,
                    )

        for kw_arg, kw_def in zip(node.args.kwonlyargs, node.args.kw_defaults):
            if kw_def is not None and isinstance(kw_def, (ast.List, ast.Dict, ast.Set)):
                self.add(
                    "PY_MUTABLE_DEFAULT",
                    "bug",
                    "high",
                    node.lineno,
                    f"Mutable default value for '{kw_arg.arg}'",
                    f"Keyword parameter '{kw_arg.arg}' in '{node.name}' uses a mutable default literal.",
                    f"Mutable keyword default ({type(kw_def).__name__}) is shared across invocations.",
                    "Changes made during one function call leak into later calls.",
                    f"Default '{kw_arg.arg}=None' and initialize it inside '{node.name}'.",
                    column=kw_def.col_offset + 1,
                    auto_fixable=True,
                )

        # Shadowing built-ins in parameters
        param_names = {
            a.arg
            for a in (
                list(node.args.posonlyargs)
                + list(node.args.args)
                + list(node.args.kwonlyargs)
            )
        }
        for p in sorted(param_names & SHADOWED_BUILTINS):
            self.add(
                "PY_SHADOW_BUILTIN",
                "bug",
                "low",
                node.lineno,
                f"Parameter '{p}' shadows built-in",
                f"Naming a parameter '{p}' hides Python's built-in '{p}()' inside '{node.name}'.",
                f"Parameter identifier '{p}' shadows Python builtin '{p}'.",
                f"Calling '{p}(...)' later inside this function will crash with a TypeError.",
                f"Rename '{p}' to something descriptive like 'user_{p}' or '{p}_items'.",
                column=node.col_offset + 1,
            )

        # Check function length and docstring
        end_line = getattr(node, "end_lineno", node.lineno) or node.lineno
        fn_len = end_line - node.lineno + 1
        if fn_len > 45:
            self.add(
                "PY_LONG_FUNCTION",
                "quality",
                "medium",
                node.lineno,
                f"Function '{node.name}' is very long ({fn_len} lines)",
                f"'{node.name}' spans {fn_len} lines, doing many things in one place.",
                f"Function length ({fn_len} lines) exceeds maintainability threshold (45 lines).",
                "Long functions are harder to read, test, and reuse without introducing bugs.",
                "Split distinct steps inside this function into smaller, well-named helper functions.",
                column=node.col_offset + 1,
            )

        if fn_len >= 6 and not ast.get_docstring(node):
            self.add(
                "PY_MISSING_DOCSTRING",
                "quality",
                "low",
                node.lineno,
                f"Missing docstring on '{node.name}'",
                f"Function '{node.name}' doesn't have a short description explaining what it takes and returns.",
                f"Missing PEP 257 docstring on function '{node.name}'.",
                "A one-line docstring helps teammates (and your future self) understand the function at a glance.",
                f"Add a brief triple-quoted docstring right below 'def {node.name}(...):'.",
                column=node.col_offset + 1,
                auto_fixable=True,
            )

        # Track unused local assignments inside this function
        assigned_locals = {}
        loaded_locals = set()
        for sub in ast.walk(node):
            if isinstance(sub, ast.Name):
                if isinstance(sub.ctx, ast.Store):
                    if sub.id not in param_names and not sub.id.startswith("_"):
                        assigned_locals.setdefault(sub.id, (sub.lineno, sub.col_offset + 1))
                elif isinstance(sub.ctx, ast.Load):
                    loaded_locals.add(sub.id)
        for var_name, (vline, vcol) in assigned_locals.items():
            if var_name not in loaded_locals:
                self.add(
                    "PY_UNUSED_VAR",
                    "bug",
                    "low",
                    vline,
                    f"Unused local variable '{var_name}'",
                    f"Variable '{var_name}' is assigned on line {vline} inside '{node.name}' but never used.",
                    f"Local variable '{var_name}' is written but never read within '{node.name}'.",
                    "Unused variables often mean you accidentally used the wrong variable name later or left dead code behind.",
                    f"Remove '{var_name}' if unneeded, or use it where intended.",
                    column=vcol,
                )

        self.generic_visit(node)

    def visit_AsyncFunctionDef(self, node):
        self.visit_FunctionDef(node)

    def visit_Assign(self, node):
        for target in node.targets:
            if isinstance(target, ast.Name):
                if target.id in SHADOWED_BUILTINS:
                    self.add(
                        "PY_SHADOW_BUILTIN",
                        "bug",
                        "low",
                        node.lineno,
                        f"Variable '{target.id}' overwrites built-in",
                        f"Assigning to '{target.id}' on line {node.lineno} replaces Python's built-in '{target.id}'.",
                        f"Assignment shadows builtin symbol '{target.id}'.",
                        f"Any code below that tries to use '{target.id}()' will fail unexpectedly.",
                        f"Pick a more specific name instead of '{target.id}'.",
                        column=target.col_offset + 1,
                    )

                if (
                    SECRET_NAME_RE.search(target.id)
                    and isinstance(node.value, ast.Constant)
                    and isinstance(node.value.value, str)
                    and node.value.value.strip().lower() not in PLACEHOLDER_VALUES
                ):
                    self.add(
                        "PY_HARDCODED_SECRET",
                        "security",
                        "critical",
                        node.lineno,
                        f"Hardcoded secret in '{target.id}'",
                        f"A real-looking password, secret, or API key is written directly in the code on line {node.lineno}.",
                        f"Sensitive identifier '{target.id}' assigned string literal.",
                        "Anyone who reads this file or sees it pushed to GitHub can steal your credentials.",
                        f"Store the secret in an environment variable and read it via os.environ.get('{target.id.upper()}').",
                        column=node.col_offset + 1,
                        auto_fixable=True,
                    )
        self.generic_visit(node)

    def visit_Constant(self, node):
        if isinstance(node.value, str) and SECRET_VALUE_RE.match(node.value.strip()):
            already_flagged = any(
                i["ruleId"] == "PY_HARDCODED_SECRET" and i["line"] == node.lineno
                for i in self.issues
            )
            if not already_flagged:
                self.add(
                    "PY_SECRET_TOKEN_LITERAL",
                    "security",
                    "critical",
                    node.lineno,
                    "Exposed API token literal",
                    f"Line {node.lineno} contains a string that looks like a live API key or token.",
                    "String literal matches known API credential prefix pattern.",
                    "Leaked tokens can be abused immediately by attackers to access your accounts or rack up bills.",
                    "Revoke this key if it is real and load credentials from environment variables instead.",
                    column=node.col_offset + 1,
                )

    def visit_Compare(self, node):
        for op, comparator in zip(node.ops, node.comparators):
            if isinstance(op, (ast.Eq, ast.NotEq)) and isinstance(comparator, ast.Constant):
                if comparator.value is None:
                    expected = "is" if isinstance(op, ast.Eq) else "is not"
                    self.add(
                        "PY_IDENTITY_COMPARE",
                        "bug",
                        "low",
                        node.lineno,
                        f"Use '{expected} None' instead of '== None'",
                        f"Line {node.lineno} compares against None using '==' or '!=' instead of '{expected}'.",
                        f"Comparison to singleton None should use identity operator '{expected}'.",
                        "Custom objects can override '==' in surprising ways; 'is None' is safer and standard Python.",
                        f"Change it to '{expected} None'.",
                        column=node.col_offset + 1,
                        auto_fixable=True,
                    )
            elif isinstance(op, (ast.Is, ast.IsNot)) and isinstance(comparator, ast.Constant):
                if isinstance(comparator.value, (str, int, float)) and not isinstance(comparator.value, bool):
                    self.add(
                        "PY_IS_LITERAL",
                        "bug",
                        "high",
                        node.lineno,
                        "Using 'is' to compare numbers or text",
                        f"Line {node.lineno} uses 'is' to compare a string or number literal, which checks memory identity instead of value.",
                        f"Identity check ({type(op).__name__}) against literal {repr(comparator.value)}.",
                        "Two strings or numbers with the exact same value can live at different memory locations, making 'is' unpredictably return False!",
                        "Use '==' or '!=' when comparing text or numbers.",
                        column=node.col_offset + 1,
                        auto_fixable=True,
                    )
        self.generic_visit(node)

    def visit_BinOp(self, node):
        if isinstance(node.op, (ast.Div, ast.FloorDiv, ast.Mod)) and is_zero_constant(node.right):
            self.add(
                "PY_ZERO_DIVISION",
                "bug",
                "critical",
                node.lineno,
                "Division by zero",
                f"Line {node.lineno} divides directly by 0, which will immediately crash the program.",
                "Binary division/modulo operation with constant zero denominator.",
                "Python raises ZeroDivisionError and halts execution whenever this line runs.",
                "Check the divisor or guard against zero before dividing.",
                column=node.col_offset + 1,
            )
        self.generic_visit(node)

    def visit_Dict(self, node):
        seen = set()
        for key in node.keys:
            if isinstance(key, ast.Constant) and isinstance(key.value, (str, int, float, bool)):
                if key.value in seen:
                    self.add(
                        "PY_DUPLICATE_DICT_KEY",
                        "bug",
                        "medium",
                        key.lineno,
                        f"Duplicate dictionary key {repr(key.value)}",
                        f"Key {repr(key.value)} appears more than once in the same dictionary on line {key.lineno}.",
                        f"Duplicate literal key {repr(key.value)} in dict literal.",
                        "The later entry silently overwrites the earlier value, which is usually a typo.",
                        "Keep only one entry or rename the duplicate key.",
                        column=key.col_offset + 1,
                    )
                seen.add(key.value)
        self.generic_visit(node)

    def visit_Call(self, node):
        call_name = get_call_name(node.func)

        if call_name in {"eval", "exec"}:
            self.add(
                "PY_CODE_INJECTION",
                "security",
                "critical",
                node.lineno,
                f"Dangerous use of '{call_name}()'",
                f"Line {node.lineno} uses '{call_name}()', which runs text strings as live Python code.",
                f"Call to dynamic code execution builtin '{call_name}()'.",
                "If any user input reaches this call, an attacker can run arbitrary commands and take over your system.",
                "Use ast.literal_eval() for parsing Python data safely, or json.loads() for JSON text.",
                column=node.col_offset + 1,
                auto_fixable=(call_name == "eval"),
            )

        if call_name in {"os.system", "os.popen"} or (
            call_name.startswith("subprocess.")
            and any(
                kw.arg == "shell"
                and isinstance(kw.value, ast.Constant)
                and kw.value.value is True
                for kw in node.keywords
            )
        ):
            self.add(
                "PY_COMMAND_INJECTION",
                "security",
                "critical",
                node.lineno,
                "Command injection risk",
                f"Line {node.lineno} executes a shell command via '{call_name}', which can be tricked if user input is included.",
                f"Shell command execution via '{call_name}' (shell=True / os.system).",
                "Attackers can inject '; rm -rf' or extra shell operators to execute unauthorized system commands.",
                "Use subprocess.run([...], shell=False) with a list of arguments instead of a shell string.",
                column=node.col_offset + 1,
                auto_fixable=call_name.startswith("subprocess."),
            )

        if call_name.endswith(".execute") or call_name.endswith(".executemany"):
            if node.args and is_dynamic_sql(node.args[0]):
                self.add(
                    "PY_SQL_INJECTION",
                    "security",
                    "critical",
                    node.lineno,
                    "SQL Injection vulnerability",
                    f"Line {node.lineno} builds a SQL database query by gluing variables directly into the query string.",
                    "Dynamic string interpolation/concatenation inside database .execute() call.",
                    "An attacker can enter SQL syntax in an input field to bypass login checks, read private data, or delete tables.",
                    "Use parameterized queries instead, e.g., cursor.execute('SELECT * FROM users WHERE id = ?', (user_id,)).",
                    column=node.col_offset + 1,
                    auto_fixable=True,
                )

        if call_name in {"pickle.load", "pickle.loads", "marshal.load", "marshal.loads"}:
            self.add(
                "PY_INSECURE_DESERIALIZE",
                "security",
                "high",
                node.lineno,
                f"Unsafe deserialization with '{call_name}'",
                f"Line {node.lineno} loads data using '{call_name}', which can execute malicious code hidden in untrusted files.",
                f"Untrusted binary deserialization via '{call_name}'.",
                "Loading untrusted pickle/marshal data allows arbitrary code execution.",
                "Use json.loads() or another safe data format when reading external data.",
                column=node.col_offset + 1,
            )

        if call_name == "yaml.load":
            has_safe = any(
                kw.arg == "Loader" and "SafeLoader" in get_call_name(kw.value)
                for kw in node.keywords
            )
            if not has_safe:
                self.add(
                    "PY_YAML_LOAD",
                    "security",
                    "high",
                    node.lineno,
                    "Unsafe 'yaml.load()' without SafeLoader",
                    f"Line {node.lineno} calls yaml.load() without SafeLoader, allowing unsafe object creation.",
                    "yaml.load() invoked without Loader=yaml.SafeLoader.",
                    "Crafted YAML files can execute arbitrary Python code.",
                    "Use yaml.safe_load(...) instead.",
                    column=node.col_offset + 1,
                    auto_fixable=True,
                )

        if call_name in {"hashlib.md5", "hashlib.sha1"}:
            self.add(
                "PY_WEAK_HASH",
                "security",
                "medium",
                node.lineno,
                f"Weak hashing algorithm '{call_name}'",
                f"Line {node.lineno} uses {call_name.split('.')[1].upper()}, an outdated hash function that is easy to crack.",
                f"Use of cryptographically broken hash algorithm '{call_name}'.",
                "If used for passwords or security checks, attackers can forge collisions or crack hashes rapidly.",
                "Use hashlib.sha256() for integrity checks, or bcrypt/argon2/hashlib.scrypt for passwords.",
                column=node.col_offset + 1,
            )

        if call_name.startswith("requests.") and any(
            kw.arg == "verify"
            and isinstance(kw.value, ast.Constant)
            and kw.value.value is False
            for kw in node.keywords
        ):
            self.add(
                "PY_TLS_DISABLED",
                "security",
                "high",
                node.lineno,
                "SSL certificate verification disabled",
                f"Line {node.lineno} passes verify=False to a web request, skipping security certificate checks.",
                "TLS certificate verification disabled via verify=False.",
                "Attackers on the network can intercept or tamper with traffic (man-in-the-middle attack).",
                "Remove verify=False so HTTPS connections verify server certificates properly.",
                column=node.col_offset + 1,
                auto_fixable=True,
            )

        if call_name == "open" and id(node) not in self.with_open_calls:
            self.add(
                "PY_UNCLOSED_FILE",
                "bug",
                "medium",
                node.lineno,
                "File opened without 'with' block",
                f"Line {node.lineno} calls open(...) directly instead of using a 'with open(...) as f:' block.",
                "open() call outside a context manager ('with' statement).",
                "If an error occurs before f.close(), the file stays locked open and changes may not save to disk.",
                "Use 'with open(...) as f:' so Python closes the file automatically even if an error occurs.",
                column=node.col_offset + 1,
            )

        self.generic_visit(node)


def build_improved_python(code, issues):
    lines = code.splitlines()
    applied = []
    out_lines = list(lines)
    needs_os = False
    needs_ast = False
    needs_logging = False

    has_syntax_fix = any(i["category"] == "syntax" and i.get("autoFixable") for i in issues)
    if has_syntax_fix:
        repaired_code, syn_fixes = try_repair_syntax(code)
        if syn_fixes:
            out_lines = repaired_code.splitlines()
            applied.extend(syn_fixes)

    issue_lines = {(i["ruleId"], i["line"]) for i in issues}

    # Apply targeted safe line-level refactors
    transformed = []
    idx = 0
    while idx < len(out_lines):
        line_num = idx + 1
        line = out_lines[idx]
        updated = line

        if ("PY_IDENTITY_COMPARE", line_num) in issue_lines:
            new_u = re.sub(r"==\s*None\b", "is None", updated)
            new_u = re.sub(r"!=\s*None\b", "is not None", new_u)
            if new_u != updated:
                updated = new_u
                applied.append(f"Line {line_num}: replaced '==' with 'is' for None comparison.")

        if ("PY_IS_LITERAL", line_num) in issue_lines:
            new_u = re.sub(r"\bis\s+not\b", "!=", updated)
            new_u = re.sub(r"\bis\b", "==", new_u)
            if new_u != updated:
                updated = new_u
                applied.append(f"Line {line_num}: replaced 'is' literal check with '=='.")

        if ("PY_BARE_EXCEPT", line_num) in issue_lines:
            new_u = re.sub(r"^(\s*)except\s*:", r"\1except Exception as exc:", updated)
            if new_u != updated:
                updated = new_u
                applied.append(f"Line {line_num}: narrowed bare 'except:' to 'except Exception as exc:'.")

        if ("PY_SILENT_EXCEPT", line_num) in issue_lines:
            # Ensure exception variable is bound if we're going to log it
            m_exc = re.match(r"^(\s*except\s+.+?)(?<!as\s\w)\s*:\s*$", updated)
            if m_exc and " as " not in updated:
                updated = f"{m_exc.group(1)} as exc:"
            if idx + 1 < len(out_lines) and out_lines[idx + 1].strip() == "pass":
                pass_indent = re.match(r"^(\s*)", out_lines[idx + 1]).group(1)
                exc_var = "exc"
                m_as = re.search(r"\bas\s+([A-Za-z_]\w*)\s*:", updated)
                if m_as:
                    exc_var = m_as.group(1)
                transformed.append(updated)
                transformed.append(
                    f'{pass_indent}logging.exception("Handled error: %s", {exc_var})'
                )
                needs_logging = True
                applied.append(
                    f"Line {line_num + 1}: replaced silent 'pass' with structured logging.exception()."
                )
                idx += 2
                continue

        if ("PY_HARDCODED_SECRET", line_num) in issue_lines:
            m_sec = re.match(r"^(\s*)([A-Za-z_]\w*)\s*=\s*(['\"]).*\3(.*)$", updated)
            if m_sec:
                indent, var_name, _, trailing = m_sec.groups()
                env_name = var_name.upper()
                updated = f'{indent}{var_name} = os.environ.get("{env_name}", ""){trailing}'
                needs_os = True
                applied.append(f"Line {line_num}: moved hardcoded '{var_name}' to os.environ.get(\"{env_name}\").")

        if ("PY_CODE_INJECTION", line_num) in issue_lines and "eval(" in updated:
            new_u = re.sub(r"\beval\s*\(", "ast.literal_eval(", updated)
            if new_u != updated:
                updated = new_u
                needs_ast = True
                applied.append(f"Line {line_num}: replaced unsafe eval() with ast.literal_eval().")

        if ("PY_YAML_LOAD", line_num) in issue_lines:
            new_u = re.sub(r"\byaml\.load\s*\(", "yaml.safe_load(", updated)
            if new_u != updated:
                updated = new_u
                applied.append(f"Line {line_num}: switched yaml.load() to yaml.safe_load().")

        if ("PY_TLS_DISABLED", line_num) in issue_lines:
            new_u = re.sub(r",\s*verify\s*=\s*False\b", "", updated)
            if new_u != updated:
                updated = new_u
                applied.append(f"Line {line_num}: removed verify=False so TLS certificates are validated.")

        if ("PY_COMMAND_INJECTION", line_num) in issue_lines and "shell=True" in updated:
            new_u = re.sub(r"shell\s*=\s*True", "shell=False", updated)
            if new_u != updated:
                updated = new_u
                applied.append(f"Line {line_num}: set shell=False on subprocess call.")

        if ("PY_SQL_INJECTION", line_num) in issue_lines:
            m_sql = re.match(
                r'^(\s*\w+\.execute(?:many)?\s*\()\s*f(["\'])(.*?)\2\s*\)(.*)$',
                updated,
            )
            if m_sql:
                prefix, quote, body, suffix = m_sql.groups()
                params = re.findall(r"\{([A-Za-z_][A-Za-z0-9_.]*)\}", body)
                if params:
                    safe_sql = re.sub(r"['\"]?\{[A-Za-z_][A-Za-z0-9_.]*\}['\"]?", "?", body)
                    param_tuple = ", ".join(params) + ("," if len(params) == 1 else "")
                    updated = f"{prefix}{quote}{safe_sql}{quote}, ({param_tuple})){suffix}"
                    applied.append(f"Line {line_num}: converted f-string SQL into a parameterized query.")

        has_mut = ("PY_MUTABLE_DEFAULT", line_num) in issue_lines
        has_doc = ("PY_MISSING_DOCSTRING", line_num) in issue_lines
        if has_mut or has_doc:
            m_def = re.match(r"^(\s*(?:async\s+)?def\s+(\w+)\s*\((.*)\)\s*:.*)$", updated)
            if m_def:
                _, fn_name, params_str = m_def.groups()
                indent_match = re.match(r"^(\s*)", updated)
                base_indent = indent_match.group(1) if indent_match else ""
                body_indent = base_indent + "    "
                if idx + 1 < len(out_lines) and out_lines[idx + 1].strip():
                    next_ind = re.match(r"^(\s*)", out_lines[idx + 1])
                    if next_ind and len(next_ind.group(1)) > len(base_indent):
                        body_indent = next_ind.group(1)

                mut_matches = (
                    re.findall(r"\b([A-Za-z_]\w*)\s*=\s*(\[\]|\{\}|set\(\))", params_str)
                    if has_mut
                    else []
                )
                sig_line = (
                    re.sub(r"\b([A-Za-z_]\w*)\s*=\s*(?:\[\]|\{\}|set\(\))", r"\1=None", updated)
                    if mut_matches
                    else updated
                )
                transformed.append(sig_line)

                if has_doc:
                    readable_name = fn_name.replace("_", " ")
                    transformed.append(f'{body_indent}"""Perform {readable_name}."""')
                    applied.append(f"Line {line_num}: added docstring to '{fn_name}()'.")

                for pname, pval in mut_matches:
                    transformed.append(f"{body_indent}if {pname} is None:")
                    transformed.append(f"{body_indent}    {pname} = {pval}")
                    applied.append(
                        f"Line {line_num}: replaced mutable default '{pname}={pval}' with '=None' initialization."
                    )
                idx += 1
                continue

        if ("PY_UNUSED_IMPORT", line_num) in issue_lines:
            if re.match(r"^\s*import\s+[A-Za-z_]\w*(?:\s+as\s+[A-Za-z_]\w*)?\s*$", updated) or re.match(
                r"^\s*from\s+[A-Za-z0-9_.]+\s+import\s+[A-Za-z_]\w*(?:\s+as\s+[A-Za-z_]\w*)?\s*$",
                updated,
            ):
                applied.append(f"Line {line_num}: removed unused import '{updated.strip()}'.")
                idx += 1
                continue

        transformed.append(updated)
        idx += 1

    # Add missing helper imports at the top if introduced by auto-fixes
    final_text = "\n".join(transformed) + ("\n" if code.endswith("\n") else "")
    header_imports = []
    if needs_os and not re.search(r"^\s*import\s+os\b", final_text, re.MULTILINE):
        header_imports.append("import os")
    if needs_ast and not re.search(r"^\s*import\s+ast\b", final_text, re.MULTILINE):
        header_imports.append("import ast")
    if needs_logging and not re.search(r"^\s*import\s+logging\b", final_text, re.MULTILINE):
        header_imports.append("import logging")
    if header_imports:
        final_text = "\n".join(header_imports) + "\n" + final_text

    try:
        ast.parse(final_text)
    except SyntaxError:
        if has_syntax_fix:
            pass
        else:
            return code, []

    return final_text, applied


def analyze_python(code, filename="snippet.py", target_fix=None):
    lines = code.splitlines()
    issues = []
    metrics = {
        "lines": len(lines),
        "nonEmptyLines": sum(1 for ln in lines if ln.strip()),
        "functions": 0,
        "classes": 0,
        "maxNesting": 0,
    }

    tree = None
    syntax_repaired = False
    try:
        tree = ast.parse(code, filename=filename or "snippet.py")
    except SyntaxError as err:
        title, simple, tech, why, fix, auto_fixable = explain_syntax_error(err, lines)
        issues.append(
            make_issue(
                "PY_SYNTAX_ERROR",
                "syntax",
                "critical",
                err.lineno or 1,
                title,
                simple,
                tech,
                why,
                fix,
                lines,
                column=err.offset or 1,
                auto_fixable=auto_fixable,
            )
        )
        repaired_code, _ = try_repair_syntax(code)
        if repaired_code != code:
            try:
                tree = ast.parse(repaired_code, filename=filename or "snippet.py")
                syntax_repaired = True
            except SyntaxError:
                tree = None

    if tree is not None:
        visitor = PythonAnalyzerVisitor(repaired_code.splitlines() if syntax_repaired else lines)
        visitor.visit(tree)
        # Preserve original source snippets when repaired tree ran
        for issue in visitor.issues:
            ln = issue["line"]
            if 1 <= ln <= len(lines):
                issue["snippet"] = lines[ln - 1].strip()
        issues.extend(visitor.issues)
        metrics["functions"] = visitor.functions_count
        metrics["classes"] = visitor.classes_count
        metrics["maxNesting"] = visitor.max_nesting

    fix_candidates = issues
    if target_fix:
        fix_candidates = [
            i
            for i in issues
            if i["ruleId"] == target_fix.get("ruleId") and i["line"] == target_fix.get("line")
        ]

    improved_code, applied_fixes = build_improved_python(code, fix_candidates)
    return {
        "issues": issues,
        "metrics": metrics,
        "improvedCode": improved_code,
        "appliedFixes": applied_fixes,
    }


def main():
    raw = sys.stdin.read()
    payload = json.loads(raw or "{}")
    code = payload.get("code", "")
    filename = payload.get("filename", "snippet.py")
    target_fix = payload.get("targetFix")
    result = analyze_python(code, filename, target_fix=target_fix)
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
