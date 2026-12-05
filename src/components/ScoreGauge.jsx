import React from 'react';
import {
  ShieldAlert,
  Bug,
  AlertOctagon,
  Sparkles,
  CheckCircle2,
  TrendingUp,
  Wand2,
  Undo2,
  FileDown,
  Gauge,
  MessageSquareText,
  Clock,
} from 'lucide-react';

function getScoreTone(score, isDark) {
  if (score >= 85) {
    return {
      stroke: '#059669',
      text: isDark ? 'text-emerald-400' : 'text-emerald-700',
      badge: isDark
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
        : 'bg-emerald-50 text-emerald-800 border-emerald-200',
      label: 'Excellent',
    };
  }
  if (score >= 68) {
    return {
      stroke: '#d97706',
      text: isDark ? 'text-amber-400' : 'text-amber-700',
      badge: isDark
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
        : 'bg-amber-50 text-amber-800 border-amber-200',
      label: 'Needs Polish',
    };
  }
  return {
    stroke: '#e11d48',
    text: isDark ? 'text-rose-400' : 'text-rose-700',
    badge: isDark
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
      : 'bg-rose-50 text-rose-800 border-rose-200',
    label: 'At Risk',
  };
}

function barColor(val) {
  if (val >= 85) return 'bg-emerald-500';
  if (val >= 65) return 'bg-amber-500';
  return 'bg-rose-500';
}

export default function ScoreGauge({
  theme,
  result,
  previousScore = null,
  canUndo = false,
  onApplyFix,
  onUndoFix,
  onExportReport,
}) {
  if (!result) {
    return (
      <div className={`rounded-2xl border p-5 text-center ${theme.card}`}>
        <p className={`text-sm ${theme.textMuted}`}>
          Paste or upload code in any programming language and click{' '}
          <span className="font-semibold text-teal-600">Analyze Code</span> to get your score, findings, and auto-fixes.
        </p>
      </div>
    );
  }

  const { score, summary, metrics, language, engineUsed } = result;
  const overall = score?.overall ?? 0;
  const tone = getScoreTone(overall, theme.isDark);

  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (overall / 100) * circumference;

  const pillars = [
    { label: 'Syntax & Validity', value: score.breakdown.syntax },
    { label: 'Bug Resistance', value: score.breakdown.bugs },
    { label: 'Security Posture', value: score.breakdown.security },
    { label: 'Readability', value: score.breakdown.readability },
  ];

  return (
    <div className={`rounded-2xl border p-4 transition-colors ${theme.card}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        {/* Radial gauge */}
        <div className="relative flex shrink-0 items-center justify-center self-center sm:self-auto">
          <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100">
            <circle
              cx="50"
              cy="50"
              r={radius}
              stroke={theme.gaugeTrack}
              strokeWidth="9"
              fill="transparent"
            />
            <circle
              cx="50"
              cy="50"
              r={radius}
              stroke={tone.stroke}
              strokeWidth="9"
              strokeLinecap="round"
              fill="transparent"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-700 ease-out"
            />
          </svg>
          <div className="absolute flex flex-col items-center">
            <span className={`text-2xl font-bold tracking-tight ${tone.text}`}>{overall}</span>
            <span className={`text-[11px] font-medium uppercase tracking-wider ${theme.textMuted}`}>
              Grade {score.grade}
            </span>
          </div>
        </div>

        {/* Sub-scores & telemetry */}
        <div className="flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tone.badge}`}>
                {tone.label}
              </span>
              <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold uppercase ${theme.pillBadge}`}>
                {language}
              </span>
              <span className={`rounded-md border px-2 py-0.5 text-xs font-medium ${theme.subCard} ${theme.textMuted}`}>
                {engineUsed === 'static-ast' ? 'Universal Static' : 'Hybrid AI'}
              </span>
            </div>
            <div className={`flex flex-wrap items-center gap-2.5 text-[11px] ${theme.textMuted}`}>
              <span className="inline-flex items-center gap-1">
                <Gauge className="h-3 w-3" />
                Complexity {metrics?.complexity ?? 1}
              </span>
              <span className="inline-flex items-center gap-1">
                <MessageSquareText className="h-3 w-3" />
                {metrics?.commentRatio ?? 0}% comments
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                ~{metrics?.estimatedFixMinutes ?? 0}m fix
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            {pillars.map((p) => (
              <div key={p.label}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className={theme.textSecondary}>{p.label}</span>
                  <span className={`font-semibold ${theme.textPrimary}`}>{p.value}%</span>
                </div>
                <div className={`h-1.5 w-full overflow-hidden rounded-full ${theme.isDark ? 'bg-slate-800' : 'bg-slate-200'}`}>
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${barColor(p.value)}`}
                    style={{ width: `${p.value}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Plain-English summary & action chips */}
      <div className={`mt-3.5 rounded-xl border p-3 ${theme.subCard}`}>
        <p className={`text-xs leading-relaxed ${theme.textSecondary}`}>{summary}</p>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {previousScore !== null && overall > previousScore && (
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold ${
                  theme.isDark
                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                +{overall - previousScore} pts
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${
                theme.isDark ? 'bg-rose-500/12 text-rose-300' : 'bg-rose-50 text-rose-700'
              }`}
            >
              <AlertOctagon className="h-3.5 w-3.5" />
              {score.counts.syntax} Syntax
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${
                theme.isDark ? 'bg-orange-500/12 text-orange-300' : 'bg-orange-50 text-orange-700'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              {score.counts.security} Security
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${
                theme.isDark ? 'bg-amber-500/12 text-amber-300' : 'bg-amber-50 text-amber-800'
              }`}
            >
              <Bug className="h-3.5 w-3.5" />
              {score.counts.bug} Bugs
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${
                theme.isDark ? 'bg-sky-500/12 text-sky-300' : 'bg-sky-50 text-sky-700'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {score.counts.quality} Quality
            </span>
            {score.counts.total === 0 && (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                  theme.isDark ? 'bg-emerald-500/12 text-emerald-300' : 'bg-emerald-50 text-emerald-800'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                All checks passed
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canUndo && onUndoFix && (
              <button
                type="button"
                onClick={onUndoFix}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${theme.controlBg}`}
              >
                <Undo2 className="h-3 w-3" />
                Undo Fix
              </button>
            )}
            {result.hasImprovements && onApplyFix && (
              <button
                type="button"
                onClick={() => onApplyFix(result.improvedCode)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
              >
                <Wand2 className="h-3 w-3" />
                Auto-Fix ({result.appliedFixes?.length || 1})
              </button>
            )}
            {onExportReport && (
              <button
                type="button"
                onClick={onExportReport}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${theme.controlBg}`}
              >
                <FileDown className="h-3 w-3 text-teal-500" />
                Export .md
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
