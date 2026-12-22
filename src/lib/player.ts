// Plays a slice of an audio file through Web Audio and reports the playhead,
// so the page can light up each word as it is spoken. Web Audio is used instead
// of <audio> because browser-recorded WebM files often cannot seek precisely.

import type { Alignment } from "../../shared/types";

let ctx: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer>>();

function audio(): AudioContext {
  ctx ??= new AudioContext();
  return ctx;
}

export function loadBuffer(url: string): Promise<AudioBuffer> {
  let p = buffers.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load audio (${r.status})`);
        return r.arrayBuffer();
      })
      .then((data) => audio().decodeAudioData(data));
    p.catch(() => buffers.delete(url));
    buffers.set(url, p);
  }
  return p;
}

export interface Playback {
  /** Resolves when the slice finishes or is stopped. */
  done: Promise<void>;
  stop: () => void;
}

/**
 * Plays `buffer` from `from` to `to` seconds. `onTime` gets the position in the
 * file's own timeline (so word timestamps line up) on every animation frame.
 */
export function playSlice(buffer: AudioBuffer, from: number, to: number, onTime: (t: number) => void): Playback {
  const ac = audio();
  if (ac.state === "suspended") void ac.resume();
  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.connect(ac.destination);
  const start = Math.max(0, from);
  const length = Math.max(0.05, Math.min(buffer.duration, to) - start);
  const t0 = ac.currentTime + 0.05;
  src.start(t0, start, length);

  let raf = 0;
  let stopped = false;
  const tick = () => {
    onTime(start + Math.max(0, ac.currentTime - t0));
    if (!stopped) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  const done = new Promise<void>((resolve) => {
    src.onended = () => {
      stopped = true;
      cancelAnimationFrame(raf);
      resolve();
    };
  });
  return {
    done,
    stop: () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}

export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

/** Turns ElevenLabs' per-character timings into words. */
export function wordsFromAlignment(a: Alignment | null, text: string): TimedWord[] {
  if (!a) return text.split(/\s+/).filter(Boolean).map((w) => ({ text: w, start: -1, end: -1 }));
  const out: TimedWord[] = [];
  let cur: TimedWord | null = null;
  a.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (cur) out.push(cur);
      cur = null;
      return;
    }
    if (!cur) cur = { text: "", start: a.character_start_times_seconds[i], end: a.character_end_times_seconds[i] };
    cur.text += ch;
    cur.end = a.character_end_times_seconds[i];
  });
  if (cur) out.push(cur);
  return out;
}

/** Index of the word being spoken at `t`, or the last one already said. */
export function activeIndex(words: { start: number; end: number }[], t: number): number {
  let idx = -1;
  for (let i = 0; i < words.length; i++) {
    if (words[i].start <= t + 0.02) idx = i;
    else break;
  }
  return idx;
}
