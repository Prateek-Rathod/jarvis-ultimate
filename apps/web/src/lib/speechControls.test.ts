import { describe, expect, it, vi } from "vitest";
import {
  applySpeechOptions,
  cancelSpeech,
  resolveSpeechOptions,
  shouldSpeakResponse,
  unlockSpeechSynthesis,
  waitForSpeechVoices,
} from "./speechControls";

function voice(name: string, lang: string, isDefault = false): SpeechSynthesisVoice {
  return {
    name,
    lang,
    default: isDefault,
    localService: true,
    voiceURI: name,
  };
}

describe("speech controls", () => {
  it("uses the selected voice, rate, and pitch", () => {
    const selected = voice("Selected voice", "en-GB");
    const options = resolveSpeechOptions(
      { speechVoice: selected.name, speechRate: 1.25, speechPitch: 0.9 },
      [voice("Other voice", "en-US"), selected],
      "en-US",
    );
    const utterance = { voice: null as SpeechSynthesisVoice | null, rate: 1, pitch: 1 };
    applySpeechOptions(utterance, options);

    expect(utterance).toEqual({ voice: selected, rate: 1.25, pitch: 0.9 });
  });

  it("falls back to a matching locale when the stored voice is unavailable", () => {
    const fallback = voice("British English", "en-GB");
    expect(
      resolveSpeechOptions(
        { speechVoice: "No longer installed", speechRate: 1, speechPitch: 1 },
        [fallback, voice("French", "fr-FR")],
        "en-US",
      ).voice,
    ).toBe(fallback);
  });

  it("does not auto-speak when disabled, outside voice mode, or without a response", () => {
    expect(shouldSpeakResponse(false, true, "answer")).toBe(false);
    expect(shouldSpeakResponse(true, false, "answer")).toBe(false);
    expect(shouldSpeakResponse(true, true, "  ")).toBe(false);
    expect(shouldSpeakResponse(true, true, "answer")).toBe(true);
  });

  it("cancels any active speech when asked", () => {
    const cancel = vi.fn();
    cancelSpeech({ cancel });
    cancelSpeech(undefined);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("unlocks browser speech synthesis during the user gesture", () => {
    const synthesis = {
      cancel: vi.fn(),
      resume: vi.fn(),
      speak: vi.fn(),
    };
    const utterance = {
      lang: "",
      volume: 1,
    } as SpeechSynthesisUtterance;

    unlockSpeechSynthesis(synthesis, () => utterance, "en-IN");

    expect(synthesis.cancel).toHaveBeenCalledTimes(2);
    expect(synthesis.resume).toHaveBeenCalledOnce();
    expect(synthesis.speak).toHaveBeenCalledWith(utterance);
    expect(utterance.lang).toBe("en-IN");
    expect(utterance.volume).toBe(0);
  });

  it("waits for voiceschanged when the browser initially returns no voices", async () => {
    const events = new EventTarget();
    const synthesis = {
      getVoices: vi
        .fn()
        .mockReturnValueOnce([])
        .mockReturnValueOnce([voice("Indian English", "en-IN")]),
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    };
    const result = waitForSpeechVoices(synthesis, 50);
    events.dispatchEvent(new Event("voiceschanged"));
    await expect(result).resolves.toEqual([voice("Indian English", "en-IN")]);
  });

  it("falls back to the available voice list after the loading timeout", async () => {
    const removeEventListener = vi.fn();
    const synthesis = {
      getVoices: vi.fn(() => []),
      addEventListener: vi.fn(),
      removeEventListener,
    };

    await expect(waitForSpeechVoices(synthesis, 0)).resolves.toEqual([]);
    expect(removeEventListener).toHaveBeenCalledWith("voiceschanged", expect.any(Function));
  });
});
