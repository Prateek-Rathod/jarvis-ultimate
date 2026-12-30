-- CreateTable
CREATE TABLE "ConversationShareEmail" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConversationShareEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConversationShareEmail_email_idx" ON "ConversationShareEmail"("email");

-- CreateIndex
CREATE UNIQUE INDEX "ConversationShareEmail_conversationId_email_key" ON "ConversationShareEmail"("conversationId", "email");

-- AddForeignKey
ALTER TABLE "ConversationShareEmail" ADD CONSTRAINT "ConversationShareEmail_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
