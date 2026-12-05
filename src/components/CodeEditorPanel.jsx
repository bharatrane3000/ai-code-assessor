import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Play,
  Trash2,
  FileCode2,
  Eye,
  Code2,
  AlertOctagon,
  ShieldAlert,
  Bug,
  Sparkles,
} from 'lucide-react';
import { renderHighlightedLine } from '../utils/syntaxHighlight.jsx';

const LANGUAGE_GROUPS = [
  {
    label: 'Auto',
    options: [{ value: 'auto', label: 'Auto-detect (Any Language)' }],
  },
  {
    label: 'Web & Scripting',
    options: [
      { value: 'python', label: 'Python' },
      { value: 'javascript', label: 'JavaScript / JSX' },
      { value: 'typescript', label: 'TypeScript / TSX' },
      { value: 'php', label: 'PHP' },
      { value: 'ruby', label: 'Ruby' },
      { value: 'bash', label: 'Bash / Shell' },
      { value: 'powershell', label: 'PowerShell' },
      { value: 'perl', label: 'Perl' },
      { value: 'lua', label: 'Lua' },
      { value: 'r', label: 'R' },
    ],
  },
  {
    label: 'Systems & Enterprise',
    options: [
      { value: 'java', label: 'Java' },
      { value: 'c', label: 'C' },
      { value: 'cpp', label: 'C++' },
      { value: 'csharp', label: 'C#' },
      { value: 'go', label: 'Go' },
      { value: 'rust', label: 'Rust' },
      { value: 'kotlin', label: 'Kotlin' },
      { value: 'swift', label: 'Swift' },
      { value: 'dart', label: 'Dart' },
      { value: 'scala', label: 'Scala' },
      { value: 'solidity', label: 'Solidity' },
    ],
  },
  {
    label: 'Data, Markup & DevOps',
    options: [
      { value: 'sql', label: 'SQL' },
      { value: 'html', label: 'HTML' },
      { value: 'css', label: 'CSS / SCSS' },
      { value: 'json', label: 'JSON' },
      { value: 'yaml', label: 'YAML' },
      { value: 'xml', label: 'XML / SVG' },
      { value: 'dockerfile', label: 'Dockerfile' },
    ],
  },
  {
    label: 'Universal',
    options: [{ value: 'universal', label: 'Other / Any Language...' }],
  },
];

const KNOWN_VALUES = new Set(
  LANGUAGE_GROUPS.flatMap((g) => g.options.map((o) => o.value))
);

function getLineHighlightStyle(issuesOnLine, isDark) {
  if (!issuesOnLine || issuesOnLine.length === 0) return null;
  const hasCriticalOrSyntax = issuesOnLine.some(
    (i) => i.severity === 'critical' || i.category === 'syntax'
  );
  const hasSecurity = issuesOnLine.some((i) => i.category === 'security');
  const hasBug = issuesOnLine.some((i) => i.category === 'bug');

  if (hasCriticalOrSyntax) {
    return {
      row: isDark
        ? 'bg-rose-500/18 border-l-2 border-rose-500'
        : 'bg-rose-500/10 border-l-2 border-rose-600',
      dot: 'bg-rose-500',
      pill: isDark
        ? 'bg-rose-500/15 text-rose-200 border-rose-500/35'
        : 'bg-rose-50 text-rose-900 border-rose-200',
    };
  }
  if (hasSecurity) {
    return {
      row: isDark
        ? 'bg-orange-500/16 border-l-2 border-orange-500'
        : 'bg-orange-500/10 border-l-2 border-orange-600',
      dot: 'bg-orange-500',
      pill: isDark
        ? 'bg-orange-500/15 text-orange-200 border-orange-500/35'
        : 'bg-orange-50 text-orange-900 border-orange-200',
    };
  }
  if (hasBug) {
    return {
      row: isDark
        ? 'bg-amber-500/14 border-l-2 border-amber-400'
        : 'bg-amber-500/12 border-l-2 border-amber-500',
      dot: 'bg-amber-500',
      pill: isDark
        ? 'bg-amber-500/15 text-amber-200 border-amber-500/35'
        : 'bg-amber-50 text-amber-900 border-amber-200',
    };
  }
  return {
    row: isDark
      ? 'bg-sky-500/12 border-l-2 border-sky-400'
      : 'bg-sky-500/10 border-l-2 border-sky-600',
    dot: 'bg-sky-500',
    pill: isDark
      ? 'bg-sky-500/15 text-sky-200 border-sky-500/35'
      : 'bg-sky-50 text-sky-900 border-sky-200',
  };
}

function CategoryMiniIcon({ category }) {
  if (category === 'syntax') return <AlertOctagon className="h-3.5 w-3.5 text-rose-500" />;
  if (category === 'security') return <ShieldAlert className="h-3.5 w-3.5 text-orange-500" />;
  if (category === 'bug') return <Bug className="h-3.5 w-3.5 text-amber-500" />;
  return <Sparkles className="h-3.5 w-3.5 text-sky-500" />;
}

export default function CodeEditorPanel({
  theme,
  code,
  onChangeCode,
  language,
  onChangeLanguage,
  filename,
  onUploadFile,
  onClear,
  onAnalyze,
  loading,
  issues,
  focusedLine,
  onSelectLine,
  explainMode,
}) {
  const [viewMode, setViewMode] = useState('editor');
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const gutterRef = useRef(null);
  const backdropRef = useRef(null);
  const inspectorContainerRef = useRef(null);

  const lines = useMemo(() => code.split(/\r?\n/), [code]);
  const isCustomLang = !KNOWN_VALUES.has(language) || language === 'universal';

  const issuesByLine = useMemo(() => {
    const map = new Map();
    for (const issue of issues || []) {
      const start = Math.max(1, issue.line || 1);
      if (!map.has(start)) map.set(start, []);
      map.get(start).push(issue);
    }
    return map;
  }, [issues]);

  useEffect(() => {
    if (!focusedLine) return;
    const targetTop = Math.max(0, (focusedLine - 4) * 24);
    if (viewMode === 'editor' && textareaRef.current) {
      textareaRef.current.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else if (viewMode === 'annotated' && inspectorContainerRef.current) {
      const rowEl = inspectorContainerRef.current.querySelector(`[data-line="${focusedLine}"]`);
      if (rowEl) {
        rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [focusedLine, viewMode]);

  function handleEditorScroll(e) {
    const { scrollTop, scrollLeft } = e.target;
    if (gutterRef.current) gutterRef.current.scrollTop = scrollTop;
    if (backdropRef.current) {
      backdropRef.current.scrollTop = scrollTop;
      backdropRef.current.scrollLeft = scrollLeft;
    }
  }

  function handleKeyDown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      onAnalyze();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.target;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const indent = language === 'python' || language === 'yaml' ? '  ' : '  ';
      const nextValue = code.slice(0, start) + indent + code.slice(end);
      onChangeCode(nextValue);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + indent.length;
      });
    }
  }

  function readUploadedFile(file) {
    if (!file) return;
    if (file.size > 350_000) {
      alert('File is larger than 350 KB. Please choose a smaller source file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      onUploadFile(String(reader.result || ''), file.name);
    };
    reader.readAsText(file);
  }

  function handleDrop(e) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) readUploadedFile(file);
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`relative flex h-full min-h-[540px] flex-col overflow-hidden rounded-2xl border transition-colors ${theme.editorShell}`}
    >
      {isDragging && (
        <div
          className={`absolute inset-0 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-teal-500 backdrop-blur-sm ${
            theme.isDark ? 'bg-slate-950/90 text-white' : 'bg-white/90 text-slate-900'
          }`}
        >
          <Upload className="h-10 w-10 text-teal-500" />
          <p className="mt-2 text-sm font-semibold">Drop ANY source code file here</p>
          <p className={`text-xs ${theme.textMuted}`}>
            Supports Python, JS/TS, Go, Rust, C/C++, Java, C#, PHP, Ruby, Bash, SQL, YAML, Dockerfile & more
          </p>
        </div>
      )}

      {/* Editor toolbar */}
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${theme.editorToolbar}`}>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Language"
            value={KNOWN_VALUES.has(language) ? language : 'universal'}
            onChange={(e) => onChangeLanguage(e.target.value)}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium outline-none ${theme.inputBg}`}
          >
            {LANGUAGE_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          {isCustomLang && (
            <input
              type="text"
              value={language === 'universal' ? '' : language}
              onChange={(e) => onChangeLanguage(e.target.value || 'universal')}
              placeholder="e.g. elixir, haskell..."
              className={`w-32 rounded-lg border px-2 py-1.5 text-xs outline-none ${theme.inputBg}`}
            />
          )}

          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) readUploadedFile(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${theme.controlBg}`}
          >
            <Upload className="h-3.5 w-3.5 text-teal-500" />
            Upload Any File
          </button>

          {filename && (
            <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs ${theme.pillBadge}`}>
              <FileCode2 className="h-3.5 w-3.5" />
              {filename}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className={`flex rounded-lg border p-0.5 text-xs ${theme.tabTrack}`}>
            <button
              type="button"
              onClick={() => setViewMode('editor')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                viewMode === 'editor' ? theme.tabActive : theme.tabInactive
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              Editor
            </button>
            <button
              type="button"
              onClick={() => setViewMode('annotated')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                viewMode === 'annotated' ? theme.tabActive : theme.tabInactive
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Annotated
            </button>
          </div>

          <button
            type="button"
            onClick={onClear}
            title="Clear code"
            className={`rounded-lg border p-1.5 transition hover:text-rose-500 ${theme.controlBg}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Code Canvas */}
      {viewMode === 'editor' ? (
        <div className={`relative flex flex-1 overflow-hidden ${theme.editorBg}`}>
          <div
            ref={gutterRef}
            className={`w-14 shrink-0 select-none overflow-hidden border-r py-3 text-right font-mono text-[12px] leading-[24px] ${theme.gutterBg}`}
          >
            {lines.map((_, idx) => {
              const lineNum = idx + 1;
              const lineIssues = issuesByLine.get(lineNum);
              const tone = getLineHighlightStyle(lineIssues, theme.isDark);
              const isFocused = focusedLine === lineNum;
              return (
                <button
                  key={lineNum}
                  type="button"
                  onClick={() => onSelectLine(lineNum)}
                  title={
                    lineIssues
                      ? `${lineIssues.length} issue(s) on line ${lineNum}: ${lineIssues.map((i) => i.title).join('; ')}`
                      : `Line ${lineNum}`
                  }
                  className={`flex h-[24px] w-full items-center justify-end gap-1.5 pr-2 transition ${
                    isFocused ? 'bg-teal-500/20 font-semibold text-teal-600' : ''
                  }`}
                >
                  {tone && <span className={`h-2 w-2 rounded-full ${tone.dot}`} />}
                  <span>{lineNum}</span>
                </button>
              );
            })}
          </div>

          <div className="relative flex-1 overflow-hidden">
            <div
              ref={backdropRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden py-3"
            >
              <div className="min-w-full w-max">
                {lines.map((lineText, idx) => {
                  const lineNum = idx + 1;
                  const tone = getLineHighlightStyle(issuesByLine.get(lineNum), theme.isDark);
                  const isFocused = focusedLine === lineNum;
                  return (
                    <div
                      key={lineNum}
                      className={`h-[24px] px-4 font-mono text-[13px] leading-[24px] whitespace-pre ${
                        tone ? tone.row : 'border-l-2 border-transparent'
                      } ${isFocused ? theme.lineFocus : ''}`}
                    >
                      {code ? renderHighlightedLine(lineText, theme.isDark) : ' '}
                    </div>
                  );
                })}
              </div>
            </div>

            <textarea
              ref={textareaRef}
              value={code}
              onChange={(e) => onChangeCode(e.target.value)}
              onScroll={handleEditorScroll}
              onKeyDown={handleKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              wrap="off"
              placeholder="Paste code in ANY language (Python, JS/TS, Go, Rust, C/C++, Java, C#, PHP, Ruby, Bash, SQL, YAML, Elixir...) or drop a file..."
              className={`code-font relative z-10 h-full w-full resize-none overflow-auto bg-transparent px-4 py-3 text-[13px] leading-[24px] whitespace-pre text-transparent outline-none placeholder:text-slate-400 ${theme.caret}`}
            />
          </div>
        </div>
      ) : (
        <div
          ref={inspectorContainerRef}
          className={`flex-1 overflow-auto py-2 font-mono text-[13px] ${theme.editorBg}`}
        >
          {lines.map((lineText, idx) => {
            const lineNum = idx + 1;
            const lineIssues = issuesByLine.get(lineNum) || [];
            const tone = getLineHighlightStyle(lineIssues, theme.isDark);
            const isFocused = focusedLine === lineNum;

            return (
              <div key={lineNum} data-line={lineNum}>
                <div
                  onClick={() => lineIssues.length > 0 && onSelectLine(lineNum)}
                  className={`flex min-h-[24px] items-start px-3 py-0.5 ${
                    tone ? `${tone.row} cursor-pointer` : 'border-l-2 border-transparent'
                  } ${isFocused ? theme.lineFocus : ''}`}
                >
                  <span className={`w-10 shrink-0 select-none pr-3 text-right text-xs leading-6 ${theme.textMuted}`}>
                    {lineNum}
                  </span>
                  <pre className="flex-1 overflow-x-auto whitespace-pre leading-6">
                    {renderHighlightedLine(lineText, theme.isDark)}
                  </pre>
                </div>

                {lineIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`mx-4 my-1.5 rounded-xl border px-3 py-2 font-sans text-xs ${
                      tone?.pill || theme.subCard
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CategoryMiniIcon category={issue.category} />
                      <span>{issue.title}</span>
                      <span className="ml-auto rounded bg-black/10 px-1.5 py-0.5 text-[10px] uppercase">
                        {issue.severity}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed opacity-90">
                      {explainMode === 'simple' ? issue.simpleExplanation : issue.technicalExplanation}
                    </p>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {/* Footer action bar */}
      <div className={`flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 ${theme.editorToolbar}`}>
        <div className={`text-xs ${theme.textMuted}`}>
          {lines.length} lines • Press{' '}
          <kbd className={`rounded border px-1.5 py-0.5 text-[11px] ${theme.controlBg}`}>Ctrl+Enter</kbd>{' '}
          to analyze
        </div>

        <button
          type="button"
          onClick={onAnalyze}
          disabled={loading || !code.trim()}
          className={`inline-flex items-center gap-2 rounded-xl bg-gradient-to-r px-4 py-2 text-xs font-semibold shadow transition disabled:cursor-not-allowed disabled:opacity-50 ${theme.primaryBtn}`}
        >
          <Play className={`h-3.5 w-3.5 ${loading ? 'animate-pulse' : ''}`} />
          {loading ? 'Analyzing Code...' : 'Analyze Code'}
        </button>
      </div>
    </div>
  );
}
