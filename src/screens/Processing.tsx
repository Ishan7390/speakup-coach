import { useEffect, useRef, useState } from "react";
import { Masthead } from "../components/Masthead";
import { api } from "../lib/api";
import { clock, go, handoff, type FinishedInterview } from "../lib/util";
import type { Session } from "../../shared/types";

type Step = 0 | 1 | 2 | 3;

const STEPS = [
  { what: "Save the recording", how: "Your microphone track, kept on this computer in data/sessions." },
  { what: "Transcribe it with ElevenLabs Scribe", how: "Word-level timestamps, with um and uh kept in (no_verbatim is off)." },
  { what: "Mark the report card", how: "Filler words, pace, long pauses and the weakest answer, worked out from the timestamps." },
];

export function Processing() {
  const interview = useRef<FinishedInterview | null>(null);
  const session = useRef<Session | null>(null);
  const started = useRef(false);
  const [step, setStep] = useState<Step>(0);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  async function run() {
    setError(null);
    try {
      const i = interview.current!;
      if (!session.current) {
        setStep(0);
        const created = await api.create({
          name: i.name,
          role: i.role,
          durationSeconds: i.seconds,
          conversationId: i.conversationId,
          turns: i.turns,
          coachWindows: i.coachWindows,
        });
        session.current = await api.upload(created.id, i.blob);
      }
      setStep(1);
      const scored = await api.transcribe(session.current.id);
      session.current = scored;
      setStep(2);
      await new Promise((r) => setTimeout(r, 700));
      setStep(3);
      go(`/report/${scored.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    interview.current = handoff.take();
    if (!interview.current) {
      setMissing(true);
      return;
    }
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <Masthead>
        <a className="link" href="#/">
          Your rounds
        </a>
      </Masthead>
      <main id="main" className="wrap process">
        {missing ? (
          <>
            <p className="kicker">Nothing to mark</p>
            <h1>There's no fresh interview here.</h1>
            <p className="placeholder-copy">Recordings are handed over straight from the interview room, so reloading this page loses the hand-off.</p>
            <div className="play-row">
              <a className="btn" href="#/">
                Back to the desk <span className="arrow">→</span>
              </a>
            </div>
          </>
        ) : (
          <>
            <p className="kicker" data-enter>
              {interview.current ? `${interview.current.name || "Your"} interview · ${clock(interview.current.seconds)} recorded` : "Interview"}
            </p>
            <h1 data-enter="2">{error ? "Something got stuck." : "Marking your answers."}</h1>
            <ol className="pipeline" data-enter="3">
              {STEPS.map((s, i) => {
                const state = i < step ? "done" : i === step ? (error ? "failed" : "active") : "";
                return (
                  <li key={s.what} className={state === "failed" ? "active" : state}>
                    <span className="n">0{i + 1}</span>
                    <span className="what">
                      {s.what}
                      <small>{s.how}</small>
                    </span>
                    <span className="status">
                      {state === "done" ? "✓ done" : state === "failed" ? "✕ failed" : state === "active" ? <span className="dots">working</span> : "waiting"}
                    </span>
                  </li>
                );
              })}
            </ol>
            {error && (
              <>
                <p className="error">{error}</p>
                <div className="play-row">
                  <button className="btn" type="button" onClick={() => void run()}>
                    Try again <span className="arrow">→</span>
                  </button>
                  {session.current && (
                    <a className="link" href={`#/report/${session.current.id}`}>
                      Open the saved round anyway
                    </a>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
