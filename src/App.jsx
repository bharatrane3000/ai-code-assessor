import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  AlertCircle,
  FileDiff,
  ListChecks,
  ChevronDown,
  FlaskConical,
  Palette,
  MessageCircleQuestion,
} from 'lucide-react';
import CodeEditorPanel from './components/CodeEditorPanel.jsx';
import ScoreGauge from './components/ScoreGauge.jsx';
import IssuesPanel from './components/IssuesPanel.jsx';
import DiffPanel from './components/DiffPanel.jsx';
import ExplainerChatPanel from './components/ExplainerChatPanel.jsx';
import AiSettingsModal from './components/AiSettingsModal.jsx';
import { THEMES } from './utils/themes.js';

export default function App() {
  const [samples, setSamples] = useState([]);
  const [code, setCode] = useState('');
  const [language, setLanguage] = useState('auto');
  const [filename, setFilename] = useState('');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeTab, setActiveTab] = useState('issues');
  const [focusedLine, setFocusedLine] = useState(null);
  const [explainMode, setExplainMode] = useState('simple');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [themesOpen, setThemesOpen] = useState(false);
  const [themeId, setThemeId] = useState('nordic');
  const [previousScore, setPreviousScore] = useState(null);
  const [undoCode, setUndoCode] = useState(null);
  const [pendingQuestion, setPendingQuestion] = useState(null);
  const samplesMenuRef = useRef(null);
  const themesMenuRef = useRef(null);
  const [serverAiConfigured, setServerAiConfigured] = useState({ gemini: false, openai: false });
  const [aiConfig, setAiConfig] = useState({
    mode: 'auto',
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    apiKey: '',
  });

  const theme = THEMES[themeId] || THEMES.nordic;

  const runAnalysis = useCallback(
    async (targetCode = code, targetLang = language, targetFile = filename) => {
      if (!targetCode.trim()) {
        setErrorMsg('Please paste or upload some source code first.');
        return;
      }

      setLoading(true);
      setErrorMsg('');
      try {
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: targetCode,
            language: targetLang,
            filename: targetFile,
            aiConfig,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Analysis failed.');
        }
        setResult(data);
        setFocusedLine(null);
      } catch (err) {
        setErrorMsg(err.message || 'Unable to reach analysis service.');
      } finally {
        setLoading(false);
      }
    },
    [code, language, filename, aiConfig]
  );

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const [healthRes, samplesRes] = await Promise.all([
          fetch('/api/health'),
          fetch('/api/samples'),
        ]);
        if (healthRes.ok) {
          const health = await healthRes.json();
          if (!cancelled && health.serverAiConfigured) {
            setServerAiConfigured(health.serverAiConfigured);
          }
        }
        if (samplesRes.ok) {
          const sampleData = await samplesRes.json();
          const list = sampleData.samples || [];
          if (!cancelled && list.length > 0) {
            setSamples(list);
            const first = list[0];
            setCode(first.code);
            setLanguage(first.language);
            setFilename(first.filename);
            await runAnalysis(first.code, first.language, first.filename);
          }
        }
      } catch {
        // Keep UI usable even if initial sample fetch fails
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (samplesMenuRef.current && !samplesMenuRef.current.contains(e.target)) {
        setSamplesOpen(false);
      }
      if (themesMenuRef.current && !themesMenuRef.current.contains(e.target)) {
        setThemesOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  function handleLoadSample(sample) {
    setSamplesOpen(false);
    setPreviousScore(null);
    setUndoCode(null);
    setCode(sample.code);
    setLanguage(sample.language);
    setFilename(sample.filename);
    setActiveTab('issues');
    runAnalysis(sample.code, sample.language, sample.filename);
  }

  function handleUploadFile(text, uploadedName) {
    setPreviousScore(null);
    setUndoCode(null);
    setCode(text);
    setFilename(uploadedName);
    setLanguage('auto');
    setActiveTab('issues');
    runAnalysis(text, 'auto', uploadedName);
  }

  function handleClear() {
    setCode('');
    setFilename('');
    setResult(null);
    setFocusedLine(null);
    setPreviousScore(null);
    setUndoCode(null);
    setErrorMsg('');
  }

  function handleApplyFix(improvedCode) {
    setPreviousScore(result?.score?.overall ?? null);
    setUndoCode(code);
    setCode(improvedCode);
    setActiveTab('issues');
    runAnalysis(improvedCode, language, filename);
  }

  async function handleFixSingleIssue(issue) {
    try {
      setLoading(true);
      const res = await fetch('/api/fix-issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          language,
          filename,
          aiConfig,
          ruleId: issue.ruleId,
          line: issue.line,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not apply fix.');
      if (data.fixedCode && data.fixedCode !== code) {
        setPreviousScore(result?.score?.overall ?? null);
        setUndoCode(code);
        setCode(data.fixedCode);
        await runAnalysis(data.fixedCode, language, filename);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to apply single fix.');
    } finally {
      setLoading(false);
    }
  }

  function handleUndoFix() {
    if (!undoCode) return;
    const restored = undoCode;
    setUndoCode(null);
    setPreviousScore(null);
    setCode(restored);
    runAnalysis(restored, language, filename);
  }

  function handleExportReport() {
    if (!result) return;
    const lines = [
      `# OmniCode AI Assessment Report`,
      ``,
      `- **File:** ${filename || 'pasted_code'}`,
      `- **Language:** ${result.language.toUpperCase()}`,
      `- **Overall Score:** ${result.score.overall}/100 (Grade ${result.score.grade})`,
      `- **Breakdown:** Syntax ${result.score.breakdown.syntax}% | Bugs ${result.score.breakdown.bugs}% | Security ${result.score.breakdown.security}% | Readability ${result.score.breakdown.readability}%`,
      `- **Metrics:** Complexity ${result.metrics.complexity} | Comments ${result.metrics.commentRatio}% | Est. Fix Time ~${result.metrics.estimatedFixMinutes}m`,
      ``,
      `## Summary`,
      result.summary,
      ``,
      `## Detected Issues (${result.issues.length})`,
      ...(result.issues.length === 0
        ? ['- No issues detected.']
        : result.issues.map(
            (i) =>
              `### Line ${i.line}: ${i.title} [${i.category.toUpperCase()} / ${i.severity.toUpperCase()}]\n- **Explanation:** ${i.simpleExplanation}\n- **Why it matters:** ${i.whyItMatters}\n- **How to fix:** ${i.howToFix}`
          )),
      ``,
      `## Suggested Improved Code`,
      '```' + result.language,
      result.improvedCode,
      '```',
      '',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(filename || 'code').replace(/\.[^.]+$/, '')}_omnicode_report.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const aiReady =
    aiConfig.mode !== 'static' &&
    (Boolean(aiConfig.apiKey.trim()) ||
      serverAiConfigured.gemini ||
      serverAiConfigured.openai);

  return (
    <div className={`min-h-screen transition-colors duration-200 ${theme.pageBg}`}>
      {/* Top Navbar */}
      <header className={`sticky top-0 z-20 border-b backdrop-blur-md transition-colors ${theme.headerBg}`}>
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className={`flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br shadow-md ${theme.brandIcon}`}>
              <ShieldCheck className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className={`text-base font-bold tracking-tight ${theme.brandTitle}`}>
                  OmniCode AI
                </h1>
                <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${theme.pillBadge}`}>
                  All Languages
                </span>
              </div>
              <p className={`text-[11px] ${theme.brandSubtitle}`}>
                Universal Code Assessment, Security Audit & Auto-Repair Studio
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Samples Dropdown */}
            {samples.length > 0 && (
              <div ref={samplesMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setSamplesOpen((o) => !o)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${theme.controlBg}`}
                >
                  <FlaskConical className="h-3.5 w-3.5 text-teal-500" />
                  <span>
                    Sample: {samples.find((s) => s.filename === filename)?.title || 'Choose Demo'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </button>

                {samplesOpen && (
                  <div className={`absolute right-0 z-40 mt-2 max-h-96 w-80 overflow-y-auto rounded-2xl border p-1.5 ${theme.dropdownBg}`}>
                    {samples.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => handleLoadSample(sample)}
                        className={`w-full rounded-xl px-3 py-2 text-left transition ${
                          filename === sample.filename ? theme.dropdownActive : theme.dropdownHover
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold">{sample.title}</span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${theme.pillBadge}`}>
                            {sample.language}
                          </span>
                        </div>
                        <p className={`mt-0.5 text-[11px] ${theme.textMuted}`}>{sample.description}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Theme Switcher */}
            <div ref={themesMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setThemesOpen((o) => !o)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${theme.controlBg}`}
              >
                <Palette className="h-3.5 w-3.5 text-amber-500" />
                <span>{theme.name}</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-60" />
              </button>

              {themesOpen && (
                <div className={`absolute right-0 z-40 mt-2 w-48 rounded-2xl border p-1.5 ${theme.dropdownBg}`}>
                  {Object.values(THEMES).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setThemeId(t.id);
                        setThemesOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                        themeId === t.id ? theme.dropdownActive : theme.dropdownHover
                      }`}
                    >
                      <span>{t.name}</span>
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          t.id === 'nordic'
                            ? 'bg-teal-600'
                            : t.id === 'obsidian'
                              ? 'bg-amber-500'
                              : 'bg-cyan-500'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${theme.controlBg}`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-teal-500" />
              <span>{aiReady ? 'Hybrid AI Mode' : 'Universal Static'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        {errorMsg && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Code Editor & Line Highlighter */}
          <section className="lg:col-span-6">
            <div className="h-[680px]">
              <CodeEditorPanel
                theme={theme}
                code={code}
                onChangeCode={setCode}
                language={language}
                onChangeLanguage={setLanguage}
                filename={filename}
                onUploadFile={handleUploadFile}
                onClear={handleClear}
                onAnalyze={() => runAnalysis()}
                loading={loading}
                issues={result?.issues || []}
                focusedLine={focusedLine}
                onSelectLine={(ln) => {
                  setFocusedLine(ln);
                  if (activeTab === 'diff') setActiveTab('issues');
                }}
                explainMode={explainMode}
              />
            </div>
          </section>

          {/* Right: Quality Score + Findings + Improved Code Diff */}
          <section className="flex h-[680px] flex-col gap-4 lg:col-span-6">
            <ScoreGauge
              theme={theme}
              result={result}
              previousScore={previousScore}
              canUndo={Boolean(undoCode)}
              onApplyFix={handleApplyFix}
              onUndoFix={handleUndoFix}
              onExportReport={handleExportReport}
            />

            <div className={`flex min-h-0 flex-1 flex-col rounded-2xl border p-4 transition-colors ${theme.card}`}>
              {/* Right Panel Tabs */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className={`flex gap-1.5 rounded-xl border p-1 ${theme.tabTrack}`}>
                  <button
                    type="button"
                    onClick={() => setActiveTab('issues')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      activeTab === 'issues' ? theme.tabActive : theme.tabInactive
                    }`}
                  >
                    <ListChecks className="h-3.5 w-3.5" />
                    Issues & Explanations ({result?.issues?.length ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('diff')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      activeTab === 'diff' ? theme.tabActive : theme.tabInactive
                    }`}
                  >
                    <FileDiff className="h-3.5 w-3.5" />
                    Suggested Improvements
                    {result?.hasImprovements && (
                      <span className="ml-0.5 inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('tutor')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      activeTab === 'tutor' ? theme.tabActive : theme.tabInactive
                    }`}
                  >
                    <MessageCircleQuestion className="h-3.5 w-3.5" />
                    Explain & Q&A
                  </button>
                </div>

                {result?.aiStatus && (
                  <span
                    title={result.aiStatus}
                    className={`hidden items-center gap-1 text-[11px] xl:inline-flex ${theme.textMuted}`}
                  >
                    <Sparkles className="h-3 w-3 text-teal-500" />
                    {result.engineUsed === 'static-ast' ? 'Universal Static + AST' : 'Hybrid AI + AST'}
                  </span>
                )}
              </div>

              {/* Active Tab Body */}
              <div className="min-h-0 flex-1">
                {!result ? (
                  <div className={`flex h-full items-center justify-center text-xs ${theme.textMuted}`}>
                    Run analysis to inspect issues, plain-English explanations, and code fixes.
                  </div>
                ) : activeTab === 'issues' ? (
                  <IssuesPanel
                    theme={theme}
                    issues={result.issues}
                    focusedLine={focusedLine}
                    onSelectLine={setFocusedLine}
                    explainMode={explainMode}
                    onChangeExplainMode={setExplainMode}
                    onFixIssue={handleFixSingleIssue}
                    onAskAboutIssue={(issue) => {
                      setFocusedLine(issue.line);
                      setPendingQuestion({
                        id: Date.now(),
                        line: issue.line,
                        question: `Explain the issue on line ${issue.line} (${issue.title}) in simple terms and show how to fix it.`,
                      });
                      setActiveTab('tutor');
                    }}
                  />
                ) : activeTab === 'diff' ? (
                  <DiffPanel
                    theme={theme}
                    result={result}
                    originalCode={code}
                    filename={filename}
                    onApplyFix={handleApplyFix}
                  />
                ) : (
                  <ExplainerChatPanel
                    theme={theme}
                    code={code}
                    result={result}
                    aiConfig={aiConfig}
                    focusedLine={focusedLine}
                    onSelectLine={setFocusedLine}
                    pendingQuestion={pendingQuestion}
                    onClearPendingQuestion={() => setPendingQuestion(null)}
                  />
                )}
              </div>
            </div>
          </section>
        </div>
      </main>

      <AiSettingsModal
        theme={theme}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        aiConfig={aiConfig}
        setAiConfig={setAiConfig}
        serverAiConfigured={serverAiConfigured}
      />
    </div>
  );
}
