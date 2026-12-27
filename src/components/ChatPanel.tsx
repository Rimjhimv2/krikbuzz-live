import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import type { ChatMessage, User } from '../types';

interface ChatPanelProps {
  messages: ChatMessage[];
  user: User | null;
  onSendMessage: (text: string) => Promise<void>;
  onOpenAuth: () => void;
}

export function ChatPanel({ messages, user, onSendMessage, onOpenAuth }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [alert, setAlert] = useState<{ kind: 'moderated' | 'ratelimit' | 'error'; text: string } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const clean = text.trim();
    if (!clean || sending) return;
    setAlert(null);
    setSending(true);
    try {
      await onSendMessage(clean);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setAlert({ kind: 'moderated', text: err.reason || err.message });
        } else if (err.status === 429) {
          setAlert({ kind: 'ratelimit', text: err.message });
        } else {
          setAlert({ kind: 'error', text: err.message });
        }
      } else {
        setAlert({ kind: 'error', text: 'Failed to send chat message' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="flex h-[440px] flex-col rounded-2xl border border-slate-800 bg-[#0C1323] overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/70 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Fan Stand Chat</h2>
        </div>
        <span className="text-[10px] text-slate-400">AI Moderated · 5 msgs / 10s</span>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center">
            <p className="text-xs text-slate-400">No fan chatter yet — cheer for your team!</p>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="rounded-xl border border-slate-800/70 bg-slate-900/60 px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                <span className="font-semibold text-emerald-300">{m.userName}</span>
                <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <p className="mt-0.5 break-words text-xs text-slate-100">{m.text}</p>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {alert && (
        <div
          role="alert"
          className={`mx-3 mb-2 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            alert.kind === 'moderated'
              ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
              : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
          }`}
        >
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{alert.text}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-t border-slate-800 bg-slate-900/50 p-2.5">
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="fan-chat-input">
            Send a message to fan chat
          </label>
          <input
            id="fan-chat-input"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={user ? 'Drop your reaction...' : 'Sign in to join fan chat...'}
            maxLength={500}
            className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending}
            aria-label="Send chat message"
            className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </section>
  );
}
