export type VoiceDiagnosticEvent =
  | "microphone.requested"
  | "microphone.granted"
  | "microphone.failed"
  | "agent.session_created"
  | "agent.session_failed"
  | "recognition.starting"
  | "recognition.listening"
  | "recognition.result"
  | "recognition.error"
  | "recognition.ended"
  | "recognition.restart_scheduled"
  | "conversation.requested"
  | "conversation.response"
  | "conversation.failed"
  | "conversation.activated"
  | "conversation.standby"
  | "conversation.stopped"
  | "command.submitted"
  | "task.execution_started"
  | "task.execution_completed"
  | "task.execution_failed"
  | "speech.queued"
  | "speech.started"
  | "speech.completed"
  | "speech.error"
  | "speech.start_timeout"
  | "speech.completion_timeout"
  | "speech.cancelled";

export interface VoiceDiagnosticMetadata {
  code?: string;
  attempt?: number;
  durationMs?: number;
  resultCount?: number;
  textLength?: number;
  trackCount?: number;
}

export function logVoiceDiagnostic(
  event: VoiceDiagnosticEvent,
  metadata: VoiceDiagnosticMetadata = {},
): void {
  if (!import.meta.env.DEV) return;
  console.debug("[JARVIS voice]", { event, ...metadata });
}
