import { useCallback, useEffect, useRef, useState } from "react";
import { activeIndex, loadBuffer, playSlice, type Playback } from "./player";

export interface Part {
  /** Which block on the page is playing (its words light up). */
  key: string;
  url: string;
  from: number;
  to: number;
  /** Timed words, in the file's own timeline, for the highlighter. */
  words: { start: number; end: number }[];
}

/**
 * One player for the whole page: starting something stops whatever was playing.
 * Re-renders only when the highlighted word changes, not on every frame.
 */
export function usePlayer() {
  const [now, setNow] = useState<{ key: string | null; idx: number }>({ key: null, idx: -1 });
  const [error, setError] = useState<string | null>(null);
  const current = useRef<Playback | null>(null);
  const run = useRef(0);

  const stop = useCallback(() => {
    run.current++;
    current.current?.stop();
    current.current = null;
    setNow({ key: null, idx: -1 });
  }, []);

  const play = useCallback(
    async (parts: Part[], gap = 0.6) => {
      stop();
      const mine = run.current;
      setError(null);
      try {
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          setNow({ key: part.key, idx: -1 });
          const buffer = await loadBuffer(part.url);
          if (mine !== run.current) return;
          let last = -2;
          const playback = playSlice(buffer, part.from, part.to, (t) => {
            const idx = activeIndex(part.words, t);
            if (idx !== last) {
              last = idx;
              setNow({ key: part.key, idx });
            }
          });
          current.current = playback;
          await playback.done;
          if (mine !== run.current) return;
          if (p < parts.length - 1) await new Promise((r) => setTimeout(r, gap * 1000));
          if (mine !== run.current) return;
        }
      } catch (e) {
        if (mine === run.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (mine === run.current) {
          current.current = null;
          setNow({ key: null, idx: -1 });
        }
      }
    },
    [stop],
  );

  useEffect(() => stop, [stop]);

  return { playing: now.key, idx: now.idx, error, play, stop };
}
