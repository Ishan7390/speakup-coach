import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { ROOT, env } from "./env.js";
import { ElevenLabsError, coachVoiceId, conversationToken, speak, transcribe } from "./elevenlabs.js";
import { rewriteAnswer } from "./claude.js";
import { deleteSession, listSessions, loadSession, newId, saveSession, sessionDir } from "./store.js";
import { analyze } from "../shared/analyze.js";
import type { CoachTurn, Health, Session, Window } from "../shared/types.js";

const app = express();
const api = express.Router();

// Transcripts and rewrites cost credits, so other websites open in the same browser can't start one.
api.use((req, res, next) => {
  const origin = req.headers.origin;
  if (req.method !== "GET" && origin && new URL(origin).host !== req.headers.host) {
    res.status(403).json({ error: "This request came from another site." });
    return;
  }
  next();
});

type Handler = (req: Request, res: Response) => Promise<unknown>;
const route = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

function mustLoad(id: string): Session {
  const s = loadSession(id);
  if (!s) throw Object.assign(new Error("No such session"), { status: 404 });
  return s;
}

/** Claude can use ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile. */
function claudeReady(): boolean {
  if (process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim()) return true;
  const dir = process.env.ANTHROPIC_CONFIG_DIR || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "anthropic");
  return fs.existsSync(dir);
}

// --- Setup checks ------------------------------------------------------------

api.get(
  "/health",
  route(async (_req, res) => {
    const health: Health = {
      elevenlabsKey: Boolean(env.elevenlabsKey),
      agentId: env.agentId || null,
      coachVoice: env.coachVoiceId ? "env" : env.agentId ? "agent" : null,
      claude: claudeReady(),
      sttModel: env.sttModel,
      ttsModel: env.ttsModel,
    };
    res.json(health);
  }),
);

// --- The live interview ---------------------------------------------------------

/** A one-time WebRTC token, so the API key never reaches the browser. */
api.get(
  "/conversation-token",
  route(async (_req, res) => {
    if (!env.agentId) throw Object.assign(new Error("AGENT_ID is not set in .env."), { status: 400 });
    res.json({ token: await conversationToken(env.agentId), agentId: env.agentId });
  }),
);

// --- Sessions ----------------------------------------------------------------

api.get(
  "/sessions",
  route(async (_req, res) => res.json(listSessions())),
);

api.get(
  "/sessions/:id",
  route(async (req, res) => res.json(mustLoad(String(req.params.id)))),
);

api.delete(
  "/sessions/:id",
  route(async (req, res) => {
    deleteSession(String(req.params.id));
    res.json({ ok: true });
  }),
);

/** Step 1: the browser saves what it knows about the interview (who, when, what the coach said). */
api.post(
  "/sessions",
  express.json({ limit: "2mb" }),
  route(async (req, res) => {
    const b = req.body as {
      name?: string;
      role?: string;
      durationSeconds?: number;
      conversationId?: string | null;
      turns?: CoachTurn[];
      coachWindows?: Window[];
    };
    const session: Session = {
      id: newId(),
      name: (b.name || "").trim().slice(0, 60) || "Candidate",
      role: (b.role || "").trim().slice(0, 120),
      createdAt: new Date().toISOString(),
      durationSeconds: Math.max(0, Number(b.durationSeconds) || 0),
      conversationId: b.conversationId || null,
      audioFile: null,
      audioMime: null,
      turns: Array.isArray(b.turns) ? b.turns.filter((t) => typeof t?.t === "number" && typeof t?.text === "string") : [],
      coachWindows: Array.isArray(b.coachWindows) ? b.coachWindows.filter((w) => Array.isArray(w) && w.length === 2) : [],
      status: "recorded",
    };
    res.json(saveSession(session));
  }),
);

/** Step 2: the browser uploads the candidate's microphone recording. */
api.put(
  "/sessions/:id/audio",
  express.raw({ type: () => true, limit: "300mb" }),
  route(async (req, res) => {
    const s = mustLoad(String(req.params.id));
    const mime = String(req.headers["content-type"] || "audio/webm").split(";")[0];
    const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "webm";
    const file = `recording.${ext}`;
    fs.writeFileSync(path.join(sessionDir(s.id), file), req.body as Buffer);
    s.audioFile = file;
    s.audioMime = mime;
    res.json(saveSession(s));
  }),
);

/** Step 3: ElevenLabs Scribe transcribes it, then the report card is scored. */
api.post(
  "/sessions/:id/transcribe",
  route(async (req, res) => {
    const s = mustLoad(String(req.params.id));
    if (!s.audioFile) throw Object.assign(new Error("This session has no recording."), { status: 400 });
    s.status = "transcribing";
    saveSession(s);
    try {
      const started = Date.now();
      s.transcript = await transcribe(path.join(sessionDir(s.id), s.audioFile), s.audioMime || "audio/webm");
      s.sttModel = env.sttModel;
      s.report = analyze(s.transcript.words, s.turns, s.coachWindows, { pauseSeconds: env.pauseSeconds });
      s.status = "scored";
      delete s.error;
      console.log(`[scribe] ${s.id}: ${s.report.wordCount} words in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    } catch (err) {
      s.status = "failed";
      s.error = (err as Error).message;
      saveSession(s);
      throw err;
    }
    res.json(saveSession(s));
  }),
);

/** Re-score without calling Scribe again (after changing the pause threshold, say). */
api.post(
  "/sessions/:id/rescore",
  route(async (req, res) => {
    const s = mustLoad(String(req.params.id));
    if (!s.transcript) throw Object.assign(new Error("Transcribe this session first."), { status: 400 });
    s.report = analyze(s.transcript.words, s.turns, s.coachWindows, { pauseSeconds: env.pauseSeconds });
    s.status = "scored";
    res.json(saveSession(s));
  }),
);

/** Step 4: Claude rewrites the weakest answer. */
api.post(
  "/sessions/:id/rewrite",
  route(async (req, res) => {
    const s = mustLoad(String(req.params.id));
    const answer = s.report?.answers[s.report.weakest];
    if (!answer) throw Object.assign(new Error("There is no scored answer to rewrite yet."), { status: 400 });
    s.rewrite = await rewriteAnswer(answer, s.role);
    delete s.improved; // the old audio no longer matches the new words
    res.json(saveSession(s));
  }),
);

/** Step 5: ElevenLabs reads the rewrite in the coach's voice. */
api.post(
  "/sessions/:id/speak",
  route(async (req, res) => {
    const s = mustLoad(String(req.params.id));
    if (!s.rewrite) throw Object.assign(new Error("Rewrite the answer first."), { status: 400 });
    const voiceId = await coachVoiceId();
    const speech = await speak(s.rewrite.text, voiceId);
    fs.writeFileSync(path.join(sessionDir(s.id), "improved.mp3"), speech.audio);
    s.improved = { file: "improved.mp3", voiceId, model: speech.model, alignment: speech.alignment, createdAt: new Date().toISOString() };
    res.json(saveSession(s));
  }),
);

/** Recording and improved-answer audio files. */
api.get(
  "/sessions/:id/files/:file",
  route(async (req, res) => {
    const s = mustLoad(String(req.params.id));
    const file = String(req.params.file);
    if (file !== s.audioFile && file !== s.improved?.file) throw Object.assign(new Error("Not found"), { status: 404 });
    res.sendFile(path.join(sessionDir(s.id), file));
  }),
);

api.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof ElevenLabsError ? (err.status >= 400 && err.status < 600 ? err.status : 502) : err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message });
});

app.use("/api", api);

// --- The web app -------------------------------------------------------------

if (process.argv.includes("--built")) {
  const dist = path.join(ROOT, "dist");
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, "index.html")));
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: "spa" });
  app.use(vite.middlewares);
}

app.listen(env.port, "127.0.0.1", () => {
  console.log(`\n  SpeakUp Coach → http://127.0.0.1:${env.port}\n`);
  if (!env.elevenlabsKey) console.log("  ! ELEVENLABS_API_KEY is missing: copy .env.example to .env and fill it in.");
  if (!env.agentId) console.log("  ! AGENT_ID is missing: create the interview agent first (see README).");
});
