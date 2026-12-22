// Every ElevenAPI call the app makes, as plain REST requests.
// Docs: https://elevenlabs.io/docs/api-reference

import fs from "node:fs";
import path from "node:path";
import { env } from "./env.js";
import type { Alignment, ScribeTranscript } from "../shared/types.js";

const API = "https://api.elevenlabs.io/v1";

export class ElevenLabsError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function key(): string {
  if (!env.elevenlabsKey) throw new ElevenLabsError(401, "ELEVENLABS_API_KEY is not set. Add it to .env and restart.");
  return env.elevenlabsKey;
}

async function call<T>(pathname: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${pathname}`, {
    ...init,
    headers: { "xi-api-key": key(), ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    let detail = await res.text();
    try {
      const body = JSON.parse(detail);
      const d = body.detail;
      detail = typeof d === "string" ? d : d?.message ?? (Array.isArray(d) ? d.map((x: { msg: string }) => x.msg).join("; ") : detail);
    } catch {
      /* not JSON */
    }
    throw new ElevenLabsError(res.status, `ElevenLabs ${res.status} on ${pathname}: ${detail}`.slice(0, 600));
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Speech to text: Scribe, word timestamps, filler words kept.

export async function transcribe(file: string, mime = "audio/webm", model = env.sttModel): Promise<ScribeTranscript> {
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(file)], { type: mime }), path.basename(file));
  form.append("model_id", model);
  form.append("timestamps_granularity", "word");
  form.append("no_verbatim", "false"); // keep every um and uh: that is the whole point
  form.append("tag_audio_events", "false");
  form.append("language_code", "en");
  return call<ScribeTranscript>("/speech-to-text", { method: "POST", body: form });
}

// ---------------------------------------------------------------------------
// Text to speech with character timings, so the app can light up each word as it plays.

export interface Speech {
  audio: Buffer;
  alignment: Alignment | null;
  model: string;
}

export async function speak(text: string, voiceId: string, model = env.ttsModel): Promise<Speech> {
  const body = (m: string) =>
    JSON.stringify({
      text,
      model_id: m,
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.15, speed: 0.98 },
    });
  const request = (m: string) =>
    call<{ audio_base64: string; alignment: Alignment | null }>(
      `/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: body(m) },
    );

  let used = model;
  let res;
  try {
    res = await request(model);
  } catch (err) {
    // Some accounts or voices refuse the newest model: fall back to the long-form workhorse.
    if (err instanceof ElevenLabsError && err.status !== 401 && model !== "eleven_multilingual_v2") {
      used = "eleven_multilingual_v2";
      res = await request(used);
    } else {
      throw err;
    }
  }
  return { audio: Buffer.from(res.audio_base64, "base64"), alignment: res.alignment ?? null, model: used };
}

// ---------------------------------------------------------------------------
// Agents: a WebRTC token for the browser, and the agent's voice.

export async function conversationToken(agentId: string): Promise<string> {
  const res = await call<{ token: string }>(`/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`);
  return res.token;
}

interface AgentConfig {
  name?: string;
  conversation_config?: { tts?: { voice_id?: string } };
}

const agentCache = new Map<string, AgentConfig>();

export async function getAgent(agentId: string): Promise<AgentConfig> {
  const cached = agentCache.get(agentId);
  if (cached) return cached;
  const agent = await call<AgentConfig>(`/convai/agents/${encodeURIComponent(agentId)}`);
  agentCache.set(agentId, agent);
  return agent;
}

/** COACH_VOICE_ID if set, else whatever voice the interview agent speaks with. */
export async function coachVoiceId(): Promise<string> {
  if (env.coachVoiceId) return env.coachVoiceId;
  if (!env.agentId) throw new ElevenLabsError(400, "Set COACH_VOICE_ID or AGENT_ID in .env so the app knows the coach's voice.");
  const voice = (await getAgent(env.agentId)).conversation_config?.tts?.voice_id;
  if (!voice) throw new ElevenLabsError(400, "The agent has no voice set. Add COACH_VOICE_ID to .env.");
  return voice;
}

export async function createAgent(opts: { name: string; prompt: string; firstMessage: string; voiceId: string }): Promise<string> {
  const res = await call<{ agent_id: string }>("/convai/agents/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: opts.name,
      conversation_config: {
        agent: {
          first_message: opts.firstMessage,
          language: "en",
          prompt: {
            prompt: opts.prompt,
            built_in_tools: {
              end_call: { type: "system", name: "end_call", description: "", params: { system_tool_type: "end_call" } },
            },
          },
        },
        tts: { voice_id: opts.voiceId },
        // Patient: let the candidate pause to think. The report card counts those pauses.
        turn: { turn_timeout: 10, turn_eagerness: "patient" },
        conversation: { max_duration_seconds: 900 },
      },
      // Private: only this app's server, which holds the API key, can start a call.
      platform_settings: { auth: { enable_auth: true } },
    }),
  });
  return res.agent_id;
}

// ---------------------------------------------------------------------------
// Voice design: a text description in, three previews out.

export interface VoicePreview {
  audio_base_64: string;
  generated_voice_id: string;
  media_type: string;
  duration_secs: number;
}

export async function designVoice(description: string, sample: string): Promise<VoicePreview[]> {
  const res = await call<{ previews: VoicePreview[] }>("/text-to-voice/design", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice_description: description, text: sample, model_id: "eleven_ttv_v4" }),
  });
  return res.previews;
}

export async function saveVoice(generatedVoiceId: string, name: string, description: string): Promise<string> {
  const res = await call<{ voice_id: string }>("/text-to-voice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice_name: name, voice_description: description, generated_voice_id: generatedVoiceId }),
  });
  return res.voice_id;
}
