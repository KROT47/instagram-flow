import type { AutomationFlow } from '../../contracts'
import type { AutomationRun, Prisma } from '../../db/generated/client'
import { runWhere } from '../../db/runs'
import type { Step } from './context'

export async function advanceRun(
  tx: Prisma.TransactionClient,
  run: AutomationRun,
  flow: AutomationFlow,
  step: Step,
  input?: { causeEventKey: string; variables: Prisma.InputJsonObject },
): Promise<void> {
  const completedStepIds = [...run.completedStepIds, step.id]
  const next = flow.steps.find(candidate =>
    !completedStepIds.includes(candidate.id) && !run.skippedStepIds.includes(candidate.id),
  )
  const clearWait = !next || step.kind === 'waitForEmail'

  await tx.automationRun.update({
    where: runWhere({ accountId: run.accountId, runId: run.id }),
    data: {
      completedStepIds,
      cursorStepId: next?.id ?? null,
      cursorKind: next?.kind ?? null,
      cursorPinned: false,
      stepOccurrence: { increment: 1 },
      status: next ? 'RUNNING' : 'COMPLETED',
      activeWaitId: clearWait ? null : undefined,
      activeWaitStepId: clearWait ? null : undefined,
      activeWaitSince: clearWait ? null : undefined,
      ...input,
    },
  })
}
