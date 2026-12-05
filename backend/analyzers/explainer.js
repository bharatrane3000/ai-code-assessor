import { resolveAiConfig } from './llm_enhancer.js';

const BLOCK_DEFS = [
  { re: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/, kind: 'Function' },
  { re: /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/, kind: 'Function' },
  { re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/, kind: 'Arrow Function' },
  { re: /^\s*(?:public|private|protected)?\s*(?:static\s+)?[A-Za-z_<>\[\]]+\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\{/, kind: 'Method' },
  { re: /^\s*func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)\s*\(([^)]*)\)/, kind: 'Go Function' },
  { re: /^\s*(?:pub\s+)?fn\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/, kind: 'Rust Function' },
  { re: /^\s*(?:public\s+|private\s+|export\s+)?class\s+([A-Za-z_]\w*)/, kind: 'Class' },
];

function summarizeCodePurpose(code, language, issues) {
  const cues = [];
  if (/\b(?:sqlite3|psycopg|mysql|sql\.DB|PreparedStatement|Statement|SELECT|INSERT|UPDATE|DELETE)\b/i.test(code)) {
    cues.push('database queries');
  }
  if (/\b(?:fetch|axios|requests\.|http\.|curl|express|Flask|app\.get|app\.post)\b/i.test(code)) {
    cues.push('network/API handling');
  }
  if (/\b(?:document\.|innerHTML|textContent|React|jsx|tsx|<html|<div)\b/i.test(code)) {
    cues.push('DOM or UI rendering');
  }
  if (/\b(?:open\(|fs\.|readFile|writeFile|chmod|rm\s+-)\b/i.test(code)) {
    cues.push('file or system operations');
  }
  if (/\b(?:eval|exec|subprocess|os\.system|Command::new|exec\.Command)\b/i.test(code)) {
    cues.push('dynamic code or command execution');
  }

  const lineCount = code.split(/\r?\n/).length;
  const purposeText =
    cues.length > 0
      ? `This ${language.toUpperCase()} snippet (${lineCount} lines) mainly handles ${cues.join(', ')}.`
      : `This ${language.toUpperCase()} snippet (${lineCount} lines) defines program logic and helper routines.`;

  const issueNote =
    issues.length === 0
      ? 'No bugs or security risks were found during analysis.'
      : `Analysis spotted ${issues.length} item(s) worth attention (highlighted on their respective lines below).`;

  return `${purposeText} ${issueNote}`;
}

function describeSingleLine(rawLine, language) {
  const trimmed = rawLine.trim();
  if (!trimmed) return 'Blank spacing line.';
  if (/^(?:#|\/\/|--)/.test(trimmed)) return `Comment explaining: ${trimmed.replace(/^(?:#|\/\/|--)\s*/, '')}`;
  if (/^(?:import|from\s+\S+\s+import|using\s+|#include|package\s+)/.test(trimmed)) {
    return `Brings in external library/module dependencies: \`${trimmed}\`.`;
  }
  if (/^(?:async\s+)?(?:def|function|func|fn)\b/.test(trimmed)) {
    return `Defines a reusable function header (\`${trimmed.slice(0, 70)}\`).`;
  }
  if (/^(?:if|elif|else\s+if)\b/.test(trimmed)) {
    return `Checks a conditional branch before deciding which block runs next.`;
  }
  if (/^(?:for|while)\b/.test(trimmed)) {
    return `Starts a loop that repeats the indented/braced block below.`;
  }
  if (/^(?:try|except|catch)\b/.test(trimmed)) {
    return `Sets up error handling around risky code so failures can be caught.`;
  }
  if (/^return\b/.test(trimmed)) {
    return `Sends the result back to whoever called this function.`;
  }
  if (/\b(?:SELECT|INSERT|UPDATE|DELETE|execute|query|QueryRow)\b/i.test(trimmed)) {
    return `Runs a SQL database operation.`;
  }
  if (/\b(?:password|secret|api_?key|token)\b/i.test(trimmed) && /=/.test(trimmed)) {
    return `Assigns a credential or configuration value in ${language.toUpperCase()}.`;
  }
  return `Executes: \`${trimmed.slice(0, 90)}\`.`;
}

function buildWalkthroughSections(code, language, issues) {
  const lines = code.split(/\r?\n/);
  const sections = [];

  const importLines = [];
  lines.forEach((ln, idx) => {
    const t = ln.trim();
    if (/^(?:import|from\s+\S+\s+import|using\s+|#include|package\s+|use\s+)/.test(t)) {
      importLines.push(idx + 1);
    }
  });

  if (importLines.length > 0) {
    const start = importLines[0];
    const end = importLines[importLines.length - 1];
    sections.push({
      title: 'Imports & Dependencies',
      startLine: start,
      endLine: end,
      explanation: `Lines ${start}–${end} import ${importLines.length} module/package reference(s) used by the rest of the file.`,
      relatedIssues: issues.filter((i) => i.line >= start && i.line <= end).map((i) => i.id),
    });
  }

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    for (const def of BLOCK_DEFS) {
      const m = lineText.match(def.re);
      if (!m) continue;
      const name = m[1];
      const params = (m[2] || '').trim();
      const startLine = i + 1;

      // Estimate end line via indentation (Python/Ruby) or brace depth
      let endLine = Math.min(lines.length, startLine + 8);
      if (language === 'python') {
        const baseIndent = (lineText.match(/^(\s*)/)?.[1] || '').length;
        endLine = startLine;
        for (let j = i + 1; j < lines.length; j += 1) {
          if (!lines[j].trim()) continue;
          const ind = (lines[j].match(/^(\s*)/)?.[1] || '').length;
          if (ind <= baseIndent) break;
          endLine = j + 1;
        }
      } else {
        let depth = 0;
        let seenOpen = false;
        for (let j = i; j < lines.length; j += 1) {
          for (const ch of lines[j]) {
            if (ch === '{') {
              depth += 1;
              seenOpen = true;
            } else if (ch === '}') {
              depth -= 1;
            }
          }
          endLine = j + 1;
          if (seenOpen && depth <= 0) break;
        }
      }

      const blockIssues = issues.filter((iss) => iss.line >= startLine && iss.line <= endLine);
      const paramNote = params ? ` accepting (${params})` : ' taking no parameters';
      const issueSummary =
        blockIssues.length > 0
          ? ` Contains ${blockIssues.length} flagged issue(s): ${blockIssues.map((b) => b.title).join('; ')}.`
          : ' No issues detected inside this block.';

      sections.push({
        title: `${def.kind}: ${name}()`,
        startLine,
        endLine,
        explanation: `Lines ${startLine}–${endLine} define \`${name}\`${paramNote}.${issueSummary}`,
        relatedIssues: blockIssues.map((b) => b.id),
      });
      break;
    }
  }

  // Fallback section if file has no named functions/imports (e.g. SQL, Bash, JSON, short scripts)
  if (sections.length === 0 && lines.length > 0) {
    const chunkSize = Math.max(4, Math.ceil(lines.length / 3));
    for (let start = 1; start <= lines.length; start += chunkSize) {
      const end = Math.min(lines.length, start + chunkSize - 1);
      const chunkIssues = issues.filter((iss) => iss.line >= start && iss.line <= end);
      const firstLineDesc = describeSingleLine(lines[start - 1], language);
      sections.push({
        title: `Block (Lines ${start}–${end})`,
        startLine: start,
        endLine: end,
        explanation:
          `${firstLineDesc}` +
          (chunkIssues.length > 0
            ? ` Flags on this section: ${chunkIssues.map((c) => c.title).join(', ')}.`
            : ''),
        relatedIssues: chunkIssues.map((c) => c.id),
      });
    }
  }

  return sections;
}

function buildKeyTakeaways(issues) {
  if (!issues || issues.length === 0) {
    return [
      'Your code follows solid syntax, safety, and readability practices.',
      'Consider adding unit tests covering edge cases (empty inputs, invalid types) if not tested yet.',
    ];
  }
  const seen = new Set();
  const tips = [];
  for (const issue of issues) {
    if (seen.has(issue.ruleId)) continue;
    seen.add(issue.ruleId);
    tips.push(`Line ${issue.line} (${issue.category}): ${issue.howToFix}`);
    if (tips.length >= 5) break;
  }
  return tips;
}

function buildSuggestedPrompts(code, issues) {
  const prompts = [];
  if (issues.length > 0) {
    const top = issues[0];
    prompts.push(`Explain the issue on line ${top.line} simply`);
  }
  if (issues.some((i) => i.category === 'security')) {
    prompts.push('What is the biggest security risk here and how can it be exploited?');
  }
  if (issues.length > 0) {
    prompts.push('How do I raise my quality score to 100?');
  }
  prompts.push('Walk me through what this code does step by step');
  return prompts.slice(0, 4);
}

async function callLlmText({ resolved, systemPrompt, userPrompt }) {
  if (resolved.provider === 'openai') {
    const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resolved.apiKey}`,
      },
      body: JSON.stringify({
        model: resolved.model,
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error(`OpenAI API error (${res.status})`);
    const data = await res.json();
    return data?.choices?.[0]?.message?.content || '';
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    resolved.model
  )}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': resolved.apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
      generationConfig: { temperature: 0.3 },
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Gemini API error (${res.status})`);
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

/**
 * Generates a structured walkthrough and learning takeaways for the submitted code.
 */
export async function explainCode({ code = '', language = 'python', issues = [], aiConfig = {} }) {
  const overview = summarizeCodePurpose(code, language, issues);
  const sections = buildWalkthroughSections(code, language, issues);
  const takeaways = buildKeyTakeaways(issues);
  const suggestedPrompts = buildSuggestedPrompts(code, issues);

  const resolved = resolveAiConfig(aiConfig);
  if (resolved) {
    try {
      const numbered = code
        .split(/\r?\n/)
        .map((l, idx) => `${idx + 1}: ${l}`)
        .join('\n');
      const aiOverview = await callLlmText({
        resolved,
        systemPrompt:
          'You are an encouraging coding tutor. Explain what the code does in 3-4 clear, beginner-friendly sentences, mentioning its main flow and top risk.',
        userPrompt: `Language: ${language}\nDetected issues: ${issues
          .map((i) => `Line ${i.line}: ${i.title}`)
          .join('; ') || 'None'}\n\nCode:\n${numbered}`,
      });
      if (aiOverview.trim()) {
        return {
          overview: aiOverview.trim(),
          sections,
          takeaways,
          suggestedPrompts,
          engineUsed: `hybrid-${resolved.provider}`,
        };
      }
    } catch {
      // Fall back smoothly to local deterministic walkthrough
    }
  }

  return {
    overview,
    sections,
    takeaways,
    suggestedPrompts,
    engineUsed: 'local-explainer',
  };
}

/**
 * Answers user questions about specific lines, bugs, security risks, score, or identifiers in the code.
 */
export async function answerCodeQuestion({
  code = '',
  language = 'python',
  issues = [],
  score = null,
  question = '',
  selectedLine = null,
  history = [],
  aiConfig = {},
}) {
  const q = (question || '').trim();
  const lines = code.split(/\r?\n/);

  const resolved = resolveAiConfig(aiConfig);
  if (resolved) {
    try {
      const numbered = lines.map((l, idx) => `${idx + 1}: ${l}`).join('\n');
      const issueCtx =
        issues.length > 0
          ? issues
              .map(
                (i) =>
                  `Line ${i.line} [${i.category}/${i.severity}] ${i.title}: ${i.simpleExplanation} Fix: ${i.howToFix}`
              )
              .join('\n')
          : 'No static issues detected.';

      const recentHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'User' : 'Tutor'}: ${h.content}`)
            .join('\n')
        : '';

      const reply = await callLlmText({
        resolved,
        systemPrompt:
          'You are OmniCode AI Tutor. Answer questions about the user’s code clearly in simple language, citing exact line numbers like "Line 10". Keep answers concise and practical.',
        userPrompt: `Language: ${language}\nScore: ${score?.overall ?? 'N/A'}/100\nFocused line: ${
          selectedLine || 'None'
        }\n\nDetected issues:\n${issueCtx}\n\nCode:\n${numbered}\n\nRecent conversation:\n${recentHistory}\n\nUser question: ${q}`,
      });

      if (reply.trim()) {
        const lineMatches = [...reply.matchAll(/\bline\s+(\d+)\b/gi)]
          .map((m) => Number(m[1]))
          .filter((n) => n >= 1 && n <= lines.length);
        return {
          answer: reply.trim(),
          referencedLines: [...new Set(lineMatches)].slice(0, 8),
          suggestedPrompts: buildSuggestedPrompts(code, issues),
          engineUsed: `hybrid-${resolved.provider}`,
        };
      }
    } catch {
      // Seamlessly fall back to smart local tutor
    }
  }

  // Smart Local Q&A Engine
  const lower = q.toLowerCase();
  const lineMatch = lower.match(/\bline\s+(\d+)\b/);
  const targetLine = lineMatch ? Number(lineMatch[1]) : selectedLine ? Number(selectedLine) : null;
  const referencedLines = [];

  if (targetLine && targetLine >= 1 && targetLine <= lines.length) {
    referencedLines.push(targetLine);
    const rawLine = lines[targetLine - 1];
    const lineIssues = issues.filter((i) => i.line === targetLine);
    const syntaxDesc = describeSingleLine(rawLine, language);

    if (lineIssues.length > 0) {
      const details = lineIssues
        .map(
          (i) =>
            `• **${i.title}** (${i.category.toUpperCase()} / ${i.severity.toUpperCase()}): ${i.simpleExplanation}\n  - **Why it matters:** ${i.whyItMatters}\n  - **How to fix:** ${i.howToFix}`
        )
        .join('\n\n');
      return {
        answer: `**Line ${targetLine}:** \`${rawLine.trim()}\`\n\n${syntaxDesc}\n\n**Issues on Line ${targetLine}:**\n${details}`,
        referencedLines,
        suggestedPrompts: buildSuggestedPrompts(code, issues),
        engineUsed: 'local-tutor',
      };
    }

    return {
      answer: `**Line ${targetLine}:** \`${rawLine.trim() || '(empty line)'}\`\n\n${syntaxDesc}\n\nNo errors or security weaknesses were flagged directly on line ${targetLine}.`,
      referencedLines,
      suggestedPrompts: buildSuggestedPrompts(code, issues),
      engineUsed: 'local-tutor',
    };
  }

  if (/\b(security|hack|vulnerab|inject|sql|xss|secret|password|safe|exploit|risk)\b/.test(lower)) {
    const secIssues = issues.filter((i) => i.category === 'security');
    if (secIssues.length === 0) {
      return {
        answer: `No security vulnerabilities were detected in this ${language.toUpperCase()} code. Still, always validate external inputs and keep secrets in environment variables.`,
        referencedLines: [],
        suggestedPrompts: buildSuggestedPrompts(code, issues),
        engineUsed: 'local-tutor',
      };
    }
    secIssues.forEach((i) => referencedLines.push(i.line));
    const list = secIssues
      .map(
        (i) =>
          `• **Line ${i.line} — ${i.title} (${i.severity.toUpperCase()})**: ${i.simpleExplanation} **Risk:** ${i.whyItMatters} **Fix:** ${i.howToFix}`
      )
      .join('\n\n');
    return {
      answer: `Found **${secIssues.length} security risk(s)** in this file:\n\n${list}`,
      referencedLines: [...new Set(referencedLines)],
      suggestedPrompts: buildSuggestedPrompts(code, issues),
      engineUsed: 'local-tutor',
    };
  }

  if (/\b(score|grade|100|improve|raise|better|fix all|auto-fix)\b/.test(lower)) {
    const autoCount = issues.filter((i) => i.autoFixable).length;
    issues.slice(0, 6).forEach((i) => referencedLines.push(i.line));
    const breakdown = score?.breakdown
      ? `Syntax ${score.breakdown.syntax}%, Bugs ${score.breakdown.bugs}%, Security ${score.breakdown.security}%, Readability ${score.breakdown.readability}%`
      : 'calculated across syntax, bugs, security, and readability';
    const nextSteps =
      issues.length === 0
        ? 'Your code already has a 100/100 score!'
        : `There are **${issues.length} issue(s)** lowering the score (${breakdown}). **${autoCount}** of them can be solved immediately with **Auto-Fix**, and the remaining ones have step-by-step guidance:\n\n${issues
            .slice(0, 4)
            .map((i) => `• **Line ${i.line}**: ${i.howToFix}`)
            .join('\n')}`;
    return {
      answer: `Current score is **${score?.overall ?? 'N/A'}/100 (Grade ${score?.grade ?? '?'})**.\n\n${nextSteps}`,
      referencedLines: [...new Set(referencedLines)],
      suggestedPrompts: buildSuggestedPrompts(code, issues),
      engineUsed: 'local-tutor',
    };
  }

  if (/\b(bug|error|syntax|crash|fail|wrong|problem|issue)\b/.test(lower)) {
    if (issues.length === 0) {
      return {
        answer: 'No syntax errors, bugs, or security issues were detected in this code.',
        referencedLines: [],
        suggestedPrompts: buildSuggestedPrompts(code, issues),
        engineUsed: 'local-tutor',
      };
    }
    issues.slice(0, 6).forEach((i) => referencedLines.push(i.line));
    return {
      answer: `Here are the top detected problems (${issues.length} total):\n\n${issues
        .slice(0, 5)
        .map(
          (i) =>
            `• **Line ${i.line} (${i.category.toUpperCase()}) — ${i.title}**: ${i.simpleExplanation} **Fix:** ${i.howToFix}`
        )
        .join('\n\n')}`,
      referencedLines: [...new Set(referencedLines)],
      suggestedPrompts: buildSuggestedPrompts(code, issues),
      engineUsed: 'local-tutor',
    };
  }

  // Check if user asked about a specific symbol/identifier appearing in the code
  const words = (q.match(/\b[A-Za-z_]\w{2,}\b/g) || []).filter(
    (w) =>
      !new Set([
        'what', 'does', 'this', 'code', 'line', 'explain', 'how', 'why', 'the', 'and', 'for',
        'with', 'about', 'can', 'you', 'show', 'mean', 'used', 'work', 'works', 'here',
      ]).has(w.toLowerCase())
  );
  for (const sym of words) {
    const symRe = new RegExp(`\\b${sym}\\b`);
    const matchedLines = [];
    lines.forEach((ln, idx) => {
      if (symRe.test(ln)) matchedLines.push(idx + 1);
    });
    if (matchedLines.length > 0) {
      matchedLines.slice(0, 5).forEach((ln) => referencedLines.push(ln));
      const symIssues = issues.filter((i) => matchedLines.includes(i.line));
      const preview = matchedLines
        .slice(0, 4)
        .map((ln) => `• **Line ${ln}**: \`${lines[ln - 1].trim()}\` — ${describeSingleLine(lines[ln - 1], language)}`)
        .join('\n');
      const issueNote =
        symIssues.length > 0
          ? `\n\n**Related findings:**\n${symIssues.map((i) => `• Line ${i.line}: ${i.title} — ${i.simpleExplanation}`).join('\n')}`
          : '';
      return {
        answer: `\`${sym}\` appears on ${matchedLines.length} line(s) (${matchedLines.join(', ')}):\n\n${preview}${issueNote}`,
        referencedLines,
        suggestedPrompts: buildSuggestedPrompts(code, issues),
        engineUsed: 'local-tutor',
      };
    }
  }

  // General walkthrough summary
  const sections = buildWalkthroughSections(code, language, issues);
  sections.forEach((s) => referencedLines.push(s.startLine));
  return {
    answer: `${summarizeCodePurpose(code, language, issues)}\n\n**Code Structure:**\n${sections
      .slice(0, 5)
      .map((s) => `• **${s.title} (Lines ${s.startLine}–${s.endLine})**: ${s.explanation}`)
      .join('\n')}\n\nAsk me about any specific line number (like *"Explain line 10"*) or symbol name for deeper help!`,
    referencedLines: [...new Set(referencedLines)].slice(0, 6),
    suggestedPrompts: buildSuggestedPrompts(code, issues),
    engineUsed: 'local-tutor',
  };
}
