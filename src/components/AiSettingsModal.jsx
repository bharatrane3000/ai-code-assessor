import React from 'react';
import { X, Cpu, KeyRound, ShieldCheck } from 'lucide-react';

export default function AiSettingsModal({
  theme,
  open,
  onClose,
  aiConfig,
  setAiConfig,
  serverAiConfigured,
}) {
  if (!open) return null;

  const hasServerKey =
    (aiConfig.provider === 'gemini' && serverAiConfigured?.gemini) ||
    (aiConfig.provider === 'openai' && serverAiConfigured?.openai);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl ${theme.card}`}>
        <div className={`flex items-center justify-between border-b pb-3 ${theme.border}`}>
          <div className="flex items-center gap-2">
            <Cpu className="h-5 w-5 text-teal-500" />
            <h2 className={`text-base font-semibold ${theme.textPrimary}`}>Analysis Engine Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`rounded-lg p-1 ${theme.textMuted} hover:opacity-80`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-sm">
          <div>
            <label className={`mb-1.5 block text-xs font-medium ${theme.textSecondary}`}>
              Engine Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAiConfig((prev) => ({ ...prev, mode: 'static' }))}
                className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                  aiConfig.mode === 'static' ? theme.pillBadge : `${theme.subCard} ${theme.textMuted}`
                }`}
              >
                <div className="font-semibold">Universal Static Only</div>
                <div className="mt-0.5 text-[11px] opacity-80">Instant, offline, 0 API keys</div>
              </button>
              <button
                type="button"
                onClick={() => setAiConfig((prev) => ({ ...prev, mode: 'auto' }))}
                className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                  aiConfig.mode !== 'static' ? theme.pillBadge : `${theme.subCard} ${theme.textMuted}`
                }`}
              >
                <div className="font-semibold">Hybrid AI + Static</div>
                <div className="mt-0.5 text-[11px] opacity-80">LLM + AST verification</div>
              </button>
            </div>
          </div>

          {aiConfig.mode !== 'static' && (
            <>
              <div>
                <label className={`mb-1.5 block text-xs font-medium ${theme.textSecondary}`}>
                  AI Provider
                </label>
                <select
                  value={aiConfig.provider}
                  onChange={(e) => {
                    const provider = e.target.value;
                    setAiConfig((prev) => ({
                      ...prev,
                      provider,
                      model: provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash',
                    }));
                  }}
                  className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${theme.inputBg}`}
                >
                  <option value="gemini">Google Gemini API</option>
                  <option value="openai">OpenAI / Compatible API</option>
                </select>
              </div>

              <div>
                <label className={`mb-1.5 block text-xs font-medium ${theme.textSecondary}`}>
                  Model
                </label>
                <input
                  type="text"
                  value={aiConfig.model}
                  onChange={(e) => setAiConfig((prev) => ({ ...prev, model: e.target.value }))}
                  placeholder={aiConfig.provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash'}
                  className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${theme.inputBg}`}
                />
              </div>

              <div>
                <label className={`mb-1.5 flex items-center gap-1.5 text-xs font-medium ${theme.textSecondary}`}>
                  <KeyRound className="h-3.5 w-3.5" />
                  Optional API Key (session memory only)
                </label>
                <input
                  type="password"
                  value={aiConfig.apiKey}
                  onChange={(e) => setAiConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                  placeholder={
                    hasServerKey
                      ? 'Server .env key detected (leave blank to use it)'
                      : 'Paste key or leave blank for built-in Universal Static mode'
                  }
                  className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${theme.inputBg}`}
                />
                <p className={`mt-1.5 flex items-start gap-1.5 text-[11px] ${theme.textMuted}`}>
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  Your key stays in memory for this session only and is never written to disk.
                </p>
              </div>
            </>
          )}
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className={`rounded-xl bg-gradient-to-r px-4 py-2 text-xs font-semibold ${theme.primaryBtn}`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
