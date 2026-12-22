// npm run report -- path/to/recording.m4a
// npm run report -- --session <id>        (re-score a saved interview, no API call)
// npm run report -- recording.m4a --json  (the raw numbers)
//
// The four-number report card in the terminal. Sends a recording to ElevenLabs
// Scribe (word timestamps, fillers kept), then scores it with shared/analyze.ts,
// the same code the app uses.

import fs from "node:fs";
import path from "node:path";
import { analyze, fillerNote, paceNote, pauseNote } from "../shared/analyze.js";
import type { CoachTurn, ReportCard, ScribeWord, Window } from "../shared/types.js";
import { env } from "../server/env.js";
import { transcribe } from "../server/elevenlabs.js";
import { loadSession } from "../server/store.js";

const MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
};

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: string) => (s: string | number) => (color ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const red = paint("31");
const green = paint("32");
const dim = paint("2");
const bold = paint("1");

function usage(): never {
  console.log(`Usage:
  npm run report -- <audio file> [--json] [--pause 2]
  npm run report -- --session <id> [--json]`);
  process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const pauseAt = args.indexOf("--pause");
  const pauseSeconds = pauseAt >= 0 ? Number(args[pauseAt + 1]) : env.pauseSeconds;
  const sessionAt = args.indexOf("--session");

  let words: ScribeWord[];
  let turns: CoachTurn[] = [];
  let windows: Window[] = [];
  let source: string;

  if (sessionAt >= 0) {
    const id = args[sessionAt + 1] ?? usage();
    const s = loadSession(id);
    if (!s?.transcript) throw new Error(`No transcribed session called ${id} in data/sessions.`);
    words = s.transcript.words;
    turns = s.turns;
    windows = s.coachWindows;
    source = `session ${id}`;
  } else {
    const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--pause") ?? usage();
    if (!fs.existsSync(file)) throw new Error(`No file at ${file}`);
    const mime = MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
    if (!json) console.log(dim(`Sending ${path.basename(file)} to ElevenLabs Scribe (${env.sttModel})…`));
    words = (await transcribe(file, mime)).words;
    source = path.basename(file);
  }

  const r = analyze(words, turns, windows, { pauseSeconds });
  if (json) {
    console.log(JSON.stringify(r, null, 2));
    return;
  }
  print(r, source);
}

function print(r: ReportCard, source: string) {
  const minutes = r.speakingSeconds / 60;
  const good = (note: string) => (["spotless", "nearly clean", "good pace", "steady", "fine"].includes(note) ? green(note) : red(note));
  const line = dim("─".repeat(64));

  console.log(`\n${bold("REPORT CARD")}  ${dim(source)}\n${line}`);
  console.log(
    `${bold(String(r.fillerCount).padStart(4))}  filler words     ${good(fillerNote(r.fillerCount, minutes))}  ${dim(
      Object.entries(r.fillers)
        .map(([w, n]) => `${w} ×${n}`)
        .join("  "),
    )}`,
  );
  console.log(
    `${bold(String(r.wpm).padStart(4))}  words per minute ${good(paceNote(r.wpm, r.settings.paceLow, r.settings.paceHigh))}  ${dim(
      `sweet spot ${r.settings.paceLow}–${r.settings.paceHigh}`,
    )}`,
  );
  console.log(
    `${bold(String(r.longPauses.length).padStart(4))}  long pauses      ${good(pauseNote(r.longPauses.length))}  ${dim(
      r.longPauses.length ? `longest ${r.longestPause}s` : `none over ${r.settings.pauseSeconds}s`,
    )}`,
  );
  const weak = r.answers[r.weakest];
  if (weak && r.answers.length > 1) {
    console.log(`${bold(`  Q${weak.index}`)}  weakest answer   ${red(weak.reasons[0] ?? "")}`);
  }
  console.log(line);

  for (const a of r.answers) {
    if (r.answers.length > 1) console.log(`\n${bold(`Q${a.index}`)} ${a.question}  ${dim(`${a.wordCount} words · ${a.wpm} wpm · ${a.fillerCount} ${a.fillerCount === 1 ? "filler" : "fillers"}`)}`);
    const out: string[] = [];
    for (const w of a.words) {
      if (w.pauseBefore) out.push(red(`(${w.pauseBefore}s)`));
      out.push(w.filler ? red(`[${w.text}]`) : w.text);
    }
    console.log(wrap(out.join(" "), 76));
  }
  console.log("");
}

/** Wraps text that contains colour codes, measuring only the visible characters. */
function wrap(text: string, width: number): string {
  const visible = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "").length;
  const lines: string[] = [];
  let cur = "";
  for (const word of text.split(" ")) {
    if (cur && visible(cur) + 1 + visible(word) > width) {
      lines.push(cur);
      cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) lines.push(cur);
  return lines.map((l) => `  ${l}`).join("\n");
}

main().catch((e: Error) => {
  console.error(red(`\n${e.message}`));
  process.exit(1);
});
