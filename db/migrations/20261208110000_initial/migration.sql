-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "EventKind" AS ENUM ('COMMENT', 'DM');

-- CreateEnum
CREATE TYPE "RunStatus" AS ENUM ('RUNNING', 'WAITING', 'PAUSED', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "SendMode" AS ENUM ('PRIVATE_COMMENT_REPLY', 'PUBLIC_COMMENT_REPLY', 'DIRECT_MESSAGE');

-- CreateEnum
CREATE TYPE "ActionState" AS ENUM ('READY', 'SENDING', 'ACCEPTED', 'UNCERTAIN', 'FAILED');

-- CreateTable
CREATE TABLE "InstagramAccount" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "tokenRef" TEXT NOT NULL,

    CONSTRAINT "InstagramAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstagramEvent" (
    "accountId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "kind" "EventKind" NOT NULL,
    "postId" TEXT,
    "text" TEXT,
    "replyToMid" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "routedAt" TIMESTAMP(3),

    CONSTRAINT "InstagramEvent_pkey" PRIMARY KEY ("accountId","key")
);

-- CreateTable
CREATE TABLE "AutomationRun" (
    "accountId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "triggerKey" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "completedStepIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "skippedStepIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "variables" JSONB NOT NULL DEFAULT '{}',
    "status" "RunStatus" NOT NULL DEFAULT 'RUNNING',
    "cursorStepId" TEXT,
    "cursorKind" TEXT,
    "cursorPinned" BOOLEAN NOT NULL DEFAULT false,
    "stepOccurrence" INTEGER NOT NULL DEFAULT 1,
    "activeWaitId" TEXT,
    "activeWaitStepId" TEXT,
    "activeWaitSince" TIMESTAMP(3),
    "causeEventKey" TEXT,
    "pauseReason" TEXT,
    "pausedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AutomationRun_pkey" PRIMARY KEY ("accountId","id")
);

-- CreateTable
CREATE TABLE "DmAssignment" (
    "accountId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "waitId" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "DmAssignment_pkey" PRIMARY KEY ("accountId","eventKey","runId")
);

-- CreateTable
CREATE TABLE "OutboundAction" (
    "accountId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "stepOccurrence" INTEGER NOT NULL,
    "causeEventKey" TEXT NOT NULL,
    "mode" "SendMode" NOT NULL,
    "state" "ActionState" NOT NULL DEFAULT 'READY',
    "retryJobId" UUID,
    "sendingJobId" UUID,
    "sendingJobAttempt" INTEGER,
    "messageText" TEXT,
    "replyWaitId" TEXT,
    "sendStartedAt" TIMESTAMP(3),
    "providerDmMid" TEXT,
    "providerPublicReplyId" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "failureReason" TEXT,

    CONSTRAINT "OutboundAction_pkey" PRIMARY KEY ("accountId","runId","stepOccurrence","causeEventKey")
);

-- CreateIndex
CREATE INDEX "InstagramAccount_customerId_idx" ON "InstagramAccount"("customerId");

-- CreateIndex
CREATE INDEX "InstagramEvent_accountId_senderId_routedAt_idx" ON "InstagramEvent"("accountId", "senderId", "routedAt");

-- CreateIndex
CREATE INDEX "AutomationRun_accountId_senderId_status_idx" ON "AutomationRun"("accountId", "senderId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationRun_accountId_triggerKey_key" ON "AutomationRun"("accountId", "triggerKey");

-- CreateIndex
CREATE INDEX "DmAssignment_accountId_runId_waitId_processedAt_idx" ON "DmAssignment"("accountId", "runId", "waitId", "processedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OutboundAction_retryJobId_key" ON "OutboundAction"("retryJobId");

-- CreateIndex
CREATE UNIQUE INDEX "OutboundAction_accountId_providerDmMid_key" ON "OutboundAction"("accountId", "providerDmMid");

-- AddForeignKey
ALTER TABLE "InstagramEvent" ADD CONSTRAINT "InstagramEvent_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "InstagramAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_accountId_triggerKey_fkey" FOREIGN KEY ("accountId", "triggerKey") REFERENCES "InstagramEvent"("accountId", "key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DmAssignment" ADD CONSTRAINT "DmAssignment_accountId_eventKey_fkey" FOREIGN KEY ("accountId", "eventKey") REFERENCES "InstagramEvent"("accountId", "key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DmAssignment" ADD CONSTRAINT "DmAssignment_accountId_runId_fkey" FOREIGN KEY ("accountId", "runId") REFERENCES "AutomationRun"("accountId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundAction" ADD CONSTRAINT "OutboundAction_accountId_runId_fkey" FOREIGN KEY ("accountId", "runId") REFERENCES "AutomationRun"("accountId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundAction" ADD CONSTRAINT "OutboundAction_accountId_causeEventKey_fkey" FOREIGN KEY ("accountId", "causeEventKey") REFERENCES "InstagramEvent"("accountId", "key") ON DELETE RESTRICT ON UPDATE CASCADE;
