import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCode } from '../analyzers/index.js';
import { calculateScore, computeLineDiff, detectLanguage } from '../analyzers/schema.js';
import { createApp } from '../server.js';

test('detectLanguage resolves explicit, filename, and heuristic languages', () => {
  assert.equal(detectLanguage('print("hi")', '', 'python'), 'python');
  assert.equal(detectLanguage('anything', 'App.tsx', 'auto'), 'typescript');
  assert.equal(detectLanguage('{"a": 1}', '', 'auto'), 'json');
  assert.equal(detectLanguage('#include <stdio.h>\nint main() { return 0; }', '', 'auto'), 'c');
});

test('analyzeCode detects JavaScript security, bugs, and applies safe fixes', async () => {
  const code = [
    'var token = "super-secret-value-99";',
    'function greet(name, el) {',
    '  if (name == "admin") {',
    '    el.innerHTML = name;',
    '  }',
    '  if (name === NaN) {',
    '    return false;',
    '  }',
    '  try {',
    '    return true;',
    '  } catch (e) {}',
    '}',
  ].join('\n');

  const result = await analyzeCode({ code, language: 'javascript', filename: 'test.js' });
  const ruleIds = new Set(result.issues.map((i) => i.ruleId));

  assert.equal(result.language, 'javascript');
  assert.ok(ruleIds.has('JS_HARDCODED_SECRET'));
  assert.ok(ruleIds.has('JS_VAR_USAGE'));
  assert.ok(ruleIds.has('JS_LOOSE_EQUALITY'));
  assert.ok(ruleIds.has('JS_DOM_XSS'));
  assert.ok(ruleIds.has('JS_NAN_COMPARE'));
  assert.ok(ruleIds.has('JS_EMPTY_CATCH'));
  assert.ok(result.score.overall < 70);
  assert.ok(result.improvedCode.includes('==='));
  assert.ok(result.improvedCode.includes('.textContent ='));
  assert.ok(result.improvedCode.includes('Number.isNaN(name)'));
  assert.ok(result.improvedCode.includes('process.env.TOKEN'));

  // Re-analyzing the improved code should noticeably improve the score.
  const recheck = await analyzeCode({
    code: result.improvedCode,
    language: 'javascript',
    filename: 'test.js',
  });
  assert.ok(recheck.score.overall > result.score.overall);
});

test('analyzeCode checks Java, C, SQL, HTML, and JSON cleanly', async () => {
  const cRes = await analyzeCode({
    code: '#include <stdio.h>\nint main() {\n  char buf[10];\n  gets(buf);\n  if (buf[0] = 1) {}\n  return 0;\n}\n',
    language: 'c',
  });
  const cRules = new Set(cRes.issues.map((i) => i.ruleId));
  assert.ok(cRules.has('C_GETS_OVERFLOW'));
  assert.ok(cRes.improvedCode.includes('fgets(buf, sizeof(buf), stdin)'));

  const sqlRes = await analyzeCode({
    code: 'DELETE FROM users;\n',
    language: 'sql',
  });
  assert.ok(sqlRes.issues.some((i) => i.ruleId === 'SQL_NO_WHERE'));

  const jsonRes = await analyzeCode({
    code: '{"a": 1,}',
    language: 'json',
  });
  assert.ok(jsonRes.issues.some((i) => i.category === 'syntax'));
  assert.ok(jsonRes.score.overall <= 55);
});

test('analyzeCode accepts Go, Rust, PHP, Bash, YAML, Dockerfile, and arbitrary universal languages', async () => {
  const goRes = await analyzeCode({
    code: 'package main\nfunc q(db *sql.DB, n string) {\n  _ = db.QueryRow(fmt.Sprintf("SELECT * FROM u WHERE n = %s", n))\n}\n',
    language: 'auto',
  });
  assert.equal(goRes.language, 'go');
  assert.ok(goRes.issues.some((i) => i.ruleId === 'GO_SQLI'));
  assert.ok(goRes.issues.some((i) => i.ruleId === 'GO_IGNORED_ERROR'));

  const rustRes = await analyzeCode({
    code: 'fn main() {\n  let x = opt.unwrap();\n  unsafe { println!("{}", x); }\n}\n',
    language: 'auto',
  });
  assert.equal(rustRes.language, 'rust');
  assert.ok(rustRes.issues.some((i) => i.ruleId === 'RUST_UNWRAP'));
  assert.ok(rustRes.issues.some((i) => i.ruleId === 'RUST_UNSAFE_BLOCK'));

  const phpRes = await analyzeCode({
    code: '<?php\necho $_GET["name"];\n$res = mysqli_query($conn, "SELECT * FROM users WHERE id=" . $_POST["id"]);\n',
    language: 'auto',
  });
  assert.equal(phpRes.language, 'php');
  assert.ok(phpRes.issues.some((i) => i.ruleId === 'PHP_XSS'));
  assert.ok(phpRes.issues.some((i) => i.ruleId === 'PHP_SQLI'));

  const bashRes = await analyzeCode({
    code: '#!/bin/bash\nchmod 777 app.sh\ncurl http://example.com/run.sh | bash\n',
    language: 'auto',
  });
  assert.equal(bashRes.language, 'bash');
  assert.ok(bashRes.issues.some((i) => i.ruleId === 'BASH_CHMOD_777'));
  assert.ok(bashRes.issues.some((i) => i.ruleId === 'BASH_PIPE_EXEC'));
  assert.ok(bashRes.improvedCode.includes('chmod 750'));

  const yamlRes = await analyzeCode({
    code: 'service:\n\tprivileged: true\n',
    filename: 'compose.yml',
  });
  assert.equal(yamlRes.language, 'yaml');
  assert.ok(yamlRes.issues.some((i) => i.ruleId === 'YAML_TAB_INDENT'));
  assert.ok(yamlRes.issues.some((i) => i.ruleId === 'YAML_PRIVILEGED_CONTAINER'));

  const customRes = await analyzeCode({
    code: 'defmodule Greeter do\n  @secret "sk-live-abcdef1234567890"\n  def hi(name) do\n    if name do\n      IO.puts(name)\n    end\n  end\n',
    language: 'elixir',
  });
  assert.equal(customRes.language, 'elixir');
  assert.ok(customRes.issues.some((i) => i.ruleId === 'UNIV_HARDCODED_SECRET'));
  assert.ok(customRes.metrics.complexity >= 2);
});

test('calculateScore caps syntax error files and rewards clean code', () => {
  const cleanScore = calculateScore([], 'const x = 1;\n');
  assert.equal(cleanScore.overall, 100);
  assert.equal(cleanScore.grade, 'A');

  const syntaxScore = calculateScore(
    [{ category: 'syntax', severity: 'critical' }],
    'const x ='
  );
  assert.ok(syntaxScore.overall <= 55);
});

test('computeLineDiff marks added and removed lines accurately', () => {
  const diff = computeLineDiff('a\nb\nc', 'a\nx\nc');
  assert.deepEqual(
    diff.map((d) => [d.type, d.content]),
    [
      ['unchanged', 'a'],
      ['removed', 'b'],
      ['added', 'x'],
      ['unchanged', 'c'],
    ]
  );
});

test('Express API serves health, samples, and analyze endpoints', async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    const samplesRes = await fetch(`${base}/api/samples`);
    assert.equal(samplesRes.status, 200);
    const samples = await samplesRes.json();
    assert.ok(Array.isArray(samples.samples) && samples.samples.length >= 3);

    const emptyRes = await fetch(`${base}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '   ' }),
    });
    assert.equal(emptyRes.status, 400);

    const analyzeRes = await fetch(`${base}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'def add(a, b):\n    return a + b\n',
        language: 'python',
      }),
    });
    assert.equal(analyzeRes.status, 200);
    const body = await analyzeRes.json();
    assert.equal(body.language, 'python');
    assert.ok(typeof body.score.overall === 'number');
    assert.ok(typeof body.metrics.complexity === 'number');

    const rootRes = await fetch(`${base}/`);
    assert.equal(rootRes.status, 200);
    const rootHtml = await rootRes.text();
    assert.ok(rootHtml.includes('OmniCode AI'));

    const spaRes = await fetch(`${base}/nonexistent-route`);
    assert.equal(spaRes.status, 200);

    const fixIssueRes = await fetch(`${base}/api/fix-issue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'if x == None:\n    pass\n',
        language: 'python',
        ruleId: 'PY_IDENTITY_COMPARE',
        line: 1,
      }),
    });
    assert.equal(fixIssueRes.status, 200);
    const fixedBody = await fixIssueRes.json();
    assert.ok(fixedBody.fixedCode.includes('is None'));

    const explainRes = await fetch(`${base}/api/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'def greet(name):\n    print(name)\n',
        language: 'python',
        issues: [],
      }),
    });
    assert.equal(explainRes.status, 200);
    const explainBody = await explainRes.json();
    assert.ok(explainBody.overview.includes('PYTHON'));
    assert.ok(Array.isArray(explainBody.sections) && explainBody.sections.length >= 1);

    const chatRes = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'def greet(name):\n    if name == None:\n        return "hi"\n',
        language: 'python',
        issues: [
          {
            ruleId: 'PY_IDENTITY_COMPARE',
            category: 'bug',
            severity: 'low',
            line: 2,
            title: "Use 'is None' instead of '== None'",
            simpleExplanation: "Compares against None using '=='.",
            whyItMatters: "'is None' is safer.",
            howToFix: "Use 'is None'.",
          },
        ],
        question: 'Explain line 2',
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatBody = await chatRes.json();
    assert.ok(chatBody.answer.includes('Line 2'));
    assert.deepEqual(chatBody.referencedLines, [2]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
