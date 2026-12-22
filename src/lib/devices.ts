import { useCallback, useEffect, useRef, useState } from "react";

const MIC: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
const CAMERA: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" };

const stopAll = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());

/** Your microphone and camera, open from the moment you reach the call until you leave it. */
export function useDevices() {
  const [mic, setMic] = useState<MediaStream | null>(null);
  const [cam, setCam] = useState<MediaStream | null>(null);
  const [asking, setAsking] = useState(true);
  const [micError, setMicError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const open = useRef<{ mic: MediaStream | null; cam: MediaStream | null }>({ mic: null, cam: null });
  const visit = useRef(0);

  const request = useCallback(async () => {
    const me = ++visit.current;
    setAsking(true);
    setMicError(null);
    let got: MediaStream | null = null;
    try {
      got = await navigator.mediaDevices.getUserMedia({ audio: MIC, video: CAMERA });
    } catch {
      // No camera, or camera blocked: the interview only needs the microphone.
      try {
        got = await navigator.mediaDevices.getUserMedia({ audio: MIC });
      } catch (e) {
        if (me !== visit.current) return;
        const name = e instanceof DOMException ? e.name : "";
        setMicError(
          name === "NotAllowedError"
            ? "Your browser blocked the microphone. Allow it from the address bar, then try again."
            : name === "NotFoundError"
              ? "No microphone found. Plug one in, then try again."
              : "Your microphone couldn't be opened. Close any other app using it, then try again.",
        );
        setAsking(false);
        return;
      }
    }
    if (me !== visit.current) return stopAll(got);
    stopAll(open.current.mic);
    stopAll(open.current.cam);
    open.current.mic = new MediaStream(got.getAudioTracks());
    open.current.cam = got.getVideoTracks().length ? new MediaStream(got.getVideoTracks()) : null;
    setMic(open.current.mic);
    setCam(open.current.cam);
    setMuted(false);
    setAsking(false);
  }, []);

  useEffect(() => {
    void request();
    return () => {
      visit.current++;
      stopAll(open.current.mic);
      stopAll(open.current.cam);
      open.current = { mic: null, cam: null };
    };
  }, [request]);

  /** Turning the camera off really switches it off, so its light goes out. */
  const toggleCam = useCallback(async () => {
    if (open.current.cam) {
      stopAll(open.current.cam);
      open.current.cam = null;
      setCam(null);
      return;
    }
    const me = visit.current;
    try {
      const got = await navigator.mediaDevices.getUserMedia({ video: CAMERA });
      if (me !== visit.current || open.current.cam) return stopAll(got);
      open.current.cam = got;
      setCam(got);
    } catch {
      setCam(null);
    }
  }, []);

  /** Muting silences the recording too, so a word to someone else in the room isn't scored. */
  const toggleMute = useCallback(() => {
    const track = open.current.mic?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  }, []);

  return { mic, cam, asking, micError, muted, request, toggleCam, toggleMute };
}

/** Reads how loud a stream is right now, 0 to 1. */
export function levelReader(stream: MediaStream): { read(): number; close(): void } {
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  // Browsers keep audio paused until the first click on a page.
  const wake = () => void ctx.resume();
  window.addEventListener("pointerdown", wake);
  return {
    read() {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      return Math.min(1, Math.sqrt(sum / buf.length) * 5);
    },
    close() {
      window.removeEventListener("pointerdown", wake);
      void ctx.close();
    },
  };
}
