import { Fragment, useEffect, useMemo, useState } from "react";
import { Masthead } from "../components/Masthead";
import { Underline } from "../components/Underline";
import { api } from "../lib/api";
import { wordsFromAlignment } from "../lib/player";
import { usePlayer, type Part } from "../lib/usePlayer";
import { candidate, clock, dayTime, go, numberRounds, plural, previousRound, spell, stamp } from "../lib/util";
import { fillerNote, paceNote, pauseNote } from "../../shared/analyze";
import type { AnswerReport, CoachTurn, MarkedWord, ReportCard, Session, SessionSummary, Window } from "../../shared/types";

const GOOD_NOTES = new Set(["spotless", "nearly clean", "good pace", "steady", "fine"]);

export function Report({ id }: { id: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [all, setAll] = useState<SessionSummary[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    setSession(null);
    setLoadError(null);
    api.session(id).then(setSession, (e: Error) => setLoadError(e.message));
    api.sessions().then(setAll, () => setAll([]));
  }, [id]);

  const round = useMemo(() => numberRounds(all).get(id) ?? 1, [all, id]);
  const previous = useMemo(() => previousRound(all, id), [all, id]);

  return (
    <>
      <Masthead>
        <a className="link" href="#/">
          Your rounds
        </a>
        {session?.report && (
          <a className="link" href="#better" onClick={(e) => jump(e, "better")}>
            Better version
          </a>
        )}
      </Masthead>
      <main id="main" className="wrap">
        {loadError && (
          <section className="section">
            <p className="kicker">Report card</p>
            <h1 className="serif">That round isn't here.</h1>
            <p className="error">{loadError}</p>
          </section>
        )}
        {!session && !loadError && <p className="placeholder-copy">Loading the report card…</p>}
        {session && <Sheet session={session} round={round} previous={previous} onChange={setSession} />}
      </main>
    </>
  );
}

function Sheet({
  session,
  round,
  previous,
  onChange,
}: {
  session: Session;
  round: number;
  previous: SessionSummary | null;
  onChange: (s: Session) => void;
}) {
  const player = usePlayer();
  const r = session.report;

  return (
    <>
      <div className="sheet-head" data-enter>
        <div className="meta">
          <span className="kicker">Report card · Round {round}</span>
          <span className="kicker">{session.name || "No name"}</span>
          {session.role && <span className="kicker">{session.role}</span>}
          <span className="kicker">{dayTime(session.createdAt)}</span>
          <span className="kicker">{clock(session.durationSeconds)} long</span>
        </div>
        <span className="kicker">
          Transcribed by ElevenLabs {session.sttModel ?? "Scribe"}
          {session.sample && <span className="tag">Sample data</span>}
        </span>
      </div>

      {!r ? (
        <Unscored session={session} onChange={onChange} />
      ) : (
        <>
          <Verdict r={r} />
          <Scores r={r} />
          <Tallies r={r} />
          <Pace r={r} />
          <Pauses r={r} turns={session.turns} coach={session.coachWindows} />
          <Answers session={session} r={r} player={player} />
          <Better session={session} r={r} player={player} onChange={onChange} />
          <section className="next">
            <h2>Round {round + 1}: beat these numbers.</h2>
            <div className="actions">
              {previous && (
                <a className="btn ghost" href={`#/compare/${previous.id}/${session.id}`}>
                  Compare with round {round - 1}
                </a>
              )}
              <button
                className="btn red"
                type="button"
                onClick={() => {
                  candidate.set({ name: session.name, role: session.role });
                  go("/interview");
                }}
              >
                Take round {round + 1} <span className="arrow">→</span>
              </button>
            </div>
          </section>
        </>
      )}
    </>
  );
}

// --- Not marked yet ------------------------------------------------------------------

function Unscored({ session, onChange }: { session: Session; onChange: (s: Session) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(session.error ?? null);
  async function retry() {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.transcribe(session.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="verdict">
      <h1>Not marked yet.</h1>
      <p className="sub">The recording is saved. Send it to Scribe again to get the report card.</p>
      {error && <p className="error">{error}</p>}
      <div className="play-row">
        <button className="btn red" type="button" onClick={retry} disabled={busy || !session.audioFile}>
          {busy ? "Transcribing…" : "Transcribe again"} <span className="arrow">→</span>
        </button>
      </div>
    </section>
  );
}

// --- The headline ----------------------------------------------------------------------


function Verdict({ r }: { r: ReportCard }) {
  const { paceLow, paceHigh } = r.settings;
  const paceOk = r.wpm >= paceLow && r.wpm <= paceHigh;
  const weak = r.answers[r.weakest];
  const pauses = r.longPauses.length;
  return (
    <section className="verdict" aria-label="Verdict">
      <h1 data-enter="2">
        <span className={`marked${r.fillerCount === 0 ? " good" : ""}`}>
          {r.fillerCount} filler {plural(r.fillerCount, "word")}
          <Underline />
        </span>
        , <span className={`marked${paceOk ? " good" : ""}`}>
          {r.wpm} words per minute
          <Underline />
        </span>
        .
      </h1>
      <p className="sub" data-enter="3">
        {pauses === 0
          ? "No long pauses. "
          : `${cap(spell(pauses))} long ${plural(pauses, "pause")}, the longest ${r.longestPause} seconds. `}
        {weak ? (
          <>
            Your weakest answer was question {spell(weak.index)}: <i>{weak.question}</i>
          </>
        ) : (
          "No answers were picked up."
        )}
      </p>
    </section>
  );
}

// --- The four numbers --------------------------------------------------------------------

function Scores({ r }: { r: ReportCard }) {
  const minutes = r.speakingSeconds / 60;
  const fNote = fillerNote(r.fillerCount, minutes);
  const pNote = paceNote(r.wpm, r.settings.paceLow, r.settings.paceHigh);
  const lNote = pauseNote(r.longPauses.length);
  const weak = r.answers[r.weakest];
  const spoken = r.answers.filter((a) => a.wordCount > 0);
  const fastest = spoken.reduce<AnswerReport | null>((m, a) => (!m || a.wpm > m.wpm ? a : m), null);
  const top = Object.entries(r.fillers).slice(0, 3);
  return (
    <section className="scores" aria-label="Scores" data-enter="4">
      <div className="score">
        <p className="kicker">Filler words</p>
        <p className="big">{r.fillerCount}</p>
        <p className={`note${GOOD_NOTES.has(fNote) ? " good" : ""}`}>{fNote}</p>
        <p className="detail">
          {minutes > 0 ? `${(r.fillerCount / minutes).toFixed(1)} a minute of talking.` : ""}{" "}
          {top.length > 0 && <span className="mono">{top.map(([w, n]) => `${w} ×${n}`).join(" · ")}</span>}
        </p>
      </div>
      <div className="score">
        <p className="kicker">Pace</p>
        <p className="big">
          {r.wpm}
          <small>WPM</small>
        </p>
        <p className={`note${GOOD_NOTES.has(pNote) ? " good" : ""}`}>{pNote}</p>
        <p className="detail">
          Interview sweet spot: {r.settings.paceLow}–{r.settings.paceHigh}.
          {fastest && fastest.wpm > r.settings.paceHigh ? ` Fastest: question ${spell(fastest.index)} at ${fastest.wpm}.` : ""}
        </p>
      </div>
      <div className="score">
        <p className="kicker">Long pauses</p>
        <p className="big">{r.longPauses.length}</p>
        <p className={`note${GOOD_NOTES.has(lNote) ? " good" : ""}`}>{lNote}</p>
        <p className="detail">
          {r.longPauses.length ? `Longest: ${r.longestPause}s. ` : ""}
          Silences of {r.settings.pauseSeconds}s or more inside an answer.
        </p>
      </div>
      <div className="score">
        <p className="kicker">Weakest answer</p>
        <p className="big">{weak ? `Q${weak.index}` : "–"}</p>
        <p className="note">{weak ? "start here" : ""}</p>
        <p className="detail">{weak ? weak.reasons[0] : "Nothing to judge yet."}</p>
      </div>
    </section>
  );
}

// --- Fillers as tally marks -----------------------------------------------------------------

/** One gate of five: four strokes and a slash, with a little wobble so it looks hand-made. */
function Gate({ n, seed }: { n: number; seed: number }) {
  const wob = (i: number) => (((seed * 31 + i * 17) % 7) - 3) * 0.35;
  const strokes = [];
  for (let i = 0; i < Math.min(n, 4); i++) {
    const x = 5 + i * 9;
    strokes.push(<path key={i} d={`M${x + wob(i)} ${3 + wob(i + 1) * 0.5} L${x - 1 + wob(i + 2)} ${31 + wob(i + 3) * 0.5}`} />);
  }
  if (n >= 5) strokes.push(<path key="x" d={`M1 ${25 + wob(9)} L${38} ${8 + wob(10)}`} />);
  return (
    <svg viewBox="0 0 40 34" width="40" height="34" aria-hidden="true">
      {strokes}
    </svg>
  );
}

function Tallies({ r }: { r: ReportCard }) {
  const entries = Object.entries(r.fillers);
  return (
    <section className="section" aria-labelledby="fillers-h">
      <div className="section-head">
        <h2 id="fillers-h">Every filler, counted.</h2>
        <p>
          Scribe keeps the ums and uhs that most transcribers tidy away. "Like", "you know" and "I mean" only count when they fill a gap, not
          when you mean them ("I'd like to", "you know what I did").
        </p>
      </div>
      {entries.length === 0 ? (
        <p className="empty-state">Not one um. Clean.</p>
      ) : (
        <div className="tallies">
          {entries.map(([word, count]) => (
            <div className="tally-row" key={word}>
              <span className="word">{word}</span>
              <span className="tally" aria-label={`${count} times`}>
                {Array.from({ length: Math.ceil(count / 5) }, (_, g) => (
                  <Gate key={g} n={Math.min(5, count - g * 5)} seed={g + word.length} />
                ))}
              </span>
              <span className="count">{count}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// --- Pace ruler ---------------------------------------------------------------------------------

function Pace({ r }: { r: ReportCard }) {
  const min = 80;
  const max = 230;
  const pos = (wpm: number) => `${((Math.min(max, Math.max(min, wpm)) - min) / (max - min)) * 100}%`;
  const { paceLow, paceHigh } = r.settings;
  const band = { left: pos(paceLow), width: `calc(${pos(paceHigh)} - ${pos(paceLow)})` };
  const rows = [
    ...r.answers.filter((a) => a.wordCount > 0).map((a) => ({ key: `Q${a.index}`, wpm: a.wpm, total: false })),
    { key: "All", wpm: r.wpm, total: true },
  ];
  const ticks: number[] = [];
  for (let v = 80; v <= 220; v += 20) ticks.push(v);

  return (
    <section className="section" aria-labelledby="pace-h">
      <div className="section-head">
        <h2 id="pace-h">Pace, answer by answer.</h2>
        <p>
          Words per minute while you were talking, not counting long pauses. Nerves push it up; {paceLow} to {paceHigh} sounds calm and still
          gives the interviewer room to think.
        </p>
      </div>
      <div className="pace" role="img" aria-label={`Overall pace ${r.wpm} words per minute; ${rows.map((x) => `${x.key} ${x.wpm}`).join(", ")}`}>
        {rows.map((row, i) => (
          <div className={`pace-row${row.total ? " total" : ""}`} key={row.key}>
            <span className="qn">{row.key}</span>
            <div className="pace-track">
              <div className="band" style={band}>
                {i === 0 && <span>Sweet spot</span>}
              </div>
              <span className={`pace-dot${row.wpm > 205 ? " flip" : ""}`} style={{ left: pos(row.wpm) }}>
                <b>{row.wpm}</b>
              </span>
            </div>
          </div>
        ))}
        <div className="pace-row scale">
          <span />
          <div className="pace-track">
            {ticks.map((t) => (
              <span key={t} className="tick" style={{ left: pos(t) }}>
                {t}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// --- Pauses, on a timeline per answer -------------------------------------------------------------

function followUpTimes(a: AnswerReport, turns: CoachTurn[]): (number | null)[] {
  return a.followUps.map((f) => turns.find((t) => t.text === f)?.t ?? null);
}

function Pauses({ r, turns, coach }: { r: ReportCard; turns: CoachTurn[]; coach: Window[] }) {
  const answers = r.answers;
  const span = Math.max(10, ...answers.map((a) => a.end - a.start));
  const x = (a: AnswerReport, t: number) => `${Math.max(0, Math.min(100, ((t - a.start) / span) * 100))}%`;
  const w = (d: number) => `${Math.max(0.15, (d / span) * 100)}%`;
  const scale = [0, 0.25, 0.5, 0.75, 1].map((f) => clock(span * f));

  return (
    <section className="section" aria-labelledby="pauses-h">
      <div className="section-head">
        <h2 id="pauses-h">Where you went quiet.</h2>
        <p>
          Each line is one answer, from the coach's question to the next. Black marks are words, red ones are fillers, and a red box is a silence of{" "}
          {r.settings.pauseSeconds} seconds or more. Grey is the coach talking; the dashed line is the follow-up question.
        </p>
      </div>
      <div className="timeline">
        {answers.map((a) => (
          <div className="tl-row" key={a.index}>
            <span className="qn">Q{a.index}</span>
            <div className="tl-lane">
              {coach
                .filter(([from, to]) => to > a.start && from < a.end)
                .map(([from, to], i) => (
                  <span
                    key={`c${i}`}
                    className="tl-coach"
                    style={{ left: x(a, Math.max(from, a.start)), width: w(Math.min(to, a.end) - Math.max(from, a.start)) }}
                  />
                ))}
              {followUpTimes(a, turns).map((t, i) =>
                t === null ? null : <span key={`f${i}`} className="tl-follow" style={{ left: x(a, t) }} />,
              )}
              {a.words.map((wd, i) => (
                <span key={i} className={`tl-word${wd.filler ? " filler" : ""}`} style={{ left: x(a, wd.start), width: w(wd.end - wd.start) }} />
              ))}
              {a.words.map((wd, i) =>
                wd.pauseBefore ? (
                  <span key={`p${i}`} className="tl-pause" style={{ left: x(a, wd.start - wd.pauseBefore), width: w(wd.pauseBefore) }}>
                    <span>{wd.pauseBefore}s</span>
                  </span>
                ) : null,
              )}
            </div>
          </div>
        ))}
        <div className="tl-scale">
          <span />
          <div>
            {scale.map((s, i) => (
              <span key={i}>{s}</span>
            ))}
          </div>
        </div>
      </div>
      <p className="legend">
        <span>
          <i />
          word
        </span>
        <span>
          <i className="f" />
          filler
        </span>
        <span>
          <i className="p" />
          long pause
        </span>
        <span>
          <i className="c" />
          coach talking
        </span>
      </p>
    </section>
  );
}

// --- The answers, word by word ------------------------------------------------------------------------

type Player = ReturnType<typeof usePlayer>;

function originalPart(session: Session, a: AnswerReport): Part | null {
  if (!session.audioFile || !a.words.length) return null;
  return {
    key: `a${a.index}`,
    url: api.fileUrl(session.id, session.audioFile),
    from: Math.max(0, a.words[0].start - 0.25),
    to: a.words[a.words.length - 1].end + 0.5,
    words: a.words,
  };
}

function Run({ a, turns, active }: { a: AnswerReport; turns: CoachTurn[]; active: number }) {
  const times = followUpTimes(a, turns);
  const chunks: { followUp?: string; words: { w: MarkedWord; i: number }[] }[] = [{ words: [] }];
  let k = 0;
  a.words.forEach((w, i) => {
    while (k < times.length && times[k] !== null && w.start >= (times[k] as number)) {
      chunks.push({ followUp: a.followUps[k], words: [] });
      k++;
    }
    chunks[chunks.length - 1].words.push({ w, i });
  });
  for (; k < a.followUps.length; k++) chunks.push({ followUp: a.followUps[k], words: [] });

  if (!a.words.length) return <p className="placeholder-copy">Nothing was picked up for this answer.</p>;
  return (
    <>
      {chunks.map((c, ci) => (
        <Fragment key={ci}>
          {c.followUp && <p className="followup">Coach: {c.followUp}</p>}
          {c.words.length > 0 && (
            <p className="words">
              {c.words.map(({ w, i }) => (
                <Fragment key={i}>
                  {w.pauseBefore ? <span className="gap">({w.pauseBefore}s)</span> : null}
                  <span className={`w${w.filler ? " f" : ""}${i === active ? " on" : ""}`}>{w.text}</span>{" "}
                </Fragment>
              ))}
            </p>
          )}
        </Fragment>
      ))}
    </>
  );
}

function Raw({ a }: { a: AnswerReport }) {
  return (
    <div className="raw">
      {a.words.map((w, i) => (
        <Fragment key={i}>
          {w.pauseBefore ? <div className="p">({w.pauseBefore}s silence)</div> : null}
          <div>
            <span className="t">{stamp(w.start)}</span>
            <span className={w.filler ? "f" : ""}>{w.text}</span>
          </div>
        </Fragment>
      ))}
    </div>
  );
}

function Answers({ session, r, player }: { session: Session; r: ReportCard; player: Player }) {
  const [raw, setRaw] = useState(false);
  return (
    <section className="section" aria-labelledby="answers-h">
      <div className="section-head">
        <h2 id="answers-h">Answer by answer.</h2>
        <div className="answers-tools">
          <p>Fillers are circled, long pauses are written in. Press play to hear an answer with each word lit as you said it.</p>
          <div className="toggle" role="group" aria-label="Transcript view">
            <button type="button" aria-pressed={!raw} onClick={() => setRaw(false)}>
              Marked
            </button>
            <button type="button" aria-pressed={raw} onClick={() => setRaw(true)}>
              Scribe timestamps
            </button>
          </div>
        </div>
      </div>
      {player.error && <p className="error">Playback failed: {player.error}</p>}
      <div className="answers">
        {r.answers.map((a, i) => {
          const weakest = i === r.weakest;
          const part = originalPart(session, a);
          const playing = player.playing === `a${a.index}`;
          return (
            <article className={`answer${weakest ? " weakest" : ""}`} key={a.index}>
              <div>
                <div className="answer-q">
                  <span className="qn">Q{a.index}</span>
                  <h3>{a.question}</h3>
                </div>
                {raw ? <Raw a={a} /> : <Run a={a} turns={session.turns} active={playing ? player.idx : -1} />}
                {weakest && (
                  <div className="weak-flag">
                    <p className="kicker">Weakest answer</p>
                    <ul>
                      {a.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <div className="answer-side">
                <div className="answer-stats">
                  <div>
                    Words <b>{a.wordCount}</b>
                  </div>
                  <div>
                    Pace <b>{a.wpm || "–"}</b>
                  </div>
                  <div>
                    Fillers <b className={a.fillerCount ? "bad" : ""}>{a.fillerCount}</b>
                  </div>
                  <div>
                    Long pauses <b className={a.longPauses ? "bad" : ""}>{a.longPauses}</b>
                  </div>
                  <div>
                    Talking time <b>{clock(a.speakingSeconds)}</b>
                  </div>
                </div>
                {part && (
                  <button
                    className="btn small ghost"
                    type="button"
                    onClick={() => (playing ? player.stop() : void player.play([part]))}
                    aria-label={playing ? `Stop question ${a.index}` : `Play your answer to question ${a.index}`}
                  >
                    {playing ? "■ Stop" : "▶ Play answer"}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

// --- Hear the better version -------------------------------------------------------------------------

function Better({ session, r, player, onChange }: { session: Session; r: ReportCard; player: Player; onChange: (s: Session) => void }) {
  const [busy, setBusy] = useState<"rewrite" | "speak" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const weak = r.answers[r.weakest];
  const rewrite = session.rewrite;
  const improved = session.improved;
  const spoken = useMemo(() => (rewrite ? wordsFromAlignment(improved?.alignment ?? null, rewrite.text) : []), [rewrite, improved]);

  async function act(kind: "rewrite" | "speak") {
    setBusy(kind);
    setError(null);
    player.stop();
    try {
      onChange(kind === "rewrite" ? await api.rewrite(session.id) : await api.speak(session.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  if (!weak) return null;
  const mine = originalPart(session, weak);
  const theirs: Part | null = improved
    ? { key: "improved", url: api.fileUrl(session.id, improved.file), from: 0, to: 600, words: spoken }
    : null;
  const mineKey = mine?.key ?? "";

  return (
    <section className="section better" id="better" aria-labelledby="better-h">
      <div className="section-head">
        <h2 id="better-h">Hear the better version.</h2>
        <p>
          Claude rewrites your weakest answer, question {spell(weak.index)}, keeping your facts and dropping the fillers. ElevenLabs reads it back
          in the coach's voice. Play them back to back and listen for the difference.
        </p>
      </div>
      <div className="duet">
        <div>
          <div className="duet-head">
            <p className="kicker">What you said · Q{weak.index}</p>
            {mine && (
              <button className="btn small ghost" type="button" onClick={() => (player.playing === mineKey ? player.stop() : void player.play([mine]))}>
                {player.playing === mineKey ? "■ Stop" : "▶ Yours"}
              </button>
            )}
          </div>
          <Run a={weak} turns={session.turns} active={player.playing === mineKey ? player.idx : -1} />
          <p className="duet-foot">
            {weak.wordCount} words · {weak.wpm} wpm · {weak.fillerCount} {plural(weak.fillerCount, "filler")} · {weak.longPauses}{" "}
            {plural(weak.longPauses, "long pause")}
          </p>
        </div>
        <div className="improved">
          <div className="duet-head">
            <p className="kicker">
              The coach's version
              {rewrite?.model === "sample" && <span className="tag">Sample text</span>}
            </p>
            {theirs && (
              <button
                className="btn small ghost"
                type="button"
                onClick={() => (player.playing === "improved" ? player.stop() : void player.play([theirs]))}
              >
                {player.playing === "improved" ? "■ Stop" : "▶ Coach"}
              </button>
            )}
          </div>
          {rewrite ? (
            <>
              <p className="words">
                {spoken.map((w, i) => (
                  <Fragment key={i}>
                    <span className={`w${player.playing === "improved" && i === player.idx ? " on" : ""}`}>{w.text}</span>{" "}
                  </Fragment>
                ))}
              </p>
              <ul className="changes" aria-label="What changed">
                {rewrite.changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="placeholder-copy">Claude keeps what you actually said (your projects, your numbers) and gives it a clear shape: the point first, then one example, then why it matters.</p>
          )}
          <div className="play-row">
            {!rewrite && (
              <button className="btn" type="button" onClick={() => act("rewrite")} disabled={busy !== null}>
                {busy === "rewrite" ? "Claude is rewriting…" : "Rewrite it with Claude"} <span className="arrow">→</span>
              </button>
            )}
            {rewrite && !improved && (
              <button className="btn" type="button" onClick={() => act("speak")} disabled={busy !== null}>
                {busy === "speak" ? "Recording the coach…" : "Read it in the coach's voice"} <span className="arrow">→</span>
              </button>
            )}
            {rewrite && (
              <button className="link muted" type="button" onClick={() => act("rewrite")} disabled={busy !== null}>
                {busy === "rewrite" ? "Rewriting…" : "Rewrite again"}
              </button>
            )}
          </div>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="duet-play">
        <button
          className="btn red"
          type="button"
          disabled={!mine || !theirs}
          onClick={() => (player.playing && (player.playing === mineKey || player.playing === "improved") ? player.stop() : mine && theirs && void player.play([mine, theirs], 0.9))}
        >
          {player.playing === mineKey || player.playing === "improved" ? "■ Stop" : "▶ Play both, back to back"}
        </button>
        <span className="hint">
          {!mine
            ? "Sample rounds have no recording, so there's nothing of yours to play."
            : !theirs
              ? "Rewrite the answer and record the coach's version first."
              : "Yours first, then the coach's."}
        </span>
      </div>
    </section>
  );
}

// --- Bits ---------------------------------------------------------------------------------------------------

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function jump(e: React.MouseEvent, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}
