import { Mic, MicOff, Send, ShieldCheck, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useRef, useState } from 'react';
import { ApiError } from '../api/client';

interface AskEntry {
  id: string;
  question: string;
  answer: string;
  refused: boolean;
  source: string;
}

interface AskMatchPanelProps {
  onAsk: (question: string) => Promise<{
    answer: string;
    grounded: boolean;
    refused: boolean;
    source: string;
  }>;
}

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current score and run rate?',
  'Who has the most wickets?',
  'How many sixes and fours have been hit?',
  'What is the weather forecast at the stadium?',
];

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function AskMatchPanel({ onAsk }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [history, setHistory] = useState<AskEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
          | (new () => SpeechRecognitionInstance)
          | undefined
      : undefined;

  const submitQuestion = async (qText: string) => {
    const clean = qText.trim();
    if (!clean || loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await onAsk(clean);
      setHistory((prev) => [
        {
          id: `${Date.now()}`,
          question: clean,
          answer: res.answer,
          refused: res.refused,
          source: res.source,
        },
        ...prev,
      ]);
      setQuestion('');

      if (speakReplies && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(res.answer);
        utter.rate = 1.05;
        window.speechSynthesis.speak(utter);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to query match AI');
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (!SpeechRecognitionCtor) {
      setError('Voice input is not supported in this browser. Try Chrome/Edge or type your question.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setError(null);
    const rec = new SpeechRecognitionCtor();
    rec.lang = 'en-IN';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;

    let finalTranscript = '';
    rec.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i++) {
        combined += event.results[i][0].transcript;
      }
      finalTranscript = combined;
      setQuestion(combined);
    };
    rec.onerror = () => {
      setListening(false);
      setError('Could not capture audio. Check microphone permissions.');
    };
    rec.onend = () => {
      setListening(false);
      if (finalTranscript.trim()) {
        void submitQuestion(finalTranscript);
      }
    };

    setListening(true);
    rec.start();
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-[#0C1323] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-white">Ask the Match</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSpeakReplies((v) => !v)}
            aria-label={speakReplies ? 'Mute spoken AI answers' : 'Read AI answers aloud'}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
              speakReplies
                ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                : 'border-slate-700/80 bg-slate-900 text-slate-400 hover:text-white'
            }`}
          >
            {speakReplies ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
            Voice Out
          </button>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            DB Grounded
          </span>
        </div>
      </div>

      {/* Quick Prompt Chips */}
      <div className="mt-3 flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void submitQuestion(q)}
            className="shrink-0 rounded-full border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-sky-500/50 hover:text-white"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="mt-3 flex items-center gap-2"
      >
        <label className="sr-only" htmlFor="ask-match-input">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={listening ? 'Listening... speak your match question' : 'Ask stats, top scorer, run rate...'}
          className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask the match using voice'}
          title="Voice Ask the Match"
          className={`inline-flex items-center justify-center rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
            listening
              ? 'border-rose-500 bg-rose-500/20 text-rose-300 animate-pulse'
              : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button
          type="submit"
          disabled={loading}
          aria-label="Submit question"
          className="inline-flex items-center justify-center rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>

      {error && (
        <div role="alert" className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="mt-3 max-h-64 space-y-2.5 overflow-y-auto">
        {loading && (
          <div className="animate-pulse rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs text-slate-400">
            Verifying stored match statistics...
          </div>
        )}
        {history.length === 0 && !loading && (
          <p className="text-xs text-slate-400">
            Answers are strictly verified against live ball-by-ball records. Out-of-scope or unrecorded questions are safely refused.
          </p>
        )}
        {history.map((item) => (
          <div
            key={item.id}
            className={`rounded-xl border p-3 text-xs ${
              item.refused
                ? 'border-amber-500/35 bg-amber-950/20'
                : 'border-slate-800 bg-slate-900/70'
            }`}
          >
            <p className="font-semibold text-slate-200">Q: {item.question}</p>
            <p className="mt-1 leading-relaxed text-slate-300">{item.answer}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
