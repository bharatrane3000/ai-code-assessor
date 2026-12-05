import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  MessageCircleQuestion,
  Send,
  Sparkles,
  MapPin,
  CheckCircle2,
  X,
} from 'lucide-react';

function renderFormattedText(text = '') {
  return text.split('\n').map((line, lineIdx) => {
    const segments = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <p key={lineIdx} className={lineIdx > 0 ? 'mt-1.5' : ''}>
        {segments.map((seg, idx) => {
          if (seg.startsWith('**') && seg.endsWith('**')) {
            return (
              <strong key={idx} className="font-semibold">
                {seg.slice(2, -2)}
              </strong>
            );
          }
          if (seg.startsWith('`') && seg.endsWith('`')) {
            return (
              <code
                key={idx}
                className="rounded bg-black/10 px-1 py-0.5 font-mono text-[11px]"
              >
                {seg.slice(1, -1)}
              </code>
            );
          }
          return <span key={idx}>{seg}</span>;
        })}
      </p>
    );
  });
}

export default function ExplainerChatPanel({
  theme,
  code,
  result,
  aiConfig,
  focusedLine,
  onSelectLine,
  pendingQuestion,
  onClearPendingQuestion,
}) {
  const [subTab, setSubTab] = useState('chat');
  const [walkthrough, setWalkthrough] = useState(null);
  const [loadingExplain, setLoadingExplain] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const chatEndRef = useRef(null);

  const language = result?.language || 'python';
  const issues = result?.issues || [];

  // Fetch walkthrough whenever analyzed result changes
  useEffect(() => {
    if (!code.trim() || !result) {
      setWalkthrough(null);
      return;
    }
    let cancelled = false;
    async function loadWalkthrough() {
      setLoadingExplain(true);
      try {
        const res = await fetch('/api/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            language,
            issues,
            aiConfig,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) {
            setWalkthrough(data);
          }
        }
      } catch {
        // Keep panel usable even if explain request fails
      } finally {
        if (!cancelled) setLoadingExplain(false);
      }
    }
    loadWalkthrough();
    return () => {
      cancelled = true;
    };
  }, [code, result, language, issues, aiConfig]);

  // Reset chat thread cleanly when file/code swaps substantially
  useEffect(() => {
    setMessages([]);
  }, [result?.language, code.length]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  async function askQuestion(questionText, explicitLine = focusedLine) {
    const clean = (questionText || '').trim();
    if (!clean || !code.trim()) return;

    const userMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          language,
          issues,
          score: result?.score || null,
          question: clean,
          selectedLine: explicitLine,
          history: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          aiConfig,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not get reply.');

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.answer,
          referencedLines: data.referencedLines || [],
          engineUsed: data.engineUsed,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: `Sorry, I couldn't answer that right now: ${err.message}`,
          referencedLines: [],
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  // Triggered when user clicks "Ask Tutor" on an issue card
  useEffect(() => {
    if (!pendingQuestion) return;
    setSubTab('chat');
    askQuestion(pendingQuestion.question, pendingQuestion.line);
    onClearPendingQuestion?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion]);

  const prompts = walkthrough?.suggestedPrompts || [
    'Walk me through what this code does step by step',
    'What is the biggest risk here?',
  ];

  return (
    <div className="flex h-full flex-col">
      {/* Sub-mode switcher */}
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b pb-3 ${theme.border}`}>
        <div className={`flex rounded-lg border p-0.5 text-xs ${theme.tabTrack}`}>
          <button
            type="button"
            onClick={() => setSubTab('chat')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
              subTab === 'chat' ? theme.tabActive : theme.tabInactive
            }`}
          >
            <MessageCircleQuestion className="h-3.5 w-3.5" />
            Ask AI Tutor
          </button>
          <button
            type="button"
            onClick={() => setSubTab('walkthrough')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
              subTab === 'walkthrough' ? theme.tabActive : theme.tabInactive
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Code Walkthrough
          </button>
        </div>

        {focusedLine && subTab === 'chat' && (
          <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${theme.pillBadge}`}>
            <MapPin className="h-3 w-3" />
            Context: Line {focusedLine}
            <button
              type="button"
              onClick={() => onSelectLine(null)}
              title="Clear pinned line"
              className="ml-0.5 hover:opacity-75"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}
      </div>

      {subTab === 'walkthrough' ? (
        <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1">
          {loadingExplain && !walkthrough ? (
            <div className={`py-8 text-center text-xs ${theme.textMuted}`}>
              Generating structured code walkthrough...
            </div>
          ) : walkthrough ? (
            <>
              <div className={`rounded-2xl border p-3.5 ${theme.subCard}`}>
                <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-teal-600">
                  <Sparkles className="h-3.5 w-3.5" />
                  What This Code Does
                </div>
                <p className={`text-xs leading-relaxed ${theme.textSecondary}`}>
                  {walkthrough.overview}
                </p>
              </div>

              <div className="space-y-2.5">
                {walkthrough.sections?.map((sec, idx) => (
                  <div
                    key={idx}
                    onClick={() => onSelectLine(sec.startLine)}
                    className={`cursor-pointer rounded-2xl border p-3 transition hover:border-teal-500/40 ${theme.subCard}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className={`text-xs font-semibold ${theme.textPrimary}`}>{sec.title}</h4>
                      <span className={`rounded-md border px-2 py-0.5 font-mono text-[10px] ${theme.pillBadge}`}>
                        Lines {sec.startLine}–{sec.endLine}
                      </span>
                    </div>
                    <div className={`mt-1.5 text-xs leading-relaxed ${theme.textSecondary}`}>
                      {renderFormattedText(sec.explanation)}
                    </div>
                  </div>
                ))}
              </div>

              {walkthrough.takeaways?.length > 0 && (
                <div className={`rounded-2xl border p-3.5 ${theme.subCard}`}>
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Key Learning Takeaways
                  </div>
                  <ul className={`space-y-1.5 text-xs ${theme.textSecondary}`}>
                    {walkthrough.takeaways.map((tip, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 flex min-h-0 flex-1 flex-col">
          {/* Quick starter prompts */}
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {prompts.map((promptText) => (
              <button
                key={promptText}
                type="button"
                onClick={() => askQuestion(promptText)}
                disabled={sending}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${theme.controlBg}`}
              >
                {promptText}
              </button>
            ))}
          </div>

          {/* Chat messages */}
          <div className={`flex-1 space-y-3 overflow-y-auto rounded-xl border p-3 ${theme.subCard}`}>
            {messages.length === 0 ? (
              <div className={`flex h-full flex-col items-center justify-center py-8 text-center ${theme.textMuted}`}>
                <MessageCircleQuestion className="h-8 w-8 text-teal-500/80" />
                <p className={`mt-2 text-xs font-semibold ${theme.textPrimary}`}>
                  Ask anything about your code, bugs, or security fixes
                </p>
                <p className="mt-1 max-w-sm text-[11px]">
                  Try asking about a specific line (e.g. &quot;Explain line 10&quot;), a function name, or click a quick question above.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? `bg-gradient-to-r ${theme.primaryBtn}`
                        : `border ${theme.card} ${theme.textSecondary}`
                    }`}
                  >
                    {renderFormattedText(msg.content)}

                    {msg.referencedLines?.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 pt-1">
                        {msg.referencedLines.map((ln) => (
                          <button
                            key={ln}
                            type="button"
                            onClick={() => onSelectLine(ln)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium transition hover:opacity-80 ${theme.pillBadge}`}
                          >
                            <MapPin className="h-2.5 w-2.5" />
                            Jump to Line {ln}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            {sending && (
              <div className={`text-xs italic ${theme.textMuted}`}>Thinking...</div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Input bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              askQuestion(input);
            }}
            className="mt-2.5 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                focusedLine
                  ? `Ask about Line ${focusedLine} or anything else in this code...`
                  : 'Ask e.g. "Explain line 10" or "How do I fix the SQL injection?"'
              }
              className={`flex-1 rounded-xl border px-3 py-2 text-xs outline-none ${theme.inputBg}`}
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className={`inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r px-3.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${theme.primaryBtn}`}
            >
              <Send className="h-3.5 w-3.5" />
              Ask
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
