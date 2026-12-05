import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  calculateScore,
  computeEnhancedMetrics,
  computeLineDiff,
  detectLanguage,
} from './schema.js';
import { analyzeJsTs } from './js_analyzer.js';
import { analyzeGenericLanguage } from './generic_analyzer.js';
import { enhanceWithLlm } from './llm_enhancer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PYTHON_ANALYZER_PATH = path.join(__dirname, 'python_analyzer.py');

function runPythonAnalyzer(code, filename, targetFix = null) {
  return new Promise((resolve, reject) => {
    const child = spawn('python', [PYTHON_ANALYZER_PATH], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Python analyzer timed out.'));
    }, 8000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      if (exitCode !== 0) {
        reject(new Error(stderr || `Python analyzer exited with code ${exitCode}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (parseErr) {
        reject(new Error(`Invalid JSON from Python analyzer: ${parseErr.message}`));
      }
    });

    child.stdin.write(JSON.stringify({ code, filename, targetFix }));
    child.stdin.end();
  });
}

function buildPlainSummary(language, score, issues) {
  const displayLang = language.toUpperCase();
  if (issues.length === 0) {
    return `Great work! Your ${displayLang} code passed structural, bug, and security checks with zero detected issues (${score.overall}/100, Grade ${score.grade}).`;
  }

  const parts = [];
  if (score.counts.syntax > 0) {
    parts.push(`${score.counts.syntax} syntax error${score.counts.syntax > 1 ? 's' : ''}`);
  }
  if (score.counts.security > 0) {
    parts.push(`${score.counts.security} security weakness${score.counts.security > 1 ? 'es' : ''}`);
  }
  if (score.counts.bug > 0) {
    parts.push(`${score.counts.bug} bug${score.counts.bug > 1 ? 's' : ''}`);
  }
  if (score.counts.quality > 0) {
    parts.push(`${score.counts.quality} code quality suggestion${score.counts.quality > 1 ? 's' : ''}`);
  }

  const priorityNote =
    score.counts.syntax > 0
      ? 'Fix the syntax error(s) first so the code parses and runs cleanly.'
      : score.counts.security > 0
        ? 'Address the highlighted security risks first before deploying or sharing this code.'
        : 'Review the highlighted lines below to make the code safer and cleaner.';

  return `Analyzed ${displayLang} code (Score: ${score.overall}/100, Grade ${score.grade}) and found ${parts.join(', ')}. ${priorityNote}`;
}

function mergeIssues(staticIssues, aiIssues) {
  const merged = [...staticIssues];
  for (const aiIssue of aiIssues) {
    const duplicate = merged.some(
      (s) =>
        s.category === aiIssue.category &&
        Math.abs(s.line - aiIssue.line) <= 1 &&
        s.title.toLowerCase().slice(0, 16) === aiIssue.title.toLowerCase().slice(0, 16)
    );
    if (!duplicate) {
      merged.push(aiIssue);
    }
  }
  const severityWeight = { critical: 0, high: 1, medium: 2, low: 3 };
  return merged.sort((a, b) => {
    const sDiff = (severityWeight[a.severity] ?? 9) - (severityWeight[b.severity] ?? 9);
    return sDiff !== 0 ? sDiff : a.line - b.line;
  });
}

/**
 * Runs complete universal code assessment across Python, JS/TS, compiled, scripting, markup, and unknown languages.
 */
export async function analyzeCode({
  code = '',
  language = 'auto',
  filename = '',
  aiConfig = {},
  targetFix = null,
}) {
  const resolvedLang = detectLanguage(code, filename, language);

  let staticResult;
  if (resolvedLang === 'python') {
    staticResult = await runPythonAnalyzer(code, filename || 'snippet.py', targetFix);
  } else if (resolvedLang === 'javascript' || resolvedLang === 'typescript') {
    staticResult = analyzeJsTs(code, resolvedLang, filename, targetFix);
  } else {
    staticResult = analyzeGenericLanguage(code, resolvedLang, targetFix);
  }

  const aiEnhancement = targetFix
    ? { used: false, provider: null, status: '', extraIssues: [], summary: null, improvedCode: null, appliedFixes: [] }
    : await enhanceWithLlm({
        code,
        language: resolvedLang,
        staticResult,
        aiConfig,
      });

  const issues = mergeIssues(staticResult.issues || [], aiEnhancement.extraIssues || []);
  const score = calculateScore(issues, code);
  const metrics = computeEnhancedMetrics(code, issues, staticResult.metrics);

  const improvedCode = aiEnhancement.improvedCode || staticResult.improvedCode || code;
  const appliedFixes =
    aiEnhancement.improvedCode && aiEnhancement.appliedFixes.length > 0
      ? aiEnhancement.appliedFixes
      : staticResult.appliedFixes || [];

  const summary = aiEnhancement.summary || buildPlainSummary(resolvedLang, score, issues);
  const diff = computeLineDiff(code, improvedCode);

  return {
    language: resolvedLang,
    score,
    summary,
    metrics,
    issues,
    improvedCode,
    appliedFixes,
    hasImprovements: improvedCode !== code,
    diff,
    engineUsed: aiEnhancement.used ? `hybrid-${aiEnhancement.provider}` : 'static-ast',
    aiStatus: aiEnhancement.status,
  };
}
