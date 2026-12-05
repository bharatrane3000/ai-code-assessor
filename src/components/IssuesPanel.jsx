import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  ShieldAlert,
  Bug,
  Sparkles,
  CheckCircle2,
  MapPin,
  Wrench,
  Lightbulb,
  Wand2,
  Search,
  MessageCircleQuestion,
} from 'lucide-react';

function getCategoryMeta(category, isDark) {
  const styles = {
    syntax: {
      label: 'Syntax Error',
      icon: AlertOctagon,
      badge: isDark
        ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
        : 'bg-rose-50 text-rose-700 border-rose-200',
    },
    security: {
      label: 'Security',
      icon: ShieldAlert,
      badge: isDark
        ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
        : 'bg-orange-50 text-orange-700 border-orange-200',
    },
    bug: {
      label: 'Bug / Logic',
      icon: Bug,
      badge: isDark
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
        : 'bg-amber-50 text-amber-800 border-amber-200',
    },
    quality: {
      label: 'Quality',
      icon: Sparkles,
      badge: isDark
        ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
        : 'bg-sky-50 text-sky-700 border-sky-200',
    },
  };
  return styles[category] || styles.quality;
}

function getSeverityStyle(severity, isDark) {
  const dark = {
    critical: 'bg-rose-600/20 text-rose-300 border-rose-500/40',
    high: 'bg-orange-600/20 text-orange-300 border-orange-500/40',
    medium: 'bg-amber-600/20 text-amber-300 border-amber-500/40',
    low: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
  };
  const light = {
    critical: 'bg-rose-100 text-rose-800 border-rose-300',
    high: 'bg-orange-100 text-orange-800 border-orange-300',
    medium: 'bg-amber-100 text-amber-900 border-amber-300',
    low: 'bg-slate-100 text-slate-700 border-slate-300',
  };
  return (isDark ? dark : light)[severity] || (isDark ? dark.low : light.low);
}

export default function IssuesPanel({
  theme,
  issues = [],
  focusedLine,
  onSelectLine,
  explainMode,
  onChangeExplainMode,
  onFixIssue,
  onAskAboutIssue,
}) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const filteredIssues = useMemo(() => {
    const q = query.trim().toLowerCase();
    return issues.filter((i) => {
      if (filter !== 'all' && i.category !== filter) return false;
      if (!q) return true;
      return (
        i.title.toLowerCase().includes(q) ||
        i.simpleExplanation.toLowerCase().includes(q) ||
        i.ruleId.toLowerCase().includes(q)
      );
    });
  }, [issues, filter, query]);

  const filterCounts = useMemo(() => {
    const counts = { all: issues.length, syntax: 0, security: 0, bug: 0, quality: 0 };
    for (const item of issues) {
      if (counts[item.category] !== undefined) counts[item.category] += 1;
    }
    return counts;
  }, [issues]);

  return (
    <div className="flex h-full flex-col">
      {/* Filters & Explanation Mode Header */}
      <div className={`space-y-2 border-b pb-3 ${theme.border}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              ['all', 'All'],
              ['syntax', 'Syntax'],
              ['security', 'Security'],
              ['bug', 'Bugs'],
              ['quality', 'Quality'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  filter === key ? theme.tabActive : `${theme.subCard} ${theme.textMuted}`
                }`}
              >
                {label} ({filterCounts[key]})
              </button>
            ))}
          </div>

          <div className={`flex rounded-lg border p-0.5 text-[11px] ${theme.tabTrack}`}>
            <button
              type="button"
              onClick={() => onChangeExplainMode('simple')}
              className={`rounded-md px-2 py-1 font-medium transition ${
                explainMode === 'simple'
                  ? 'bg-emerald-600 text-white'
                  : theme.tabInactive
              }`}
            >
              Simple English
            </button>
            <button
              type="button"
              onClick={() => onChangeExplainMode('technical')}
              className={`rounded-md px-2 py-1 font-medium transition ${
                explainMode === 'technical' ? theme.tabActive : theme.tabInactive
              }`}
            >
              Technical
            </button>
          </div>
        </div>

        {issues.length > 3 && (
          <div className="relative">
            <Search className={`pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 ${theme.textMuted}`} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter issues by keyword (e.g. SQL, secret, loop)..."
              className={`w-full rounded-lg border py-1.5 pl-8 pr-3 text-xs outline-none ${theme.inputBg}`}
            />
          </div>
        )}
      </div>

      {/* Issue cards list */}
      <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
        {filteredIssues.length === 0 ? (
          <div
            className={`flex flex-col items-center justify-center rounded-2xl border px-4 py-10 text-center ${
              theme.isDark
                ? 'border-emerald-500/20 bg-emerald-500/5'
                : 'border-emerald-200 bg-emerald-50/70'
            }`}
          >
            <CheckCircle2 className="h-9 w-9 text-emerald-500" />
            <p className={`mt-2 text-sm font-semibold ${theme.isDark ? 'text-emerald-200' : 'text-emerald-900'}`}>
              {issues.length === 0 ? 'No issues detected!' : 'No matching issues found'}
            </p>
            <p className={`mt-1 max-w-sm text-xs ${theme.textMuted}`}>
              {issues.length === 0
                ? 'Your code passed structural, security, bug, and readability checks cleanly.'
                : 'Try clearing your search filter or switching back to "All".'}
            </p>
          </div>
        ) : (
          filteredIssues.map((issue) => {
            const meta = getCategoryMeta(issue.category, theme.isDark);
            const Icon = meta.icon;
            const isActive = focusedLine === issue.line;

            return (
              <div
                key={issue.id}
                onClick={() => onSelectLine(issue.line)}
                className={`cursor-pointer rounded-2xl border p-3.5 transition ${
                  isActive
                    ? `${theme.lineFocus} ${theme.border}`
                    : `${theme.subCard} hover:border-teal-500/40`
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badge}`}
                  >
                    <Icon className="h-3 w-3" />
                    {meta.label}
                  </span>

                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${getSeverityStyle(
                      issue.severity,
                      theme.isDark
                    )}`}
                  >
                    {issue.severity}
                  </span>

                  {issue.source === 'ai' && (
                    <span className="rounded-md bg-purple-500/15 px-2 py-0.5 text-[10px] font-semibold text-purple-500">
                      AI Insight
                    </span>
                  )}

                  <div className="ml-auto flex items-center gap-1.5">
                    {onAskAboutIssue && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAskAboutIssue(issue);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${theme.controlBg}`}
                      >
                        <MessageCircleQuestion className="h-3 w-3 text-teal-500" />
                        Ask Tutor
                      </button>
                    )}

                    {issue.autoFixable && onFixIssue && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onFixIssue(issue);
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
                      >
                        <Wand2 className="h-3 w-3" />
                        Fix This
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectLine(issue.line);
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${theme.pillBadge}`}
                    >
                      <MapPin className="h-3 w-3" />
                      Line {issue.line}
                    </button>
                  </div>
                </div>

                <h3 className={`mt-2 text-sm font-semibold ${theme.textPrimary}`}>{issue.title}</h3>

                <p className={`mt-1 text-xs leading-relaxed ${theme.textSecondary}`}>
                  {explainMode === 'simple'
                    ? issue.simpleExplanation
                    : issue.technicalExplanation}
                </p>

                {issue.snippet && (
                  <pre
                    className={`mt-2 overflow-x-auto rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${theme.codeSnippet}`}
                  >
                    {issue.snippet}
                  </pre>
                )}

                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  <div className={`rounded-xl border p-2.5 text-[11px] leading-relaxed ${theme.card} ${theme.textSecondary}`}>
                    <div className="mb-1 flex items-center gap-1 font-semibold text-amber-600">
                      <Lightbulb className="h-3.5 w-3.5" />
                      Why it matters
                    </div>
                    {issue.whyItMatters}
                  </div>
                  <div className={`rounded-xl border p-2.5 text-[11px] leading-relaxed ${theme.card} ${theme.textSecondary}`}>
                    <div className="mb-1 flex items-center gap-1 font-semibold text-emerald-600">
                      <Wrench className="h-3.5 w-3.5" />
                      How to fix
                    </div>
                    {issue.howToFix}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
