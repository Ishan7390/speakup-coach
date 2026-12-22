// Records the candidate's microphone for the whole interview, separately from the
// agent's own audio pipeline. Scribe gets this file: your voice, your ums.

export interface Recording {
  blob: Blob;
  seconds: number;
}

const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

export class MicRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  /** performance.now() when recording began: every coach timestamp is measured from here. */
  startedAt = 0;

  /** The microphone belongs to the call screen, which opens it and closes it. */
  async start(mic: MediaStream): Promise<void> {
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    this.recorder = new MediaRecorder(mic, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined);
    this.chunks = [];
    this.recorder.ondataavailable = (e) => {
      if (e.data.size) this.chunks.push(e.data);
    };
    // The recorder only starts once sound arrives, so a dead microphone would wait forever.
    await new Promise<void>((resolve, reject) => {
      const giveUp = setTimeout(
        () => reject(new Error("Your microphone isn't sending any sound. Check that it's plugged in and chosen in your system settings, then try again.")),
        6000,
      );
      this.recorder!.onstart = () => {
        clearTimeout(giveUp);
        resolve();
      };
      this.recorder!.start(1000);
    });
    this.startedAt = performance.now();
  }

  /** Seconds since recording began. */
  now(): number {
    return this.startedAt ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  async stop(): Promise<Recording> {
    const seconds = this.now();
    const rec = this.recorder;
    if (rec && rec.state !== "inactive") {
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        rec.stop();
      });
    }
    const type = rec?.mimeType || "audio/webm";
    return { blob: new Blob(this.chunks, { type: type.split(";")[0] }), seconds };
  }

  cancel() {
    if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
  }
}
