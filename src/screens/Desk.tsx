import { useEffect, useMemo, useState } from "react";
import { Masthead } from "../components/Masthead";
import { api } from "../lib/api";
import { candidate, day, go, numberRounds } from "../lib/util";
import type { Health, SessionSummary } from "../../shared/types";

export function Desk() {
  const remembered = candidate.get();
  const [name, setName] = useState(remembered.name);
  const [role, setRole] = useState(remembered.role);
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    api.health().then(setHealth, (e: Error) => setHealthError(e.message));
    api.sessions().then(setSessions, () => setSessions([]));
  }, []);

  const rounds = useMemo(() => numberRounds(sessions ?? []), [sessions]);
  const ready = Boolean(health?.elevenlabsKey && health.agentId);

  function start(e: React.FormEvent) {
    e.preventDefault();
    candidate.set({ name: name.trim(), role: role.trim() });
    go("/interview");
  }

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-1), id]));
  }

  function compare() {
    const [a, b] = [...picked].sort((x, y) => {
      const sx = sessions?.find((s) => s.id === x)?.createdAt ?? "";
      const sy = sessions?.find((s) => s.id === y)?.createdAt ?? "";
      return sx.localeCompare(sy);
    });
    go(`/compare/${a}/${b}`);
  }

  return (
    <>
      <Masthead>
        <a className="link" href="#rounds" onClick={(e) => scrollTo(e, "rounds")}>
          Your rounds
        </a>
      </Masthead>
      <main id="main" className="wrap desk">
        <div>
          <p className="kicker" data-enter>
            Mock interview · 5 questions · about 10 minutes
          </p>
          <h1 data-enter="2">
            Say it out loud. <em>See it marked in red.</em>
          </h1>
          <p className="lede" data-enter="3">
            A voice coach asks five interview questions, with one follow-up on each. ElevenLabs Scribe writes down every word you say,
            the ums included, and you get a report card: filler words, pace, long pauses, and your weakest answer rewritten and read back
            in the coach's voice.
          </p>

          <form className="start-form" data-enter="4" onSubmit={start}>
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Priya" autoComplete="given-name" required />
            </div>
            <div className="field">
              <label htmlFor="role">Interviewing for</label>
              <input id="role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Product designer" autoComplete="organization-title" />
            </div>
            <div className="actions">
              <button className="btn red" type="submit" disabled={health !== null && !ready}>
                Start the interview <span className="arrow">→</span>
              </button>
              <p className="hint">{ready || !health ? "Wear headphones, so the coach's voice stays out of your recording." : "Add your ElevenLabs key and agent first (the list on the right says what's missing)."}</p>
            </div>
          </form>
        </div>

        <aside aria-label="Setup and past rounds">
          <section className="ledger" aria-labelledby="setup-h">
            <div className="ledger-head">
              <h2 className="kicker" id="setup-h">
                Before you start
              </h2>
              <span className="kicker">.env</span>
            </div>
            {healthError && <p className="error">The local server isn't answering: {healthError}</p>}
            <Check label="ElevenLabs API key" ok={health?.elevenlabsKey} yes="set" no="missing" loading={!health} />
            <Check label="Interview agent" ok={Boolean(health?.agentId)} yes={short(health?.agentId)} no="missing" loading={!health} />
            <Check
              label="Coach voice"
              ok={Boolean(health?.coachVoice)}
              yes={health?.coachVoice === "env" ? "COACH_VOICE_ID" : "agent's voice"}
              no="missing"
              loading={!health}
            />
            <Check label="Claude, for the rewrite" ok={health?.claude} yes="set" no="missing" loading={!health} />
            <Check label="Speech to text" ok={Boolean(health)} yes={health?.sttModel ?? ""} no="" loading={!health} />
            <Check label="Text to speech" ok={Boolean(health)} yes={health?.ttsModel ?? ""} no="" loading={!health} />
            {health && ready && !health.claude && (
              <p className="ledger-note">
                You can start an interview now. To get your weakest answer rewritten, add <code>ANTHROPIC_API_KEY</code> to <code>.env</code> and
                restart <code>npm run dev</code>.
              </p>
            )}
            {health && !ready && (
              <p className="ledger-note">
                Put your ElevenLabs key in <code>.env</code>, then run <code>npm run setup</code> to make the coach's voice and the interview agent.
                Restart <code>npm run dev</code> afterwards.
              </p>
            )}
          </section>

          <section className="ledger rounds" id="rounds" aria-labelledby="rounds-h">
            <div className="ledger-head">
              <h2 className="kicker" id="rounds-h">
                Your rounds
              </h2>
              <span className="kicker">fillers · wpm</span>
            </div>
            {sessions === null && <p className="ledger-note">Loading…</p>}
            {sessions?.length === 0 && <p className="ledger-note">Every interview you finish is listed here, so round 2 can be held up against round 1.</p>}
            {sessions?.map((s) => {
              const n = rounds.get(s.id) ?? 1;
              const label = `${s.name || "No name"}, round ${n}`;
              return (
                <div className="round" key={s.id}>
                  <input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} aria-label={`Compare ${label}`} />
                  <a className="who" href={`#/report/${s.id}`}>
                    <b>
                      {s.name || "No name"}
                      {s.sample && <span className="tag">Sample</span>}
                    </b>
                    <span>
                      Round {n} · {day(s.createdAt)}
                    </span>
                  </a>
                  <span className="num">
                    {s.fillerCount ?? "–"}
                    <small>fillers</small>
                  </span>
                  <span className="num">
                    {s.wpm ?? "–"}
                    <small>{s.status === "scored" ? "wpm" : s.status}</small>
                  </span>
                  <a className="go" href={`#/report/${s.id}`} aria-hidden="true" tabIndex={-1}>
                    →
                  </a>
                </div>
              );
            })}
            {sessions && sessions.length > 1 && (
              <div className="compare-bar">
                <span>{picked.length === 2 ? "Two rounds ticked." : "Tick two rounds to put them side by side."}</span>
                <button className="btn small ghost" type="button" disabled={picked.length !== 2} onClick={compare}>
                  Compare rounds <span className="arrow">→</span>
                </button>
              </div>
            )}
          </section>
        </aside>
      </main>
    </>
  );
}

function Check({ label, ok, yes, no, loading }: { label: string; ok?: boolean; yes: string; no: string; loading: boolean }) {
  return (
    <div className="ledger-row">
      <span>{label}</span>
      <span className={`state ${loading ? "muted" : ok ? "ok" : "bad"}`}>{loading ? "checking" : ok ? `✓ ${yes}` : `✕ ${no}`}</span>
    </div>
  );
}

function short(id?: string | null) {
  if (!id) return "";
  return id.length > 14 ? `${id.slice(0, 10)}…` : id;
}

function scrollTo(e: React.MouseEvent, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}
