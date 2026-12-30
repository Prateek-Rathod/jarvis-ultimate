export interface SpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}

export interface SpeechRecognitionEvent extends Event {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResult>;
}

export interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string;
}

export interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

export function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionLike) | undefined {
  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

export function getSpeechRecognitionErrorMessage(error: string): string {
  if (error === "network") {
    return "Speech recognition is unavailable right now. Type a command below or try listening again.";
  }
  if (error === "not-allowed" || error === "service-not-allowed") {
    return "Browser speech recognition access was denied. Check browser speech settings, then try again.";
  }
  if (error === "no-speech") {
    return "I didn’t hear anything. Tap the microphone and try again.";
  }
  return `Speech recognition failed (${error}). Check your microphone and try again.`;
}

export function shouldRetrySpeechRecognition(attempt: number): boolean {
  return Number.isInteger(attempt) && attempt > 0 && attempt <= 5;
}

export function getSpeechRecognitionRetryDelay(attempt: number): number {
  return Math.min(450 * 2 ** Math.max(attempt - 1, 0), 8_000);
}
