import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Load .env from the project folder (Node's built-in loader, no dependency).
const envFile = path.join(ROOT, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const str = (name: string) => process.env[name]?.trim() || "";

export const env = {
  get elevenlabsKey() {
    return str("ELEVENLABS_API_KEY");
  },
  get agentId() {
    return str("AGENT_ID");
  },
  get coachVoiceId() {
    return str("COACH_VOICE_ID");
  },
  sttModel: str("STT_MODEL") || "scribe_v3",
  ttsModel: str("TTS_MODEL") || "eleven_v4",
  claudeModel: str("CLAUDE_MODEL") || "claude-opus-5-5",
  pauseSeconds: Number(str("PAUSE_SECONDS")) || 2,
  port: Number(str("PORT")) || 5180,
};

/** Writes KEY=value into .env, replacing the line if it is already there. */
export function saveEnv(values: Record<string, string>) {
  let text = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, "m");
    text = re.test(text) ? text.replace(re, line) : `${text.replace(/\n?$/, "\n")}${line}\n`;
    process.env[key] = value;
  }
  fs.writeFileSync(envFile, text);
}
