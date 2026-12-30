export interface AgentSessionContext {
  [key: string]: unknown;
}

export interface AgentSessionSnapshot {
  id: string;
  userId: string;
  status: "active" | "ended";
  context: AgentSessionContext;
  currentTaskId: string | null;
  createdAt: Date;
  updatedAt: Date;
  endedAt: Date | null;
}

export interface CreateAgentTaskInput {
  userId: string;
  instruction: string;
  idempotencyKey: string;
  sessionId?: string;
  priority?: number;
  parentTaskId?: string;
}
