"use client";

import { useEffect, useRef, useState } from "react";

export type Voice = { id: string; duration_ms: number; created_at: string };

const MAX_MS = 5 * 60 * 1000;
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

// The browser's built-in speech recognition (Chrome, Edge, Safari). Not in
// TypeScript's DOM types, so only the parts used here are described.
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
const newRecognition = (): Recognition | null => {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  const C = w.SpeechRecognition || w.webkitSpeechRecognition;
  return C ? new C() : null;
};

const join = (...parts: string[]) => parts.map((p) => p.trim()).filter(Boolean).join(" ");

type Session = {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  startedAt: number;
  recording: boolean;
  discard: boolean;
  heard: string; // finished recognition runs
  current: string; // the run in progress
  recognition: Recognition | null;
  recognitionEnded: Promise<void>;
};
type Pending = { blob: Blob; durationMs: number; transcript: string };

// Only one concept records at a time; starting another finishes the first.
let stopActive: (() => void) | null = null;

export function VoiceList({ items, onDelete }: { items: Voice[]; onDelete?: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <ul className="voices">
      {items.map((v) => (
        <li key={v.id}>
          <span className="voice-len">🎙️ {clock(v.duration_ms)}</span>
          <audio controls preload="none" src={`/api/voice/${v.id}`} aria-label={`Voice note, ${clock(v.duration_ms)}`} />
          {onDelete && (
            <button type="button" className="voice-del" onClick={() => onDelete(v.id)}>
              Delete
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

// Record a voice note. The recording is saved for playback and what was said
// is handed to onText, which adds it to the written note.
export default function VoiceRecorder({ conceptId, onSaved, onText }: { conceptId: string; onSaved: (v: Voice) => void; onText: (t: string) => void }) {
  const [state, setState] = useState<"idle" | "starting" | "recording" | "saving" | "failed">("idle");
  const [message, setMessage] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [live, setLive] = useState("");
  const session = useRef<Session | null>(null);
  const pending = useRef<Pending | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      finish(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state !== "recording") return;
    const t = setInterval(() => {
      const ms = Date.now() - (session.current?.startedAt ?? Date.now());
      setElapsed(ms);
      if (ms >= MAX_MS) finish();
    }, 250);
    return () => clearInterval(t);
  }, [state]);

  // Warn before leaving with a recording that isn't saved yet.
  useEffect(() => {
    if (state === "idle") return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [state]);

  function listen(s: Session) {
    const r = newRecognition();
    if (!r) return;
    let blocked = false;
    r.lang = "en-US";
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      s.current = join(...Array.from(e.results, (x) => x[0].transcript));
      if (mounted.current) setLive(join(s.heard, s.current));
    };
    r.onerror = (e) => {
      if (e.error !== "no-speech") blocked = true;
    };
    s.recognitionEnded = new Promise((done) => {
      r.onend = () => {
        s.heard = join(s.heard, s.current);
        s.current = "";
        // Browsers stop listening after a pause; carry on while recording.
        if (s.recording && !blocked) {
          try {
            r.start();
            return;
          } catch {}
        }
        done();
      };
    });
    try {
      r.start();
      s.recognition = r;
    } catch {
      s.recognitionEnded = Promise.resolve();
    }
  }

  async function start() {
    stopActive?.();
    setMessage("");
    setLive("");
    setElapsed(0);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMessage("This browser can’t record audio. Type your note instead.");
      return;
    }
    setState("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState("idle");
      setMessage("Couldn’t use the microphone. Allow it for this site in your browser settings, then try again.");
      return;
    }
    if (!mounted.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m));
    const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
    const s: Session = { recorder, stream, chunks: [], startedAt: Date.now(), recording: true, discard: false, heard: "", current: "", recognition: null, recognitionEnded: Promise.resolve() };
    session.current = s;
    recorder.ondataavailable = (e) => {
      if (e.data.size) s.chunks.push(e.data);
    };
    recorder.onstop = () => void finished(s);
    recorder.start(1000);
    listen(s);
    stopActive = () => finish();
    setState("recording");
  }

  function finish(discard = false) {
    const s = session.current;
    if (!s || !s.recording) return;
    s.recording = false;
    s.discard = discard;
    stopActive = null;
    s.recognition?.stop();
    if (s.recorder.state !== "inactive") s.recorder.stop();
    s.stream.getTracks().forEach((t) => t.stop());
    if (mounted.current) setState(discard ? "idle" : "saving");
  }

  async function finished(s: Session) {
    // The recorder also stops by itself if the microphone goes away.
    if (s.recording) finish();
    if (s.discard) return;
    const durationMs = Date.now() - s.startedAt;
    // Give the last words a moment to come through.
    await Promise.race([s.recognitionEnded, new Promise((r) => setTimeout(r, 2500))]);
    const type = (s.recorder.mimeType || "audio/webm").split(";")[0];
    pending.current = { blob: new Blob(s.chunks, { type }), durationMs, transcript: join(s.heard, s.current) };
    await upload();
  }

  async function upload() {
    const p = pending.current;
    if (!p) return;
    setState("saving");
    try {
      const form = new FormData();
      form.set("conceptId", conceptId);
      form.set("audio", p.blob, "voice-note");
      form.set("durationMs", String(p.durationMs));
      form.set("transcript", p.transcript);
      const res = await fetch("/api/voice", { method: "POST", body: form });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || String(res.status));
      pending.current = null;
      onSaved(j.voice);
      if (p.transcript) {
        onText(p.transcript);
        setMessage("Voice note saved. Your words are in the note above. Fix anything it misheard.");
      } else {
        setMessage("Recording saved, but this browser couldn’t turn it into text. Type a line above so Claude and ChatGPT can read it.");
      }
      setState("idle");
    } catch (e) {
      setMessage(`Couldn’t save the recording (${(e as Error).message}). It’s still here: try again.`);
      setState("failed");
    }
  }

  return (
    <div className="voice">
      {state === "recording" ? (
        <div className="voice-row">
          <button type="button" className="btn small voice-stop" onClick={() => finish()}>
            ■ Stop and save
          </button>
          <span className="voice-time"><span className="voice-dot" aria-hidden="true" />{clock(elapsed)} / {clock(MAX_MS)}</span>
          <button type="button" className="voice-del" onClick={() => finish(true)}>
            Cancel
          </button>
        </div>
      ) : state === "failed" ? (
        <div className="voice-row">
          <button type="button" className="btn small" onClick={() => void upload()}>
            Save recording again
          </button>
          <button type="button" className="voice-del" onClick={() => { pending.current = null; setMessage(""); setState("idle"); }}>
            Discard
          </button>
        </div>
      ) : (
        <button type="button" className="btn ghost small" onClick={() => void start()} disabled={state !== "idle"}>
          {state === "saving" ? "Saving voice note…" : state === "starting" ? "Waiting for the microphone…" : "🎙️ Record a voice note"}
        </button>
      )}
      {state === "recording" && live && <p className="voice-live">{live}</p>}
      <p className="voice-msg" role="status" aria-live="polite">{message}</p>
    </div>
  );
}
