// npm run setup
//
// The API version of what the video does through the ElevenLabs MCP server:
//   1. Design the coach's voice from a text description: three previews, keep one.
//   2. Create the interview agent with that voice and agent/system-prompt.md.
// Both IDs are written to .env. Edit VOICE_DESCRIPTION to make your own coach.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { ROOT, env, saveEnv } from "../server/env.js";
import { createAgent, designVoice, saveVoice, type VoicePreview } from "../server/elevenlabs.js";

const VOICE_NAME = "SpeakUp Coach";
const VOICE_DESCRIPTION =
  "A warm, professional interview coach with a clear Indian English accent, in their thirties. " +
  "Calm, encouraging and measured, like a senior hiring manager who wants you to do well. Close, clean studio recording.";
// What the previews say (Voice Design needs 100 to 1,000 characters).
const SAMPLE_TEXT =
  "Hi, I'm your interview coach. We'll do five questions today, with one follow-up on each. " +
  "There are no trick questions. Take a breath, answer the way you would in the real room, and don't worry about being perfect. " +
  "Question one: tell me about yourself.";

const PREVIEWS = path.join(ROOT, "setup-previews");

async function main() {
  if (!env.elevenlabsKey) {
    const envFile = path.join(ROOT, ".env");
    if (!fs.existsSync(envFile)) fs.copyFileSync(path.join(ROOT, ".env.example"), envFile);
    console.log(`No ELEVENLABS_API_KEY yet.

  1. Open .env in this folder (its name starts with a dot, so your file browser may hide it)
  2. Paste your key from https://elevenlabs.io/app/settings/api-keys after ELEVENLABS_API_KEY=
  3. Paste your Claude key from https://platform.claude.com/settings/keys after ANTHROPIC_API_KEY=
  4. Save, and run npm run setup again`);
    process.exit(1);
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (q: string) => (await rl.question(q)).trim();

  try {
    // --- 1. The coach's voice -------------------------------------------------------------
    let voiceId = env.coachVoiceId;
    if (voiceId && !/^y/i.test(await ask(`COACH_VOICE_ID is already set (${voiceId}). Design a new voice? [y/N] `))) {
      console.log("Keeping the current voice.\n");
    } else {
      console.log(`\nDesigning the coach's voice from this description:\n  "${VOICE_DESCRIPTION}"\n`);
      let chosen: VoicePreview | null = null;
      while (!chosen) {
        const previews = await designVoice(VOICE_DESCRIPTION, SAMPLE_TEXT);
        fs.mkdirSync(PREVIEWS, { recursive: true });
        previews.forEach((p, i) => {
          const file = path.join(PREVIEWS, `coach-${i + 1}.mp3`);
          fs.writeFileSync(file, Buffer.from(p.audio_base_64, "base64"));
          console.log(`  ${i + 1}. ${path.relative(ROOT, file)}  (${p.duration_secs.toFixed(1)}s)`);
        });
        console.log("\n  Open the setup-previews folder and play all three.");
        // Each new set of previews costs credits, so only an "r" makes more. A typo just asks again.
        let pick = "";
        while (!chosen && !/^r$/i.test(pick)) {
          pick = await ask(`\nWhich one sounds like your coach? [1-${previews.length}, or r for three new ones] `);
          chosen = previews[Number(pick) - 1] ?? null;
        }
      }
      voiceId = await saveVoice(chosen.generated_voice_id, VOICE_NAME, VOICE_DESCRIPTION);
      saveEnv({ COACH_VOICE_ID: voiceId });
      console.log(`Saved the voice to your ElevenLabs account and to .env: COACH_VOICE_ID=${voiceId}\n`);
    }

    // --- 2. The interview agent -----------------------------------------------------------------
    if (env.agentId && !/^y/i.test(await ask(`AGENT_ID is already set (${env.agentId}). Create a new agent? [y/N] `))) {
      console.log("Keeping the current agent.");
    } else {
      const prompt = fs.readFileSync(path.join(ROOT, "agent", "system-prompt.md"), "utf8");
      const firstMessage = fs.readFileSync(path.join(ROOT, "agent", "first-message.txt"), "utf8").trim();
      const agentId = await createAgent({ name: VOICE_NAME, prompt, firstMessage, voiceId });
      saveEnv({ AGENT_ID: agentId });
      console.log(`Created the interview agent and saved it to .env: AGENT_ID=${agentId}`);
    }

    if (!process.env.ANTHROPIC_API_KEY?.trim()) {
      console.log("\nNo ANTHROPIC_API_KEY in .env. The interview and report card work without it, the rewrite of your weakest answer doesn't.");
    }
    console.log(`\nAll set. Start the app with: npm run dev`);
  } finally {
    rl.close();
  }
}

main().catch((e: Error) => {
  console.error(`\nSetup stopped: ${e.message}`);
  process.exit(1);
});
