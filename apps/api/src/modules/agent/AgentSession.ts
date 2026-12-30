import type { Prisma } from "@prisma/client";
import { prisma } from "../../database/client.js";
import type { AgentSessionContext, AgentSessionSnapshot } from "./AgentTypes.js";

function toContext(value: Prisma.JsonValue): AgentSessionContext {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as AgentSessionContext;
  }
  return {};
}

function toSnapshot(session: {
  id: string;
  userId: string;
  status: string;
  context: Prisma.JsonValue;
  currentTaskId: string | null;
  createdAt: Date;
  updatedAt: Date;
  endedAt: Date | null;
}): AgentSessionSnapshot {
  return {
    ...session,
    status: session.status === "ended" ? "ended" : "active",
    context: toContext(session.context),
  };
}

export class AgentSessionStore {
  async createOrResume(userId: string): Promise<AgentSessionSnapshot> {
    const existing = await prisma.agentSession.findFirst({
      where: { userId, status: "active" },
      orderBy: { updatedAt: "desc" },
    });
    if (existing) {
      return toSnapshot(
        await prisma.agentSession.update({
          where: { id: existing.id },
          data: { updatedAt: new Date() },
        }),
      );
    }
    return toSnapshot(
      await prisma.agentSession.create({
        data: { userId, status: "active", context: {} },
      }),
    );
  }

  async getCurrent(userId: string): Promise<AgentSessionSnapshot | null> {
    const session = await prisma.agentSession.findFirst({
      where: { userId, status: "active" },
      orderBy: { updatedAt: "desc" },
    });
    return session ? toSnapshot(session) : null;
  }

  async getOwnedActive(userId: string, sessionId: string): Promise<AgentSessionSnapshot | null> {
    const session = await prisma.agentSession.findFirst({
      where: { id: sessionId, userId, status: "active" },
    });
    return session ? toSnapshot(session) : null;
  }

  async updateContext(
    userId: string,
    sessionId: string,
    patch: AgentSessionContext,
  ): Promise<AgentSessionSnapshot | null> {
    const session = await prisma.agentSession.findFirst({
      where: { id: sessionId, userId, status: "active" },
    });
    if (!session) return null;
    const context = { ...toContext(session.context), ...patch };
    return toSnapshot(
      await prisma.agentSession.update({
        where: { id: sessionId },
        data: { context: context as Prisma.JsonObject },
      }),
    );
  }

  async recordInstruction(
    userId: string,
    sessionId: string,
    instruction: string,
  ): Promise<AgentSessionSnapshot | null> {
    const session = await prisma.agentSession.findFirst({
      where: { id: sessionId, userId, status: "active" },
    });
    if (!session) return null;
    const context = toContext(session.context);
    const previous = Array.isArray(context.recentInstructions)
      ? context.recentInstructions.filter((value): value is string => typeof value === "string")
      : [];
    const recentInstructions = [...previous, instruction].slice(-20);
    return toSnapshot(
      await prisma.agentSession.update({
        where: { id: sessionId },
        data: {
          context: {
            ...context,
            recentInstructions,
            lastInstruction: instruction,
          } as Prisma.JsonObject,
        },
      }),
    );
  }

  async setCurrentTask(
    userId: string,
    sessionId: string,
    taskId: string,
  ): Promise<AgentSessionSnapshot | null> {
    const session = await prisma.agentSession.findFirst({
      where: { id: sessionId, userId, status: "active" },
    });
    if (!session) return null;
    return toSnapshot(
      await prisma.agentSession.update({
        where: { id: sessionId },
        data: { currentTaskId: taskId },
      }),
    );
  }

  async end(userId: string, sessionId: string): Promise<AgentSessionSnapshot | null> {
    const session = await prisma.agentSession.findFirst({
      where: { id: sessionId, userId, status: "active" },
    });
    if (!session) return null;
    return toSnapshot(
      await prisma.agentSession.update({
        where: { id: sessionId },
        data: { status: "ended", endedAt: new Date(), currentTaskId: null },
      }),
    );
  }
}
