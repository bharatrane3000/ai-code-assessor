import path from 'node:path';

export const CATEGORIES = {
  SYNTAX: 'syntax',
  BUG: 'bug',
  SECURITY: 'security',
  QUALITY: 'quality',
};

export const SEVERITIES = {
  CRITICAL: 'critical',
  HIGH: 'high',
  MEDIUM: 'medium',
  LOW: 'low',
};

const EXT_TO_LANGUAGE = {
  '.py': 'python',
  '.pyw': 'python',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.java': 'java',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.cxx': 'cpp',
  '.hpp': 'cpp',
  '.cs': 'csharp',
  '.go': 'go',
  '.rs': 'rust',
  '.php': 'php',
  '.rb': 'ruby',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.swift': 'swift',
  '.scala': 'scala',
  '.dart': 'dart',
  '.pl': 'perl',
  '.pm': 'perl',
  '.lua': 'lua',
  '.r': 'r',
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.ps1': 'powershell',
  '.sql': 'sql',
  '.html': 'html',
  '.htm': 'html',
  '.css': 'css',
  '.scss': 'css',
  '.json': 'json',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.xml': 'xml',
  '.svg': 'xml',
  '.sol': 'solidity',
  '.ex': 'elixir',
  '.exs': 'elixir',
  '.hs': 'haskell',
  '.jl': 'julia',
  '.tf': 'terraform',
  '.graphql': 'graphql',
  '.gql': 'graphql',
};

const LANGUAGE_ALIASES = {
  py: 'python',
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  'c++': 'cpp',
  'c#': 'csharp',
  cs: 'csharp',
  golang: 'go',
  rs: 'rust',
  rb: 'ruby',
  kt: 'kotlin',
  sh: 'bash',
  shell: 'bash',
  yml: 'yaml',
  other: 'universal',
};

export const SUPPORTED_LANGUAGES = [
  'auto',
  'python',
  'javascript',
  'typescript',
  'java',
  'c',
  'cpp',
  'csharp',
  'go',
  'rust',
  'php',
  'ruby',
  'kotlin',
  'swift',
  'dart',
  'scala',
  'bash',
  'powershell',
  'sql',
  'html',
  'css',
  'json',
  'yaml',
  'xml',
  'dockerfile',
  'solidity',
  'universal',
];

/**
 * Normalizes any user-supplied language label or infers it from filename/code heuristics.
 * Accepts all programming languages cleanly via specialized rules or universal analysis.
 */
export function detectLanguage(code = '', filename = '', requestedLanguage = 'auto') {
  const rawReq = (requestedLanguage || 'auto').toLowerCase().trim();
  const req = LANGUAGE_ALIASES[rawReq] || rawReq;
  if (req && req !== 'auto') {
    return req;
  }

  if (filename) {
    const base = path.basename(filename.toLowerCase());
    if (base === 'dockerfile' || base.startsWith('dockerfile.')) {
      return 'dockerfile';
    }
    const ext = path.extname(base);
    if (EXT_TO_LANGUAGE[ext]) {
      return EXT_TO_LANGUAGE[ext];
    }
    if (ext.length > 1 && /^[a-z0-9]+$/.test(ext.slice(1))) {
      return ext.slice(1);
    }
  }

  const trimmed = code.trim();
  if (!trimmed) return 'python';

  if (/<\?php\b|\$_(?:GET|POST|REQUEST|COOKIE|SESSION|SERVER)\b/i.test(trimmed)) {
    return 'php';
  }
  if (/^(?:#!\/(?:usr\/)?bin\/(?:env\s+)?(?:bash|sh|zsh))\b/m.test(trimmed) || /^\s*(?:set -[euxo]+|export\s+\w+=|chmod\s+\d+|echo\s+"?\$(?!_)|\bcurl\s+|\[\s+-[a-z]\s+)/m.test(trimmed)) {
    return 'bash';
  }
  if (/^FROM\s+[^\s]+[\s\S]*(?:RUN|COPY|ADD|WORKDIR|CMD|ENTRYPOINT)\b/m.test(trimmed)) {
    return 'dockerfile';
  }
  if (/^[\[{]/.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      if (/"\s*:\s*/.test(trimmed) && !/\b(function|const|let|var|def|class|fn|func)\b/.test(trimmed)) {
        return 'json';
      }
    }
  }
  if (/<!doctype\s+html|<html\b|<head\b|<body\b|<div\b|<script\b/i.test(trimmed)) {
    return 'html';
  }
  if (/^<\?xml\b|<[A-Za-z_][\w:-]*(?:\s+[^>]*)?>[\s\S]*<\/[A-Za-z_][\w:-]*>\s*$/.test(trimmed)) {
    return 'xml';
  }
  if (/\b(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE)\b/i.test(trimmed) && !/\b(def |function |const |class |public static|func |fn )\b/.test(trimmed)) {
    return 'sql';
  }
  if (/^\s*package\s+\w+\s*$/m.test(trimmed) && /\bfunc\s+\w+\s*\(/.test(trimmed)) {
    return 'go';
  }
  if (/\bfn\s+\w+\s*\(/.test(trimmed) && /\b(let\s+mut\b|println!\s*\(|impl\s+|match\s+\w+|::new\s*\()/.test(trimmed)) {
    return 'rust';
  }
  if (/\busing\s+System\b|\bConsole\.WriteLine\b|\bnamespace\s+[A-Z][\w.]*\s*\{/.test(trimmed)) {
    return 'csharp';
  }
  if (/\bfun\s+\w+\s*\(/.test(trimmed) && /\b(val|var)\s+\w+/.test(trimmed)) {
    return 'kotlin';
  }
  if (/\bimport\s+(?:Swift|Foundation|UIKit)\b|\bguard\s+let\b/.test(trimmed)) {
    return 'swift';
  }
  if (/#include\s*<|\bprintf\s*\(|\bscanf\s*\(|\bmalloc\s*\(|\bstd::|\bcout\s*<</.test(trimmed)) {
    return /\b(std::|cout|cin|vector<|namespace|nullptr|class\s+\w+\s*\{)/.test(trimmed) ? 'cpp' : 'c';
  }
  if (/\bpublic\s+class\b|\bSystem\.out\.println\b|\bpublic\s+static\s+void\s+main\b/.test(trimmed)) {
    return 'java';
  }
  if (/\bdef\s+\w+[\s\S]*\bend\b/m.test(trimmed) && !/:\s*$/m.test(trimmed)) {
    return 'ruby';
  }
  if (/\b(interface\s+\w+|type\s+\w+\s*=|:\s*(string|number|boolean|unknown|any|void)\b)/.test(trimmed)) {
    return 'typescript';
  }
  if (/\b(function\s+\w+|const\s+\w+\s*=|let\s+\w+\s*=|var\s+\w+\s*=|=>|console\.log\s*\(|document\.|module\.exports|import\s+.+\s+from\s+)/.test(trimmed)) {
    return 'javascript';
  }
  if (/\b(def\s+\w+\s*\(|import\s+\w+|from\s+\w+\s+import|elif\b|print\s*\(|except\b|None\b|True\b|False\b)/.test(trimmed)) {
    return 'python';
  }
  if (/^[A-Za-z0-9_-]+:\s*(?:\S.*)?$/m.test(trimmed) && !/[;{}]/.test(trimmed)) {
    return 'yaml';
  }
  if (/[.#]?[A-Za-z_-][\w-]*\s*\{[^}]*:[^}]*;\s*\}/s.test(trimmed)) {
    return 'css';
  }

  return 'universal';
}

/**
 * Builds a normalized issue object used across all analyzers and AI enhancers.
 */
export function makeIssue({
  id,
  ruleId,
  category,
  severity,
  line,
  endLine,
  column = 1,
  title,
  simpleExplanation,
  technicalExplanation,
  whyItMatters,
  howToFix,
  snippet = '',
  source = 'static',
  autoFixable = false,
}) {
  const safeLine = Math.max(1, Number(line) || 1);
  const safeEndLine = Math.max(safeLine, Number(endLine) || safeLine);
  return {
    id: id || `${ruleId || category}-${safeLine}-${column}`,
    ruleId: ruleId || category,
    category,
    severity,
    line: safeLine,
    endLine: safeEndLine,
    column: Math.max(1, Number(column) || 1),
    title,
    simpleExplanation,
    technicalExplanation: technicalExplanation || simpleExplanation,
    whyItMatters,
    howToFix,
    snippet,
    source,
    autoFixable,
  };
}

const PENALTIES = {
  syntax: { critical: 38, high: 26, medium: 15, low: 8 },
  bug: { critical: 28, high: 18, medium: 10, low: 5 },
  security: { critical: 32, high: 22, medium: 12, low: 6 },
  quality: { critical: 16, high: 12, medium: 7, low: 3 },
};

/**
 * Computes transparent 0-100 category sub-scores, overall quality score, and letter grade.
 */
export function calculateScore(issues = [], code = '') {
  const buckets = {
    syntax: 100,
    bug: 100,
    security: 100,
    quality: 100,
  };

  const counts = {
    total: issues.length,
    syntax: 0,
    bug: 0,
    security: 0,
    quality: 0,
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };

  for (const issue of issues) {
    const cat = buckets[issue.category] !== undefined ? issue.category : 'quality';
    const sev = PENALTIES[cat][issue.severity] !== undefined ? issue.severity : 'medium';
    buckets[cat] = Math.max(0, buckets[cat] - PENALTIES[cat][sev]);
    counts[cat] += 1;
    counts[sev] += 1;
  }

  let overall = Math.round(
    buckets.syntax * 0.25 +
      buckets.security * 0.30 +
      buckets.bug * 0.30 +
      buckets.quality * 0.15
  );

  // Code with syntax errors cannot score higher than 55 regardless of other metrics.
  if (counts.syntax > 0) {
    overall = Math.min(overall, 55);
  }

  // Empty code should not get a 100 score.
  if (!code.trim()) {
    overall = 0;
  }

  overall = Math.max(0, Math.min(100, overall));

  let grade = 'F';
  if (overall >= 90) grade = 'A';
  else if (overall >= 80) grade = 'B';
  else if (overall >= 68) grade = 'C';
  else if (overall >= 50) grade = 'D';

  return {
    overall,
    grade,
    breakdown: {
      syntax: buckets.syntax,
      bugs: buckets.bug,
      security: buckets.security,
      readability: buckets.quality,
    },
    counts,
  };
}

/**
 * Generates line-by-line diff operations using Longest Common Subsequence (LCS).
 */
export function computeLineDiff(originalCode = '', improvedCode = '') {
  const a = originalCode.split(/\r?\n/);
  const b = improvedCode.split(/\r?\n/);

  const m = a.length;
  const n = b.length;

  // Guard against extreme line counts while keeping typical files exact.
  if (m * n > 250000) {
    const ops = [];
    const maxLen = Math.max(m, n);
    for (let i = 0; i < maxLen; i += 1) {
      if (i < m && i < n && a[i] === b[i]) {
        ops.push({ type: 'unchanged', oldLine: i + 1, newLine: i + 1, content: a[i] });
      } else {
        if (i < m) ops.push({ type: 'removed', oldLine: i + 1, newLine: null, content: a[i] });
        if (i < n) ops.push({ type: 'added', oldLine: null, newLine: i + 1, content: b[i] });
      }
    }
    return ops;
  }

  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      ops.push({ type: 'unchanged', oldLine: i + 1, newLine: j + 1, content: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'removed', oldLine: i + 1, newLine: null, content: a[i] });
      i += 1;
    } else {
      ops.push({ type: 'added', oldLine: null, newLine: j + 1, content: b[j] });
      j += 1;
    }
  }

  while (i < m) {
    ops.push({ type: 'removed', oldLine: i + 1, newLine: null, content: a[i] });
    i += 1;
  }
  while (j < n) {
    ops.push({ type: 'added', oldLine: null, newLine: j + 1, content: b[j] });
    j += 1;
  }

  return ops;
}

/**
 * Extracts a trimmed source line for issue previews.
 */
export function getLineSnippet(lines, lineNum) {
  if (!Array.isArray(lines) || lineNum < 1 || lineNum > lines.length) return '';
  return lines[lineNum - 1].trim();
}

const BRANCH_PATTERN = /\b(?:if|elif|else\s+if|for|while|case|catch|when|match)\b|&&|\|\||\?\s*[^:]+:/g;
const COMMENT_LINE_RE = /^\s*(?:#|\/\/|--|\/\*|\*|<!--|"""|''')/;

/**
 * Computes universal engineering telemetry: complexity, comment ratio, and fix effort.
 */
export function computeEnhancedMetrics(code = '', issues = [], baseMetrics = {}) {
  const lines = code.split(/\r?\n/);
  const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
  const commentLines = lines.filter((l) => COMMENT_LINE_RE.test(l)).length;
  const commentRatio =
    nonEmptyLines.length > 0 ? Math.round((commentLines / nonEmptyLines.length) * 100) : 0;

  const branchMatches = code.match(BRANCH_PATTERN) || [];
  const complexity = 1 + branchMatches.length;

  const manualMinutes = issues.reduce((acc, item) => {
    if (item.autoFixable) return acc + 1;
    if (item.severity === 'critical') return acc + 10;
    if (item.severity === 'high') return acc + 6;
    return acc + 3;
  }, 0);

  return {
    lines: baseMetrics.lines ?? lines.length,
    nonEmptyLines: baseMetrics.nonEmptyLines ?? nonEmptyLines.length,
    functions: baseMetrics.functions ?? 0,
    classes: baseMetrics.classes ?? 0,
    maxNesting: baseMetrics.maxNesting ?? 0,
    commentRatio,
    complexity,
    estimatedFixMinutes: manualMinutes,
    autoFixableCount: issues.filter((i) => i.autoFixable).length,
  };
}
