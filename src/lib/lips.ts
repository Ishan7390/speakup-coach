// Turns the sound of a voice into a mouth shape, many times a second.
//
// Speech sounds differ in where their energy sits: "ah" is loud around 700 to 1200 Hz,
// "ee" adds a strong band near 2300 Hz, "s" and "sh" live above 3500 Hz, and "oo" is
// mostly below 500 Hz. That is enough to choose between a handful of drawn mouths.

export type Mouth = "rest" | "mid" | "ah" | "ee" | "oh" | "oo";

export interface Sound {
  /** Loudness per band, 0 to 255. */
  bins: Uint8Array;
  firstHz: number;
  hzPerBin: number;
}

function band({ bins, firstHz, hzPerBin }: Sound, from: number, to: number): number {
  const a = Math.max(0, Math.floor((from - firstHz) / hzPerBin));
  const b = Math.min(bins.length, Math.ceil((to - firstHz) / hzPerBin));
  let sum = 0;
  for (let i = a; i < b; i++) sum += bins[i];
  return b > a ? sum / (b - a) / 255 : 0;
}

/** A mouth holds a shape for at least this long, so it doesn't flicker. */
const HOLD_MS = 70;

export function lipReader() {
  let peak = 0.35; // the loudest this voice has been lately, so quiet and loud voices both work
  let shape: Mouth = "rest";
  let since = 0;

  return function read(sound: Sound, now: number): Mouth {
    const low = band(sound, 150, 500);
    const open = band(sound, 600, 1300);
    const front = band(sound, 1800, 2800);
    const hiss = band(sound, 3500, 7500);
    const loud = Math.max(low, open, front * 0.9, hiss);
    peak = Math.max(0.35, loud, peak * 0.9985);
    const v = loud / peak;

    let next: Mouth;
    if (v < 0.5) next = "rest";
    else if (hiss > open && hiss > low * 0.8) next = "ee";
    else if (open > low * 0.86 && v > 0.75) next = "ah";
    else if (front > open * 0.96) next = "ee";
    else if (open < low * 0.52) next = "oo";
    else if (front < open * 0.72) next = "oh";
    else next = "mid";

    if (next !== shape && now - since >= HOLD_MS) {
      shape = next;
      since = now;
    }
    return shape;
  };
}
