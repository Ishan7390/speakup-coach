// The report card: turns a Scribe transcript into four numbers.
//
//   1. Filler words   um, uh, like, basically, actually (and friends)
//   2. Pace           words per minute while speaking
//   3. Long pauses    silences of 2s or more inside an answer
//   4. Weakest answer the answer with the most to fix
//
// No network, no dependencies: the server, the browser and the CLI all run this same file.

import type { AnswerReport, CoachTurn, MarkedWord, Pause, ReportCard, ScribeWord, Window } from "./types.js";
import { QUESTIONS, isClosingLine, questionNumber, stripQuestionLabel } from "./questions.js";

export interface AnalyzeOptions {
  /** Silence inside an answer that counts as a long pause, in seconds. */
  pauseSeconds?: number;
  /** The comfortable pace band for an interview, in words per minute. */
  paceLow?: number;
  paceHigh?: number;
  /**
   * Drop words heard while the coach was talking (speaker bleed into the mic).
   * The coach's windows are trimmed by this margin first, so a reply that
   * overlaps the coach's last syllable is kept.
   */
  coachMargin?: number;
}

const DEFAULTS = { pauseSeconds: 2, paceLow: 130, paceHigh: 160, coachMargin: 0.35 };

// ---------------------------------------------------------------------------
// Filler words

/** Always fillers, wherever they appear. */
const ALWAYS = new Map<string, string>([
  ["um", "um"],
  ["umm", "um"],
  ["ummm", "um"],
  ["uhm", "um"],
  ["erm", "um"],
  ["hmm", "um"],
  ["mm", "um"],
  ["uh", "uh"],
  ["uhh", "uh"],
  ["er", "uh"],
  ["ah", "uh"],
  ["basically", "basically"],
  ["actually", "actually"],
  ["literally", "literally"],
]);

/** "like" right after these is the verb ("I like", "would like", "looks like"), not a filler. */
const LIKE_AS_VERB = new Set([
  "i", "you", "we", "they", "he", "she", "would", "i'd", "you'd", "we'd", "they'd", "really",
  "also", "always", "don't", "didn't", "doesn't", "do", "does", "did", "to", "will", "i'll",
  "feel", "feels", "felt", "look", "looks", "looked", "seem", "seems", "seemed", "sound",
  "sounds", "sounded", "genuinely", "truly", "people", "most", "least", "more", "much",
]);

/** "like" right after these is almost always a filler ("it was like", "and like"). */
const LIKE_AFTER = new Set([
  "was", "is", "were", "it's", "that's", "there's", "he's", "she's", "they're", "we're", "i'm",
  "and", "so", "but", "or", "because", "'cause", "cause", "um", "uh", "basically", "actually",
  "literally", "totally", "kinda", "sorta",
]);

/** "you know" followed by these is a real question or clause ("you know what I did"). */
const KNOW_NEXT_REAL = new Set([
  "what", "how", "why", "where", "when", "who", "whether", "that", "if", "about", "the", "a",
  "an", "him", "her", "them", "it", "this", "these", "those", "me", "my", "your", "his", "our",
  "their",
]);
const KNOW_PREV_REAL = new Set(["do", "did", "does", "don't", "didn't", "if", "would", "will", "you'll", "to"]);

const norm = (s: string) => s.toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9']/g, "");
const endsClause = (s: string | undefined) => !s || /[.,!?;:—–-]$/.test(s.trim());

/**
 * Marks filler words in place. `words` is one answer, in order.
 * Multi-word fillers ("you know", "I mean") mark every word but count once.
 * Returns the fillers found, one entry per counted filler.
 */
export function markFillers(words: MarkedWord[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.filler) continue;
    const n = norm(w.text);
    const prevRaw = words[i - 1]?.text;
    const prev = prevRaw ? norm(prevRaw) : "";
    const next = words[i + 1] ? norm(words[i + 1].text) : "";

    const always = ALWAYS.get(n);
    if (always) {
      w.filler = always;
      found.push(always);
      continue;
    }

    if (n === "like") {
      // A comma in between ("I, like, worked") means it is not the verb.
      const verb = LIKE_AS_VERB.has(prev) && !endsClause(prevRaw);
      // "Tools, like Figma" names an example: a capital letter follows, other than "I".
      const nextRaw = words[i + 1]?.text.trim() ?? "";
      const example = /^[A-Z]/.test(nextRaw) && !/^I\b/.test(nextRaw);
      const filler =
        !verb &&
        (/,$/.test(w.text.trim()) || (endsClause(prevRaw) && !example) || LIKE_AFTER.has(prev) || next === "um" || next === "uh");
      if (filler) {
        w.filler = "like";
        found.push("like");
      }
      continue;
    }

    if (n === "you" && next === "know") {
      const knowRaw = words[i + 1].text;
      const after = words[i + 2] ? norm(words[i + 2].text) : "";
      const filler = !KNOW_PREV_REAL.has(prev) && (/[,.?!]$/.test(knowRaw.trim()) || !after || !KNOW_NEXT_REAL.has(after));
      if (filler) {
        w.filler = "you know";
        words[i + 1].filler = "you know";
        found.push("you know");
        i++;
      }
      continue;
    }

    if (n === "i" && next === "mean") {
      const meanRaw = words[i + 1].text;
      const after = words[i + 2] ? norm(words[i + 2].text) : "";
      const filler = /,$/.test(meanRaw.trim()) || (endsClause(prevRaw) && !["to", "that", "it", "what"].includes(after));
      if (filler) {
        w.filler = "I mean";
        words[i + 1].filler = "I mean";
        found.push("I mean");
        i++;
      }
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Splitting the recording into answers

interface Segment {
  index: number;
  question: string;
  followUps: string[];
  /** When each follow-up was asked: a gap across one is the coach talking, not a pause. */
  breaks: number[];
  start: number;
  end: number;
}

/**
 * The coach's lines become answer boundaries. When the agent numbers its
 * questions ("Question two..."), each main question and its follow-up form one
 * answer. Without numbers, every coach line starts a new answer.
 */
export function segmentAnswers(turns: CoachTurn[], recordingEnd: number): Segment[] {
  const sorted = [...turns].sort((a, b) => a.t - b.t);
  const numbered = sorted.some((t) => questionNumber(t.text) !== null);
  const segments: Segment[] = [];
  let closedAt = recordingEnd;

  for (const turn of sorted) {
    if (isClosingLine(turn.text)) {
      closedAt = Math.min(closedAt, turn.t);
      break;
    }
    if (numbered) {
      const q = questionNumber(turn.text);
      const current = segments[segments.length - 1];
      if (q !== null && q === current?.index) {
        current.breaks.push(turn.t); // you went quiet and the coach asked again: still the same answer
      } else if (q !== null) {
        segments.push({
          index: q,
          question: stripQuestionLabel(turn.text) || QUESTIONS[q - 1] || turn.text,
          followUps: [],
          breaks: [],
          start: turn.t,
          end: recordingEnd,
        });
      } else if (current) {
        current.followUps.push(turn.text);
        current.breaks.push(turn.t);
      }
    } else {
      segments.push({ index: segments.length + 1, question: turn.text, followUps: [], breaks: [], start: turn.t, end: recordingEnd });
    }
  }

  // No coach lines at all (a plain recording through the CLI): one answer.
  if (!segments.length) {
    segments.push({ index: 1, question: "Your answer", followUps: [], breaks: [], start: 0, end: closedAt });
  }
  for (let i = 0; i < segments.length; i++) {
    const end = Math.min(i + 1 < segments.length ? segments[i + 1].start : closedAt, closedAt);
    segments[i].end = Math.max(end, segments[i].start); // a question left unanswered at the end
  }
  return segments;
}

// ---------------------------------------------------------------------------
// The report card

const round1 = (n: number) => Math.round(n * 10) / 10;

export function analyze(
  words: ScribeWord[],
  turns: CoachTurn[] = [],
  coachWindows: Window[] = [],
  options: AnalyzeOptions = {},
): ReportCard {
  const opt = { ...DEFAULTS, ...options };
  const spoken = words.filter(
    (w): w is ScribeWord & { start: number; end: number } => w.type === "word" && w.start !== null && w.end !== null && w.text.trim() !== "",
  );
  const recordingEnd = spoken.length ? spoken[spoken.length - 1].end + 1 : 0;

  // Words heard while the coach was mid-sentence are the coach leaking into the mic.
  const trimmed = coachWindows
    .map(([a, b]) => [a + opt.coachMargin, b - opt.coachMargin] as Window)
    .filter(([a, b]) => b > a);
  const isCoach = (w: { start: number; end: number }) => {
    const mid = (w.start + w.end) / 2;
    return trimmed.some(([a, b]) => mid > a && mid < b);
  };
  const candidate = spoken.filter((w) => !isCoach(w));

  const segments = segmentAnswers(turns, recordingEnd);
  const answers: AnswerReport[] = [];
  const pauses: Pause[] = [];
  const fillerTally: Record<string, number> = {};

  for (const seg of segments) {
    const inSeg: MarkedWord[] = candidate
      .filter((w) => w.start >= seg.start && w.start < seg.end)
      .map((w) => ({ text: w.text.trim(), start: w.start, end: w.end }));

    const found = markFillers(inSeg);
    for (const f of found) fillerTally[f] = (fillerTally[f] ?? 0) + 1;

    // Pace counts the time spent talking: first word to last, minus long pauses.
    let speaking = 0;
    let longPauses = 0;
    for (let i = 0; i < inSeg.length; i++) {
      const w = inSeg[i];
      if (i === 0) {
        speaking += w.end - w.start;
        continue;
      }
      const prevEnd = inSeg[i - 1].end;
      const gap = w.start - prevEnd;
      const coachSpokeHere =
        seg.breaks.some((t) => t > prevEnd - 0.5 && t < w.start) || coachWindows.some(([a, b]) => a < w.start && b > prevEnd);
      if (coachSpokeHere) {
        speaking += w.end - w.start;
      } else if (gap >= opt.pauseSeconds) {
        w.pauseBefore = round1(gap);
        longPauses++;
        pauses.push({ at: round1(inSeg[i - 1].end), seconds: round1(gap), answer: seg.index });
        speaking += w.end - w.start;
      } else {
        speaking += Math.max(0, gap) + (w.end - w.start);
      }
    }

    const wordCount = inSeg.length;
    const wpm = speaking > 0 ? Math.round((wordCount / speaking) * 60) : 0;
    const fillersPer100 = wordCount ? round1((found.length / wordCount) * 100) : 0;

    answers.push({
      index: seg.index,
      question: seg.question,
      followUps: seg.followUps,
      start: round1(seg.start),
      end: round1(seg.end),
      words: inSeg,
      wordCount,
      speakingSeconds: round1(speaking),
      wpm,
      fillerCount: found.length,
      fillersPer100,
      longPauses,
      penalty: 0,
      reasons: [],
    });
  }

  for (const a of answers) scoreAnswer(a, opt);

  const answered = answers.filter((a) => a.wordCount > 0);
  const wordCount = answered.reduce((s, a) => s + a.wordCount, 0);
  const speakingSeconds = answered.reduce((s, a) => s + a.speakingSeconds, 0);
  const fillerCount = answered.reduce((s, a) => s + a.fillerCount, 0);

  let weakest = -1;
  for (let i = 0; i < answers.length; i++) {
    if (answers[i].wordCount === 0) continue;
    if (weakest === -1 || answers[i].penalty > answers[weakest].penalty) weakest = i;
  }

  return {
    wordCount,
    speakingSeconds: round1(speakingSeconds),
    wpm: speakingSeconds > 0 ? Math.round((wordCount / speakingSeconds) * 60) : 0,
    fillerCount,
    fillers: Object.fromEntries(Object.entries(fillerTally).sort((a, b) => b[1] - a[1])),
    longPauses: pauses,
    longestPause: pauses.reduce((m, p) => Math.max(m, p.seconds), 0),
    answers,
    weakest,
    settings: { pauseSeconds: opt.pauseSeconds, paceLow: opt.paceLow, paceHigh: opt.paceHigh },
  };
}

/**
 * Points against an answer: the most points is the weakest answer.
 * Each rule also writes the plain-English reason shown on the report card.
 */
function scoreAnswer(a: AnswerReport, opt: typeof DEFAULTS) {
  if (a.wordCount === 0) {
    a.reasons = ["No answer was picked up."];
    return;
  }
  const parts: [number, string][] = [];

  if (a.fillerCount > 0) {
    parts.push([a.fillersPer100, `${a.fillerCount} filler word${a.fillerCount === 1 ? "" : "s"} in ${a.wordCount} words`]);
  }
  if (a.wpm > opt.paceHigh + 10) {
    parts.push([(a.wpm - opt.paceHigh) / 5, `Rushed at ${a.wpm} words a minute`]);
  } else if (a.wpm < opt.paceLow - 15) {
    parts.push([(opt.paceLow - a.wpm) / 5, `Slow at ${a.wpm} words a minute`]);
  }
  if (a.longPauses > 0) {
    parts.push([a.longPauses * 2.5, `${a.longPauses} long pause${a.longPauses === 1 ? "" : "s"}`]);
  }
  if (a.wordCount < 45) {
    parts.push([(45 - a.wordCount) / 4, `Only ${a.wordCount} words: too short to land a point`]);
  }
  if (a.speakingSeconds > 150) {
    parts.push([(a.speakingSeconds - 150) / 15, `Ran ${Math.round(a.speakingSeconds)}s: too long to hold attention`]);
  }

  parts.sort((x, y) => y[0] - x[0]);
  a.penalty = round1(parts.reduce((s, p) => s + p[0], 0));
  a.reasons = parts.filter((p) => p[0] >= 1).map((p) => p[1]);
  if (!a.reasons.length) a.reasons = ["Clean answer: nothing big to fix."];
}

// ---------------------------------------------------------------------------
// Verdicts: the red-pen notes in the report card's margin.

export function paceNote(wpm: number, low = DEFAULTS.paceLow, high = DEFAULTS.paceHigh): string {
  if (!wpm) return "no speech";
  if (wpm > high + 20) return "slow down";
  if (wpm > high) return "a little rushed";
  if (wpm < low - 20) return "pick it up";
  if (wpm < low) return "a touch slow";
  return "good pace";
}

export function fillerNote(count: number, minutes: number): string {
  const perMin = minutes > 0 ? count / minutes : count;
  if (count === 0) return "spotless";
  if (perMin < 1) return "nearly clean";
  if (perMin < 3) return "watch these";
  return "that's a lot";
}

export function pauseNote(count: number): string {
  if (count === 0) return "steady";
  if (count <= 2) return "fine";
  return "lost the thread?";
}
