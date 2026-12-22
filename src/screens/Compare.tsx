import { useEffect, useMemo, useState } from "react";
import { Masthead } from "../components/Masthead";
import { Underline } from "../components/Underline";
import { api } from "../lib/api";
import { candidate, day, go, numberRounds, plural } from "../lib/util";
import type { ReportCard, Session, SessionSummary } from "../../shared/types";

type Better = "lower" | "higher" | "pace" | "none";

interface Row {
  label: string;
  hint?: string;
  a: number;
  b: number;
  unit?: string;
  better: Better;
  fmt?: (n: number) => string;
}

export function Compare({ a, b }: { a: string; b: string }) {
  const [pair, setPair] = useState<[Session, Session] | null>(null);
  const [all, setAll] = useState<SessionSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPair(null);
    Promise.all([api.session(a), api.session(b)]).then(
      ([x, y]) => setPair(x.createdAt <= y.createdAt ? [x, y] : [y, x]),
      (e: Error) => setError(e.message),
    );
    api.sessions().then(setAll, () => setAll([]));
  }, [a, b]);

  const rounds = useMemo(() => numberRounds(all), [all]);

  return (
    <>
      <Masthead>
        <a className="link" href="#/">
          Your rounds
        </a>
      </Masthead>
      <main id="main" className="wrap">
        {error && <p className="error">{error}</p>}
        {!pair && !error && <p className="placeholder-copy">Loading both rounds…</p>}
        {pair && (!pair[0].report || !pair[1].report) && (
          <section className="verdict">
            <h1>One of these rounds isn't marked yet.</h1>
            <p className="sub">Open it and send it to Scribe again, then come back.</p>
          </section>
        )}
        {pair?.[0].report && pair[1].report && (
          <Sheet
            first={pair[0]}
            second={pair[1]}
            r1={pair[0].report}
            r2={pair[1].report}
            n1={rounds.get(pair[0].id) ?? 1}
            n2={rounds.get(pair[1].id) ?? 2}
          />
        )}
      </main>
    </>
  );
}

function Sheet({ first, second, r1, r2, n1, n2 }: { first: Session; second: Session; r1: ReportCard; r2: ReportCard; n1: number; n2: number }) {
  const { paceLow, paceHigh } = r2.settings;
  const mid = (paceLow + paceHigh) / 2;
  const sameName = first.name.trim().toLowerCase() === second.name.trim().toLowerCase();
  const label1 = sameName ? `Round ${n1}` : first.name || "Round A";
  const label2 = sameName ? `Round ${n2}` : second.name || "Round B";
  const perMin = (r: ReportCard) => (r.speakingSeconds > 0 ? r.fillerCount / (r.speakingSeconds / 60) : 0);

  const rows: Row[] = [
    { label: "Filler words", a: r1.fillerCount, b: r2.fillerCount, better: "lower" },
    { label: "Fillers a minute", a: perMin(r1), b: perMin(r2), better: "lower", fmt: (n) => n.toFixed(1) },
    { label: "Pace", hint: `${paceLow}–${paceHigh} is the sweet spot`, a: r1.wpm, b: r2.wpm, unit: "wpm", better: "pace" },
    { label: "Long pauses", a: r1.longPauses.length, b: r2.longPauses.length, better: "lower" },
    { label: "Longest pause", a: r1.longestPause, b: r2.longestPause, unit: "s", better: "lower", fmt: (n) => n.toFixed(1) },
    { label: "Words spoken", a: r1.wordCount, b: r2.wordCount, better: "none" },
  ];

  const df = r2.fillerCount - r1.fillerCount;
  const dw = r2.wpm - r1.wpm;
  const paceBetter = Math.abs(r2.wpm - mid) < Math.abs(r1.wpm - mid);
  const fillerHead =
    df < 0 ? `${-df} fewer filler ${plural(-df, "word")}` : df > 0 ? `${df} more filler ${plural(df, "word")}` : "The same filler count";
  const paceHead = Math.abs(dw) < 3 ? "the same pace" : `${Math.abs(dw)} words a minute ${dw < 0 ? "slower" : "faster"}`;

  const weak1 = r1.answers[r1.weakest];
  const weak2 = r2.answers[r2.weakest];
  const questions = Array.from(new Set([...r1.answers, ...r2.answers].map((x) => x.index))).sort((x, y) => x - y);

  return (
    <>
      <div className="sheet-head" data-enter>
        <div className="meta">
          <span className="kicker">
            {label1} against {label2}
          </span>
          <span className="kicker">{sameName ? first.name || "No name" : `${first.name} · ${second.name}`}</span>
        </div>
        {(first.sample || second.sample) && (
          <span className="kicker">
            <span className="tag">Sample data</span>
          </span>
        )}
      </div>

      <section className="verdict" aria-label="Verdict">
        <h1 data-enter="2">
          <span className={`marked${df < 0 ? " good" : ""}`}>
            {fillerHead}
            <Underline />
          </span>
          , <span className={`marked${paceBetter ? " good" : ""}`}>
            {paceHead}
            <Underline />
          </span>
          .
        </h1>
        <p className="sub" data-enter="3">
          {label1} on {day(first.createdAt)}: {r1.fillerCount} fillers at {r1.wpm} wpm. {label2} on {day(second.createdAt)}: {r2.fillerCount} fillers
          at {r2.wpm} wpm.
        </p>
      </section>

      <section className="section" aria-labelledby="side-h">
        <div className="section-head">
          <h2 id="side-h">Side by side.</h2>
          <p>Green means the second round did better. For pace, better means closer to the middle of the sweet spot, not simply slower.</p>
        </div>
        <div className="versus">
          <div className="h" />
          <div className="h">
            {label1} · {day(first.createdAt)}
          </div>
          <div className="h">
            {label2} · {day(second.createdAt)}
          </div>
          <div className="h">
            Change
          </div>
          {rows.map((row) => (
            <Line key={row.label} row={row} mid={mid} />
          ))}
          <div className="label">
            Weakest answer
          </div>
          <div className="v text">{weak1 ? `Q${weak1.index}. ${weak1.question}` : "–"}</div>
          <div className="v text">{weak2 ? `Q${weak2.index}. ${weak2.question}` : "–"}</div>
          <div className={`delta ${weak1 && weak2 && weak1.index === weak2.index ? "worse" : "same"}`}>
            {weak1 && weak2 && weak1.index === weak2.index ? "still this one" : "moved on"}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="q-h">
        <div className="section-head">
          <h2 id="q-h">Question by question.</h2>
          <p>Filler words and pace for each answer, so you can see which ones you have fixed and which still need a rehearsal.</p>
        </div>
        <div className="versus">
          <div className="h">
            Question
          </div>
          <div className="h">
            {label1}
          </div>
          <div className="h">
            {label2}
          </div>
          <div className="h">
            Fillers
          </div>
          {questions.map((q) => {
            const x = r1.answers.find((a) => a.index === q);
            const y = r2.answers.find((a) => a.index === q);
            const d = (y?.fillerCount ?? 0) - (x?.fillerCount ?? 0);
            return (
              <QuestionLine
                key={q}
                q={q}
                question={(y ?? x)?.question ?? ""}
                left={x ? `${x.fillerCount} ${plural(x.fillerCount, "filler")} · ${x.wpm || "–"} wpm` : "–"}
                right={y ? `${y.fillerCount} ${plural(y.fillerCount, "filler")} · ${y.wpm || "–"} wpm` : "–"}
                d={x && y ? d : null}
              />
            );
          })}
        </div>
      </section>

      <section className="next">
        <h2>Keep the streak going.</h2>
        <div className="actions">
          <a className="btn ghost" href={`#/report/${second.id}`}>
            Open {label2.toLowerCase()}'s report
          </a>
          <button
            className="btn red"
            type="button"
            onClick={() => {
              candidate.set({ name: second.name, role: second.role });
              go("/interview");
            }}
          >
            Take {sameName ? `round ${n2 + 1}` : "another round"} <span className="arrow">→</span>
          </button>
        </div>
      </section>
    </>
  );
}

function Line({ row, mid }: { row: Row; mid: number }) {
  const fmt = row.fmt ?? ((n: number) => String(Math.round(n)));
  const d = row.b - row.a;
  const tiny = Math.abs(d) < (row.fmt ? 0.05 : 0.5);
  let verdict: "better" | "worse" | "same" = "same";
  if (!tiny) {
    if (row.better === "lower") verdict = d < 0 ? "better" : "worse";
    if (row.better === "higher") verdict = d > 0 ? "better" : "worse";
    if (row.better === "pace") verdict = Math.abs(row.b - mid) < Math.abs(row.a - mid) ? "better" : "worse";
  }
  const sign = d > 0 ? "+" : "−";
  const text = tiny ? "no change" : `${sign}${fmt(Math.abs(d))}${row.unit === "s" ? "s" : ""}${verdict === "better" ? " ✓" : ""}`;
  return (
    <>
      <div className="label">
        {row.label}
        {row.hint && <small>{row.hint}</small>}
      </div>
      <div className="v">
        {fmt(row.a)}
        {row.unit && <small>{row.unit}</small>}
      </div>
      <div className="v">
        {fmt(row.b)}
        {row.unit && <small>{row.unit}</small>}
      </div>
      <div className={`delta ${row.better === "none" ? "same" : verdict}`}>
        {text}
      </div>
    </>
  );
}

function QuestionLine({ q, question, left, right, d }: { q: number; question: string; left: string; right: string; d: number | null }) {
  return (
    <>
      <div className="label q">
        Q{q}
        <small>{question}</small>
      </div>
      <div className="v text">
        {left}
      </div>
      <div className="v text">
        {right}
      </div>
      <div className={`delta ${d === null || d === 0 ? "same" : d < 0 ? "better" : "worse"}`}>
        {d === null ? "–" : d === 0 ? "same" : d < 0 ? `${-d} fewer ✓` : `${d} more`}
      </div>
    </>
  );
}

