"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, Mic, MicOff, Send, Sparkles, Volume2, VolumeX } from "lucide-react";
import {
  buildAskBody,
  describeSpeechError,
  getSpeechRecognitionCtor,
  hasSpeechSynthesis,
  normaliseTranscript,
  type SpeechRecognitionLike,
} from "@/lib/voice/speech";

interface QA {
  id: number;
  question: string;
  answer: string;
  viaVoice: boolean;
  intent?: string;
}

const SUGGESTIONS = [
  "Who is the top scorer?",
  "How many wickets have fallen?",
  "What is the current run rate?",
  "Who took the most wickets?",
  "How many runs were scored in the last over?",
  "What is the current partnership?",
];

/**
 * Ask the Match panel with voice input (B3).
 * - Text input always works (fallback for unsupported browsers).
 * - Mic uses SpeechRecognition only after an explicit click; the recognised
 *   question is shown before being sent to the same POST /ask API.
 * - Answers can be read aloud with speechSynthesis (toggleable).
 */
export function AskPanel({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<QA[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [speakAnswers, setSpeakAnswers] = useState(true);
  const [heard, setHeard] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const idRef = useRef(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capability detection after mount
    setVoiceSupported(getSpeechRecognitionCtor(window) !== null);
    setTtsSupported(hasSpeechSynthesis(window));
    return () => {
      recognitionRef.current?.abort();
      if (hasSpeechSynthesis(window)) window.speechSynthesis.cancel();
    };
  }, []);

  function speak(text: string) {
    if (!ttsSupported || !speakAnswers) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.rate = 1;
    window.speechSynthesis.speak(u);
  }

  async function ask(q: string, viaVoice: boolean) {
    const trimmed = q.trim();
    if (trimmed.length < 2 || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildAskBody(trimmed)),
      });
      const data = (await res.json()) as { answer?: string; intent?: string; error?: { message?: string } };
      if (!res.ok || !data.answer) {
        throw new Error(data.error?.message ?? `Request failed (${res.status})`);
      }
      idRef.current += 1;
      setHistory((h) => [{ id: idRef.current, question: trimmed, answer: data.answer!, viaVoice, intent: data.intent }, ...h].slice(0, 20));
      setQuestion("");
      if (viaVoice) speak(data.answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not get an answer");
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(question, false);
  }

  function startListening() {
    const Ctor = getSpeechRecognitionCtor(window);
    if (!Ctor) return;
    setError(null);
    setHeard(null);
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (event) => {
      let text = "";
      for (let i = 0; i < event.results.length; i++) text += event.results[i][0].transcript;
      finalText = text;
      setHeard(text);
    };
    rec.onerror = (event) => {
      setError(describeSpeechError(event.error));
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
      const q = normaliseTranscript(finalText);
      if (q) {
        setHeard(q);
        setQuestion(q);
        void ask(q, true);
      }
    };
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  function stopListening() {
    recognitionRef.current?.stop();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <section aria-label="Ask a question" className="kb-card p-5 sm:p-6">
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <label htmlFor="ask-input" className="text-sm font-semibold text-white">
            Ask about the live match
          </label>
          <div className="flex gap-2">
            <input
              id="ask-input"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={400}
              placeholder="e.g. Who is the top scorer?"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#080b10] px-4 py-2.5 text-sm text-white placeholder:text-[#93a1b5]/70 focus:border-[#35c9e8]/60 focus:outline-none"
              aria-describedby="ask-help"
            />
            {voiceSupported && (
              <button
                type="button"
                onClick={listening ? stopListening : startListening}
                aria-pressed={listening}
                aria-label={listening ? "Stop listening" : "Ask with your voice"}
                className={`inline-flex items-center justify-center rounded-xl border px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#35c9e8] ${
                  listening
                    ? "border-[#ff5c6c]/50 bg-[#ff5c6c]/15 text-[#ff5c6c]"
                    : "border-white/12 bg-white/5 text-white hover:border-[#35c9e8]/50"
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
              </button>
            )}
            <button
              type="submit"
              disabled={loading || question.trim().length < 2}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#b7f34a] px-4 text-sm font-bold text-[#080b10] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a]"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
              Ask
            </button>
          </div>
          <p id="ask-help" className="text-[11px] text-[#93a1b5]">
            Answers are computed from recorded deliveries only.{" "}
            {voiceSupported
              ? "Tap the mic to ask by voice."
              : "Voice input isn't supported in this browser — type your question instead."}
          </p>
          {ttsSupported && (
            <button
              type="button"
              onClick={() => setSpeakAnswers((v) => !v)}
              aria-pressed={speakAnswers}
              className="inline-flex w-fit items-center gap-1.5 text-[11px] font-medium text-[#93a1b5] hover:text-white"
            >
              {speakAnswers ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />}
              Read voice answers aloud: {speakAnswers ? "on" : "off"}
            </button>
          )}
        </form>

        <div role="status" aria-live="polite" className="mt-3 min-h-5 text-xs">
          {listening && <span className="text-[#35c9e8]">Listening… {heard ? `“${heard}”` : ""}</span>}
          {!listening && heard && <span className="text-[#93a1b5]">Heard: “{heard}”</span>}
          {error && <span className="text-[#ff5c6c]">{error}</span>}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void ask(s, false)}
              disabled={loading}
              className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-[#cfd8e3] hover:border-[#b7f34a]/40 hover:text-[#b7f34a] disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
      </section>

      <section aria-label="Answers" className="kb-card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Sparkles className="h-4 w-4 text-[#35c9e8]" aria-hidden="true" /> Answers
        </h2>
        {history.length === 0 ? (
          <p className="mt-4 text-sm text-[#93a1b5]">No questions yet. Try one of the suggestions.</p>
        ) : (
          <ol className="mt-4 space-y-3">
            {history.map((qa) => (
              <li key={qa.id} className="rounded-xl border border-white/8 bg-white/[0.03] p-3">
                <p className="text-xs text-[#93a1b5]">
                  {qa.viaVoice && <Mic className="mr-1 inline h-3 w-3" aria-label="asked by voice" />}
                  {qa.question}
                </p>
                <p className="mt-1 text-sm text-white">{qa.answer}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
