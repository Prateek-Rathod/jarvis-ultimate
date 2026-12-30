import { DEFAULT_WAKE_PHRASE, WAKE_PHRASE_OPTIONS, type WakePhrase } from "./wakeWord";

export interface AgentVoicePreferences {
  continuousConversationEnabled: boolean;
  wakeWordEnabled: boolean;
  spokenResponsesEnabled: boolean;
  wakePhrase: WakePhrase;
}

export const DEFAULT_AGENT_VOICE_PREFERENCES: AgentVoicePreferences = {
  continuousConversationEnabled: true,
  wakeWordEnabled: true,
  spokenResponsesEnabled: true,
  wakePhrase: DEFAULT_WAKE_PHRASE,
};

const storageKey = "jarvis.agent-voice-preferences";

export function readAgentVoicePreferences(
  storage?: Pick<Storage, "getItem">,
): AgentVoicePreferences {
  try {
    const stored = (storage ?? window.localStorage).getItem(storageKey);
    if (!stored) return DEFAULT_AGENT_VOICE_PREFERENCES;
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_AGENT_VOICE_PREFERENCES;
    const candidate = parsed as Partial<AgentVoicePreferences>;
    const wakePhrase = WAKE_PHRASE_OPTIONS.find((phrase) => phrase === candidate.wakePhrase);
    if (
      typeof candidate.continuousConversationEnabled !== "boolean" ||
      typeof candidate.wakeWordEnabled !== "boolean" ||
      typeof candidate.spokenResponsesEnabled !== "boolean" ||
      !wakePhrase
    ) {
      return DEFAULT_AGENT_VOICE_PREFERENCES;
    }
    return {
      continuousConversationEnabled: candidate.continuousConversationEnabled,
      wakeWordEnabled: candidate.wakeWordEnabled,
      spokenResponsesEnabled: candidate.spokenResponsesEnabled,
      wakePhrase,
    };
  } catch {
    return DEFAULT_AGENT_VOICE_PREFERENCES;
  }
}

export function saveAgentVoicePreferences(
  preferences: AgentVoicePreferences,
  storage?: Pick<Storage, "setItem">,
): void {
  (storage ?? window.localStorage).setItem(storageKey, JSON.stringify(preferences));
}
