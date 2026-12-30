import { describe, expect, it } from "vitest";
import {
  detectWakePhrase,
  FinalTranscriptDeduplicator,
  getFinalTranscripts,
  isVoiceStandbyCommand,
  resolveWakeCommand,
} from "./wakeWord";

describe("wake phrase parsing", () => {
  it.each([
    ["Hey JARVIS", "Hey Jarvis"],
    ["Hi Jarvis", "Hi Jarvis"],
    ["Okay JARVIS", "Okay Jarvis"],
  ] as const)("recognizes the selected wake phrase %s", (transcript, wakePhrase) => {
    expect(detectWakePhrase(transcript, wakePhrase)).toEqual({ type: "wake", command: null });
  });

  it("uses Hey Jarvis by default and ignores unselected phrases", () => {
    expect(detectWakePhrase("Hey Jarvis")).toEqual({ type: "wake", command: null });
    expect(detectWakePhrase("Okay Jarvis")).toEqual({ type: "none" });
  });

  it("extracts a command spoken in the same utterance as the wake phrase", () => {
    expect(detectWakePhrase("Hey JARVIS, play Believer by Imagine Dragons")).toEqual({
      type: "wake",
      command: "play Believer by Imagine Dragons",
    });
  });

  it("does not activate when the wake phrase is not at the start of a transcript", () => {
    expect(detectWakePhrase("I told Hey JARVIS to open YouTube")).toEqual({ type: "none" });
  });

  it("joins a wake phrase and command split across final recognition segments", () => {
    expect(resolveWakeCommand(["Hey JARVIS", "play Believer"], false)).toEqual({
      type: "command",
      text: "play Believer",
    });
  });

  it("waits for the command when only the wake phrase has been spoken", () => {
    expect(resolveWakeCommand(["Okay JARVIS"], false, "Okay Jarvis")).toEqual({
      type: "await_command",
    });
    expect(resolveWakeCommand(["Hi Jarvis, open YouTube"], false, "Hi Jarvis")).toEqual({
      type: "command",
      text: "open YouTube",
    });
    expect(resolveWakeCommand(["How are you?"], true)).toEqual({
      type: "command",
      text: "How are you?",
    });
  });

  it.each([
    "Go to sleep, Jarvis.",
    "Hey Jarvis, stop listening.",
    "Stop listening, Jarvis.",
    "Jarvis, deactivate voice mode.",
    "Deactivate voice mode",
  ])("recognizes standby command %s", (command) => {
    expect(isVoiceStandbyCommand(command)).toBe(true);
  });

  it("does not mistake unrelated commands for standby requests", () => {
    expect(isVoiceStandbyCommand("Stop listening to music")).toBe(false);
  });
});

describe("final speech transcripts", () => {
  it("ignores partial results and returns only finalized, non-empty speech", () => {
    expect(
      getFinalTranscripts([
        { transcript: "Hey JARVIS, play", isFinal: false },
        { transcript: "Hey JARVIS, play Believer", isFinal: true },
        { transcript: "  ", isFinal: true },
      ]),
    ).toEqual(["Hey JARVIS, play Believer"]);
  });

  it("suppresses duplicate final recognition events within the retry window", () => {
    const deduplicator = new FinalTranscriptDeduplicator(1_000);
    expect(deduplicator.shouldProcess("Create a task", 10_000)).toBe(true);
    expect(deduplicator.shouldProcess(" create a task. ", 10_500)).toBe(false);
    expect(deduplicator.shouldProcess("Create a task", 11_001)).toBe(true);
  });
});
