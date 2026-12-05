import React, { useState } from 'react';
import { Check, Copy, Download, Sparkles, Wand2, Columns2, FileDiff, FileCheck2 } from 'lucide-react';
import { renderHighlightedLine } from '../utils/syntaxHighlight.jsx';

const EXT_MAP = {
  python: 'py',
  javascript: 'js',
  typescript: 'ts',
  c: 'c',
  cpp: 'cpp',
  csharp: 'cs',
  java: 'java',
  go: 'go',
  rust: 'rs',
  php: 'php',
  ruby: 'rb',
  kotlin: 'kt',
  swift: 'swift',
  bash: 'sh',
  sql: 'sql',
  html: 'html',
  css: 'css',
  json: 'json',
  yaml: 'yml',
  xml: 'xml',
};

export default function DiffPanel({ theme, result, originalCode, filename, onApplyFix }) {
  const [viewMode, setViewMode] = useState('unified');
  const [copied, setCopied] = useState(false);

  if (!result) return null;

  const { improvedCode, appliedFixes = [], diff = [], hasImprovements, language } = result;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(improvedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  function handleDownload() {
    const ext = EXT_MAP[language] || 'txt';
    const outName = filename ? `improved_${filename}` : `improved_code.${ext}`;
    const blob = new Blob([improvedCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = outName;
    link.click();
    URL.revokeObjectURL(url);
  }

  const origLines = originalCode.split(/\r?\n/);
  const nextLines = improvedCode.split(/\r?\n/);

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b pb-3 ${theme.border}`}>
        <div className={`flex rounded-lg border p-0.5 text-xs ${theme.tabTrack}`}>
          <button
            type="button"
            onClick={() => setViewMode('unified')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
              viewMode === 'unified' ? theme.tabActive : theme.tabInactive
            }`}
          >
            <FileDiff className="h-3.5 w-3.5" />
            Diff
          </button>
          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
              viewMode === 'split' ? theme.tabActive : theme.tabInactive
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            Side-by-Side
          </button>
          <button
            type="button"
            onClick={() => setViewMode('clean')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
              viewMode === 'clean' ? theme.tabActive : theme.tabInactive
            }`}
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Improved Code
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${theme.controlBg}`}
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${theme.controlBg}`}
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>

          {hasImprovements && (
            <button
              type="button"
              onClick={() => onApplyFix(improvedCode)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow hover:bg-emerald-500"
            >
              <Wand2 className="h-3.5 w-3.5" />
              Apply Fix & Re-Score
            </button>
          )}
        </div>
      </div>

      {/* Summary of applied fixes */}
      {appliedFixes.length > 0 ? (
        <div
          className={`mt-3 rounded-xl border p-3 ${
            theme.isDark
              ? 'border-emerald-500/25 bg-emerald-500/5'
              : 'border-emerald-200 bg-emerald-50/70'
          }`}
        >
          <div
            className={`mb-1.5 flex items-center gap-1.5 text-xs font-semibold ${
              theme.isDark ? 'text-emerald-300' : 'text-emerald-800'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Improvements Included ({appliedFixes.length})
          </div>
          <ul className={`space-y-1 text-xs ${theme.textSecondary}`}>
            {appliedFixes.map((fix, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                <span>{fix}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className={`mt-3 rounded-xl border p-3 text-xs ${theme.subCard} ${theme.textMuted}`}>
          {result.issues.length === 0
            ? 'No changes needed — your submitted code is already clean.'
            : 'Remaining findings require your domain logic (see "How to fix" in the Issues tab, or connect a Gemini/OpenAI key in Engine Settings for full AI rewriting).'}
        </div>
      )}

      {/* Code / Diff surface */}
      <div className={`mt-3 flex-1 overflow-auto rounded-xl border font-mono text-[12px] leading-6 ${theme.border} ${theme.editorBg}`}>
        {viewMode === 'unified' && (
          <div className="min-w-max py-2">
            {diff.map((op, idx) => {
              const rowClass =
                op.type === 'added'
                  ? theme.diffAdded
                  : op.type === 'removed'
                    ? theme.diffRemoved
                    : theme.diffUnchanged;
              const prefix = op.type === 'added' ? '+' : op.type === 'removed' ? '-' : ' ';
              return (
                <div key={idx} className={`flex px-3 ${rowClass}`}>
                  <span className={`w-8 shrink-0 select-none text-right ${theme.textMuted}`}>
                    {op.oldLine ?? ''}
                  </span>
                  <span className={`w-8 shrink-0 select-none text-right ${theme.textMuted}`}>
                    {op.newLine ?? ''}
                  </span>
                  <span className="w-5 shrink-0 select-none text-center font-bold">{prefix}</span>
                  <span className="whitespace-pre">{op.content}</span>
                </div>
              );
            })}
          </div>
        )}

        {viewMode === 'split' && (
          <div className={`grid min-h-full grid-cols-1 divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0 ${theme.border}`}>
            <div className="overflow-x-auto py-2">
              <div className={`border-b px-3 pb-1.5 font-sans text-[11px] font-semibold uppercase tracking-wide text-rose-500 ${theme.border}`}>
                Original Code
              </div>
              {origLines.map((line, i) => (
                <div key={i} className={`flex px-3 ${theme.textMuted}`}>
                  <span className="w-8 shrink-0 select-none pr-2 text-right opacity-60">{i + 1}</span>
                  <span className="whitespace-pre">{renderHighlightedLine(line, theme.isDark)}</span>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto py-2">
              <div className={`border-b px-3 pb-1.5 font-sans text-[11px] font-semibold uppercase tracking-wide text-emerald-600 ${theme.border}`}>
                Suggested Improved Code
              </div>
              {nextLines.map((line, i) => (
                <div
                  key={i}
                  className={`flex px-3 ${origLines[i] !== line ? theme.diffAdded : theme.textSecondary}`}
                >
                  <span className="w-8 shrink-0 select-none pr-2 text-right opacity-60">{i + 1}</span>
                  <span className="whitespace-pre">{renderHighlightedLine(line, theme.isDark)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {viewMode === 'clean' && (
          <div className="min-w-max py-2">
            {nextLines.map((line, i) => (
              <div key={i} className={`flex px-3 ${theme.textPrimary}`}>
                <span className={`w-9 shrink-0 select-none pr-3 text-right ${theme.textMuted}`}>{i + 1}</span>
                <span className="whitespace-pre">{renderHighlightedLine(line, theme.isDark)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
