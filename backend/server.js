import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeCode } from './analyzers/index.js';
import { answerCodeQuestion, explainCode } from './analyzers/explainer.js';
import { SUPPORTED_LANGUAGES } from './analyzers/schema.js';
import { CODE_SAMPLES } from './samples.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

/**
 * Loads key=value pairs from .env if present without overriding existing environment variables.
 */
function loadLocalEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!(key in process.env) && val) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      supportedLanguages: SUPPORTED_LANGUAGES,
      serverAiConfigured: {
        gemini: Boolean(process.env.GEMINI_API_KEY),
        openai: Boolean(process.env.OPENAI_API_KEY),
      },
    });
  });

  app.get('/api/samples', (_req, res) => {
    res.json({ samples: CODE_SAMPLES });
  });

  app.post('/api/analyze', async (req, res) => {
    try {
      const { code, language = 'auto', filename = '', aiConfig = {}, targetFix = null } = req.body || {};

      if (typeof code !== 'string') {
        return res.status(400).json({ error: 'Request must include a "code" string.' });
      }
      if (!code.trim()) {
        return res.status(400).json({ error: 'Please paste or upload some source code to analyze.' });
      }
      if (code.length > 350_000) {
        return res.status(413).json({ error: 'Submitted code exceeds the 350 KB limit.' });
      }

      const result = await analyzeCode({ code, language, filename, aiConfig, targetFix });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({
        error: err.message || 'Failed to analyze submitted code.',
      });
    }
  });

  app.post('/api/fix-issue', async (req, res) => {
    try {
      const { code, language = 'auto', filename = '', aiConfig = {}, ruleId, line } = req.body || {};
      if (typeof code !== 'string' || !ruleId || !line) {
        return res.status(400).json({ error: 'Must provide code, ruleId, and line.' });
      }
      const result = await analyzeCode({
        code,
        language,
        filename,
        aiConfig,
        targetFix: { ruleId, line: Number(line) },
      });
      return res.json({
        fixedCode: result.improvedCode,
        appliedFixes: result.appliedFixes,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Failed to apply issue fix.' });
    }
  });

  app.post('/api/explain', async (req, res) => {
    try {
      const { code = '', language = 'auto', issues = [], aiConfig = {} } = req.body || {};
      if (!code.trim()) {
        return res.status(400).json({ error: 'Provide source code to explain.' });
      }
      const explanation = await explainCode({ code, language, issues, aiConfig });
      return res.json(explanation);
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Failed to explain code.' });
    }
  });

  app.post('/api/chat', async (req, res) => {
    try {
      const {
        code = '',
        language = 'auto',
        issues = [],
        score = null,
        question = '',
        selectedLine = null,
        history = [],
        aiConfig = {},
      } = req.body || {};
      if (!code.trim() || !question.trim()) {
        return res.status(400).json({ error: 'Both code and question are required.' });
      }
      const reply = await answerCodeQuestion({
        code,
        language,
        issues,
        score,
        question,
        selectedLine,
        history,
        aiConfig,
      });
      return res.json(reply);
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Failed to answer question.' });
    }
  });

  const distDir = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile('index.html', { root: distDir });
    });
  }

  return app;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const port = Number(process.env.PORT) || 3001;
  const app = createApp();
  app.listen(port, () => {
    console.log(`OmniCode AI backend listening on http://localhost:${port}`);
  });
}
