# SpeakUp Coach

A mock-interview coach built on ElevenLabs. You join a video call with an AI interviewer, talk for about ten minutes, and get a report card on how you spoke: filler words, pace, long pauses and your weakest answer. Claude rewrites that answer, the coach reads it back in its own voice, and you hear yours and the better version back to back. Take round 2 and put the two side by side.

![The report card for a sample round: 11 filler words, 188 words per minute, two long pauses, and question two as the weakest answer](docs/report-card.jpg)

## How it works

1. **The coach's voice** is designed from a text description with ElevenLabs Voice Design (warm, professional, Indian English). You hear three previews and keep one.
2. **The interviewer** is an ElevenLabs agent with that voice. It asks five questions ("Tell me about yourself", "Why should we hire you?"…) and one follow-up on each. On screen it's a video call: a still photo whose lips move with the agent's voice, with captions, next to your own camera.
3. **Your microphone is recorded** for the whole interview and sent to ElevenLabs **Scribe** speech to text, with word timestamps and the ums kept in.
4. **A short script** ([shared/analyze.ts](shared/analyze.ts)) turns the transcript into four numbers.
5. **Claude rewrites your weakest answer**, and ElevenLabs **text to speech** reads it in the coach's voice.
6. **Round 1 against round 2**, side by side.

Everything runs on your computer. Recordings are saved in `data/sessions/`.

## What you need

- **Node.js 22.22 or newer** ([nodejs.org](https://nodejs.org), pick the LTS version).
- **An ElevenLabs API key** from [elevenlabs.io/app/settings/api-keys](https://elevenlabs.io/app/settings/api-keys). It runs the interviewer, the transcript and the coach's voice. If you restrict the key, allow Text to Speech, Speech to Text and Voice Generation, plus write access to Voices and ElevenAgents.
- **A Claude API key** from [platform.claude.com/settings/keys](https://platform.claude.com/settings/keys). It rewrites your weakest answer. The interview and the report card work without it.
- **Headphones.** If the coach comes out of your speakers, your mic hears it too.

Both keys belong to your own accounts, and every round uses your own ElevenLabs and Claude credits.

## Set it up

**1. Get the code.** Press **Code → Download ZIP** at the top of this page and unzip it, or clone it with git:

```bash
git clone https://github.com/Ishan7390/speakup-coach.git
```

Then open a terminal in that folder and run:

```bash
npm install
```

**2. Add your keys.** Make your own `.env` file from the template:

```bash
cp .env.example .env
```

(In the Windows Command Prompt, use `copy .env.example .env`.) Open `.env` in any text editor, paste your two keys and save:

```
ELEVENLABS_API_KEY=your ElevenLabs key
ANTHROPIC_API_KEY=your Claude key
```

`.env` stays on your computer. Git ignores it, so your keys are never committed.

**3. Make your coach.**

```bash
npm run setup
```

This designs three voices into the `setup-previews` folder. Play them and type the number of the one you like. It saves the voice and creates the interview agent in your ElevenLabs account, and writes `COACH_VOICE_ID` and `AGENT_ID` into `.env`. To get a different kind of coach, edit `VOICE_DESCRIPTION` in [scripts/setup.ts](scripts/setup.ts) first.

**4. Start it.**

```bash
npm run dev
```

Open [http://127.0.0.1:5180](http://127.0.0.1:5180), type your name and the job you're practising for, put on headphones and start. You check your camera and microphone first, then join the call. The camera is optional. The home page tells you if a key or the agent is missing. After any change to `.env`, stop the app with Ctrl+C and run `npm run dev` again.

### Just looking?

This loads two sample rounds, so you can see the report card and the comparison with no keys at all. Run it, then `npm run dev`:

```bash
npm run seed:demo
```

### Or build the coach by chatting with Claude Code

Instead of step 3, you can use the ElevenLabs MCP server. Add it to Claude Code, and it signs you in to ElevenLabs in the browser:

```bash
claude mcp add --transport http elevenlabs https://api.elevenlabs.io/v1/mcp
```

Then, in Claude Code inside this folder, ask for the voice:

> Design a voice for an interview coach: warm, professional, with a clear Indian English accent, calm and encouraging, in their thirties. Use the first message in agent/first-message.txt as the preview text. Give me three previews to listen to.

Listen, pick one, and ask for the agent:

> Save preview 2 as "SpeakUp Coach". Then create a conversational agent called SpeakUp Coach with that voice. Use agent/system-prompt.md as its system prompt, agent/first-message.txt as its first message, and give it the end call tool. Turn on authentication so only my API key can start a call, and set turn eagerness to patient. Put the agent's ID in .env as AGENT_ID and the voice ID as COACH_VOICE_ID.

You still need the ElevenLabs key in `.env`, because the app uses it.

### Changing the interview

The questions and rules are in [agent/system-prompt.md](agent/system-prompt.md). The agent says "Question one", "Question two"… before each main question, and ends with "That's the end of the interview. Your report card is on its way." The app listens for those words to split the recording into answers, so keep both. The same five questions are listed in [shared/questions.ts](shared/questions.ts). An agent you've already made keeps its old prompt: run `npm run setup` again to make a new one.

### Claude without an API key

You can sign in with Anthropic's `ant` command line tool instead (`ant auth login`, with a Claude Console account, separate from claude.ai) and leave `ANTHROPIC_API_KEY` empty. If you also use Claude Code, know that it has its own `/login`: if that ever runs out, Claude Code can switch to the `ant` sign-in without asking, which sends the conversation so far to that Console organization and bills it.

The rewrite uses `claude-opus-5-5`. Change it with `CLAUDE_MODEL` in `.env`. If Claude's safety check ever declines a request, the API retries it on a fallback model by itself.

## The interviewer's face

The interviewer isn't a real person: the photo and the mouth shapes were made with an AI image generator. The app draws the photo and lays one of five mouth cut-outs over it, picked about eight times a second from the sound of the agent's voice ([src/lib/lips.ts](src/lib/lips.ts)). It follows loudness and vowel colour, not exact words. A sixth cut-out makes him blink.

To use another face, replace the files in `src/assets/interviewer/`:

- `rest.jpg`: the photo, mouth closed.
- `mid.png`, `ah.png`, `ee.png`, `oh.png`, `oo.png`: the mouth and chin only, with soft transparent edges, all the same size.
- `blink.png`: closed eyes, cut out the same way.
- `where.json`: the photo's size, and where the top left corner of the mouth and eye cut-outs goes.

Use a generated face or your own, not somebody else's.

## The report card in your terminal

Score any recording, with no app and no agent:

```bash
npm run report -- my-answer.m4a
```

Add `--json` for the raw numbers, `--pause 1.5` for a stricter pause, or `--session <id>` to re-score a saved interview without calling the API.

## How the numbers are worked out

All of it is in [shared/analyze.ts](shared/analyze.ts), one file with no dependencies.

| Number | How |
| --- | --- |
| **Filler words** | um, uh, er, hmm, basically, actually, literally are always counted. "Like", "you know" and "I mean" only count when they fill a gap: "it was like, huge" counts, "I'd like to" and "you know what I did" don't. Scribe keeps the ums because `no_verbatim` is off. |
| **Pace** | Words per minute while you're talking: first word to last word of each answer, minus long pauses and the coach's follow-up. 130 to 160 is the sweet spot for an interview. |
| **Long pauses** | Silences of 2 seconds or more inside an answer (`PAUSE_SECONDS`). Silence while the coach is talking doesn't count. |
| **Weakest answer** | Each answer collects points: fillers per 100 words, pace outside 130 to 160, two and a half points per long pause, and answers that are very short or run past two and a half minutes. The most points loses. |

The app timestamps each coach line against your mic recording, so it knows where every answer starts. Words heard while the coach was talking are treated as the coach leaking into your mic and dropped.

## Where things are

| Path | What it is |
| --- | --- |
| `agent/` | The interviewer's system prompt and first message |
| `shared/analyze.ts` | The report card: fillers, pace, pauses, weakest answer |
| `server/` | The local server: ElevenLabs calls, the Claude rewrite, saved sessions |
| `src/screens/` | The pages: home, video call, report card, round comparison |
| `src/lib/call.ts`, `src/lib/lips.ts` | The live call to the agent, and the lip movement |
| `src/assets/interviewer/` | The interviewer's photo and mouth shapes |
| `scripts/` | `setup`, `report` and `seed:demo` |
| `data/sessions/` | Your recordings and report cards (not committed) |

## What leaves your computer

Your camera picture doesn't: it's shown to you and never recorded or sent. Your voice recording goes to ElevenLabs to be transcribed, and the live interview runs through your ElevenLabs agent, which keeps a recording and transcript of each call in your ElevenLabs account unless you change the agent's privacy settings. The text of your weakest answer goes to Anthropic for the rewrite. Your API keys stay in `.env` on the local server and never reach the browser: the interview connects with a one-time token.

## If something goes wrong

- **"✕ missing" next to a key you've added:** save `.env`, then restart `npm run dev`.
- **ElevenLabs 401 or a missing permission:** the key is wrong, or it lacks one of the permissions listed under [What you need](#what-you-need).
- **`npm run dev` says the port is in use:** add `PORT=5190` to `.env` and open that address instead.
- **The browser blocked the microphone or camera:** allow it in the address bar and try again. The interview works without a camera, not without a microphone.
- **The coach's words show up in your transcript:** wear headphones.
- **Every coach line becomes its own answer:** the agent isn't saying "Question one…". Check its prompt matches `agent/system-prompt.md`.
- **"Not marked yet" on a report:** Scribe failed (often a key or credit problem). Fix it and press Transcribe again; the recording is kept.

## Licence

[MIT](LICENSE). Use it, change it, share it.
