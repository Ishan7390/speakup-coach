import { useEffect, useRef } from "react";
import type { Call } from "../lib/call";
import { lipReader, type Mouth } from "../lib/lips";
import rest from "../assets/interviewer/rest.jpg";
import mid from "../assets/interviewer/mid.png";
import ah from "../assets/interviewer/ah.png";
import ee from "../assets/interviewer/ee.png";
import oh from "../assets/interviewer/oh.png";
import oo from "../assets/interviewer/oo.png";
import blink from "../assets/interviewer/blink.png";
import where from "../assets/interviewer/where.json";

// The interviewer is one still photo (an AI-generated person, not a real one) plus small
// cut-outs of his mouth in different shapes. While the coach talks, the cut-out that fits
// the sound is laid over the photo. A blink now and then keeps him from looking frozen.
const FRAMES = { rest, mid, ah, ee, oh, oo, blink };

/** How long one mouth shape takes to melt into the next. */
const MELT_MS = 60;
const BLINK_MS = 130;

export function Interviewer({ call, speaking }: { call: React.RefObject<Call | null>; speaking: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const talking = useRef(speaking);
  talking.current = speaking;

  useEffect(() => {
    const g = canvas.current!.getContext("2d")!;
    const read = lipReader();
    const img = {} as Record<keyof typeof FRAMES, HTMLImageElement>;
    let raf = 0;
    let stopped = false;
    let from: Mouth = "rest";
    let to: Mouth = "rest";
    let changed = 0;
    let nextBlink = performance.now() + 2500;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const c = call.current;
      const shape = c && talking.current ? read(c.sound(), now) : "rest";
      if (shape !== to) {
        from = to;
        to = shape;
        changed = now;
      }
      if (now > nextBlink + BLINK_MS) nextBlink = now + 2200 + Math.random() * 3800;

      const melt = Math.min(1, (now - changed) / MELT_MS);
      g.globalAlpha = 1;
      g.drawImage(img.rest, 0, 0, where.width, where.height);
      if (from !== "rest" && melt < 1) {
        // Going back to rest fades the old mouth out; otherwise it stays under the new one.
        g.globalAlpha = to === "rest" ? 1 - melt : 1;
        g.drawImage(img[from], where.mouth.x, where.mouth.y);
      }
      if (to !== "rest") {
        g.globalAlpha = melt;
        g.drawImage(img[to], where.mouth.x, where.mouth.y);
      }
      if (now > nextBlink) {
        g.globalAlpha = Math.sin((Math.min(BLINK_MS, now - nextBlink) / BLINK_MS) * Math.PI);
        g.drawImage(img.blink, where.eyes.x, where.eyes.y);
      }
    };

    void Promise.all(
      (Object.keys(FRAMES) as (keyof typeof FRAMES)[]).map((k) => {
        img[k] = new Image();
        img[k].src = FRAMES[k];
        return img[k].decode();
      }),
    ).then(() => {
      if (!stopped) raf = requestAnimationFrame(draw);
    });
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
    };
  }, [call]);

  return <canvas ref={canvas} className="face" width={where.width} height={where.height} role="img" aria-label="The interviewer, looking at you" />;
}
