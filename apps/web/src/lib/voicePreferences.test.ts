import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_VOICE_PREFERENCES,
  readAgentVoicePreferences,
  saveAgentVoicePreferences,
} from "./voicePreferences";

describe("Agent Mode voice preferences", () => {
  it("uses safe defaults and persists supported voice controls", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };

    expect(readAgentVoicePreferences(storage)).toEqual(DEFAULT_AGENT_VOICE_PREFERENCES);
    const preferences = {
      continuousConversationEnabled: false,
      wakeWordEnabled: true,
      spokenResponsesEnabled: false,
      wakePhrase: "Okay Jarvis" as const,
    };
    saveAgentVoicePreferences(preferences, storage);
    expect(readAgentVoicePreferences(storage)).toEqual(preferences);
  });

  it("falls back safely when stored voice settings are malformed", () => {
    const storage = {
      getItem: () => "{broken",
    };
    expect(readAgentVoicePreferences(storage)).toEqual(DEFAULT_AGENT_VOICE_PREFERENCES);
  });
});
