"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Bot, LoaderCircle, MessageCircle, Send, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Message = { role: "user" | "assistant"; content: string };

const examples = [
  "How do I import warehouse data?",
  "How can I add a new product?",
  "How does inventory adjustment work?",
  "Where can I view low-stock products?",
  "How do I perform a stock audit?",
];

export function SmartWmsAssistant() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const endOfMessages = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof endOfMessages.current?.scrollIntoView === "function") {
      endOfMessages.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, sending]);

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || inFlight.current) return;

    inFlight.current = true;
    setSending(true);
    setError("");
    setDraft("");
    const history = messages.slice(-12);
    setMessages((current) => [...current, { role: "user", content: question }]);
    try {
      const response = await apiFetch("/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history }),
      });
      const payload = await response.json() as { answer?: unknown; message?: unknown };
      if (!response.ok) {
        const message = typeof payload.message === "string"
          ? payload.message
          : "The assistant could not answer right now. Please try again.";
        throw new Error(message);
      }
      if (typeof payload.answer !== "string" || !payload.answer.trim()) {
        throw new Error("The assistant returned an empty answer. Please try again.");
      }
      const answer = payload.answer.trim();
      setMessages((current) => [...current, { role: "assistant", content: answer }]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The assistant could not answer right now.";
      setError(message);
      setMessages((current) => [
        ...current,
        { role: "assistant", content: "I couldn't complete that request. Check the message below and try again." },
      ]);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  function clearConversation() {
    if (inFlight.current) return;
    setMessages([]);
    setError("");
    setDraft("");
  }

  return (
    <>
      {open && (
        <section
          id="smartwms-assistant-panel"
          role="dialog"
          aria-label="SmartWMS AI Assistant"
          className="fixed bottom-[7.5rem] right-3 z-[60] flex h-[min(38rem,calc(100dvh-9rem))] w-[min(25rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:right-5"
        >
          <header className="flex items-center justify-between border-b border-slate-200 bg-slate-950 px-4 py-3 text-white">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                <Bot size={21} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">SmartWMS AI Assistant</h2>
                <p className="text-xs text-slate-300">Workflow guidance</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={clearConversation}
                disabled={sending || messages.length === 0}
                aria-label="Clear conversation"
                title="Clear conversation"
                className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <Trash2 size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
                className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4" aria-live="polite">
            <div className="max-w-[92%] rounded-2xl rounded-tl-md border border-slate-200 bg-white p-3 text-sm text-slate-700 shadow-sm">
              Hi! I can guide you through SmartWMS features. What would you like to do?
            </div>
            {!messages.length && (
              <div className="flex flex-wrap gap-2">
                {examples.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => setDraft(example)}
                    className="rounded-full border border-emerald-200 bg-white px-3 py-2 text-left text-xs text-emerald-900 transition-colors hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-700"
                  >
                    {example}
                  </button>
                ))}
              </div>
            )}
            {messages.map((message, index) => (
              <div
                key={`${index}-${message.role}`}
                className={`max-w-[92%] whitespace-pre-wrap rounded-2xl p-3 text-sm ${
                  message.role === "user"
                    ? "ml-auto rounded-tr-md bg-emerald-700 text-white"
                    : "rounded-tl-md border border-slate-200 bg-white text-slate-700 shadow-sm"
                }`}
              >
                {message.content}
              </div>
            ))}
            {sending && (
              <p role="status" className="flex items-center gap-2 text-sm text-slate-500">
                <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Assistant is thinking…
              </p>
            )}
            {error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{error}</p>}
            <div ref={endOfMessages} />
          </div>

          <form onSubmit={(event) => void sendMessage(event)} className="border-t border-slate-200 bg-white p-3">
            <label htmlFor="smartwms-assistant-question" className="sr-only">Ask SmartWMS AI Assistant</label>
            <div className="flex items-end gap-2">
              <textarea
                id="smartwms-assistant-question"
                aria-label="Ask SmartWMS AI Assistant"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                maxLength={2000}
                rows={2}
                placeholder="Ask about a SmartWMS workflow…"
                className="min-h-11 flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {sending ? <LoaderCircle size={18} className="animate-spin motion-reduce:animate-none" /> : <Send size={17} />}
              </button>
            </div>
            <p className="mt-2 text-[10px] leading-4 text-slate-500">
              Don’t share passwords or private records. Questions are sent to your organization’s configured AI provider.
            </p>
          </form>
        </section>
      )}
      <button
        type="button"
        aria-label={open ? "Hide SmartWMS AI Assistant" : "Open SmartWMS AI Assistant"}
        aria-expanded={open}
        aria-controls="smartwms-assistant-panel"
        onClick={() => setOpen((value) => !value)}
        className="fixed bottom-16 right-3 z-[60] inline-flex h-12 items-center gap-2 rounded-full bg-emerald-700 px-4 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 sm:right-5"
      >
        {open ? <X size={18} aria-hidden="true" /> : <MessageCircle size={18} aria-hidden="true" />}
        <span className="hidden sm:inline">SmartWMS Assistant</span>
      </button>
    </>
  );
}
