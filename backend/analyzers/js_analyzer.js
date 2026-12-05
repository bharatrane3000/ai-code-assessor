import ts from 'typescript';
import { CATEGORIES, SEVERITIES, makeIssue, getLineSnippet } from './schema.js';

const SECRET_VAR_RE =
  /(password|passwd|pwd|secret|api_?key|access_?key|private_?key|jwt_?secret|^(?:auth_?|access_?|api_?)?token$|(?:auth|access|api|jwt)Token)/i;
const SECRET_VALUE_RE =
  /^(sk-[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/;
const PLACEHOLDER_SECRETS = new Set([
  '',
  'changeme',
  'your-api-key',
  'your_api_key',
  'placeholder',
  'xxx',
  'test',
]);
const SQL_KEYWORDS_RE =
  /\b(select|insert\s+into|update\s+\w+\s+set|delete\s+from|drop\s+table|where)\b/i;

function getScriptKind(language, filename = '') {
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (lower.endsWith('.ts')) return ts.ScriptKind.TS;
  if (lower.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (language === 'typescript') return ts.ScriptKind.TSX;
  return ts.ScriptKind.JSX;
}

function getLineCol(sourceFile, pos) {
  const lc = sourceFile.getLineAndCharacterOfPosition(Math.max(0, pos));
  return { line: lc.line + 1, column: lc.character + 1 };
}

function explainJsSyntaxDiagnostic(diag) {
  const rawMsg = ts.flattenDiagnosticMessageText(diag.messageText, ' ');
  const lower = rawMsg.toLowerCase();

  if (lower.includes("'}' expected") || lower.includes("')' expected") || lower.includes("']' expected")) {
    return {
      title: 'Missing closing bracket or brace',
      simple: `A block or expression is missing its closing symbol (${rawMsg}).`,
      why: 'Unmatched brackets prevent JavaScript/TypeScript from understanding where a function, object, or call ends.',
      fix: 'Check opening {, (, or [ symbols above this line and add the matching closing symbol.',
    };
  }
  if (lower.includes('unterminated string') || lower.includes('unterminated template')) {
    return {
      title: 'Unclosed text string',
      simple: 'A quote (\', ", or `) was opened here without a matching closing quote.',
      why: 'The parser treats the rest of the file as text and fails to run.',
      fix: 'Add the matching closing quote at the end of the text string.',
    };
  }
  if (lower.includes('expected')) {
    return {
      title: 'Syntax typo or missing symbol',
      simple: `The code has a syntax mistake here: ${rawMsg}.`,
      why: 'Syntax errors prevent the JavaScript/TypeScript engine from loading or compiling the file.',
      fix: 'Inspect this line and the line just above it for missing commas, semicolons, operators, or keywords.',
    };
  }
  return {
    title: 'JavaScript / TypeScript syntax error',
    simple: `The parser could not understand this syntax: ${rawMsg}.`,
    why: 'Code with syntax errors cannot be executed.',
    fix: 'Fix the syntax on the highlighted line before running the code.',
  };
}

function isZeroLiteral(node) {
  return ts.isNumericLiteral(node) && Number(node.text) === 0;
}

function hasDynamicSqlTemplateOrConcat(node) {
  if (ts.isTemplateExpression(node)) {
    return SQL_KEYWORDS_RE.test(node.head.text);
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const text = node.getText();
    return SQL_KEYWORDS_RE.test(text);
  }
  return false;
}

function getCalleeText(expr) {
  if (!expr) return '';
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) {
    const left = getCalleeText(expr.expression);
    return left ? `${left}.${expr.name.text}` : expr.name.text;
  }
  return '';
}

function checkStatementsReachability(statements, sourceFile, lines, issues) {
  let terminated = false;
  for (const stmt of statements) {
    if (terminated) {
      const { line, column } = getLineCol(sourceFile, stmt.getStart(sourceFile));
      issues.push(
        makeIssue({
          ruleId: 'JS_UNREACHABLE',
          category: CATEGORIES.BUG,
          severity: SEVERITIES.MEDIUM,
          line,
          column,
          title: 'Unreachable code detected',
          simpleExplanation: `Code starting on line ${line} will never run because the block already exited right above it.`,
          technicalExplanation: 'Statement appears after return, throw, break, or continue in the same block.',
          whyItMatters: 'Dead code adds confusion and often means a return statement was placed too early.',
          howToFix: 'Remove the unreachable lines or move them before the return/throw statement.',
          snippet: getLineSnippet(lines, line),
          autoFixable: true,
        })
      );
      break;
    }
    if (
      ts.isReturnStatement(stmt) ||
      ts.isThrowStatement(stmt) ||
      ts.isBreakStatement(stmt) ||
      ts.isContinueStatement(stmt)
    ) {
      terminated = true;
    }
  }
}

function buildImprovedJs(code, issues) {
  const lines = code.split(/\r?\n/);
  const appliedFixes = [];
  const issueKeys = new Set(issues.map((i) => `${i.ruleId}:${i.line}`));

  const outLines = [];
  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNum = idx + 1;
    let updated = lines[idx];

    if (
      issueKeys.has(`JS_UNREACHABLE:${lineNum}`) &&
      !/[{}]/.test(updated.trim())
    ) {
      appliedFixes.push(`Line ${lineNum}: removed unreachable statement after return/throw.`);
      continue;
    }

    if (
      issueKeys.has(`JS_CONSOLE_LOG:${lineNum}`) &&
      /^\s*console\.log\([^)]*\);?\s*$/.test(updated)
    ) {
      appliedFixes.push(`Line ${lineNum}: removed debug console.log() statement.`);
      continue;
    }

    if (
      issueKeys.has(`JS_UNUSED_VAR:${lineNum}`) &&
      !issueKeys.has(`JS_HARDCODED_SECRET:${lineNum}`) &&
      !/^\s*export\b/.test(updated) &&
      /^\s*(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*(?:['"`][^'"`]*['"`]|\d+(?:\.\d+)?|true|false|null)\s*;?\s*$/.test(
        updated
      )
    ) {
      appliedFixes.push(`Line ${lineNum}: removed unused literal variable declaration.`);
      continue;
    }

    if (issueKeys.has(`JS_ASYNC_NO_AWAIT:${lineNum}`)) {
      const next = updated.replace(/^(\s*(?:export\s+)?)async\s+/, '$1');
      if (next !== updated) {
        updated = next;
        appliedFixes.push(`Line ${lineNum}: removed unnecessary 'async' keyword (no 'await' used).`);
      }
    }

    if (issueKeys.has(`JS_ASSIGN_IN_CONDITION:${lineNum}`)) {
      const next = updated.replace(/(\b(?:if|while)\s*\([^=]+?)\s*=(?!=)\s*/, '$1 === ');
      if (next !== updated) {
        updated = next;
        appliedFixes.push(`Line ${lineNum}: fixed assignment '=' inside condition to '==='.`);
      }
    }

    if (issueKeys.has(`JS_VAR_USAGE:${lineNum}`)) {
      const next = updated.replace(/^(\s*(?:export\s+)?)var\b/, '$1let');
      if (next !== updated) {
        updated = next;
        appliedFixes.push(`Line ${lineNum}: replaced 'var' with block-scoped 'let'.`);
      }
    }

    if (issueKeys.has(`JS_LOOSE_EQUALITY:${lineNum}`)) {
      const next = updated
        .replace(/([^=!<>])===?(?!=)/g, (m, pre) => (m.endsWith('===') ? m : `${pre}===`))
        .replace(/([^!])!=(?!=)/g, '$1!==');
      if (next !== updated) {
        updated = next;
        appliedFixes.push(`Line ${lineNum}: upgraded loose equality (== / !=) to strict (=== / !==).`);
      }
    }

    if (issueKeys.has(`JS_NAN_COMPARE:${lineNum}`)) {
      const next = updated.replace(
        /\b([A-Za-z_$][\w$.]*)\s*={2,3}\s*NaN\b/g,
        'Number.isNaN($1)'
      );
      if (next !== updated) {
        updated = next;
        appliedFixes.push(`Line ${lineNum}: replaced direct NaN comparison with Number.isNaN().`);
      }
    }

    if (issueKeys.has(`JS_DOM_XSS:${lineNum}`) && /\.innerHTML\s*=/.test(updated)) {
      const next = updated.replace(/\.innerHTML\s*=/g, '.textContent =');
      if (next !== updated) {
        updated = next;
        appliedFixes.push(`Line ${lineNum}: changed '.innerHTML =' to '.textContent =' to prevent XSS.`);
      }
    }

    if (issueKeys.has(`JS_HARDCODED_SECRET:${lineNum}`)) {
      const m = updated.match(/^(\s*(?:export\s+)?(?:const|let|var)\s+)([A-Za-z_$][\w$]*)\s*=\s*(['"`]).*\3(.*)$/);
      if (m) {
        const [, prefix, varName, , suffix] = m;
        const envName = varName.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
        updated = `${prefix}${varName} = process.env.${envName} ?? ""${suffix}`;
        appliedFixes.push(`Line ${lineNum}: moved hardcoded '${varName}' to process.env.${envName}.`);
      }
    }

    if (issueKeys.has(`JS_EMPTY_CATCH:${lineNum}`) && /catch\s*\([^)]*\)\s*\{\s*\}/.test(updated)) {
      const next = updated.replace(
        /catch\s*\(([^)]+)\)\s*\{\s*\}/,
        'catch ($1) { console.error("Handled error:", $1); }'
      );
      if (next !== updated) {
        updated = next;
        appliedFixes.push(`Line ${lineNum}: logged error inside previously empty catch block.`);
      }
    }

    outLines.push(updated);
  }

  const candidate = outLines.join('\n');
  if (candidate === code) {
    return { improvedCode: code, appliedFixes: [] };
  }

  const hadOriginalSyntaxError = issues.some((i) => i.category === CATEGORIES.SYNTAX);
  const checkFile = ts.createSourceFile('improved.ts', candidate, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (!hadOriginalSyntaxError && checkFile.parseDiagnostics?.length > 0) {
    return { improvedCode: code, appliedFixes: [] };
  }

  return { improvedCode: candidate, appliedFixes };
}

/**
 * Analyzes JavaScript, JSX, TypeScript, and TSX using TypeScript's real AST parser.
 */
export function analyzeJsTs(code, language = 'javascript', filename = 'snippet.js', targetFix = null) {
  const lines = code.split(/\r?\n/);
  const scriptKind = getScriptKind(language, filename);
  const sourceFile = ts.createSourceFile(
    filename || (language === 'typescript' ? 'snippet.ts' : 'snippet.js'),
    code,
    ts.ScriptTarget.Latest,
    true,
    scriptKind
  );

  const issues = [];
  const metrics = {
    lines: lines.length,
    nonEmptyLines: lines.filter((l) => l.trim().length > 0).length,
    functions: 0,
    classes: 0,
    maxNesting: 0,
  };

  for (const diag of sourceFile.parseDiagnostics || []) {
    const { line, column } = getLineCol(sourceFile, diag.start || 0);
    const info = explainJsSyntaxDiagnostic(diag);
    issues.push(
      makeIssue({
        ruleId: 'JS_SYNTAX_ERROR',
        category: CATEGORIES.SYNTAX,
        severity: SEVERITIES.CRITICAL,
        line,
        column,
        title: info.title,
        simpleExplanation: info.simple,
        technicalExplanation: ts.flattenDiagnosticMessageText(diag.messageText, ' '),
        whyItMatters: info.why,
        howToFix: info.fix,
        snippet: getLineSnippet(lines, line),
      })
    );
  }

  const declaredVars = new Map();
  const referencedIdentifiers = new Set();
  let nesting = 0;

  function pushIssue(opts) {
    issues.push(
      makeIssue({
        ...opts,
        snippet: opts.snippet ?? getLineSnippet(lines, opts.line),
      })
    );
  }

  function visit(node) {
    if (ts.isSourceFile(node)) {
      checkStatementsReachability(node.statements, sourceFile, lines, issues);
    }

    if (ts.isBlock(node)) {
      checkStatementsReachability(node.statements, sourceFile, lines, issues);
    }

    if (ts.isClassDeclaration(node)) {
      metrics.classes += 1;
    }

    if (
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node)
    ) {
      metrics.functions += 1;
      const start = getLineCol(sourceFile, node.getStart(sourceFile));
      const end = getLineCol(sourceFile, node.getEnd());
      const fnLen = end.line - start.line + 1;
      const fnName = node.name?.text || 'anonymous function';

      if (fnLen > 50) {
        pushIssue({
          ruleId: 'JS_LONG_FUNCTION',
          category: CATEGORIES.QUALITY,
          severity: SEVERITIES.MEDIUM,
          line: start.line,
          column: start.column,
          title: `Function '${fnName}' is quite long (${fnLen} lines)`,
          simpleExplanation: `'${fnName}' is ${fnLen} lines long and may be doing too many separate tasks.`,
          technicalExplanation: `Function span (${fnLen} lines) exceeds 50-line readability guideline.`,
          whyItMatters: 'Large functions are harder to understand, test, and maintain without introducing regressions.',
          howToFix: 'Break distinct responsibilities into smaller helper functions with clear names.',
        });
      }

      const isAsync = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
      if (isAsync && node.body) {
        let hasAwait = false;
        const scanAwait = (sub) => {
          if (ts.isAwaitExpression(sub)) {
            hasAwait = true;
            return;
          }
          if (sub !== node && (ts.isFunctionLike(sub) || ts.isClassLike(sub))) return;
          ts.forEachChild(sub, scanAwait);
        };
        scanAwait(node.body);
        if (!hasAwait) {
          pushIssue({
            ruleId: 'JS_ASYNC_NO_AWAIT',
            category: CATEGORIES.BUG,
            severity: SEVERITIES.LOW,
            line: start.line,
            column: start.column,
            title: `'async' function '${fnName}' has no 'await'`,
            simpleExplanation: `Function '${fnName}' is marked 'async', but never uses 'await' inside.`,
            technicalExplanation: 'Async function always wraps its return value in a Promise without awaiting anything.',
            whyItMatters: 'Callers may treat a synchronous result as async unnecessarily, or you may have forgotten an await keyword before a Promise call.',
            howToFix: "Add 'await' before asynchronous calls inside the function, or remove 'async' if not needed.",
            autoFixable: true,
          });
        }
      }
    }

    if (
      ts.isIfStatement(node) ||
      ts.isForStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isTryStatement(node)
    ) {
      nesting += 1;
      metrics.maxNesting = Math.max(metrics.maxNesting, nesting);
      if (nesting === 5) {
        const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));
        pushIssue({
          ruleId: 'JS_DEEP_NESTING',
          category: CATEGORIES.QUALITY,
          severity: SEVERITIES.MEDIUM,
          line,
          column,
          title: 'Deeply nested logic',
          simpleExplanation: `Code on line ${line} is nested ${nesting} levels deep, which is hard to trace.`,
          technicalExplanation: `Control-flow nesting reached ${nesting} levels.`,
          whyItMatters: 'Deeply nested blocks make edge cases easy to miss and bugs hard to spot.',
          howToFix: 'Use early returns (guard clauses) or extract inner blocks into helper functions.',
        });
      }
      ts.forEachChild(node, visit);
      nesting -= 1;
      return;
    }

    // Variable declarations: var usage, hardcoded secrets, tracking unused vars
    if (ts.isVariableStatement(node)) {
      const isVar = (node.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) === 0;
      if (isVar) {
        const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));
        pushIssue({
          ruleId: 'JS_VAR_USAGE',
          category: CATEGORIES.BUG,
          severity: SEVERITIES.LOW,
          line,
          column,
          title: "Outdated 'var' keyword",
          simpleExplanation: `Line ${line} declares a variable with 'var', which leaks outside if/for blocks.`,
          technicalExplanation: "'var' declarations are function-scoped and hoisted instead of block-scoped.",
          whyItMatters: "Using 'var' in loops or conditionals often causes unexpected value overwrites.",
          howToFix: "Use 'const' for values that never change, or 'let' if the variable will be reassigned.",
          autoFixable: true,
        });
      }
    }

    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const varName = node.name.text;
      const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));
      if (!varName.startsWith('_')) {
        declaredVars.set(varName, { line, column, node: node.name });
      }
      if (
        node.initializer &&
        ts.isStringLiteralLike(node.initializer) &&
        SECRET_VAR_RE.test(varName) &&
        !PLACEHOLDER_SECRETS.has(node.initializer.text.trim().toLowerCase())
      ) {
        pushIssue({
          ruleId: 'JS_HARDCODED_SECRET',
          category: CATEGORIES.SECURITY,
          severity: SEVERITIES.CRITICAL,
          line,
          column,
          title: `Hardcoded secret in '${varName}'`,
          simpleExplanation: `A password, API key, or secret token is written directly in the code on line ${line}.`,
          technicalExplanation: `Sensitive variable '${varName}' initialized with string literal.`,
          whyItMatters: 'If this code is shared or committed to Git, anyone can read and abuse your credentials.',
          howToFix: `Read '${varName}' from environment variables (e.g., process.env.${varName.toUpperCase()}) instead.`,
          autoFixable: true,
        });
      }
    }

    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const isDeclarationName =
        parent &&
        ((ts.isVariableDeclaration(parent) && parent.name === node) ||
          (ts.isParameter(parent) && parent.name === node) ||
          (ts.isFunctionDeclaration(parent) && parent.name === node) ||
          (ts.isPropertyAccessExpression(parent) && parent.name === node));
      if (!isDeclarationName) {
        referencedIdentifiers.add(node.text);
      }
    }

    if (ts.isStringLiteralLike(node) && SECRET_VALUE_RE.test(node.text.trim())) {
      const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));
      pushIssue({
        ruleId: 'JS_SECRET_TOKEN_LITERAL',
        category: CATEGORIES.SECURITY,
        severity: SEVERITIES.CRITICAL,
        line,
        column,
        title: 'Exposed API key literal',
        simpleExplanation: `Line ${line} contains a string matching the format of a real API key or access token.`,
        technicalExplanation: 'String literal matches known credential prefix pattern.',
        whyItMatters: 'Exposed credentials can be stolen from source code or browser bundles.',
        howToFix: 'Revoke the credential if real and load it securely via backend environment variables.',
      });
    }

    // Condition assignment bug: if (x = 5)
    if (
      (ts.isIfStatement(node) || ts.isWhileStatement(node)) &&
      ts.isBinaryExpression(node.expression) &&
      node.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const { line, column } = getLineCol(sourceFile, node.expression.getStart(sourceFile));
      pushIssue({
        ruleId: 'JS_ASSIGN_IN_CONDITION',
        category: CATEGORIES.BUG,
        severity: SEVERITIES.HIGH,
        line,
        column,
        title: "Assignment '=' inside condition",
        simpleExplanation: `Line ${line} uses '=' (setting a value) inside an if/while check instead of '===' (comparing).`,
        technicalExplanation: 'Assignment expression used directly as conditional test expression.',
        whyItMatters: 'Instead of checking a value, this overwrites the variable and can make the condition always true or false.',
        howToFix: "Use '===' to compare values, or move the assignment before the condition.",
        autoFixable: true,
      });
    }

    // Binary checks: == / !=, === NaN, / 0, .innerHTML =
    if (ts.isBinaryExpression(node)) {
      const opKind = node.operatorToken.kind;
      const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));

      if (opKind === ts.SyntaxKind.EqualsEqualsToken || opKind === ts.SyntaxKind.ExclamationEqualsToken) {
        const isNullCheck =
          node.left.kind === ts.SyntaxKind.NullKeyword || node.right.kind === ts.SyntaxKind.NullKeyword;
        if (!isNullCheck) {
          pushIssue({
            ruleId: 'JS_LOOSE_EQUALITY',
            category: CATEGORIES.BUG,
            severity: SEVERITIES.MEDIUM,
            line,
            column,
            title: "Loose equality ('==' / '!=') comparison",
            simpleExplanation: `Line ${line} uses '==' or '!=', which silently converts data types before comparing (so 0 == "" is true!).`,
            technicalExplanation: 'Abstract equality comparison performs implicit type coercion.',
            whyItMatters: 'Unexpected type conversions cause subtle bugs (like "5" matching 5 or false matching 0).',
            howToFix: "Use strict equality ('===' or '!==') so both value and type must match.",
            autoFixable: true,
          });
        }
      }

      if (
        (opKind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          opKind === ts.SyntaxKind.EqualsEqualsToken) &&
        ((ts.isIdentifier(node.right) && node.right.text === 'NaN') ||
          (ts.isIdentifier(node.left) && node.left.text === 'NaN'))
      ) {
        pushIssue({
          ruleId: 'JS_NAN_COMPARE',
          category: CATEGORIES.BUG,
          severity: SEVERITIES.HIGH,
          line,
          column,
          title: 'Comparing directly to NaN always fails',
          simpleExplanation: `Line ${line} checks '=== NaN', which is always false in JavaScript — even when the value IS NaN!`,
          technicalExplanation: 'IEEE 754 NaN is never equal to itself under == or ===.',
          whyItMatters: 'Error checks using === NaN silently fail to catch invalid numbers.',
          howToFix: 'Use Number.isNaN(value) instead.',
          autoFixable: true,
        });
      }

      if (
        (opKind === ts.SyntaxKind.SlashToken || opKind === ts.SyntaxKind.PercentToken) &&
        isZeroLiteral(node.right)
      ) {
        pushIssue({
          ruleId: 'JS_ZERO_DIVISION',
          category: CATEGORIES.BUG,
          severity: SEVERITIES.HIGH,
          line,
          column,
          title: 'Division by zero',
          simpleExplanation: `Line ${line} divides directly by 0, producing Infinity or NaN.`,
          technicalExplanation: 'Literal zero denominator in division or modulo expression.',
          whyItMatters: 'Infinity or NaN values propagate silently through calculations and break UI or database numbers.',
          howToFix: 'Guard against zero divisors before dividing.',
        });
      }

      if (
        opKind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        (node.left.name.text === 'innerHTML' || node.left.name.text === 'outerHTML')
      ) {
        pushIssue({
          ruleId: 'JS_DOM_XSS',
          category: CATEGORIES.SECURITY,
          severity: SEVERITIES.HIGH,
          line,
          column,
          title: `Potential XSS via .${node.left.name.text}`,
          simpleExplanation: `Line ${line} writes raw HTML into the page with .${node.left.name.text}.`,
          technicalExplanation: `Unsafe DOM sink assignment to .${node.left.name.text}.`,
          whyItMatters: 'If any part of that content comes from a user or external API, malicious <script> tags can run in visitors’ browsers (Cross-Site Scripting).',
          howToFix: 'Use .textContent for plain text, or sanitize HTML with DOMPurify before rendering.',
          autoFixable: node.left.name.text === 'innerHTML',
        });
      }
    }

    // Empty catch blocks
    if (ts.isCatchClause(node) && node.block.statements.length === 0) {
      const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));
      pushIssue({
        ruleId: 'JS_EMPTY_CATCH',
        category: CATEGORIES.BUG,
        severity: SEVERITIES.MEDIUM,
        line,
        column,
        title: 'Empty catch block hides errors',
        simpleExplanation: `The catch block on line ${line} catches an error and does nothing with it.`,
        technicalExplanation: 'Empty catch block silently swallows runtime exceptions.',
        whyItMatters: 'When something fails, the app silently breaks with no clue in the console or logs.',
        howToFix: 'Log the error or show a helpful message to the user inside catch { ... }.',
        autoFixable: true,
      });
    }

    // Duplicate object keys
    if (ts.isObjectLiteralExpression(node)) {
      const seenKeys = new Set();
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop) && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))) {
          const keyName = prop.name.text;
          if (seenKeys.has(keyName)) {
            const { line, column } = getLineCol(sourceFile, prop.getStart(sourceFile));
            pushIssue({
              ruleId: 'JS_DUPLICATE_KEY',
              category: CATEGORIES.BUG,
              severity: SEVERITIES.MEDIUM,
              line,
              column,
              title: `Duplicate object key '${keyName}'`,
              simpleExplanation: `Property '${keyName}' is defined twice in the same object on line ${line}.`,
              technicalExplanation: `Duplicate property key '${keyName}' in object literal.`,
              whyItMatters: 'The second value silently overwrites the first, which is almost always an accidental copy-paste bug.',
              howToFix: `Keep only one '${keyName}' property or rename one of them.`,
            });
          }
          seenKeys.add(keyName);
        }
      }
    }

    // JSX dangerouslySetInnerHTML
    if (ts.isJsxAttribute(node) && node.name.text === 'dangerouslySetInnerHTML') {
      const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));
      pushIssue({
        ruleId: 'JS_DANGEROUS_HTML',
        category: CATEGORIES.SECURITY,
        severity: SEVERITIES.HIGH,
        line,
        column,
        title: 'XSS risk with dangerouslySetInnerHTML',
        simpleExplanation: `Line ${line} injects raw HTML directly into React with dangerouslySetInnerHTML.`,
        technicalExplanation: 'React dangerouslySetInnerHTML bypasses built-in XSS escaping.',
        whyItMatters: 'Untrusted HTML can execute attacker JavaScript inside a user’s session.',
        howToFix: 'Render plain JSX text instead, or sanitize HTML first with DOMPurify.',
      });
    }

    // Call expression checks: eval, new Function, document.write, SQLi, exec, Math.random, console.log
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') {
      const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));
      pushIssue({
        ruleId: 'JS_EVAL_EXEC',
        category: CATEGORIES.SECURITY,
        severity: SEVERITIES.CRITICAL,
        line,
        column,
        title: "Dynamic code execution with 'new Function()'",
        simpleExplanation: `Line ${line} builds executable code from strings using new Function().`,
        technicalExplanation: 'Dynamic code generation via Function constructor.',
        whyItMatters: 'If user data reaches this string, attackers can run arbitrary JavaScript.',
        howToFix: 'Replace dynamic code strings with regular functions or JSON data parsing.',
      });
    }

    if (ts.isCallExpression(node)) {
      const callee = getCalleeText(node.expression);
      const { line, column } = getLineCol(sourceFile, node.getStart(sourceFile));

      if (callee === 'eval') {
        pushIssue({
          ruleId: 'JS_EVAL_EXEC',
          category: CATEGORIES.SECURITY,
          severity: SEVERITIES.CRITICAL,
          line,
          column,
          title: "Dangerous 'eval()' call",
          simpleExplanation: `Line ${line} uses eval(), which executes a string as live JavaScript code.`,
          technicalExplanation: 'Call to eval() introduces code injection and optimization penalties.',
          whyItMatters: 'Any untrusted input passed into eval() gives attackers full code execution.',
          howToFix: 'Use JSON.parse() for data, or standard functions/maps instead of eval().',
        });
      }

      if (callee === 'document.write' || callee === 'document.writeln') {
        pushIssue({
          ruleId: 'JS_DOM_XSS',
          category: CATEGORIES.SECURITY,
          severity: SEVERITIES.HIGH,
          line,
          column,
          title: `Unsafe '${callee}()' call`,
          simpleExplanation: `Line ${line} uses ${callee}(), which writes raw HTML and can wipe out the page.`,
          technicalExplanation: `Unsafe DOM injection sink ${callee}().`,
          whyItMatters: 'It exposes the page to Cross-Site Scripting (XSS) and breaks modern async loading.',
          howToFix: 'Create DOM elements safely with document.createElement() and textContent.',
        });
      }

      if ((callee === 'exec' || callee === 'execSync' || callee.endsWith('.exec') || callee.endsWith('.execSync')) && node.arguments.length > 0) {
        const arg0 = node.arguments[0];
        if (ts.isTemplateExpression(arg0) || (ts.isBinaryExpression(arg0) && arg0.operatorToken.kind === ts.SyntaxKind.PlusToken)) {
          pushIssue({
            ruleId: 'JS_COMMAND_INJECTION',
            category: CATEGORIES.SECURITY,
            severity: SEVERITIES.CRITICAL,
            line,
            column,
            title: 'Shell command injection risk',
            simpleExplanation: `Line ${line} combines variables into a shell command passed to ${callee}().`,
            technicalExplanation: `Dynamic shell command string passed to ${callee}().`,
            whyItMatters: 'Attackers can include characters like ; or && to run extra system commands on your server.',
            howToFix: 'Use execFile() or spawn() with an array of separate arguments instead of a shell string.',
          });
        }
      }

      if ((callee.endsWith('.query') || callee.endsWith('.execute')) && node.arguments.length > 0) {
        if (hasDynamicSqlTemplateOrConcat(node.arguments[0])) {
          pushIssue({
            ruleId: 'JS_SQL_INJECTION',
            category: CATEGORIES.SECURITY,
            severity: SEVERITIES.CRITICAL,
            line,
            column,
            title: 'SQL Injection vulnerability',
            simpleExplanation: `Line ${line} builds a SQL query by inserting variables directly into the SQL text.`,
            technicalExplanation: `Unparameterized dynamic SQL string passed to ${callee}().`,
            whyItMatters: 'Attackers can manipulate input fields to steal, alter, or delete database records.',
            howToFix: 'Use parameterized placeholders (like $1 or ?) and pass values as a separate array.',
          });
        }
      }

      if (callee === 'console.log') {
        pushIssue({
          ruleId: 'JS_CONSOLE_LOG',
          category: CATEGORIES.QUALITY,
          severity: SEVERITIES.LOW,
          line,
          column,
          title: 'Debug console.log() left in code',
          simpleExplanation: `Line ${line} has a console.log() statement, which is usually left over from debugging.`,
          technicalExplanation: 'Unstructured console.log call in application code.',
          whyItMatters: 'Debug logs can leak sensitive data in production or clutter browser/server output.',
          howToFix: 'Remove temporary debug logs or use a structured logger.',
          autoFixable: true,
        });
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  // Flag unused top/local declared variables when code parsed cleanly
  if ((sourceFile.parseDiagnostics || []).length === 0) {
    for (const [name, info] of declaredVars.entries()) {
      if (!referencedIdentifiers.has(name)) {
        pushIssue({
          ruleId: 'JS_UNUSED_VAR',
          category: CATEGORIES.BUG,
          severity: SEVERITIES.LOW,
          line: info.line,
          column: info.column,
          title: `Unused variable '${name}'`,
          simpleExplanation: `Variable '${name}' is created on line ${info.line}, but never used anywhere.`,
          technicalExplanation: `Declared variable '${name}' has zero references.`,
          whyItMatters: 'Unused variables clutter code and sometimes signal an unfinished calculation or typo.',
          howToFix: `Remove '${name}' if unnecessary, or reference it where needed.`,
        });
      }
    }
  }

  const fixCandidates = targetFix
    ? issues.filter((i) => i.ruleId === targetFix.ruleId && i.line === targetFix.line)
    : issues;

  const { improvedCode, appliedFixes } = buildImprovedJs(code, fixCandidates);
  return {
    issues,
    metrics,
    improvedCode,
    appliedFixes,
  };
}
