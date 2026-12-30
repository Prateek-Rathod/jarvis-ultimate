export type AssistantStatus =
  | "ready"
  | "standby"
  | "requesting_permission"
  | "listening"
  | "processing"
  | "executing"
  | "speaking"
  | "error";

let assistantStatus: AssistantStatus = "ready";
const listeners = new Set<() => void>();

export function getAssistantStatus(): AssistantStatus {
  return assistantStatus;
}

export function subscribeToAssistantStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAssistantStatus(status: AssistantStatus): void {
  if (assistantStatus === status) return;
  assistantStatus = status;
  for (const listener of listeners) listener();
}
