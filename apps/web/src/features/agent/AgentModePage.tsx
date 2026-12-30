import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  Check,
  CircleAlert,
  Clock3,
  ExternalLink,
  LoaderCircle,
  Mic,
  MicOff,
  PhoneOff,
  RotateCw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { apiRequest, ApiError } from "../../lib/api";
import { setAssistantStatus, type AssistantStatus } from "../../lib/assistantStatus";
import { getMicrophoneErrorMessage, monitorMicrophoneActivity } from "../../lib/audioActivity";
import { streamAgentConversation } from "../../lib/agentConversation";
import {
  classifyAgentUtterance,
  getTaskCreationFollowUp,
  getSearchContext,
  isSafeNavigationAddress,
  refineSearchInstruction,
  shouldAutoOpenYouTubePlayback,
  shouldAutoResumeVoiceInput,
  transitionAgentVoiceState,
  type AgentVoiceState,
  type AgentSearchContext,
} from "../../lib/agentVoice";
import { markdownToSpeech } from "../../lib/markdownToSpeech";
import { logVoiceDiagnostic } from "../../lib/voiceDiagnostics";
import { AgentEnergyField } from "./AgentEnergyField";
import {
  applySpeechOptions,
  cancelSpeech,
  resolveSpeechOptions,
  unlockSpeechSynthesis,
  waitForSpeechVoices,
} from "../../lib/speechControls";
import {
  getSpeechRecognitionRetryDelay,
  getSpeechRecognitionConstructor,
  getSpeechRecognitionErrorMessage,
  shouldRetrySpeechRecognition,
  type SpeechRecognitionLike,
} from "../../lib/speechRecognition";
import { VoiceTranscriptSession } from "../../lib/voiceTranscript";
import { readAgentVoicePreferences } from "../../lib/voicePreferences";
import {
  FinalTranscriptDeduplicator,
  getFinalTranscripts,
  isVoiceStandbyCommand,
  resolveWakeCommand,
} from "../../lib/wakeWord";
import type {
  AgentCapabilities,
  AgentSession,
  AgentTask,
  AgentTaskStatus,
  Task,
  UserPreferences,
} from "../../types";

const AGENT_TASKS_KEY = ["agent-tasks"];
const AGENT_CAPABILITIES_KEY = ["agent-capabilities"];
const TASKS_KEY = ["tasks"];
const activeStatuses: AgentTaskStatus[] = ["queued", "planning", "running", "awaiting_approval"];

const assistantStatusByVoiceState: Record<AgentVoiceState, AssistantStatus> = {
  idle: "ready",
  requesting_permission: "requesting_permission",
  wake_listening: "standby",
  activated: "listening",
  listening: "listening",
  processing: "processing",
  awaiting_clarification: "processing",
  executing: "executing",
  speaking: "speaking",
  interrupted: "ready",
  error: "error",
};

const statusLabels: Record<AgentTaskStatus, string> = {
  queued: "Queued",
  planning: "Understanding",
  awaiting_approval: "Awaiting approval",
  running: "Executing",
  verifying: "Verifying",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  timed_out: "Timed out",
  needs_input: "Needs more information",
  unsupported: "Not supported yet",
};

interface PendingNavigation {
  type: "navigation_confirmation";
  url: string;
  label: string;
}

interface TaskPage {
  tasks: Task[];
  pagination: { nextCursor: string | null };
}

interface TranscriptTurn {
  id: number;
  speaker: "you" | "jarvis";
  text: string;
}

function parsePendingNavigation(result: string | null): PendingNavigation | null {
  if (!result) return null;
  try {
    const parsed: unknown = JSON.parse(result);
    if (!parsed || typeof parsed !== "object") return null;
    const candidate = parsed as Partial<PendingNavigation>;
    if (
      candidate.type !== "navigation_confirmation" ||
      typeof candidate.url !== "string" ||
      typeof candidate.label !== "string"
    ) {
      return null;
    }
    if (!isSafeNavigationAddress(candidate.url)) return null;
    return { type: candidate.type, url: new URL(candidate.url).toString(), label: candidate.label };
  } catch {
    return null;
  }
}

function normalizeTaskTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function reusableTaskPrefix(title: string): string {
  return (
    /^(?:study|revise|review|learn|practice|finish|read|prepare for)\s+/i.exec(title)?.[0] ?? ""
  );
}

function matchTasks(tasks: Task[], query: string): Task[] {
  const normalizedQuery = normalizeTaskTitle(
    query.replace(/\b(?:as\s+)?(?:done|complete|completed)\b$/i, ""),
  );
  return tasks.filter((task) => {
    const title = normalizeTaskTitle(task.title);
    return (
      title === normalizedQuery ||
      title.includes(normalizedQuery) ||
      normalizedQuery.includes(title)
    );
  });
}

function describeNavigation(url: string, label: string): string {
  const search = getSearchContext(url);
  if (search?.kind === "youtube") return `YouTube search results for ${search.query}`;
  if (search?.kind === "web") return `Bing search results for ${search.query}`;
  if (search?.kind === "images") return `Bing image results for ${search.query}`;
  return label;
}

export function AgentModePage() {
  const queryClient = useQueryClient();
  const [voiceState, setVoiceState] = useState<AgentVoiceState>("idle");
  const [busy, setBusy] = useState(false);
  const [conversationBusy, setConversationBusy] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [voiceNotice, setVoiceNotice] = useState("");
  const [latestUtterance, setLatestUtterance] = useState("");
  const [transcriptPreview, setTranscriptPreview] = useState("");
  const [response, setResponse] = useState("");
  const [textInstruction, setTextInstruction] = useState("");
  const [progress, setProgress] = useState("");
  const [muted, setMuted] = useState(false);
  const [microphoneMuted, setMicrophoneMuted] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [continuousConversation, setContinuousConversation] = useState(false);
  const [awaitingWakeCommand, setAwaitingWakeCommand] = useState(false);
  const [recognitionActive, setRecognitionActive] = useState(false);
  const [microphonePermission, setMicrophonePermission] = useState<
    "unknown" | "granted" | "denied"
  >("unknown");
  const [wakeActivated, setWakeActivated] = useState(false);
  const [successPulse, setSuccessPulse] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcriptTurns, setTranscriptTurns] = useState<TranscriptTurn[]>([]);
  const [pendingNavigationTask, setPendingNavigationTask] = useState<AgentTask | null>(null);
  const [taskCandidates, setTaskCandidates] = useState<Task[]>([]);
  const [candidateAction, setCandidateAction] = useState<"complete" | "delete" | null>(null);
  const [pendingDeleteTask, setPendingDeleteTask] = useState<Task | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityPendingIds, setActivityPendingIds] = useState<Set<string>>(() => new Set());
  const mutedRef = useRef(false);
  const microphoneMutedRef = useRef(false);
  const callActiveRef = useRef(false);
  const handsFreeRef = useRef(false);
  const continuousConversationRef = useRef(false);
  const wakeCommandPendingRef = useRef(false);
  const pendingListeningResumeRef = useRef<number | null>(null);
  const wakeDeduplicatorRef = useRef(new FinalTranscriptDeduplicator());
  const callSessionIdRef = useRef(0);
  const agentSessionIdRef = useRef<string | null>(null);
  const transcriptSequenceRef = useRef(0);
  const silenceAttemptsRef = useRef(0);
  const recognitionRetriesRef = useRef(0);
  const taskRequestsRef = useRef(new Set<string>());
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const startListeningRef = useRef<() => void>(() => {});
  const transcriptSessionRef = useRef<VoiceTranscriptSession | null>(null);
  const microphoneStreamRef = useRef<MediaStream | null>(null);
  const microphoneLevelRef = useRef(0);
  const stopAudioMonitorRef = useRef<(() => void) | null>(null);
  const recognitionRestartRef = useRef<number | null>(null);
  const successPulseTimeoutRef = useRef<number | null>(null);
  const wakeActivationTimeoutRef = useRef<number | null>(null);
  const conversationIdRef = useRef<string | null>(null);
  const requestKeysRef = useRef(new Map<string, string>());
  const lastSearchRef = useRef<AgentSearchContext | null>(null);
  const lastTaskCreationRef = useRef(false);
  const taskCreationPrefixRef = useRef("");
  const pendingSongSearchRef = useRef(false);
  const speechSequenceRef = useRef(0);
  const speechStartWatchdogRef = useRef<number | null>(null);
  const speechCompletionWatchdogRef = useRef<number | null>(null);
  const activeOperationRef = useRef(false);
  const activeOperationTypeRef = useRef<"conversation" | "agent" | "task" | null>(null);
  const conversationAbortRef = useRef<AbortController | null>(null);
  const navigationRequestRef = useRef(new Set<string>());
  const openedNavigationRef = useRef(new Set<string>());
  const activityRequestsRef = useRef(new Set<string>());
  const Recognition = getSpeechRecognitionConstructor();
  const voiceModePreferencesRef = useRef(readAgentVoicePreferences());

  function updateWakeCommandPending(pending: boolean) {
    wakeCommandPendingRef.current = pending;
    setAwaitingWakeCommand(pending);
  }

  const capabilitiesQuery = useQuery({
    queryKey: AGENT_CAPABILITIES_KEY,
    queryFn: () => apiRequest<AgentCapabilities>("/api/v1/agent/capabilities"),
  });
  const preferencesQuery = useQuery({
    queryKey: ["preferences"],
    queryFn: () => apiRequest<UserPreferences>("/api/v1/preferences"),
  });
  const agentTasksQuery = useQuery({
    queryKey: AGENT_TASKS_KEY,
    queryFn: () => apiRequest<AgentTask[]>("/api/v1/agent/tasks"),
    enabled: capabilitiesQuery.data?.enabled === true,
    refetchInterval: (query) =>
      activeOperationRef.current ||
      query.state.data?.some((task) => activeStatuses.includes(task.status))
        ? 1_000
        : false,
  });

  function moveState(next: AgentVoiceState) {
    setVoiceState((current) => transitionAgentVoiceState(current, next));
    setAssistantStatus(assistantStatusByVoiceState[next]);
  }

  function pulseSuccess() {
    if (successPulseTimeoutRef.current !== null) {
      window.clearTimeout(successPulseTimeoutRef.current);
    }
    if (wakeActivationTimeoutRef.current !== null) {
      window.clearTimeout(wakeActivationTimeoutRef.current);
    }
    setSuccessPulse(true);
    successPulseTimeoutRef.current = window.setTimeout(() => {
      successPulseTimeoutRef.current = null;
      setSuccessPulse(false);
    }, 900);
  }

  const stopRecognition = useCallback(() => {
    transcriptSessionRef.current?.cancel();
    transcriptSessionRef.current = null;
    setRecognitionActive(false);
    if (!recognitionRef.current) return;
    recognitionRef.current.onresult = null;
    recognitionRef.current.onerror = null;
    recognitionRef.current.onend = null;
    recognitionRef.current.abort();
    recognitionRef.current = null;
  }, []);

  const releaseMicrophone = useCallback(() => {
    if (recognitionRestartRef.current !== null) {
      window.clearTimeout(recognitionRestartRef.current);
      recognitionRestartRef.current = null;
    }
    stopRecognition();
    stopAudioMonitorRef.current?.();
    stopAudioMonitorRef.current = null;
    microphoneStreamRef.current?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    microphoneStreamRef.current = null;
    microphoneLevelRef.current = 0;
  }, [stopRecognition]);

  useEffect(
    () => () => {
      callActiveRef.current = false;
      callSessionIdRef.current += 1;
      setAssistantStatus("ready");
      releaseMicrophone();
      if (successPulseTimeoutRef.current !== null) {
        window.clearTimeout(successPulseTimeoutRef.current);
      }
      conversationAbortRef.current?.abort();
      speechSequenceRef.current += 1;
      cancelSpeech(window.speechSynthesis);
      if (speechStartWatchdogRef.current !== null) {
        window.clearTimeout(speechStartWatchdogRef.current);
        speechStartWatchdogRef.current = null;
      }
      if (speechCompletionWatchdogRef.current !== null) {
        window.clearTimeout(speechCompletionWatchdogRef.current);
        speechCompletionWatchdogRef.current = null;
      }
    },
    [releaseMicrophone],
  );

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      const synthesis = "speechSynthesis" in window ? window.speechSynthesis : undefined;
      if (synthesis?.paused) {
        synthesis.resume();
      }
      if (
        !callActiveRef.current ||
        microphoneMutedRef.current ||
        activeOperationRef.current ||
        recognitionRef.current ||
        synthesis?.speaking ||
        synthesis?.pending ||
        (!continuousConversationRef.current && !handsFreeRef.current)
      ) {
        return;
      }
      startListeningRef.current();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  function appendTranscript(speaker: TranscriptTurn["speaker"], text: string) {
    const entry = { id: ++transcriptSequenceRef.current, speaker, text };
    setTranscriptTurns((current) => [...current.slice(-39), entry]);
  }

  function resumeListeningAfterResponse(sessionId: number, force = false) {
    if (
      !callActiveRef.current ||
      callSessionIdRef.current !== sessionId ||
      !(
        shouldAutoResumeVoiceInput(
          callActiveRef.current,
          microphoneMutedRef.current,
          continuousConversationRef.current,
          handsFreeRef.current,
        ) ||
        (force && callActiveRef.current && !microphoneMutedRef.current)
      )
    ) {
      return;
    }
    if (recognitionRestartRef.current !== null) {
      window.clearTimeout(recognitionRestartRef.current);
      recognitionRestartRef.current = null;
    }
    if (activeOperationRef.current) {
      pendingListeningResumeRef.current = sessionId;
      return;
    }
    pendingListeningResumeRef.current = null;
    startListening();
  }

  function resumePendingListening(sessionId: number) {
    if (pendingListeningResumeRef.current === sessionId && !activeOperationRef.current) {
      pendingListeningResumeRef.current = null;
      resumeListeningAfterResponse(sessionId);
    }
  }

  async function speakResponse(
    message: string,
    returnTo: AgentVoiceState = "idle",
    resumeAfterSpeech = true,
  ) {
    setResponse(message);
    setProgress("");
    if (!callActiveRef.current) {
      moveState(returnTo);
      return;
    }
    const plainText = markdownToSpeech(message);
    if (plainText) appendTranscript("jarvis", plainText);
    const sessionId = callSessionIdRef.current;
    if (
      mutedRef.current ||
      !voiceModePreferencesRef.current.spokenResponsesEnabled ||
      !message.trim()
    ) {
      moveState(returnTo);
      if (resumeAfterSpeech) resumeListeningAfterResponse(sessionId);
      return;
    }
    if (!("speechSynthesis" in window)) {
      setVoiceError(
        "Spoken responses are unavailable in this browser. The response is shown on screen.",
      );
      moveState("error");
      if (resumeAfterSpeech) resumeListeningAfterResponse(sessionId);
      return;
    }

    const spokenText = plainText;
    if (!spokenText) {
      moveState("idle");
      if (resumeAfterSpeech) resumeListeningAfterResponse(sessionId);
      return;
    }
    const sequence = ++speechSequenceRef.current;
    if (speechStartWatchdogRef.current !== null) {
      window.clearTimeout(speechStartWatchdogRef.current);
      speechStartWatchdogRef.current = null;
    }
    if (speechCompletionWatchdogRef.current !== null) {
      window.clearTimeout(speechCompletionWatchdogRef.current);
      speechCompletionWatchdogRef.current = null;
    }
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      cancelSpeech(window.speechSynthesis);
    }
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = navigator.language;
    utterance.volume = 1;
    const preferences = preferencesQuery.data ?? {
      speechVoice: null,
      speechRate: 1,
      speechPitch: 1,
    };
    const voices = await waitForSpeechVoices(window.speechSynthesis);
    if (
      sequence !== speechSequenceRef.current ||
      callSessionIdRef.current !== sessionId ||
      !callActiveRef.current
    ) {
      return;
    }
    applySpeechOptions(utterance, resolveSpeechOptions(preferences, voices, navigator.language));
    logVoiceDiagnostic("speech.queued", { textLength: spokenText.length });
    utterance.onstart = () => {
      if (sequence === speechSequenceRef.current) {
        logVoiceDiagnostic("speech.started");
        if (speechStartWatchdogRef.current !== null) {
          window.clearTimeout(speechStartWatchdogRef.current);
          speechStartWatchdogRef.current = null;
        }
        if (speechCompletionWatchdogRef.current !== null) {
          window.clearTimeout(speechCompletionWatchdogRef.current);
        }
        speechCompletionWatchdogRef.current = window.setTimeout(() => {
          if (sequence !== speechSequenceRef.current) return;
          speechCompletionWatchdogRef.current = null;
          logVoiceDiagnostic("speech.completion_timeout");
          speechSequenceRef.current += 1;
          cancelSpeech(window.speechSynthesis);
          setBusy(false);
          setConversationBusy(false);
          setVoiceError("Speech playback stalled. You can still read the response here.");
          moveState("error");
          if (resumeAfterSpeech) resumeListeningAfterResponse(sessionId);
        }, 120_000);
        setBusy(false);
        setConversationBusy(false);
        moveState("speaking");
      }
    };
    utterance.onend = () => {
      if (sequence === speechSequenceRef.current) {
        logVoiceDiagnostic("speech.completed");
        if (speechStartWatchdogRef.current !== null) {
          window.clearTimeout(speechStartWatchdogRef.current);
          speechStartWatchdogRef.current = null;
        }
        if (speechCompletionWatchdogRef.current !== null) {
          window.clearTimeout(speechCompletionWatchdogRef.current);
          speechCompletionWatchdogRef.current = null;
        }
        setBusy(false);
        setConversationBusy(false);
        moveState(returnTo);
        if (resumeAfterSpeech) resumeListeningAfterResponse(sessionId);
      }
    };
    utterance.onerror = (event) => {
      if (sequence === speechSequenceRef.current) {
        logVoiceDiagnostic("speech.error", { code: event.error });
        if (speechStartWatchdogRef.current !== null) {
          window.clearTimeout(speechStartWatchdogRef.current);
          speechStartWatchdogRef.current = null;
        }
        if (speechCompletionWatchdogRef.current !== null) {
          window.clearTimeout(speechCompletionWatchdogRef.current);
          speechCompletionWatchdogRef.current = null;
        }
        setBusy(false);
        setConversationBusy(false);
        setVoiceError(
          event.error === "interrupted"
            ? "Speech playback was interrupted. You can still read the response here."
            : "JARVIS could not play the spoken response. You can still read it here.",
        );
        moveState("error");
        if (resumeAfterSpeech) resumeListeningAfterResponse(sessionId);
      }
    };
    speechStartWatchdogRef.current = window.setTimeout(() => {
      if (sequence !== speechSequenceRef.current) return;
      speechStartWatchdogRef.current = null;
      logVoiceDiagnostic("speech.start_timeout");
      speechSequenceRef.current += 1;
      cancelSpeech(window.speechSynthesis);
      setBusy(false);
      setConversationBusy(false);
      setVoiceError("Speech playback did not start. You can still read the response here.");
      moveState("error");
      if (resumeAfterSpeech) resumeListeningAfterResponse(sessionId);
    }, 12_000);
    window.speechSynthesis.resume();
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      logVoiceDiagnostic("speech.error", { code: "speak_failed" });
      speechSequenceRef.current += 1;
      if (speechStartWatchdogRef.current !== null) {
        window.clearTimeout(speechStartWatchdogRef.current);
        speechStartWatchdogRef.current = null;
      }
      if (speechCompletionWatchdogRef.current !== null) {
        window.clearTimeout(speechCompletionWatchdogRef.current);
        speechCompletionWatchdogRef.current = null;
      }
      setBusy(false);
      setConversationBusy(false);
      setVoiceError("JARVIS could not start the spoken response. You can still read it here.");
      moveState("error");
      if (resumeAfterSpeech) resumeListeningAfterResponse(sessionId);
    }
  }

  async function askAssistant(message: string, context: string | undefined, sessionId: number) {
    activeOperationTypeRef.current = "conversation";
    setConversationBusy(true);
    setProgress("Thinking…");
    const startedAt = performance.now();
    logVoiceDiagnostic("conversation.requested", { textLength: message.length });
    const controller = new AbortController();
    let timedOut = false;
    conversationAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 130_000);
    try {
      const result = await streamAgentConversation({
        content: message,
        conversationId: conversationIdRef.current,
        ...(context ? { context } : {}),
        signal: controller.signal,
        onDelta: (partial) => {
          if (callSessionIdRef.current === sessionId) setResponse(partial);
        },
      });
      if (callSessionIdRef.current !== sessionId) return;
      conversationIdRef.current = result.conversationId;
      logVoiceDiagnostic("conversation.response", {
        durationMs: Math.round(performance.now() - startedAt),
        textLength: result.response.length,
      });
      if (!result.response.trim()) {
        speakResponse("I didn’t receive a response. Please try again.");
        return;
      }
      speakResponse(result.response);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conversations"] }),
        queryClient.invalidateQueries({ queryKey: ["messages", result.conversationId] }),
      ]);
    } catch {
      if (callSessionIdRef.current !== sessionId) return;
      logVoiceDiagnostic("conversation.failed", {
        code: controller.signal.aborted ? (timedOut ? "timeout" : "aborted") : "request_failed",
        durationMs: Math.round(performance.now() - startedAt),
      });
      if (controller.signal.aborted) {
        if (timedOut) {
          setVoiceError("The AI response timed out. You can try your request again.");
          moveState("error");
        } else if (voiceState !== "interrupted") {
          moveState("interrupted");
        }
        setProgress("");
      } else {
        setVoiceError("I couldn’t connect to JARVIS. Please try again.");
        moveState("error");
      }
      resumeListeningAfterResponse(sessionId);
    } finally {
      window.clearTimeout(timeoutId);
      if (conversationAbortRef.current === controller) conversationAbortRef.current = null;
      if (callSessionIdRef.current === sessionId) {
        activeOperationRef.current = false;
        activeOperationTypeRef.current = null;
        setConversationBusy(false);
      }
      if (callSessionIdRef.current === sessionId && controller.signal.aborted && !timedOut) {
        resumeListeningAfterResponse(sessionId);
      }
    }
  }

  async function getTasks(status?: "open") {
    const query = status ? "?status=open&limit=100" : "?limit=100";
    const result = await apiRequest<TaskPage>(`/api/v1/tasks${query}`);
    return result.tasks;
  }

  async function completeTask(task: Task) {
    const sessionId = callSessionIdRef.current;
    if (taskRequestsRef.current.has(task.id)) return;
    taskRequestsRef.current.add(task.id);
    activeOperationRef.current = true;
    activeOperationTypeRef.current = "task";
    setBusy(true);
    moveState("executing");
    setTaskCandidates([]);
    setCandidateAction(null);
    setProgress("Updating task…");
    try {
      const updated = await apiRequest<Task>(`/api/v1/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "completed" }),
      });
      logVoiceDiagnostic("task.execution_completed", { code: "completed" });
      await queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      if (callSessionIdRef.current !== sessionId) return;
      pulseSuccess();
      speakResponse(`I marked “${updated.title}” as completed.`);
    } catch {
      if (callSessionIdRef.current !== sessionId) return;
      logVoiceDiagnostic("task.execution_failed", { code: "complete_failed" });
      setVoiceError("I couldn’t update that task. Please try again.");
      moveState("error");
      resumeListeningAfterResponse(sessionId);
    } finally {
      taskRequestsRef.current.delete(task.id);
      if (callSessionIdRef.current === sessionId) {
        activeOperationRef.current = false;
        activeOperationTypeRef.current = null;
        setBusy(false);
        resumePendingListening(sessionId);
      }
    }
  }

  async function deleteTask(task: Task) {
    const sessionId = callSessionIdRef.current;
    if (taskRequestsRef.current.has(task.id)) return;
    taskRequestsRef.current.add(task.id);
    activeOperationRef.current = true;
    activeOperationTypeRef.current = "task";
    setBusy(true);
    moveState("executing");
    setPendingDeleteTask(null);
    setProgress("Deleting task…");
    try {
      await apiRequest<{ deleted: boolean }>(`/api/v1/tasks/${task.id}`, { method: "DELETE" });
      logVoiceDiagnostic("task.execution_completed", { code: "deleted" });
      await queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      if (callSessionIdRef.current !== sessionId) return;
      pulseSuccess();
      speakResponse(`I deleted the task “${task.title}”.`);
    } catch {
      if (callSessionIdRef.current !== sessionId) return;
      logVoiceDiagnostic("task.execution_failed", { code: "delete_failed" });
      setVoiceError("I couldn’t delete that task. Please try again.");
      moveState("error");
      resumeListeningAfterResponse(sessionId);
    } finally {
      taskRequestsRef.current.delete(task.id);
      if (callSessionIdRef.current === sessionId) {
        activeOperationRef.current = false;
        activeOperationTypeRef.current = null;
        setBusy(false);
        resumePendingListening(sessionId);
      }
    }
  }

  async function handleUtterance(utterance: string) {
    const cleanUtterance = utterance.trim();
    if (!cleanUtterance || !callActiveRef.current || activeOperationRef.current) {
      return;
    }

    const sessionId = callSessionIdRef.current;
    if (continuousConversationRef.current && isVoiceStandbyCommand(cleanUtterance)) {
      if (!voiceModePreferencesRef.current.wakeWordEnabled) {
        setVoiceNotice(
          "Wake-word standby is disabled in Settings. Use the microphone button to stop the conversation.",
        );
        if (!microphoneMutedRef.current) startListening();
        return;
      }
      logVoiceDiagnostic("conversation.standby");
      continuousConversationRef.current = false;
      setContinuousConversation(false);
      handsFreeRef.current = true;
      setHandsFree(true);
      updateWakeCommandPending(false);
      wakeDeduplicatorRef.current.clear();
      stopRecognition();
      const wakePhrase = voiceModePreferencesRef.current.wakePhrase;
      setVoiceNotice(`Waiting for "${wakePhrase}".`);
      speakResponse(`Okay, boss. I’ll wait for “${wakePhrase}”.`, "wake_listening");
      return;
    }

    silenceAttemptsRef.current = 0;
    activeOperationRef.current = true;
    logVoiceDiagnostic("command.submitted", { textLength: cleanUtterance.length });
    setBusy(true);
    setLatestUtterance(cleanUtterance);
    appendTranscript("you", cleanUtterance);
    setTranscriptPreview("");
    setVoiceError("");
    setProgress("Thinking…");
    moveState("processing");
    const agentSessionId = agentSessionIdRef.current;
    if (agentSessionId) {
      void apiRequest(`/api/v1/agent/sessions/${agentSessionId}/instructions`, {
        method: "POST",
        body: JSON.stringify({ instruction: cleanUtterance }),
      }).catch(() => {
        if (callSessionIdRef.current === sessionId) {
          setVoiceNotice("The session context could not be saved.");
        }
      });
    }

    const taskFollowUp = lastTaskCreationRef.current
      ? getTaskCreationFollowUp(cleanUtterance)
      : null;
    if (lastTaskCreationRef.current && !taskFollowUp) {
      lastTaskCreationRef.current = false;
      taskCreationPrefixRef.current = "";
    }
    if (taskFollowUp) {
      const title = `${taskCreationPrefixRef.current}${taskFollowUp}`.trim();
      const instruction = `Create task: ${title}`;
      try {
        moveState("executing");
        setProgress("Creating follow-up task…");
        let key = requestKeysRef.current.get(instruction);
        if (!key) {
          key = crypto.randomUUID();
          requestKeysRef.current.set(instruction, key);
        }
        const task = await apiRequest<AgentTask>("/api/v1/agent/tasks", {
          method: "POST",
          headers: { "Idempotency-Key": key },
          body: JSON.stringify({
            instruction,
            sessionId: agentSessionIdRef.current ?? undefined,
          }),
        });
        logVoiceDiagnostic("task.execution_completed", { code: task.status });
        requestKeysRef.current.delete(instruction);
        await queryClient.invalidateQueries({ queryKey: AGENT_TASKS_KEY });
        if (callSessionIdRef.current !== sessionId) return;
        if (task.status === "completed") {
          pulseSuccess();
          const createdTitle = /^Added "(.+)" to your JARVIS task list\.$/.exec(
            task.result ?? "",
          )?.[1];
          taskCreationPrefixRef.current = createdTitle ? reusableTaskPrefix(createdTitle) : "";
          lastTaskCreationRef.current = true;
          speakResponse(task.result ?? `I created the task “${title}”.`);
        } else {
          lastTaskCreationRef.current = false;
          speakResponse(task.result ?? "I couldn’t create that follow-up task.");
        }
      } catch {
        if (callSessionIdRef.current !== sessionId) return;
        logVoiceDiagnostic("task.execution_failed", { code: "follow_up_failed" });
        setVoiceError("I couldn’t create the follow-up task. Please try again.");
        moveState("error");
        resumeListeningAfterResponse(sessionId);
      } finally {
        if (callSessionIdRef.current === sessionId) {
          activeOperationRef.current = false;
          activeOperationTypeRef.current = null;
          setBusy(false);
          resumePendingListening(sessionId);
        }
      }
      return;
    }

    const initialIntent = classifyAgentUtterance(cleanUtterance);
    if (initialIntent.type !== "conversation") {
      logVoiceDiagnostic("task.execution_started", { textLength: cleanUtterance.length });
    }
    const clarifiedSong = pendingSongSearchRef.current && initialIntent.type === "conversation";
    if (pendingSongSearchRef.current) pendingSongSearchRef.current = false;
    if (
      clarifiedSong &&
      /^(?:cancel|never mind|nevermind|forget it|stop)(?:\s|$)/i.test(cleanUtterance)
    ) {
      speakResponse("Okay. I won’t search for a song.");
      activeOperationRef.current = false;
      activeOperationTypeRef.current = null;
      setBusy(false);
      return;
    }

    const refinement =
      lastSearchRef.current && refineSearchInstruction(lastSearchRef.current, cleanUtterance);
    if (refinement) {
      logVoiceDiagnostic("task.execution_started", { textLength: refinement.length });
      try {
        moveState("executing");
        setProgress("Refining search…");
        const key = crypto.randomUUID();
        const task = await apiRequest<AgentTask>("/api/v1/agent/tasks", {
          method: "POST",
          headers: { "Idempotency-Key": key },
          body: JSON.stringify({
            instruction: refinement,
            sessionId: agentSessionIdRef.current ?? undefined,
          }),
        });
        logVoiceDiagnostic("task.execution_completed", { code: task.status });
        await queryClient.invalidateQueries({ queryKey: AGENT_TASKS_KEY });
        if (callSessionIdRef.current !== sessionId) return;
        const navigation =
          task.status === "awaiting_approval" ? parsePendingNavigation(task.result) : null;
        if (navigation) lastSearchRef.current = getSearchContext(navigation.url);
        setPendingNavigationTask(task.status === "awaiting_approval" ? task : null);
        const answer = navigation
          ? `I’ll open refined ${navigation.label} results for you. Confirm below to continue.`
          : (task.result ?? "I couldn’t refine that search.");
        if (navigation) moveState("awaiting_clarification");
        speakResponse(answer, navigation ? "awaiting_clarification" : "idle", !navigation);
      } catch {
        if (callSessionIdRef.current !== sessionId) return;
        logVoiceDiagnostic("task.execution_failed", { code: "search_refinement_failed" });
        setVoiceError("I couldn’t refine that search. Please try again.");
        moveState("error");
        resumeListeningAfterResponse(sessionId);
      } finally {
        if (callSessionIdRef.current === sessionId) {
          activeOperationRef.current = false;
          activeOperationTypeRef.current = null;
          setBusy(false);
        }
      }
      return;
    }

    const intent = initialIntent;
    try {
      if (intent.type === "list_tasks") {
        activeOperationTypeRef.current = "task";
        const tasks = await getTasks("open");
        if (callSessionIdRef.current !== sessionId) return;
        await queryClient.invalidateQueries({ queryKey: TASKS_KEY });
        const taskSummary = tasks
          .slice(0, 8)
          .map((task) => task.title)
          .join("; ");
        speakResponse(
          tasks.length
            ? `${tasks.length === 100 ? "You have at least 100" : `You have ${tasks.length}`} open ${tasks.length === 1 ? "task" : "tasks"}: ${taskSummary}${tasks.length === 100 ? "; there may be more in your task list" : tasks.length > 8 ? `; and ${tasks.length - 8} more are in your task list` : ""}.`
            : "You don’t have any open tasks right now.",
        );
        return;
      }
      if (intent.type === "complete_task" || intent.type === "delete_task") {
        activeOperationTypeRef.current = "task";
        const tasks = await getTasks(intent.type === "complete_task" ? "open" : undefined);
        if (callSessionIdRef.current !== sessionId) return;
        const matches =
          intent.type === "delete_task" && intent.ordinal
            ? tasks[intent.ordinal - 1]
              ? [tasks[intent.ordinal - 1]!]
              : []
            : matchTasks(tasks, intent.title);
        if (matches.length === 0) {
          speakResponse(
            intent.type === "delete_task" && intent.ordinal
              ? `I couldn’t find task number ${intent.ordinal}.`
              : `I couldn’t find an ${intent.type === "complete_task" ? "open " : ""}task matching “${intent.title}”.`,
          );
          return;
        }
        if (matches.length > 1) {
          setTaskCandidates(matches);
          setCandidateAction(intent.type === "complete_task" ? "complete" : "delete");
          moveState("awaiting_clarification");
          setProgress("");
          speakResponse(
            `I found ${matches.length} matching tasks. Select the exact task${intent.type === "delete_task" ? " to review deletion" : " to complete"} below.`,
            "awaiting_clarification",
            false,
          );
          return;
        }
        const [task] = matches;
        if (!task) {
          speakResponse("I couldn’t identify that task. Please try again.");
          return;
        }
        if (intent.type === "complete_task") {
          await completeTask(task);
        } else {
          setPendingDeleteTask(task);
          moveState("awaiting_clarification");
          setProgress("");
          speakResponse(
            `Please confirm before I delete “${task.title}”.`,
            "awaiting_clarification",
            false,
          );
        }
        return;
      }
      if (intent.type === "plan_day") {
        activeOperationTypeRef.current = "conversation";
        const tasks = await getTasks("open");
        if (callSessionIdRef.current !== sessionId) return;
        const taskContext = tasks.length
          ? `Use this list of the user's current open tasks as the source for the plan:\n${tasks.map((task) => `- ${task.title}${task.dueAt ? ` (due ${new Date(task.dueAt).toLocaleString()})` : ""}`).join("\n")}\nCreate a realistic suggested plan, but do not claim it was saved to a calendar.`
          : "There are no open tasks in the user's task list. Do not invent tasks or claim to add calendar events.";
        await askAssistant(cleanUtterance, taskContext, sessionId);
        return;
      }
      if (intent.type === "reminder") {
        setProgress("");
        moveState("awaiting_clarification");
        setPendingDeleteTask(null);
        speakResponse("Sorry, boss. I can’t set reminders yet.");
        return;
      }
      if (intent.type === "agent_action" || intent.type === "create_task" || clarifiedSong) {
        activeOperationTypeRef.current = "agent";
        moveState("executing");
        setProgress(
          intent.type === "create_task" || /^(?:create|add)\s+(?:a\s+)?task\b/i.test(cleanUtterance)
            ? "Creating task…"
            : /\bplay\b/i.test(cleanUtterance)
              ? "Searching YouTube…"
              : /\b(?:search|find|look up)\b/i.test(cleanUtterance)
                ? "Searching…"
                : /\b(?:open|launch|go to)\b/i.test(cleanUtterance)
                  ? "Opening…"
                  : "Working…",
        );
        const actionInstruction =
          intent.type === "create_task"
            ? `Create task: ${intent.title}`
            : clarifiedSong
              ? `Play ${cleanUtterance} on YouTube`
              : cleanUtterance;
        let key = requestKeysRef.current.get(actionInstruction);
        if (!key) {
          key = crypto.randomUUID();
          requestKeysRef.current.set(actionInstruction, key);
        }
        const task = await apiRequest<AgentTask>("/api/v1/agent/tasks", {
          method: "POST",
          headers: { "Idempotency-Key": key },
          body: JSON.stringify({
            instruction: actionInstruction,
            sessionId: agentSessionIdRef.current ?? undefined,
          }),
        });
        logVoiceDiagnostic("task.execution_completed", { code: task.status });
        requestKeysRef.current.delete(actionInstruction);
        await queryClient.invalidateQueries({ queryKey: AGENT_TASKS_KEY });
        if (callSessionIdRef.current !== sessionId) return;
        if (task.status === "awaiting_approval") {
          lastTaskCreationRef.current = false;
          taskCreationPrefixRef.current = "";
          const navigation = parsePendingNavigation(task.result);
          if (navigation && shouldAutoOpenYouTubePlayback(actionInstruction, navigation.url)) {
            setPendingNavigationTask(null);
            moveState("executing");
            setProgress("Opening YouTube…");
            const confirmedTask = await apiRequest<AgentTask>(
              `/api/v1/agent/tasks/${task.id}/confirm-navigation`,
              { method: "POST" },
            );
            if (callSessionIdRef.current !== sessionId) return;
            if (confirmedTask.status !== "completed") {
              throw new Error("YouTube navigation was not confirmed.");
            }
            window.location.assign(navigation.url);
            return;
          }
          setPendingNavigationTask(task);
          moveState("awaiting_clarification");
          setProgress("");
          lastSearchRef.current = navigation ? getSearchContext(navigation.url) : null;
          const label = navigation
            ? describeNavigation(navigation.url, navigation.label)
            : "that website";
          const answer = `I’m ready to open ${label}. Confirm below to continue.`;
          setResponse(answer);
          speakResponse(answer, "awaiting_clarification", false);
        } else if (task.status === "completed") {
          pulseSuccess();
          lastTaskCreationRef.current =
            intent.type === "create_task" ||
            /^(?:create|add)\s+(?:a\s+)?task\b/i.test(cleanUtterance);
          const createdTitle = /^Added "(.+)" to your JARVIS task list\.$/.exec(
            task.result ?? "",
          )?.[1];
          taskCreationPrefixRef.current = createdTitle ? reusableTaskPrefix(createdTitle) : "";
          speakResponse(
            createdTitle
              ? `Done, boss. I’ve created your task to ${createdTitle}.`
              : (task.result ?? "Done, boss."),
          );
        } else {
          lastTaskCreationRef.current = false;
          taskCreationPrefixRef.current = "";
          pendingSongSearchRef.current =
            task.status === "needs_input" &&
            /\b(?:play|listen|put on)\b/i.test(actionInstruction) &&
            /\b(?:song|music|artist)\b/i.test(task.result ?? "");
          const message =
            task.status === "needs_input"
              ? (task.result ?? "I need a little more information.")
              : task.status === "unsupported"
                ? (task.result ?? "I can’t perform that action yet.")
                : (task.result ?? "The action did not complete.");
          speakResponse(message, task.status === "needs_input" ? "awaiting_clarification" : "idle");
        }
        return;
      }

      await askAssistant(cleanUtterance, undefined, sessionId);
    } catch {
      if (callSessionIdRef.current !== sessionId) return;
      setVoiceError("I couldn’t complete that request. Please try again.");
      setProgress("");
      moveState("error");
      resumeListeningAfterResponse(sessionId);
    } finally {
      if (callSessionIdRef.current === sessionId) {
        activeOperationRef.current = false;
        activeOperationTypeRef.current = null;
        setBusy(false);
        resumePendingListening(sessionId);
      }
    }
  }

  function submitTextInstruction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const instruction = textInstruction.trim();
    if (!instruction || !callActive) return;
    setTextInstruction("");
    setBusy(false);
    callActiveRef.current = true;
    activeOperationRef.current = false;
    stopRecognition();
    void handleUtterance(instruction);
  }

  function handleSilence(sessionId: number) {
    if (
      !callActiveRef.current ||
      microphoneMutedRef.current ||
      callSessionIdRef.current !== sessionId
    ) {
      return;
    }
    silenceAttemptsRef.current += 1;
    setProgress("");
    if (silenceAttemptsRef.current > 3) {
      silenceAttemptsRef.current = 0;
      moveState("idle");
      setVoiceError("I didn’t hear anything. Tap the microphone to listen again.");
      return;
    }
    moveState("idle");
    recognitionRestartRef.current = window.setTimeout(() => {
      recognitionRestartRef.current = null;
      startListening();
    }, 700 * silenceAttemptsRef.current);
  }

  function scheduleRecognitionRestart(sessionId: number) {
    if (
      !callActiveRef.current ||
      callSessionIdRef.current !== sessionId ||
      document.visibilityState !== "visible" ||
      (!continuousConversationRef.current && !handsFreeRef.current)
    ) {
      return;
    }
    recognitionRetriesRef.current += 1;
    if (!shouldRetrySpeechRecognition(recognitionRetriesRef.current)) {
      pendingListeningResumeRef.current = null;
      setVoiceError(
        "Speech recognition kept disconnecting. Tap Resume listening to retry the conversation.",
      );
      moveState("error");
      return;
    }
    if (recognitionRestartRef.current !== null) {
      window.clearTimeout(recognitionRestartRef.current);
    }
    const delay = getSpeechRecognitionRetryDelay(recognitionRetriesRef.current);
    logVoiceDiagnostic("recognition.restart_scheduled", {
      attempt: recognitionRetriesRef.current,
      durationMs: delay,
    });
    recognitionRestartRef.current = window.setTimeout(() => {
      recognitionRestartRef.current = null;
      if (callSessionIdRef.current === sessionId) startListening();
    }, delay);
  }

  function startListening() {
    if (
      !callActiveRef.current ||
      microphoneMutedRef.current ||
      document.visibilityState !== "visible" ||
      recognitionRef.current ||
      activeOperationRef.current
    ) {
      return;
    }
    if (!Recognition) {
      setVoiceError(
        "Speech recognition is not supported in this browser. Try a supported browser with microphone access.",
      );
      moveState("error");
      return;
    }
    if (!capabilitiesQuery.data?.enabled) return;
    const sessionId = callSessionIdRef.current;
    const wakeWordSession = handsFreeRef.current;
    const continuousSession = continuousConversationRef.current;
    const autoRestartSession = wakeWordSession || continuousSession;
    moveState("requesting_permission");
    logVoiceDiagnostic("recognition.starting");
    const recognition = new Recognition();
    recognition.continuous = autoRestartSession;
    recognition.interimResults = true;
    recognition.lang = navigator.language;
    const transcriptSession = wakeWordSession
      ? null
      : new VoiceTranscriptSession("", (text) => void handleUtterance(text));
    let recognitionFailed = false;
    let recognitionHandled = false;
    recognitionRef.current = recognition;
    setRecognitionActive(false);
    transcriptSessionRef.current = transcriptSession;
    recognition.onstart = () => {
      if (callSessionIdRef.current !== sessionId) return;
      logVoiceDiagnostic("recognition.listening");
      setRecognitionActive(true);
      setVoiceError("");
      setVoiceNotice((current) =>
        current === "Speech recognition paused; JARVIS is reconnecting." ? "" : current,
      );
      moveState(wakeWordSession ? "wake_listening" : "listening");
    };
    recognition.onresult = (event) => {
      const segments: Array<{ transcript: string; isFinal: boolean }> = [];
      const firstResult = wakeWordSession ? event.resultIndex : 0;
      for (let index = firstResult; index < event.results.length; index += 1) {
        segments.push({
          transcript: event.results[index][0].transcript,
          isFinal: event.results[index].isFinal,
        });
      }
      logVoiceDiagnostic("recognition.result", {
        resultCount: segments.length,
        textLength: segments.reduce((length, segment) => length + segment.transcript.length, 0),
      });
      if (wakeWordSession) {
        const finalized = getFinalTranscripts(segments).filter((transcript) =>
          wakeDeduplicatorRef.current.shouldProcess(transcript),
        );
        if (finalized.length === 0) return;
        recognitionRetriesRef.current = 0;
        const resolution = resolveWakeCommand(
          finalized,
          wakeCommandPendingRef.current,
          voiceModePreferencesRef.current.wakePhrase,
        );
        if (resolution.type === "ignore") return;

        recognitionHandled = true;
        stopRecognition();
        handsFreeRef.current = false;
        setHandsFree(false);
        continuousConversationRef.current = true;
        setContinuousConversation(true);
        setWakeActivated(true);
        if (wakeActivationTimeoutRef.current !== null) {
          window.clearTimeout(wakeActivationTimeoutRef.current);
        }
        wakeActivationTimeoutRef.current = window.setTimeout(() => {
          wakeActivationTimeoutRef.current = null;
          setWakeActivated(false);
        }, 1_400);

        if (resolution.type === "command") {
          updateWakeCommandPending(false);
          logVoiceDiagnostic("conversation.activated");
          moveState("activated");
          void handleUtterance(resolution.text);
        } else {
          updateWakeCommandPending(true);
          logVoiceDiagnostic("conversation.activated");
          moveState("activated");
          speakResponse("I’m listening, boss.");
        }
        return;
      }

      if (!transcriptSession) return;
      const transcript = transcriptSession.update(segments);
      setTranscriptPreview(transcript);
      const finalSegments = getFinalTranscripts(segments);
      if (finalSegments.length > 0) setProgress("");
      if (continuousSession && transcriptSession.hasFinalTranscript()) {
        recognitionHandled = true;
        const finalTranscript = finalSegments.join(" ");
        if (finalTranscript && !wakeDeduplicatorRef.current.shouldProcess(finalTranscript)) {
          transcriptSession.cancel();
          stopRecognition();
          resumeListeningAfterResponse(sessionId);
          return;
        }
        recognitionRetriesRef.current = 0;
        if (wakeCommandPendingRef.current) updateWakeCommandPending(false);
        transcriptSession.finish();
        stopRecognition();
      }
    };
    recognition.onerror = (event) => {
      logVoiceDiagnostic("recognition.error", { code: event.error });
      transcriptSession?.fail();
      recognitionRef.current = null;
      setRecognitionActive(false);
      const permissionFailure =
        event.error === "not-allowed" || event.error === "service-not-allowed";
      if (autoRestartSession && !permissionFailure) {
        recognitionFailed = false;
        setVoiceNotice("Speech recognition paused; JARVIS is reconnecting.");
        return;
      }
      recognitionFailed = true;
      if (permissionFailure) {
        handsFreeRef.current = false;
        setHandsFree(false);
        continuousConversationRef.current = false;
        setContinuousConversation(false);
        pendingListeningResumeRef.current = null;
        updateWakeCommandPending(false);
      }
      if (event.error === "no-speech") {
        recognitionHandled = true;
        handleSilence(sessionId);
        return;
      }
      setVoiceError(getSpeechRecognitionErrorMessage(event.error));
      setProgress("");
      if (!activeOperationRef.current) {
        activeOperationTypeRef.current = null;
        setBusy(false);
        setConversationBusy(false);
      }
      moveState("error");
    };
    recognition.onend = () => {
      logVoiceDiagnostic("recognition.ended");
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setRecognitionActive(false);
      if (recognitionFailed) return;
      if (
        ((wakeWordSession && handsFreeRef.current) ||
          (continuousSession && continuousConversationRef.current)) &&
        callActiveRef.current
      ) {
        scheduleRecognitionRestart(sessionId);
        return;
      }
      if (!transcriptSession) return;
      const hadFinalTranscript = transcriptSession.hasFinalTranscript();
      transcriptSession.finish();
      if (!hadFinalTranscript && !recognitionHandled) {
        handleSilence(sessionId);
      }
    };
    try {
      recognition.start();
    } catch {
      logVoiceDiagnostic("recognition.error", { code: "start_failed" });
      transcriptSession?.cancel();
      recognitionRef.current = null;
      setRecognitionActive(false);
      setVoiceError(
        "The microphone could not be started. Check browser permissions and try again.",
      );
      moveState("error");
      if (autoRestartSession) scheduleRecognitionRestart(sessionId);
    }
  }

  startListeningRef.current = startListening;

  async function startCall(mode: "continuous" | "wake-word" | "push-to-talk" = "continuous") {
    if (callActiveRef.current) {
      endCall();
      return;
    }
    if (!Recognition) {
      setVoiceError(
        "Speech recognition is not supported in this browser. Try a current browser with microphone access.",
      );
      moveState("error");
      return;
    }
    if (!capabilitiesQuery.data?.enabled) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError(
        "Microphone access is unavailable in this browser or page context. Use HTTPS or localhost and try a supported browser.",
      );
      moveState("error");
      return;
    }
    unlockSpeechSynthesis(
      "speechSynthesis" in window ? window.speechSynthesis : undefined,
      (text) => new SpeechSynthesisUtterance(text),
      navigator.language,
    );

    voiceModePreferencesRef.current = readAgentVoicePreferences();
    if (mode === "wake-word" && !voiceModePreferencesRef.current.wakeWordEnabled) {
      setVoiceNotice("Enable wake-word standby in Settings before starting it.");
      return;
    }
    if (mode === "continuous" && !voiceModePreferencesRef.current.continuousConversationEnabled) {
      mode = "push-to-talk";
    }
    const sessionId = callSessionIdRef.current + 1;
    callSessionIdRef.current = sessionId;
    recognitionRetriesRef.current = 0;
    callActiveRef.current = true;
    const startInWakeWordStandby = mode === "wake-word";
    handsFreeRef.current = startInWakeWordStandby;
    continuousConversationRef.current = mode === "continuous";
    pendingListeningResumeRef.current = null;
    updateWakeCommandPending(false);
    setCallActive(true);
    setHandsFree(startInWakeWordStandby);
    setContinuousConversation(mode === "continuous");
    setVoiceError("");
    setVoiceNotice("");
    setLatestUtterance("");
    setTranscriptPreview("");
    moveState("requesting_permission");

    try {
      const agentSession = await apiRequest<AgentSession>("/api/v1/agent/sessions", {
        method: "POST",
      });
      if (!callActiveRef.current || callSessionIdRef.current !== sessionId) {
        void apiRequest(`/api/v1/agent/sessions/${agentSession.id}/end`, {
          method: "POST",
        }).catch(() => {
          logVoiceDiagnostic("agent.session_failed", { code: "cancelled_session_cleanup_failed" });
        });
        return;
      }
      agentSessionIdRef.current = agentSession.id;
      logVoiceDiagnostic("agent.session_created");
      logVoiceDiagnostic("microphone.requested");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!callActiveRef.current || callSessionIdRef.current !== sessionId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      microphoneStreamRef.current = stream;
      logVoiceDiagnostic("microphone.granted", {
        trackCount: stream.getAudioTracks().length,
      });
      setMicrophonePermission("granted");
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !microphoneMutedRef.current;
        track.onended = () => {
          if (!callActiveRef.current || callSessionIdRef.current !== sessionId) return;
          endCall();
          setVoiceError("The microphone disconnected. Start a new call to continue.");
          moveState("error");
        };
      });
      try {
        stopAudioMonitorRef.current = monitorMicrophoneActivity(
          stream,
          (level) => {
            microphoneLevelRef.current = level;
          },
          undefined,
          () => {
            if (callActiveRef.current && callSessionIdRef.current === sessionId) {
              setVoiceNotice(
                "Microphone level visualization is unavailable in this browser. Voice input can still work.",
              );
            }
          },
        );
      } catch {
        if (callActiveRef.current && callSessionIdRef.current === sessionId) {
          setVoiceNotice(
            "Microphone level visualization is unavailable in this browser. Voice input can still work.",
          );
        }
      }
      if (callActiveRef.current && callSessionIdRef.current === sessionId) {
        logVoiceDiagnostic(
          startInWakeWordStandby ? "conversation.standby" : "conversation.activated",
        );
        startListening();
      }
    } catch (cause) {
      if (callSessionIdRef.current !== sessionId) return;
      const errorName = cause instanceof DOMException ? cause.name : "";
      const failedSessionId = agentSessionIdRef.current;
      agentSessionIdRef.current = null;
      if (cause instanceof ApiError) {
        logVoiceDiagnostic("agent.session_failed");
      } else {
        logVoiceDiagnostic("microphone.failed", { code: errorName || "unknown" });
      }
      callActiveRef.current = false;
      handsFreeRef.current = false;
      continuousConversationRef.current = false;
      pendingListeningResumeRef.current = null;
      setCallActive(false);
      setHandsFree(false);
      setContinuousConversation(false);
      releaseMicrophone();
      if (failedSessionId) {
        void apiRequest(`/api/v1/agent/sessions/${failedSessionId}/end`, {
          method: "POST",
        }).catch(() => {
          logVoiceDiagnostic("agent.session_failed", { code: "failed_session_cleanup_failed" });
        });
      }
      if (cause instanceof ApiError) {
        setVoiceError("The Agent session could not be started. Please try again.");
        moveState("error");
        return;
      }
      if (errorName === "NotAllowedError" || errorName === "SecurityError") {
        setMicrophonePermission("denied");
      }
      setVoiceError(getMicrophoneErrorMessage(errorName));
      moveState("error");
    }
  }

  async function toggleHandsFree() {
    voiceModePreferencesRef.current = readAgentVoicePreferences();
    if (!voiceModePreferencesRef.current.wakeWordEnabled && !handsFreeRef.current) {
      setVoiceNotice("Enable wake-word standby in Settings before using it.");
      return;
    }
    if (!callActiveRef.current) {
      await startCall("wake-word");
      return;
    }
    const wakeWordStandby = !handsFreeRef.current;
    if (!wakeWordStandby && !voiceModePreferencesRef.current.continuousConversationEnabled) {
      setVoiceNotice("Enable continuous conversation in Settings to switch out of standby.");
      return;
    }
    recognitionRetriesRef.current = 0;
    handsFreeRef.current = wakeWordStandby;
    continuousConversationRef.current = !wakeWordStandby;
    setHandsFree(wakeWordStandby);
    setContinuousConversation(!wakeWordStandby);
    updateWakeCommandPending(false);
    setWakeActivated(false);
    wakeDeduplicatorRef.current.clear();
    setVoiceNotice(
      wakeWordStandby
        ? `Waiting for "${voiceModePreferencesRef.current.wakePhrase}".`
        : "Continuous conversation is on.",
    );
    logVoiceDiagnostic(wakeWordStandby ? "conversation.standby" : "conversation.activated");
    if (recognitionRestartRef.current !== null) {
      window.clearTimeout(recognitionRestartRef.current);
      recognitionRestartRef.current = null;
    }
    stopRecognition();
    if (!microphoneMutedRef.current) startListening();
  }

  function endCall() {
    if (!callActiveRef.current) return;
    callActiveRef.current = false;
    const agentSessionId = agentSessionIdRef.current;
    agentSessionIdRef.current = null;
    handsFreeRef.current = false;
    continuousConversationRef.current = false;
    pendingListeningResumeRef.current = null;
    updateWakeCommandPending(false);
    callSessionIdRef.current += 1;
    setCallActive(false);
    setHandsFree(false);
    setContinuousConversation(false);
    setWakeActivated(false);
    setSuccessPulse(false);
    if (successPulseTimeoutRef.current !== null) {
      window.clearTimeout(successPulseTimeoutRef.current);
      successPulseTimeoutRef.current = null;
    }
    if (wakeActivationTimeoutRef.current !== null) {
      window.clearTimeout(wakeActivationTimeoutRef.current);
      wakeActivationTimeoutRef.current = null;
    }
    wakeDeduplicatorRef.current.clear();
    setMicrophoneMuted(false);
    microphoneMutedRef.current = false;
    releaseMicrophone();
    conversationAbortRef.current?.abort();
    conversationAbortRef.current = null;
    speechSequenceRef.current += 1;
    logVoiceDiagnostic("speech.cancelled");
    cancelSpeech(window.speechSynthesis);
    if (speechStartWatchdogRef.current !== null) {
      window.clearTimeout(speechStartWatchdogRef.current);
      speechStartWatchdogRef.current = null;
    }
    if (speechCompletionWatchdogRef.current !== null) {
      window.clearTimeout(speechCompletionWatchdogRef.current);
      speechCompletionWatchdogRef.current = null;
    }
    activeOperationRef.current = false;
    activeOperationTypeRef.current = null;
    setBusy(false);
    setConversationBusy(false);
    setProgress("");
    lastSearchRef.current = null;
    lastTaskCreationRef.current = false;
    taskCreationPrefixRef.current = "";
    pendingSongSearchRef.current = false;
    moveState("idle");
    logVoiceDiagnostic("conversation.stopped");
    if (agentSessionId) {
      void apiRequest(`/api/v1/agent/sessions/${agentSessionId}/end`, {
        method: "POST",
      }).catch(() => {
        setVoiceNotice("The Agent session could not be ended cleanly.");
      });
    }
  }

  function toggleMicrophoneMute() {
    if (!callActiveRef.current) return;
    const nextMuted = !microphoneMutedRef.current;
    microphoneMutedRef.current = nextMuted;
    setMicrophoneMuted(nextMuted);
    microphoneStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    if (nextMuted) {
      stopRecognition();
      moveState("idle");
    } else {
      startListening();
    }
  }

  function resumeVoiceListening() {
    setVoiceError("");
    recognitionRetriesRef.current = 0;
    if (callActiveRef.current && !handsFreeRef.current && !continuousConversationRef.current) {
      const continuousEnabled = voiceModePreferencesRef.current.continuousConversationEnabled;
      continuousConversationRef.current = continuousEnabled;
      setContinuousConversation(continuousEnabled);
    }
    startListening();
  }

  function stopSpeaking() {
    logVoiceDiagnostic("speech.cancelled");
    speechSequenceRef.current += 1;
    cancelSpeech(window.speechSynthesis);
    if (speechStartWatchdogRef.current !== null) {
      window.clearTimeout(speechStartWatchdogRef.current);
      speechStartWatchdogRef.current = null;
    }
    if (speechCompletionWatchdogRef.current !== null) {
      window.clearTimeout(speechCompletionWatchdogRef.current);
      speechCompletionWatchdogRef.current = null;
    }
    if (voiceState === "speaking") moveState("interrupted");
    if (callActiveRef.current) {
      resumeListeningAfterResponse(callSessionIdRef.current, true);
    }
  }

  function interruptConversation() {
    if (activeOperationTypeRef.current !== "conversation") return;
    conversationAbortRef.current?.abort();
    setVoiceError("Response stopped.");
    if (voiceState !== "interrupted") moveState("interrupted");
  }

  function openPendingNavigation(task: AgentTask) {
    if (navigationRequestRef.current.has(task.id)) return;
    const navigation = parsePendingNavigation(task.result);
    if (!navigation) {
      setVoiceError("This pending destination is invalid. No page was opened.");
      moveState("error");
      return;
    }
    if (!openedNavigationRef.current.has(task.id)) {
      const tab = window.open(navigation.url, "_blank");
      if (!tab) {
        setVoiceError(
          "Your browser blocked the new tab. Allow pop-ups for JARVIS, then try again.",
        );
        moveState("error");
        return;
      }
      try {
        tab.opener = null;
        openedNavigationRef.current.add(task.id);
      } catch {
        setVoiceError("The browser could not open that destination.");
        moveState("error");
        return;
      }
    }
    navigationRequestRef.current.add(task.id);
    setBusy(true);
    moveState("executing");
    void apiRequest<AgentTask>(`/api/v1/agent/tasks/${task.id}/confirm-navigation`, {
      method: "POST",
    })
      .then((confirmedTask) => {
        if (confirmedTask.status !== "completed") {
          throw new Error("Navigation was not confirmed.");
        }
        setPendingNavigationTask(null);
        openedNavigationRef.current.delete(task.id);
        void queryClient.invalidateQueries({ queryKey: AGENT_TASKS_KEY });
        pulseSuccess();
        const search = getSearchContext(navigation.url);
        const opened = describeNavigation(navigation.url, navigation.label);
        speakResponse(
          search?.kind === "youtube"
            ? `I’ve opened ${opened}, boss. Playback hasn’t started.`
            : search
              ? `I’ve opened ${opened}, boss. I haven’t fetched or analyzed those results.`
              : `I’ve opened ${navigation.label} in a new tab, boss.`,
        );
      })
      .catch(() => {
        setVoiceError(
          "The browser was instructed to open the page, but execution history could not be confirmed.",
        );
        moveState("error");
      })
      .finally(() => {
        navigationRequestRef.current.delete(task.id);
        setBusy(false);
      });
  }

  function cancelPendingNavigation(task: AgentTask) {
    if (navigationRequestRef.current.has(task.id)) return;
    navigationRequestRef.current.add(task.id);
    setBusy(true);
    moveState("executing");
    void apiRequest<AgentTask>(`/api/v1/agent/tasks/${task.id}/cancel`, { method: "POST" })
      .then(() => {
        setPendingNavigationTask(null);
        void queryClient.invalidateQueries({ queryKey: AGENT_TASKS_KEY });
        speakResponse(
          openedNavigationRef.current.has(task.id)
            ? "I cancelled the pending navigation record, but your browser may already have opened the page."
            : "I cancelled the pending navigation. No page was opened.",
        );
      })
      .catch(() => {
        setVoiceError("The navigation could not be cancelled. Please try again.");
        moveState("error");
      })
      .finally(() => {
        navigationRequestRef.current.delete(task.id);
        setBusy(false);
      });
  }

  async function runActivityMutation(taskId: string, operation: "cancel" | "delete") {
    if (activityRequestsRef.current.has(taskId)) return;
    activityRequestsRef.current.add(taskId);
    setActivityPendingIds((current) => new Set(current).add(taskId));
    try {
      const path =
        operation === "cancel"
          ? `/api/v1/agent/tasks/${taskId}/cancel`
          : `/api/v1/agent/tasks/${taskId}`;
      await apiRequest(path, { method: operation === "cancel" ? "POST" : "DELETE" });
      void queryClient.invalidateQueries({ queryKey: AGENT_TASKS_KEY });
    } catch {
      setVoiceError(
        operation === "cancel"
          ? "This action could not be cancelled. Please try again."
          : "Activity could not be deleted. Please try again.",
      );
    } finally {
      activityRequestsRef.current.delete(taskId);
      setActivityPendingIds((current) => {
        const next = new Set(current);
        next.delete(taskId);
        return next;
      });
    }
  }

  const capabilities = capabilitiesQuery.data;
  const tasks = agentTasksQuery.data ?? [];
  const listeningNow =
    callActive &&
    !microphoneMuted &&
    (voiceState === "listening" ||
      voiceState === "wake_listening" ||
      voiceState === "activated" ||
      awaitingWakeCommand ||
      wakeActivated);
  const visualizerStatus =
    capabilitiesQuery.isError || capabilities?.enabled === false || voiceState === "error"
      ? "Error"
      : capabilitiesQuery.isLoading
        ? "Thinking"
        : voiceState === "speaking"
          ? "Speaking"
          : voiceState === "executing"
            ? "Executing"
            : voiceState === "processing" || voiceState === "awaiting_clarification"
              ? "Thinking"
              : listeningNow
                ? "Listening"
                : "Idle";
  const visualizerMessage =
    visualizerStatus === "Error"
      ? "JARVIS needs attention."
      : voiceState === "requesting_permission"
        ? "Waiting for microphone permission."
        : microphoneMuted && callActive && visualizerStatus === "Idle"
          ? "Your microphone is muted."
          : visualizerStatus === "Listening"
            ? "I'm listening..."
            : visualizerStatus === "Thinking"
              ? "Let me think..."
              : visualizerStatus === "Executing"
                ? "Working on your request..."
                : visualizerStatus === "Speaking"
                  ? "Here's what I found."
                  : "Ready when you are.";
  const microphoneReactive = listeningNow;
  const visualizerSource = microphoneReactive
    ? "Live microphone input"
    : voiceState === "speaking"
      ? "Status animation · speech output audio is not exposed"
      : "Status-based animation";

  return (
    <main className={`agent-world agent-world-${voiceState}`} data-state={voiceState}>
      <div className="agent-world-backdrop" aria-hidden="true" />
      <header className="agent-world-header">
        <div className="agent-world-brand-group">
          <span className="agent-world-corner-brand">J.A.R.V.I.S.</span>
          <Link to="/" className="agent-return-button">
            <ArrowLeft size={16} />
            <span>Back to Dashboard</span>
          </Link>
        </div>
        <div className="agent-world-controls">
          <button
            type="button"
            className={`agent-world-icon-button ${handsFree ? "agent-world-hands-free-active" : ""}`}
            aria-label={
              handsFree
                ? "Switch to continuous conversation"
                : `Switch to ${voiceModePreferencesRef.current.wakePhrase} wake-word standby`
            }
            aria-pressed={handsFree}
            onClick={() => void toggleHandsFree()}
            disabled={!capabilities?.enabled || !Recognition}
          >
            <Activity size={17} />
            <span>Wake word {handsFree ? "On" : "Off"}</span>
          </button>
          <button
            type="button"
            className={`agent-world-icon-button agent-world-microphone-permission-${microphonePermission}`}
            title={`Microphone permission: ${microphonePermission}`}
            aria-label={
              !callActive
                ? `Microphone permission: ${microphonePermission}`
                : microphoneMuted
                  ? "Unmute microphone"
                  : "Mute microphone"
            }
            aria-pressed={microphoneMuted}
            onClick={toggleMicrophoneMute}
            disabled={!callActive}
          >
            {microphoneMuted ? <MicOff size={17} /> : <Mic size={17} />}
            <span>
              {microphonePermission === "denied"
                ? "Microphone denied"
                : microphoneMuted
                  ? "Mic muted"
                  : "Microphone"}
            </span>
          </button>
          <button
            type="button"
            className="agent-world-icon-button"
            aria-label={muted ? "Unmute spoken responses" : "Mute spoken responses"}
            aria-pressed={muted}
            onClick={() => {
              const nextMuted = !mutedRef.current;
              mutedRef.current = nextMuted;
              setMuted(nextMuted);
              if (nextMuted) stopSpeaking();
            }}
          >
            {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
            <span>{muted ? "Unmute" : "Mute"}</span>
          </button>
          <button
            type="button"
            className="agent-world-icon-button"
            aria-expanded={activityOpen}
            onClick={() => setActivityOpen((current) => !current)}
          >
            <Activity size={17} />
            <span>Activity</span>
          </button>
          <button
            type="button"
            className="agent-world-end-call"
            onClick={endCall}
            disabled={!callActive}
          >
            <PhoneOff size={15} />
            <span>End Call</span>
          </button>
        </div>
      </header>

      <section className="agent-world-stage" aria-label="JARVIS voice assistant">
        <div
          className={`agent-visualizer agent-visualizer-${voiceState}${successPulse ? " agent-visualizer-success" : ""}`}
          data-audio-source={microphoneReactive ? "microphone" : "status"}
        >
          <div className="agent-energy-field-stage">
            <AgentEnergyField
              state={voiceState}
              audioReactive={microphoneReactive}
              microphoneLevelRef={microphoneLevelRef}
              reduceMotion={preferencesQuery.data?.reduceMotion ?? false}
            />
          </div>
          <div className="agent-visualizer-caption">
            <span className="agent-world-wordmark">JARVIS</span>
            <span className="agent-world-subtitle">PERSONAL AI SYSTEM</span>
            <span
              className={`agent-visualizer-status agent-visualizer-status-${visualizerStatus.toLowerCase()}`}
              role="status"
              aria-live="polite"
            >
              {visualizerStatus}
            </span>
            <p>{visualizerMessage}</p>
            <span className="agent-visualizer-source">{visualizerSource}</span>
          </div>
        </div>

        <div className="agent-world-conversation" aria-live="polite" aria-atomic="true">
          {latestUtterance && (
            <p className="agent-world-utterance">
              <span>You</span>
              {transcriptPreview || latestUtterance}
            </p>
          )}
          {response && (
            <div className="agent-world-response">
              <span>JARVIS</span>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{response}</ReactMarkdown>
            </div>
          )}
          {progress && <p className="agent-world-progress">{progress}</p>}
          {callActive && (
            <form className="agent-world-text-command" onSubmit={submitTextInstruction}>
              <label htmlFor="agent-text-command">Type a command instead</label>
              <div>
                <input
                  id="agent-text-command"
                  value={textInstruction}
                  onChange={(event) => setTextInstruction(event.target.value)}
                  placeholder="Ask JARVIS..."
                  disabled={busy}
                  maxLength={4_000}
                  autoComplete="off"
                />
                <button type="submit" disabled={busy || !textInstruction.trim()}>
                  <Send size={15} />
                  <span>Send</span>
                </button>
              </div>
            </form>
          )}
        </div>
        {transcriptTurns.length > 0 && (
          <details
            className="agent-world-transcript"
            open={transcriptOpen}
            onToggle={(event) => setTranscriptOpen(event.currentTarget.open)}
          >
            <summary>
              Conversation history ·{" "}
              {transcriptTurns.filter((turn) => turn.speaker === "you").length} turns
            </summary>
            <ol>
              {transcriptTurns.map((turn) => (
                <li key={turn.id} className={`agent-transcript-${turn.speaker}`}>
                  <span>{turn.speaker === "you" ? "YOU" : "JARVIS"}</span>
                  <p>{turn.text}</p>
                </li>
              ))}
            </ol>
          </details>
        )}

        {capabilities && !capabilities.enabled && (
          <div className="agent-world-notice" role="alert">
            <ShieldCheck size={16} />
            <span>Agent Mode is unavailable right now.</span>
          </div>
        )}
        {voiceNotice && (
          <div className="agent-world-notice" role="status">
            <Activity size={15} />
            <span>{voiceNotice}</span>
            <button type="button" onClick={() => setVoiceNotice("")}>
              Dismiss
            </button>
          </div>
        )}
        {capabilitiesQuery.isError && (
          <div className="agent-world-notice" role="alert">
            <CircleAlert size={16} />
            <span>Agent Mode could not connect. Check the API connection and retry.</span>
            <button type="button" onClick={() => void capabilitiesQuery.refetch()}>
              <RotateCw size={14} /> Retry
            </button>
          </div>
        )}
        {!Recognition && (
          <div className="agent-world-notice" role="status">
            <CircleAlert size={16} />
            <span>
              Voice input is not supported by this browser. Try a current browser with speech
              recognition.
            </span>
          </div>
        )}
        {voiceError && (
          <div className="agent-world-error" role="alert">
            <span>{voiceError}</span>
            <button type="button" aria-label="Dismiss message" onClick={() => setVoiceError("")}>
              <X size={15} />
            </button>
          </div>
        )}

        {pendingNavigationTask && (
          <div className="agent-world-confirm" role="group" aria-label="Confirm website navigation">
            <span>
              Open{" "}
              <strong>
                {parsePendingNavigation(pendingNavigationTask.result)?.label ?? "this website"}
              </strong>{" "}
              in a new tab?
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => openPendingNavigation(pendingNavigationTask)}
            >
              <ExternalLink size={15} /> Confirm and open
            </button>
            <button
              type="button"
              className="agent-world-confirm-cancel"
              disabled={busy}
              onClick={() => cancelPendingNavigation(pendingNavigationTask)}
            >
              Cancel
            </button>
          </div>
        )}

        {taskCandidates.length > 0 && (
          <div className="agent-world-task-choices" role="group" aria-label="Choose a task">
            {taskCandidates.map((task) => (
              <button
                type="button"
                key={task.id}
                disabled={busy}
                onClick={() => {
                  if (candidateAction === "complete") void completeTask(task);
                  else {
                    setTaskCandidates([]);
                    setCandidateAction(null);
                    setPendingDeleteTask(task);
                    moveState("awaiting_clarification");
                    speakResponse(
                      `Please confirm before I delete “${task.title}”.`,
                      "awaiting_clarification",
                      false,
                    );
                  }
                }}
              >
                {task.title}
              </button>
            ))}
          </div>
        )}
        {pendingDeleteTask && (
          <div className="agent-world-confirm" role="group" aria-label="Confirm task deletion">
            <span>
              Delete <strong>{pendingDeleteTask.title}</strong> from your task list?
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void deleteTask(pendingDeleteTask)}
            >
              <Trash2 size={15} /> Delete task
            </button>
            <button
              type="button"
              className="agent-world-confirm-cancel"
              disabled={busy}
              onClick={() => {
                setPendingDeleteTask(null);
                speakResponse("I kept the task. Nothing was deleted.");
              }}
            >
              Keep task
            </button>
          </div>
        )}

        <div className="agent-world-controls-row">
          <button
            type="button"
            className={`agent-world-microphone ${recognitionActive || voiceState === "listening" || voiceState === "requesting_permission" ? "agent-world-microphone-active" : ""}`}
            onClick={() => {
              if (!callActive) {
                void startCall("continuous");
              } else {
                endCall();
              }
            }}
            disabled={!callActive && (!capabilities?.enabled || !Recognition)}
            aria-label={
              callActive
                ? "Stop voice conversation"
                : voiceModePreferencesRef.current.continuousConversationEnabled
                  ? "Start continuous voice conversation"
                  : "Start push-to-talk voice conversation"
            }
            aria-pressed={callActive}
          >
            {callActive ? <PhoneOff size={25} /> : <Mic size={25} />}
          </button>
          <span className="agent-world-mic-label">
            {!callActive
              ? voiceModePreferencesRef.current.continuousConversationEnabled
                ? "Start continuous conversation"
                : "Start push-to-talk conversation"
              : microphoneMuted
                ? "Microphone muted"
                : voiceState === "listening"
                  ? "Listening"
                  : voiceState === "requesting_permission"
                    ? "Allow microphone access"
                    : voiceState === "speaking"
                      ? "JARVIS is speaking"
                      : voiceState === "processing" || voiceState === "executing"
                        ? "Working on your request"
                        : handsFree
                          ? `Waiting for "${voiceModePreferencesRef.current.wakePhrase}"`
                          : continuousConversation
                            ? "Continuous conversation is active"
                            : "Push-to-talk conversation is active"}
          </span>
          {voiceState === "speaking" && (
            <button type="button" className="agent-world-stop" onClick={stopSpeaking}>
              <Square size={13} fill="currentColor" /> Interrupt and listen
            </button>
          )}
          {callActive && !microphoneMuted && voiceError && !busy && (
            <button type="button" className="agent-world-stop" onClick={resumeVoiceListening}>
              <RotateCw size={13} /> Resume listening
            </button>
          )}
          {voiceState === "processing" && conversationBusy && (
            <button type="button" className="agent-world-stop" onClick={interruptConversation}>
              <Square size={13} fill="currentColor" /> Stop response
            </button>
          )}
        </div>
      </section>

      {activityOpen && (
        <aside className="agent-world-activity" aria-label="Agent activity history">
          <div className="agent-world-activity-heading">
            <div>
              <span className="agent-world-subtitle">VERIFIED ACTIONS</span>
              <h2>Recent activity</h2>
            </div>
            <button
              type="button"
              aria-label="Close activity"
              onClick={() => setActivityOpen(false)}
            >
              <X size={17} />
            </button>
          </div>
          {agentTasksQuery.isLoading ? (
            <p className="agent-world-activity-state">
              <LoaderCircle size={15} /> Loading activity…
            </p>
          ) : agentTasksQuery.isError ? (
            <div className="agent-world-activity-state">
              <span>Activity could not be loaded.</span>
              <button type="button" onClick={() => void agentTasksQuery.refetch()}>
                Retry
              </button>
            </div>
          ) : tasks.length ? (
            <div className="agent-task-list">
              {tasks.map((task) => (
                <AgentTaskCard
                  key={task.id}
                  task={task}
                  onCancel={() => void runActivityMutation(task.id, "cancel")}
                  cancelPending={activityPendingIds.has(task.id)}
                  onDelete={() => void runActivityMutation(task.id, "delete")}
                  deletePending={activityPendingIds.has(task.id)}
                  onConfirmNavigation={() => setPendingNavigationTask(task)}
                />
              ))}
            </div>
          ) : (
            <div className="agent-world-activity-state">
              <Clock3 size={16} />
              <span>Confirmed actions will appear here.</span>
            </div>
          )}
        </aside>
      )}
    </main>
  );
}

function AgentTaskCard({
  task,
  onCancel,
  cancelPending,
  onDelete,
  deletePending,
  onConfirmNavigation,
}: {
  task: AgentTask;
  onCancel: () => void;
  cancelPending: boolean;
  onDelete: () => void;
  deletePending: boolean;
  onConfirmNavigation: () => void;
}) {
  const active = activeStatuses.includes(task.status);
  const pendingNavigation =
    task.status === "awaiting_approval" ? parsePendingNavigation(task.result) : null;
  const terminalIcon =
    task.status === "completed" ? (
      <Check size={14} />
    ) : active ? (
      <Clock3 size={14} />
    ) : (
      <CircleAlert size={14} />
    );

  return (
    <details
      className={`agent-task-card agent-task-${task.status}`}
      open={Boolean(pendingNavigation)}
    >
      <summary>
        <span className="agent-task-status-icon">{terminalIcon}</span>
        <span className="agent-task-main">
          <strong>{task.instruction}</strong>
          <small>
            <span className={`agent-status-dot agent-status-${task.status}`} />
            {statusLabels[task.status]} · {new Date(task.createdAt).toLocaleString()}
          </small>
        </span>
        {active && (
          <button
            type="button"
            className="agent-cancel-button"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onCancel();
            }}
            disabled={cancelPending}
          >
            {cancelPending ? <LoaderCircle size={14} /> : <Square size={12} />}
            Cancel
          </button>
        )}
        {!active && (
          <button
            type="button"
            className="agent-delete-button"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onDelete();
            }}
            disabled={deletePending}
            aria-label={`Delete history for ${task.instruction}`}
          >
            {deletePending ? <LoaderCircle size={14} /> : <Trash2 size={14} />}
          </button>
        )}
      </summary>
      <div className="agent-task-detail">
        {pendingNavigation && (
          <div className="agent-navigation-confirm">
            <span>
              Open <strong>{pendingNavigation.label}</strong> in a new tab?
            </span>
            <button type="button" className="secondary-button" onClick={onConfirmNavigation}>
              <ExternalLink size={14} /> Confirm and open
            </button>
          </div>
        )}
        {task.steps.length > 0 && (
          <ol className="agent-timeline">
            {task.steps.map((step) => (
              <li key={step.id} className={`agent-step agent-step-${step.status}`}>
                <span className="agent-step-marker">
                  {step.status === "completed" ? <Check size={12} /> : <span />}
                </span>
                <div>
                  <strong>{step.description}</strong>
                  <small>
                    {step.tool === "planner" ? "Planning" : `${step.risk}-risk action`} ·{" "}
                    {statusLabels[step.status]}
                  </small>
                  {step.result && <p>{step.result}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
        {task.result && !pendingNavigation && <p className="agent-task-result">{task.result}</p>}
        {task.completedAt && (
          <time className="agent-task-completed">
            Updated {new Date(task.completedAt).toLocaleString()}
          </time>
        )}
      </div>
    </details>
  );
}
