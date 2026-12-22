import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { placeCall, type Call } from "../lib/call";
import { levelReader, useDevices } from "../lib/devices";
import { MicRecorder } from "../lib/recorder";
import { candidate, clock, go, handoff } from "../lib/util";
import { Interviewer } from "../components/Interviewer";
import { QUESTIONS, isClosingLine, questionNumber } from "../../shared/questions";
import type { CoachTurn, Window } from "../../shared/types";

type Phase = "lobby" | "connecting" | "live" | "saving" | "error";

/** Recordings shorter than this are a failed start, not an interview. */
const MIN_SECONDS = 15;

export function Interview() {
  const who = candidate.get();
  const devices = useDevices();
  const [phase, setPhase] = useState<Phase>("lobby");
  const [error, setError] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [question, setQuestion] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [leaving, setLeaving] = useState(false);

  const call = useRef<Call | null>(null);
  const rec = useRef<MicRecorder | null>(null);
  // Everything below is timed in seconds since the microphone started recording,
  // the same clock Scribe's word timestamps use.
  const turns = useRef<CoachTurn[]>([]);
  const byResponse = useRef(new Map<string, CoachTurn>());
  const windows = useRef<Window[]>([]);
  const speakingSince = useRef<number | null>(null);
  const waitingForVoice = useRef<CoachTurn | null>(null);
  const finishing = useRef(false);
  const gone = useRef(false);

  function onSpeaking(on: boolean) {
    setSpeaking(on);
    const t = rec.current?.now() ?? 0;
    if (on) {
      if (speakingSince.current === null) speakingSince.current = t;
      // The text of a line often arrives just before its audio: stamp it when the coach starts talking.
      if (waitingForVoice.current) {
        waitingForVoice.current.t = t;
        waitingForVoice.current = null;
      }
    } else if (speakingSince.current !== null) {
      windows.current.push([speakingSince.current, t]);
      speakingSince.current = null;
    }
  }

  function onLine(text: string, id: string | null) {
    const known = id ? byResponse.current.get(id) : undefined;
    if (known) {
      known.text = text; // you cut in, so this is only what the coach got to say
      return;
    }
    const turn: CoachTurn = { t: speakingSince.current ?? rec.current?.now() ?? 0, text };
    turns.current.push(turn);
    if (id) byResponse.current.set(id, turn);
    if (speakingSince.current === null) waitingForVoice.current = turn;
    const q = questionNumber(text);
    if (q !== null) setQuestion(q);
    if (isClosingLine(text)) setQuestion(6);
    setLine(text);
  }

  async function join() {
    if (!devices.mic) return;
    setError(null);
    setPhase("connecting");
    setLine(null);
    setQuestion(0);
    setElapsed(0);
    turns.current = [];
    windows.current = [];
    speakingSince.current = null;
    waitingForVoice.current = null;
    byResponse.current.clear();
    finishing.current = false;
    const r = new MicRecorder();
    rec.current = r;
    try {
      const { token } = await api.token();
      await r.start(devices.mic);
      const c = await placeCall(token, {
        onLive: () => setPhase((p) => (p === "connecting" ? "live" : p)),
        onSpeaking,
        onLine,
        onEnd: (problem) => void finish(problem),
      });
      call.current = c;
      if (gone.current || finishing.current) return c.hangUp(); // left while it was still ringing
      if (devices.muted) c.setMuted(true);
      const facts = [who.name && `The candidate's name is ${who.name}.`, who.role && `They are interviewing for: ${who.role}.`].filter(Boolean);
      if (facts.length) c.tell(facts.join(" "));
    } catch (e) {
      r.cancel();
      rec.current = null;
      if (gone.current) return;
      setError(e instanceof Error ? e.message : String(e));
      setPhase("error");
    }
  }

  async function finish(problem: string | null) {
    if (finishing.current || gone.current) return;
    finishing.current = true;
    const r = rec.current;
    rec.current = null;
    if (speakingSince.current !== null) {
      windows.current.push([speakingSince.current, r?.now() ?? 0]);
      speakingSince.current = null;
    }
    const conversationId = call.current?.conversationId() ?? null;
    call.current?.hangUp();
    call.current = null;
    setLeaving(false);
    setSpeaking(false);
    setPhase("saving");
    const saved = await r?.stop();
    if (!saved || saved.seconds < MIN_SECONDS || saved.blob.size === 0) {
      setError(problem ?? "The interview ended before any answers were recorded.");
      setPhase("error");
      return;
    }
    const round = (n: number) => Math.round(n * 100) / 100;
    handoff.put({
      name: who.name,
      role: who.role,
      blob: saved.blob,
      seconds: saved.seconds,
      conversationId,
      turns: turns.current.map((t) => ({ t: round(t.t), text: t.text })),
      coachWindows: windows.current.map(([a, b]) => [round(a), round(b)] as Window),
    });
    go("/processing");
  }

  useEffect(() => {
    if (phase !== "live") return;
    const id = setInterval(() => setElapsed(rec.current?.now() ?? 0), 250);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => call.current?.setMuted(devices.muted), [devices.muted]);

  // Leaving the page mid-interview hangs up and drops the recording.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      rec.current?.cancel();
      rec.current = null;
      call.current?.hangUp();
      call.current = null;
    };
  }, []);

  const buttons = (
    <>
      <Control label={devices.muted ? "Unmute" : "Mute"} off={devices.muted} disabled={!devices.mic} onClick={devices.toggleMute}>
        <MicIcon off={devices.muted} />
      </Control>
      <Control label={devices.cam ? "Stop video" : "Start video"} off={!devices.cam} onClick={() => void devices.toggleCam()}>
        <CamIcon off={!devices.cam} />
      </Control>
    </>
  );
  const self = <SelfTile name={who.name} cam={devices.cam} mic={devices.mic} muted={devices.muted} />;

  if (phase === "lobby" || phase === "saving" || phase === "error") {
    return (
      <div className="room">
        <main id="main" className="lobby wrap">
          <div className="lobby-preview">
            {self}
            <div className="controls">{buttons}</div>
          </div>
          <div className="lobby-text">
            {phase === "lobby" && (
              <>
                <h1>Ready to join{who.name ? `, ${who.name}` : ""}?</h1>
                <p>
                  Your interviewer joins when you do. Five questions, one follow-up on each, about ten minutes. Answer the way you would in the
                  real thing.
                </p>
                <p className="small">
                  Your camera is only shown to you: it isn't recorded or sent anywhere. Your voice is recorded, so every um can be counted.
                </p>
                {devices.micError ? (
                  <>
                    <p className="room-error" role="alert">
                      {devices.micError}
                    </p>
                    <button className="btn paper" type="button" onClick={() => void devices.request()}>
                      Try again
                    </button>
                  </>
                ) : (
                  <button className="btn red" type="button" disabled={!devices.mic} onClick={() => void join()}>
                    {devices.asking ? "Waiting for your microphone" : "Join the interview"}
                  </button>
                )}
              </>
            )}
            {phase === "saving" && (
              <h1>
                Saving your answers<span className="dots" />
              </h1>
            )}
            {phase === "error" && (
              <>
                <h1>The call didn't go through.</h1>
                {error && (
                  <p className="room-error" role="alert">
                    {error}
                  </p>
                )}
                <button className="btn paper" type="button" disabled={!devices.mic} onClick={() => void join()}>
                  Call again
                </button>
              </>
            )}
            {phase !== "saving" && (
              <a className="link muted" href="#/">
                Back to the desk
              </a>
            )}
          </div>
        </main>
      </div>
    );
  }

  const live = phase === "live";
  const asked = Math.min(question, 5);

  return (
    <div className="room call">
      <header className="call-top">
        <b>Mock interview{who.role ? `: ${who.role}` : ""}</b>
        <span className={`rec${live ? "" : " idle"}`}>
          <span className="rec-dot" aria-hidden="true" /> {live ? `REC ${clock(elapsed)}` : "Connecting"}
        </span>
      </header>

      <main id="main" className="call-stage">
        <section className={`tile coach${speaking ? " talking" : ""}`} aria-label="Your interviewer">
          <Interviewer call={call} speaking={speaking} />
          {!live && (
            <p className="tile-note">
              Your interviewer is joining<span className="dots" />
            </p>
          )}
          <span className="tag-name">Coach (AI interviewer)</span>
          <div className="caption" aria-live="polite">
            {captions && live && line && <Caption text={line} />}
          </div>
        </section>

        <aside className="call-side">
          {self}
          <section className="agenda" aria-labelledby="agenda-h">
            <h2 id="agenda-h">
              Questions <span>{asked} of 5</span>
            </h2>
            <ol>
              {QUESTIONS.map((q, i) => {
                const state = i + 1 < asked || question === 6 ? "done" : i + 1 === asked ? "now" : "";
                return (
                  <li key={q} className={state}>
                    <b>{i + 1}</b>
                    <span>{state ? q : "Not asked yet"}</span>
                  </li>
                );
              })}
            </ol>
          </section>
        </aside>
      </main>

      <footer className="controls">
        {buttons}
        <Control label={captions ? "Hide captions" : "Show captions"} off={!captions} onClick={() => setCaptions((c) => !c)}>
          <CaptionIcon />
        </Control>
        <div className="leave">
          {leaving && (
            <div className="leave-ask" role="dialog" aria-label="Leave the interview?">
              <p>{asked < 5 ? "Leave early? The answers you've given so far still get scored." : "Finish and see your report card?"}</p>
              <button className="btn red small" type="button" onClick={() => void finish(null)}>
                Leave and score
              </button>
              <button className="btn night small" type="button" onClick={() => setLeaving(false)}>
                Stay
              </button>
            </div>
          )}
          <button className="btn red" type="button" aria-expanded={leaving} onClick={() => setLeaving((l) => !l)}>
            Leave
          </button>
        </div>
      </footer>
    </div>
  );
}

/** The coach's speaking pace, measured on the designed voice. */
const CHARS_PER_SECOND = 16;

/** Shows a long line a sentence or two at a time, roughly in step with the voice. */
function Caption({ text }: { text: string }) {
  const [at, setAt] = useState(0);
  const parts = captionParts(text);

  useEffect(() => {
    setAt(0);
    let chars = 0;
    const timers = captionParts(text).map((part, i) => {
      const id = setTimeout(() => setAt(i), (chars / CHARS_PER_SECOND) * 1000);
      chars += part.length;
      return id;
    });
    return () => timers.forEach(clearTimeout);
  }, [text]);

  return <p>{parts[at] ?? parts[0]}</p>;
}

function captionParts(text: string): string[] {
  const parts: string[] = [];
  for (const sentence of text.match(/[^.!?]+[.!?]*\s*/g) ?? [text]) {
    const last = parts.length - 1;
    if (last >= 0 && (parts[last] + sentence).length <= 90) parts[last] += sentence;
    else parts.push(sentence);
  }
  return parts;
}

/** You, on camera. The outline lights up while you talk, as in any video call. */
function SelfTile({ name, cam, mic, muted }: { name: string; cam: MediaStream | null; mic: MediaStream | null; muted: boolean }) {
  const tile = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (video.current) video.current.srcObject = cam;
  }, [cam]);

  useEffect(() => {
    if (!mic) return;
    const level = levelReader(mic);
    let quietSince = 0;
    let raf = requestAnimationFrame(function tick(now) {
      raf = requestAnimationFrame(tick);
      const v = level.read();
      if (v > 0.12) quietSince = now;
      tile.current?.classList.toggle("talking", now - quietSince < 400 && quietSince > 0);
      tile.current?.style.setProperty("--level", v.toFixed(2));
    });
    return () => {
      cancelAnimationFrame(raf);
      level.close();
    };
  }, [mic]);

  return (
    <section className="tile self" ref={tile} aria-label="Your camera">
      {cam ? <video ref={video} autoPlay playsInline muted /> : <span className="initial">{(name.trim()[0] ?? "Y").toUpperCase()}</span>}
      <span className="tag-name">
        {muted ? <MicIcon off /> : <i className="level" aria-hidden="true" />}
        {name || "You"}
      </span>
    </section>
  );
}

function Control(p: { label: string; off?: boolean; disabled?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button className={`control${p.off ? " off" : ""}`} type="button" disabled={p.disabled} onClick={p.onClick}>
      {p.children}
      <span>{p.label}</span>
    </button>
  );
}

const svg = { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

const MicIcon = ({ off }: { off?: boolean }) => (
  <svg {...svg}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    {off && <path d="M4 4l16 16" />}
  </svg>
);

const CamIcon = ({ off }: { off?: boolean }) => (
  <svg {...svg}>
    <rect x="3" y="6.5" width="12" height="11" rx="2.5" />
    <path d="M15 11l6-3.5v9L15 13" />
    {off && <path d="M4 4l16 16" />}
  </svg>
);

const CaptionIcon = () => (
  <svg {...svg}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="M10.5 10.6a2 2 0 1 0 0 2.8M17 10.6a2 2 0 1 0 0 2.8" />
  </svg>
);
