// List paused automation runs and candidate replacements from the deployed configuration.
// Run from the repository root, using the same code and database as the deployed workers.
//   pnpm runs:list-paused
//   pnpm runs:list-paused --account shop-ig
import { parseArgs } from 'node:util'
import { connect } from './utils/connect'

async function main() {
  const { values } = parseArgs({
    options: { account: { type: 'string' }, help: { type: 'boolean' } },
  })
  if (values.help) {
    console.log('Usage: pnpm runs:list-paused [--account ACCOUNT_ID]')
    console.log('Show paused runs, their expected occurrence and possible replacement steps.')
    return
  }

  const { config } = await import('@my/config')
  const { automation, close } = await connect()
  try {
    const runs = await automation.listPausedRuns(values.account)
    console.log(JSON.stringify(runs.map(run => ({
      accountId: run.accountId,
      runId: run.id,
      flowId: run.flowId,
      cursorStepId: run.cursorStepId,
      activeWaitStepId: run.activeWaitStepId,
      occurrence: run.stepOccurrence,
      reason: run.pauseReason,
      pausedAt: run.pausedAt,
      unfinishedStepIds: config.flows.find(flow => flow.id === run.flowId)?.steps
        .filter(step => !run.completedStepIds.includes(step.id)).map(step => step.id) ?? [],
    })), null, 2))
  } finally {
    await close()
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Could not list paused runs.')
  process.exitCode = 1
})
