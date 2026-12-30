import type { Prisma } from "@prisma/client";
import { AgentSessionStore } from "./AgentSession.js";
import type { AgentSessionContext, CreateAgentTaskInput } from "./AgentTypes.js";
import { TaskManager } from "./TaskManager.js";

export class AgentOrchestrator {
  constructor(
    private readonly sessions = new AgentSessionStore(),
    private readonly tasks = new TaskManager(),
  ) {}

  createSession(userId: string) {
    return this.sessions.createOrResume(userId);
  }

  getCurrentSession(userId: string) {
    return this.sessions.getCurrent(userId);
  }

  updateSessionContext(userId: string, sessionId: string, context: AgentSessionContext) {
    return this.sessions.updateContext(userId, sessionId, context);
  }

  recordInstruction(userId: string, sessionId: string, instruction: string) {
    return this.sessions.recordInstruction(userId, sessionId, instruction);
  }

  endSession(userId: string, sessionId: string) {
    return this.sessions.end(userId, sessionId);
  }

  async createTask(input: CreateAgentTaskInput, data?: Prisma.AgentTaskUncheckedCreateInput) {
    if (input.sessionId) {
      const session = await this.sessions.getOwnedActive(input.userId, input.sessionId);
      if (!session) return null;
    }
    const task = await this.tasks.create(input, data);
    if (input.sessionId) {
      await this.sessions.setCurrentTask(input.userId, input.sessionId, task.id);
    }
    return task;
  }

  findOwnedTask(userId: string, id: string) {
    return this.tasks.findOwned(userId, id);
  }

  listOwnedTasks(userId: string) {
    return this.tasks.listOwned(userId);
  }
}

export const agentOrchestrator = new AgentOrchestrator();
