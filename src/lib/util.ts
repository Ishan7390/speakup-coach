import { useEffect, useState } from "react";
import type { CoachTurn, Window } from "../../shared/types";

// --- Formatting ---------------------------------------------------------------

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function stamp(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}`;
}

export function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function dayTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export const spell = (n: number) => NUMBER_WORDS[n] ?? String(n);

// --- Routing (hash based, no dependency) -----------------------------------------

export function useRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => {
      setParts(read());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return parts;
}

export function go(path: string) {
  window.location.hash = path.startsWith("/") ? path : `/${path}`;
}

// --- Hand-off from the interview room to the processing screen --------------------

export interface FinishedInterview {
  name: string;
  role: string;
  blob: Blob;
  seconds: number;
  conversationId: string | null;
  turns: CoachTurn[];
  coachWindows: Window[];
}

let pending: FinishedInterview | null = null;

export const handoff = {
  put(i: FinishedInterview) {
    pending = i;
  },
  take(): FinishedInterview | null {
    const p = pending;
    pending = null;
    return p;
  },
};

// --- Who is interviewing (remembered for round 2) ----------------------------------

export const candidate = {
  get(): { name: string; role: string } {
    try {
      return JSON.parse(localStorage.getItem("speakup.candidate") || "") as { name: string; role: string };
    } catch {
      return { name: "", role: "" };
    }
  },
  set(v: { name: string; role: string }) {
    localStorage.setItem("speakup.candidate", JSON.stringify(v));
  },
};

// --- Rounds: every interview by the same name, oldest first, is round 1, 2, 3... ---


const who = (name: string) => name.trim().toLowerCase() || "(no name)";

export function numberRounds<T extends { id: string; name: string; createdAt: string }>(sessions: T[]): Map<string, number> {
  const byName = new Map<string, T[]>();
  for (const s of sessions) byName.set(who(s.name), [...(byName.get(who(s.name)) ?? []), s]);
  const out = new Map<string, number>();
  for (const list of byName.values()) {
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).forEach((s, i) => out.set(s.id, i + 1));
  }
  return out;
}

/** The round just before this one by the same person, if any. */
export function previousRound<T extends { id: string; name: string; createdAt: string }>(sessions: T[], id: string): T | null {
  const me = sessions.find((s) => s.id === id);
  if (!me) return null;
  const earlier = sessions
    .filter((s) => who(s.name) === who(me.name) && s.createdAt < me.createdAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return earlier[0] ?? null;
}
