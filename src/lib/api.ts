import type { CoachTurn, Health, Session, SessionSummary, Window } from "../../shared/types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || `Request failed (${res.status})`);
  return body as T;
}

const json = (method: string, data?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: data === undefined ? undefined : JSON.stringify(data),
});

export const api = {
  health: () => req<Health>("/health"),
  token: () => req<{ token: string; agentId: string }>("/conversation-token"),
  sessions: () => req<SessionSummary[]>("/sessions"),
  session: (id: string) => req<Session>(`/sessions/${id}`),
  remove: (id: string) => req<{ ok: true }>(`/sessions/${id}`, { method: "DELETE" }),
  create: (data: {
    name: string;
    role: string;
    durationSeconds: number;
    conversationId: string | null;
    turns: CoachTurn[];
    coachWindows: Window[];
  }) => req<Session>("/sessions", json("POST", data)),
  upload: (id: string, audio: Blob) =>
    req<Session>(`/sessions/${id}/audio`, { method: "PUT", headers: { "Content-Type": audio.type || "audio/webm" }, body: audio }),
  transcribe: (id: string) => req<Session>(`/sessions/${id}/transcribe`, { method: "POST" }),
  rewrite: (id: string) => req<Session>(`/sessions/${id}/rewrite`, { method: "POST" }),
  speak: (id: string) => req<Session>(`/sessions/${id}/speak`, { method: "POST" }),
  fileUrl: (id: string, file: string) => `/api/sessions/${id}/files/${file}`,
};
