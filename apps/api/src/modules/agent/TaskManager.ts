import type { Prisma } from "@prisma/client";
import { prisma } from "../../database/client.js";
import type { CreateAgentTaskInput } from "./AgentTypes.js";

export class TaskManager {
  async create(input: CreateAgentTaskInput, data?: Prisma.AgentTaskUncheckedCreateInput) {
    return prisma.agentTask.create({
      data:
        data ??
        ({
          userId: input.userId,
          instruction: input.instruction,
          idempotencyKey: input.idempotencyKey,
          sessionId: input.sessionId,
          priority: input.priority ?? 0,
          parentTaskId: input.parentTaskId,
          status: "planning",
        } satisfies Prisma.AgentTaskUncheckedCreateInput),
      select: { id: true },
    });
  }

  async findOwned(userId: string, id: string) {
    return prisma.agentTask.findFirst({
      where: { id, userId },
      include: { steps: { orderBy: { position: "asc" } } },
    });
  }

  async listOwned(userId: string) {
    return prisma.agentTask.findMany({
      where: { userId },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      take: 50,
      include: { steps: { orderBy: { position: "asc" } } },
    });
  }
}
