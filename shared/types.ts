// Types shared by the server, the browser app and the CLI scripts.

/** One entry of ElevenLabs Scribe's `words` array. */
export interface ScribeWord {
  text: string;
  type: "word" | "spacing" | "audio_event";
  start: number | null;
  end: number | null;
  logprob?: number;
  speaker_id?: string | null;
}

/** What Scribe returns for a single-channel file (the fields we use). */
export interface ScribeTranscript {
  language_code?: string;
  text: string;
  words: ScribeWord[];
  audio_duration_secs?: number;
}

/** A line the coach said, stamped with seconds since the recording started. */
export interface CoachTurn {
  t: number;
  text: string;
}

/** A stretch of time (seconds since recording start) when the coach was talking. */
export type Window = [number, number];

/** A transcribed word after scoring. */
export interface MarkedWord {
  text: string;
  start: number;
  end: number;
  /** The filler this word belongs to ("um", "like", "you know"...), if any. */
  filler?: string;
  /** Silence before this word inside an answer, when it counts as a long pause. */
  pauseBefore?: number;
}

export interface AnswerReport {
  /** 1-based main question number, or the coach-turn number when the agent gave no numbers. */
  index: number;
  question: string;
  followUps: string[];
  start: number;
  end: number;
  words: MarkedWord[];
  wordCount: number;
  speakingSeconds: number;
  wpm: number;
  fillerCount: number;
  fillersPer100: number;
  longPauses: number;
  penalty: number;
  reasons: string[];
}

export interface Pause {
  at: number;
  seconds: number;
  answer: number;
}

export interface ReportCard {
  wordCount: number;
  speakingSeconds: number;
  wpm: number;
  fillerCount: number;
  fillers: Record<string, number>;
  longPauses: Pause[];
  longestPause: number;
  answers: AnswerReport[];
  /** Index into `answers` of the weakest answer, or -1 when nothing was said. */
  weakest: number;
  settings: { pauseSeconds: number; paceLow: number; paceHigh: number };
}

export interface Rewrite {
  text: string;
  changes: string[];
  model: string;
  createdAt: string;
}

export interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

export interface ImprovedAudio {
  file: string;
  voiceId: string;
  model: string;
  alignment: Alignment | null;
  createdAt: string;
}

export type SessionStatus = "recorded" | "transcribing" | "scored" | "failed";

export interface Session {
  id: string;
  name: string;
  role: string;
  createdAt: string;
  durationSeconds: number;
  conversationId: string | null;
  audioFile: string | null;
  audioMime: string | null;
  turns: CoachTurn[];
  coachWindows: Window[];
  status: SessionStatus;
  error?: string;
  sttModel?: string;
  transcript?: ScribeTranscript;
  report?: ReportCard;
  rewrite?: Rewrite;
  improved?: ImprovedAudio;
  /** True for the sample sessions made by `npm run seed:demo`. */
  sample?: boolean;
}

/** The list view of a session. */
export interface SessionSummary {
  id: string;
  name: string;
  role: string;
  createdAt: string;
  status: SessionStatus;
  durationSeconds: number;
  fillerCount: number | null;
  wpm: number | null;
  longPauses: number | null;
  sample?: boolean;
}

export interface Health {
  elevenlabsKey: boolean;
  agentId: string | null;
  coachVoice: "env" | "agent" | null;
  claude: boolean;
  sttModel: string;
  ttsModel: string;
}
