import { CATEGORIES, SEVERITIES, makeIssue, getLineSnippet } from './schema.js';

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

function extractJsonObject(rawText) {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('AI response did not contain valid JSON.');
  }
}

function buildPrompt(code, language, staticIssues) {
  const numbered = code
    .split(/\r?\n/)
    .map((line, i) => `${i + 1}: ${line}`)
    .join('\n');

  const existingSummary =
    staticIssues.length > 0
      ? staticIssues
          .map((i) => `- Line ${i.line} [${i.category}/${i.severity}]: ${i.title}`)
          .join('\n')
      : 'None detected by static checks.';

  return `You are a friendly, expert senior engineer reviewing ${language} code for a developer who wants clear, simple explanations and genuinely improved code.

Already detected static findings (do NOT duplicate these exact line+issue pairs unless adding deeper insight):
${existingSummary}

Analyze the numbered source code below and return ONLY valid JSON matching this schema:
{
  "summary": "2-3 sentence friendly plain-English overview of what the code does, its main strengths/risks, and overall quality.",
  "additionalIssues": [
    {
      "category": "syntax | bug | security | quality",
      "severity": "critical | high | medium | low",
      "line": 1,
      "title": "Short plain-English title",
      "simpleExplanation": "Clear beginner-friendly explanation with minimal jargon",
      "technicalExplanation": "Concise technical explanation",
      "whyItMatters": "Practical impact in simple terms",
      "howToFix": "Concrete actionable fix"
    }
  ],
  "improvedCode": "Complete corrected and improved version of the full ${language} source code (not a partial diff, no markdown fences).",
  "appliedFixes": ["Short bullet describing each improvement made in improvedCode"]
}

Source code (${language}):
${numbered}`;
}

async function callGemini({ apiKey, model, prompt }) {
  const targetModel = (model || DEFAULT_GEMINI_MODEL).trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errBody.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return extractJsonObject(text);
}

async function callOpenAI({ apiKey, model, prompt }) {
  const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const targetModel = (model || DEFAULT_OPENAI_MODEL).trim();

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: targetModel,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Return strictly valid JSON only.' },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errBody.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  return extractJsonObject(text);
}

/**
 * Resolves AI provider configuration from request config or server environment.
 */
export function resolveAiConfig(aiConfig = {}) {
  const mode = (aiConfig.mode || 'auto').toLowerCase();
  if (mode === 'static') {
    return null;
  }

  const requestedProvider = (aiConfig.provider || '').toLowerCase();
  const userKey = (aiConfig.apiKey || '').trim();

  if (userKey) {
    const provider = requestedProvider === 'openai' ? 'openai' : 'gemini';
    return {
      provider,
      apiKey: userKey,
      model: aiConfig.model || (provider === 'openai' ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL),
    };
  }

  if (requestedProvider === 'openai' && process.env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY,
      model: aiConfig.model || DEFAULT_OPENAI_MODEL,
    };
  }

  if (process.env.GEMINI_API_KEY) {
    return {
      provider: 'gemini',
      apiKey: process.env.GEMINI_API_KEY,
      model: aiConfig.model || DEFAULT_GEMINI_MODEL,
    };
  }

  if (process.env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY,
      model: aiConfig.model || DEFAULT_OPENAI_MODEL,
    };
  }

  return null;
}

/**
 * Enhances static findings with LLM deep review and full code refactoring when an API key is available.
 */
export async function enhanceWithLlm({ code, language, staticResult, aiConfig }) {
  const resolved = resolveAiConfig(aiConfig);
  if (!resolved) {
    return {
      used: false,
      provider: null,
      status: 'Using Smart Static + AST Engine (add an optional Gemini or OpenAI key for Live AI Deep Review).',
      extraIssues: [],
      summary: null,
      improvedCode: null,
      appliedFixes: [],
    };
  }

  try {
    const prompt = buildPrompt(code, language, staticResult.issues);
    const parsed =
      resolved.provider === 'openai'
        ? await callOpenAI({ ...resolved, prompt })
        : await callGemini({ ...resolved, prompt });

    const lines = code.split(/\r?\n/);
    const validCategories = new Set(Object.values(CATEGORIES));
    const validSeverities = new Set(Object.values(SEVERITIES));

    const extraIssues = (Array.isArray(parsed.additionalIssues) ? parsed.additionalIssues : [])
      .slice(0, 12)
      .map((item, idx) => {
        const line = Math.min(Math.max(1, Number(item.line) || 1), Math.max(1, lines.length));
        const category = validCategories.has(item.category) ? item.category : CATEGORIES.QUALITY;
        const severity = validSeverities.has(item.severity) ? item.severity : SEVERITIES.MEDIUM;
        return makeIssue({
          id: `AI-${category}-${line}-${idx}`,
          ruleId: `AI_${category.toUpperCase()}`,
          category,
          severity,
          line,
          title: String(item.title || 'AI Review Finding').slice(0, 120),
          simpleExplanation: String(item.simpleExplanation || item.technicalExplanation || ''),
          technicalExplanation: String(item.technicalExplanation || item.simpleExplanation || ''),
          whyItMatters: String(item.whyItMatters || 'Improving this makes the code safer and easier to maintain.'),
          howToFix: String(item.howToFix || 'Review and refactor this section.'),
          snippet: getLineSnippet(lines, line),
          source: 'ai',
          autoFixable: Boolean(parsed.improvedCode),
        });
      });

    return {
      used: true,
      provider: resolved.provider,
      model: resolved.model,
      status: `Enhanced with Live ${resolved.provider.toUpperCase()} (${resolved.model}) + Static AST verification.`,
      extraIssues,
      summary: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : null,
      improvedCode:
        typeof parsed.improvedCode === 'string' && parsed.improvedCode.trim()
          ? parsed.improvedCode
          : null,
      appliedFixes: Array.isArray(parsed.appliedFixes)
        ? parsed.appliedFixes.map((f) => String(f)).slice(0, 15)
        : [],
    };
  } catch (err) {
    return {
      used: false,
      provider: resolved.provider,
      status: `Live AI unavailable (${err.message}); seamlessly fell back to Smart Static + AST Engine.`,
      extraIssues: [],
      summary: null,
      improvedCode: null,
      appliedFixes: [],
    };
  }
}
