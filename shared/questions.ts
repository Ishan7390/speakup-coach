// The five main questions the interview agent asks, in order.
// agent/system-prompt.md lists the same five; keep them in step.
export const QUESTIONS = [
  "Tell me about yourself.",
  "Why should we hire you?",
  "Tell me about a time something went wrong, and what you did about it.",
  "What is your biggest weakness?",
  "Where do you see yourself in five years?",
] as const;

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  first: 1,
  "1": 1,
  two: 2,
  second: 2,
  "2": 2,
  three: 3,
  third: 3,
  "3": 3,
  four: 4,
  fourth: 4,
  "4": 4,
  five: 5,
  fifth: 5,
  "5": 5,
};

/**
 * The agent opens every main question with "Question one", "Question two"...
 * Returns that number, or null for a follow-up or any other line.
 */
export function questionNumber(line: string): number | null {
  const m = line.toLowerCase().match(/\bquestion\s+(?:number\s+)?(one|two|three|four|five|first|second|third|fourth|fifth|[1-5])\b/);
  if (!m) return null;
  return NUMBER_WORDS[m[1]] ?? null;
}

/** The closing line ends the interview: words after it are not scored. */
export function isClosingLine(line: string): boolean {
  return /\bend of (the|this|our) interview\b|\breport card is on its way\b/i.test(line);
}

/** "Question two. Why should we hire you?" -> "Why should we hire you?" */
export function stripQuestionLabel(line: string): string {
  const rest = line
    .replace(/^.*?\bquestion\s+(?:number\s+)?(one|two|three|four|five|first|second|third|fourth|fifth|[1-5])\b[\s.:,!-]*/i, "")
    .trim();
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
