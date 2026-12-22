// npm run seed:demo
//
// Writes two sample rounds by a made-up candidate, so the report card and the
// round-by-round comparison can be seen before you have an ElevenLabs key.
// The words and timings are written by hand to look like Scribe's output; the
// report cards are worked out by the real scoring code in shared/analyze.ts.
// Sample rounds are marked "Sample data" in the app and have no audio.

import { analyze } from "../shared/analyze.js";
import { QUESTIONS } from "../shared/questions.js";
import { saveSession } from "../server/store.js";
import type { CoachTurn, Rewrite, ScribeWord, Session, Window } from "../shared/types.js";

interface Answer {
  /** Words per minute this answer is spoken at. */
  wpm: number;
  followUp: string;
  /** "{{F}}" is where the coach asks the follow-up; "[[2.8]]" is a silence of 2.8 seconds. */
  text: string;
}

const NAME = "Aarav";
const ROLE = "Product designer";

const ROUND_1: Answer[] = [
  {
    wpm: 184,
    followUp: "What drew you to health tech?",
    text: `So I'm a product designer with um four years of experience. I started at a small fintech startup in Bangalore where I was basically the only designer, so I did everything from research to the final screens. Right now I'm at a health tech company, and I lead the design for our patient app, which has around two lakh monthly users. {{F}} Yes, so the part I enjoy most is research. I like sitting with users and watching where they get stuck, and then fixing that one thing properly.`,
  },
  {
    wpm: 206,
    followUp: "Which feature are you proudest of, and what changed because of it?",
    text: `Um, so I think, like, I'm a really good fit because, uh, I have done this kind of work before. I have actually shipped [[3.1]] a lot of features end to end, and I work well with engineers, so things get built the way they were designed. {{F}} Uh, I think the onboarding redesign, where we cut the drop-off quite a lot and the support team got fewer calls about sign-up.`,
  },
  {
    wpm: 192,
    followUp: "What would you do differently next time?",
    text: `Last year we launched a new appointment booking flow and the bookings actually dropped by about twelve percent in the first week. Um, I went back to the session recordings and saw people were stuck on the time slot screen, because the slots were hidden behind a date picker. [[2.4]] We shipped a fix in four days that showed the next three slots right on the first screen. {{F}} I learnt to test with real users before launch, not after. Now we run a small beta with fifty patients for every big change.`,
  },
  {
    wpm: 181,
    followUp: "How do you decide what to say no to?",
    text: `I sometimes say yes to too many things. Like last quarter I took on two extra projects and my main project slipped by a week. {{F}} Now I write down everything I have committed to every Monday and I check it with my manager, so we agree on what comes first.`,
  },
  {
    wpm: 188,
    followUp: "What are you doing now to get there?",
    text: `In five years I see myself leading a small design team, uh, maybe four or five designers, and owning the design of a full product. I also want to get better at the business side, so I can argue for design work in terms of numbers. {{F}} I'd like to mentor junior designers too, because I had a great mentor myself and it changed how I work.`,
  },
];

const ROUND_2: Answer[] = [
  {
    wpm: 149,
    followUp: "Why health care, of all places?",
    text: `I'm a product designer with four years of experience. I started at a fintech startup in Bangalore as the only designer, so I learnt research, interaction design and visual design on the job. Today I lead design for a patient app at a health tech company, used by around two lakh people a month. {{F}} Health care is where bad design really hurts people. When a booking screen confuses someone, they miss a doctor's appointment. I like that the work matters that much.`,
  },
  {
    wpm: 153,
    followUp: "Which feature are you proudest of, and what changed because of it?",
    text: `Because I have already done this job. At my current company I redesigned patient onboarding end to end, and I worked with four engineers every day to ship it in one quarter. {{F}} Um, the onboarding work. We cut the number of screens from nine to four and added a progress bar, and support tickets about sign-up went down within a month.`,
  },
  {
    wpm: 156,
    followUp: "What would you do differently next time?",
    text: `Last year our new booking flow cut bookings by twelve percent in its first week. I went through the session recordings and found the cause, uh, the time slots were hidden behind a date picker. We shipped a fix in four days that showed the next three slots on the first screen, and bookings recovered by the second week. {{F}} I would test with real patients before launch. [[2.2]] We now run a small beta with fifty patients for every big change.`,
  },
  {
    wpm: 146,
    followUp: "How do you decide what to say no to?",
    text: `I take on too much. Last quarter I said yes to two extra projects and my main project slipped by a week. {{F}} Every Monday I now list what I have committed to and agree the order with my manager. If something new comes in, um, something else has to move, and I say that out loud.`,
  },
  {
    wpm: 151,
    followUp: "What are you doing now to get there?",
    text: `Leading a small design team of four or five designers, and owning the design of a whole product. I also want to get better at the business side, so I can make the case for design work in numbers. {{F}} I'm taking a product analytics course this year, and I already mentor two junior designers. Basically, I'm practising the job before I have the title.`,
  },
];

const OPENING = "Hi, I'm your interview coach. We'll do five questions, with one follow-up each. Take a breath and answer like it's the real thing.";
const LABELS = ["one", "two", "three", "four", "five"];
const CLOSING = "That's the end of the interview. Your report card is on its way.";

/** Seconds the coach takes to say a line, at a calm 150 words a minute. */
const sayTime = (line: string) => (line.split(/\s+/).length / 150) * 60;

function build(answers: Answer[]) {
  const words: ScribeWord[] = [];
  const turns: CoachTurn[] = [];
  const windows: Window[] = [];
  let t = 0.6;

  const coach = (line: string) => {
    turns.push({ t: round(t), text: line });
    const d = sayTime(line);
    windows.push([round(t), round(t + d)]);
    t += d + 0.9; // the candidate takes a breath before answering
  };

  answers.forEach((a, i) => {
    const question = `Question ${LABELS[i]}. ${QUESTIONS[i]}`;
    coach(i === 0 ? `${OPENING} ${question}` : question);
    const perWord = 60 / a.wpm;
    for (const token of a.text.split(/\s+/)) {
      if (token === "{{F}}") {
        t += 0.5;
        coach(a.followUp);
        continue;
      }
      const pause = token.match(/^\[\[([\d.]+)\]\]$/);
      if (pause) {
        t += Number(pause[1]);
        continue;
      }
      // Longer words take a little longer; punctuation adds a short breath.
      const length = perWord * (0.7 + Math.min(0.6, token.replace(/[^a-z]/gi, "").length / 14));
      words.push({ text: token, type: "word", start: round(t), end: round(t + length * 0.82), logprob: -0.05, speaker_id: "speaker_0" });
      words.push({ text: " ", type: "spacing", start: round(t + length * 0.82), end: round(t + length), speaker_id: "speaker_0" });
      t += length + (/[.,?!]$/.test(token) ? perWord * 0.35 : 0);
    }
    t += 1.1;
  });
  coach(CLOSING);
  return { words, turns, windows, duration: round(t + 1) };
}

const round = (n: number) => Math.round(n * 100) / 100;

function session(id: string, answers: Answer[], daysAgo: number, rewrite?: Rewrite): Session {
  const { words, turns, windows, duration } = build(answers);
  const created = new Date(Date.now() - daysAgo * 86_400_000);
  return {
    id,
    name: NAME,
    role: ROLE,
    createdAt: created.toISOString(),
    durationSeconds: duration,
    conversationId: null,
    audioFile: null,
    audioMime: null,
    turns,
    coachWindows: windows,
    status: "scored",
    sttModel: "scribe_v3",
    transcript: { language_code: "eng", text: words.map((w) => w.text).join(""), words, audio_duration_secs: duration },
    report: analyze(words, turns, windows),
    rewrite,
    sample: true,
  };
}

const sampleRewrite: Rewrite = {
  text: "You should hire me because I have done this work before, from first sketch to launch. I ship features end to end, and I work closely with engineers, so what reaches users is what we designed. The best example is our onboarding redesign: we rebuilt it around the step where people were giving up, drop-off came down a lot, and the support team got fewer calls about sign-up. That is what I would bring here.",
  changes: ["Opens with the answer, not \"I think\"", "One example carries the whole point", "No um, uh, like or actually", "Ends on what you bring to them"],
  model: "sample",
  createdAt: new Date().toISOString(),
};

const one = saveSession(session("sample-round-1", ROUND_1, 2, sampleRewrite));
const two = saveSession(session("sample-round-2", ROUND_2, 0));

for (const s of [one, two]) {
  const r = s.report!;
  const weak = r.answers[r.weakest];
  console.log(
    `${s.id}: ${r.fillerCount} filler words, ${r.wpm} wpm, ${r.longPauses.length} long ${r.longPauses.length === 1 ? "pause" : "pauses"}, weakest Q${weak?.index} (${Object.entries(r.fillers)
      .map(([w, n]) => `${w} ×${n}`)
      .join(", ")})`,
  );
}
console.log("\nOpen http://127.0.0.1:5180 (npm run dev) and look for the rounds marked Sample.");
