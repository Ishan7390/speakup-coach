// Claude rewrites the weakest answer the way a prepared candidate would say it.

import Anthropic from "@anthropic-ai/sdk";
import { env } from "./env.js";
import type { AnswerReport, Rewrite } from "../shared/types.js";

let client: Anthropic | null = null;

/** The zero-argument client reads ANTHROPIC_API_KEY, or the `ant auth login` profile. */
export function claude(): Anthropic {
  // An empty ANTHROPIC_API_KEY= line in .env would hide an `ant auth login` sign-in.
  for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) {
    if (process.env[name] !== undefined && !process.env[name]?.trim()) delete process.env[name];
  }
  client ??= new Anthropic();
  return client;
}


const SYSTEM = `You coach people for job interviews. You get one answer a candidate gave out loud in a mock interview, transcribed word for word, and you rewrite it the way a calm, well-prepared version of the same person would say it.

How to rewrite:
- Keep their facts: the same experiences, names, numbers, places and opinions. Never invent an achievement, a metric, an employer or a story they did not tell.
- If the answer is thin, make it stronger with structure, not new facts: lead with the point, back it with the example they gave, end with why it matters for the role.
- Write for the ear: first person, short sentences, contractions are fine. It should sound like a person talking, not an essay.
- No filler words (um, uh, like, basically, actually, you know, I mean), no stage directions, no markdown.
- 90 to 140 words, about 45 seconds spoken.

Also list two to four short notes on what you changed, each under twelve words, written to the candidate ("Led with your strongest point").`;

const SCHEMA = {
  type: "object",
  properties: {
    rewrite: { type: "string", description: "The improved answer, plain text, ready to be read aloud." },
    changes: { type: "array", items: { type: "string" }, description: "Two to four short notes on what changed." },
  },
  required: ["rewrite", "changes"],
  additionalProperties: false,
} as const;

export async function rewriteAnswer(answer: AnswerReport, role: string): Promise<Rewrite> {
  const spoken = answer.words.map((w) => w.text).join(" ");
  const prompt = [
    role ? `Role they are interviewing for: ${role}` : "Role: not given (a general entry-level interview).",
    `Question: ${answer.question}`,
    answer.followUps.length ? `Follow-up the interviewer asked: ${answer.followUps.join(" / ")}` : "",
    `What the report card flagged: ${answer.reasons.join("; ")}`,
    "",
    "Their answer, word for word (the main answer and the follow-up answer run together):",
    spoken,
  ]
    .filter((l) => l !== "")
    .join("\n");

  const response = await claude().beta.messages.create({
    model: env.claudeModel,
    max_tokens: 16000,
    // If a safety classifier ever declines, the API re-runs the request on a fallback model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: "user", content: prompt }],
  });

  if (response.stop_reason === "refusal") throw new Error("Claude declined to rewrite this answer.");
  if (response.stop_reason === "max_tokens") throw new Error("Claude ran out of room before finishing the rewrite.");

  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let parsed: { rewrite?: unknown; changes?: unknown };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Claude's reply was not the JSON the app asked for.");
  }
  if (typeof parsed.rewrite !== "string" || !parsed.rewrite.trim()) throw new Error("Claude returned an empty rewrite.");
  const changes = Array.isArray(parsed.changes) ? parsed.changes.filter((c): c is string => typeof c === "string") : [];

  return { text: parsed.rewrite.trim(), changes, model: response.model, createdAt: new Date().toISOString() };
}
