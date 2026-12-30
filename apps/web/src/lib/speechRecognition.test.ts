import { describe, expect, it } from "vitest";
import {
  getSpeechRecognitionErrorMessage,
  getSpeechRecognitionRetryDelay,
  shouldRetrySpeechRecognition,
} from "./speechRecognition";

describe("speech recognition errors", () => {
  it("offers the typed-command fallback for network failures", () => {
    expect(getSpeechRecognitionErrorMessage("network")).toContain("Type a command below");
  });

  it("explains permission failures without exposing browser internals", () => {
    expect(getSpeechRecognitionErrorMessage("not-allowed")).toContain("access was denied");
  });

  it("reports unknown recognition errors with their browser error code", () => {
    expect(getSpeechRecognitionErrorMessage("audio-capture")).toContain("audio-capture");
  });

  it("uses bounded exponential backoff and stops after five consecutive failures", () => {
    expect([1, 2, 3, 4, 5].map(getSpeechRecognitionRetryDelay)).toEqual([
      450, 900, 1_800, 3_600, 7_200,
    ]);
    expect(shouldRetrySpeechRecognition(5)).toBe(true);
    expect(shouldRetrySpeechRecognition(6)).toBe(false);
  });
});
