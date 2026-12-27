import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2, Square } from "lucide-react";
type Recognition = {
  lang: string;
  onresult: (e: { results: { transcript: string }[][] }) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
  abort: () => void;
};
const Speech =
  (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
export function Dictate({
  onText,
  onError,
  disabled,
}: {
  onText: (s: string) => void;
  onError: (s: string) => void;
  disabled: boolean;
}) {
  const active = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  useEffect(() => () => active.current?.abort(), []);
  if (!Speech) return null;
  function toggle() {
    if (active.current) {
      active.current.abort();
      return;
    }
    const fail = () => {
      onError(
        "Voice input unavailable. Check microphone access or type your request.",
      );
      setListening(false);
      active.current = null;
    };
    try {
      const r: Recognition = new Speech();
      active.current = r;
      r.lang = "en-IN";
      r.onresult = (e) => onText(e.results[0][0].transcript.slice(0, 900));
      r.onend = () => {
        active.current = null;
        setListening(false);
      };
      r.onerror = fail;
      r.start();
      setListening(true);
    } catch {
      fail();
    }
  }
  return (
    <button
      type="button"
      className="voice"
      title="Dictate a request for review"
      disabled={disabled}
      aria-label={listening ? "Stop listening" : "Dictate request"}
      aria-pressed={listening}
      onClick={toggle}
    >
      {listening ? <MicOff size={18} /> : <Mic size={18} />}
    </button>
  );
}
export function ReadAloud({ text }: { text: string }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => window.speechSynthesis?.cancel(), [text]);
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance || !text)
    return null;
  function play() {
    speechSynthesis.cancel();
    if (playing) {
      setPlaying(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /[ऀ-ॿ]/.test(text) ? "hi-IN" : "en-IN";
    utterance.onend = utterance.onerror = () => setPlaying(false);
    speechSynthesis.speak(utterance);
    setPlaying(true);
  }
  return (
    <button
      onClick={play}
      aria-label={playing ? "Stop reading" : "Read last response aloud"}
      title="Read last response aloud"
    >
      {playing ? <Square size={16} /> : <Volume2 size={18} />}
    </button>
  );
}
