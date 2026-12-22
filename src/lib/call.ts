// The live call with the interview agent, over WebRTC.

import { Conversation, type VoiceConversation } from "@elevenlabs/client";
import type { Sound } from "./lips";

export interface CallEvents {
  /** The coach can hear you. */
  onLive(): void;
  onSpeaking(on: boolean): void;
  /** A line the coach says. The same id again means a corrected version of that line. */
  onLine(text: string, id: string | null): void;
  /** The coach hung up, or the line dropped. */
  onEnd(problem: string | null): void;
}

export interface Call {
  conversationId(): string | null;
  setMuted(muted: boolean): void;
  /** Quiet background facts for the coach, such as your name. */
  tell(text: string): void;
  /** The coach's voice at this instant. Drives the interviewer's lips. */
  sound(): Sound;
  hangUp(): void;
}

export async function placeCall(token: string, on: CallEvents): Promise<Call> {
  let id: string | null = null;
  let over = false;
  const c = (await Conversation.startSession({
    conversationToken: token,
    connectionType: "webrtc",
    onConnect: ({ conversationId }) => {
      id = conversationId;
      on.onLive();
    },
    onModeChange: ({ mode }) => on.onSpeaking(mode === "speaking"),
    onMessage: (m) => {
      if (m.role === "agent" && m.message.trim()) on.onLine(m.message, m.response_id ?? null);
    },
    onDisconnect: (d) => {
      if (!over) on.onEnd(d.reason === "error" ? d.message : null);
      over = true;
    },
  })) as VoiceConversation;
  const ear = listenTo(c);
  return {
    conversationId: () => id,
    setMuted: (m) => c.setMicMuted(m),
    tell: (text) => c.sendContextualUpdate(text),
    sound: () => ear.listen(),
    hangUp: () => {
      over = true;
      ear.close();
      void c.endSession();
    },
  };
}

/**
 * The library's own sound meter is smoothed for volume bars, which is too slow for lips:
 * the mouth would never close between words. So this listens to the coach's audio track
 * directly, and falls back to the library's meter if the track can't be reached.
 */
function listenTo(c: VoiceConversation) {
  type Track = { kind: string; track?: { mediaStreamTrack: MediaStreamTrack } };
  type Inside = { connection?: { getRoom?(): { remoteParticipants: Map<string, { trackPublications: Map<string, Track> }> } } };
  let ctx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let heard: MediaStreamTrack | null = null;
  let bins = new Uint8Array(0);

  const findTrack = () => {
    for (const person of (c as unknown as Inside).connection?.getRoom?.().remoteParticipants.values() ?? [])
      for (const t of person.trackPublications.values()) if (t.kind === "audio" && t.track) return t.track.mediaStreamTrack;
    return null;
  };

  return {
    listen(): Sound {
      const track = findTrack();
      if (track && track !== heard) {
        void ctx?.close();
        heard = track;
        ctx = new AudioContext();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.3;
        ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
        bins = new Uint8Array(analyser.frequencyBinCount);
      }
      if (analyser && ctx) {
        analyser.getByteFrequencyData(bins);
        return { bins, firstHz: 0, hzPerBin: ctx.sampleRate / analyser.fftSize };
      }
      const b = c.getOutputByteFrequencyData();
      return { bins: b, firstHz: 100, hzPerBin: 7900 / b.length };
    },
    close: () => void ctx?.close(),
  };
}
