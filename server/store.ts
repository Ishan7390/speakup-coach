// Sessions live on disk: data/sessions/<id>/session.json plus the recording and the improved answer's audio.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT } from "./env.js";
import type { Session, SessionSummary } from "../shared/types.js";

export const SESSIONS = path.join(ROOT, "data", "sessions");

const ID = /^[a-z0-9-]{6,64}$/;

export function sessionDir(id: string): string {
  if (!ID.test(id)) throw Object.assign(new Error("Bad session id"), { status: 400 });
  return path.join(SESSIONS, id);
}

export function newId(): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  return `${stamp}-${crypto.randomBytes(3).toString("hex")}`;
}

export function saveSession(s: Session): Session {
  const dir = sessionDir(s.id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "session.json");
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(s, null, 2));
  fs.renameSync(`${file}.tmp`, file);
  return s;
}

export function loadSession(id: string): Session | null {
  const file = path.join(sessionDir(id), "session.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as Session;
}

export function listSessions(): SessionSummary[] {
  if (!fs.existsSync(SESSIONS)) return [];
  const out: SessionSummary[] = [];
  for (const id of fs.readdirSync(SESSIONS)) {
    if (!ID.test(id)) continue;
    const s = loadSession(id);
    if (!s) continue;
    out.push({
      id: s.id,
      name: s.name,
      role: s.role,
      createdAt: s.createdAt,
      status: s.status,
      durationSeconds: s.durationSeconds,
      fillerCount: s.report?.fillerCount ?? null,
      wpm: s.report?.wpm ?? null,
      longPauses: s.report?.longPauses.length ?? null,
      sample: s.sample,
    });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function deleteSession(id: string) {
  fs.rmSync(sessionDir(id), { recursive: true, force: true });
}
