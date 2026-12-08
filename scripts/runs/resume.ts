// Resume one paused run at an unfinished step in the deployed configuration.
// Run from the repository root, using the same code and database as the deployed workers.
//   pnpm runs:resume --account shop-ig --run RUN_ID --occurrence 3 --step replacement-email
//   pnpm runs:resume --account shop-ig --run RUN_ID --occurrence 3 --step replacement-email --cursor email
import { parseArgs } from 'node:util'
import { connect } from './utils/connect'

async function main() {
  const { values } = parseArgs({
    options: {
      account: { type: 'string' },
      run: { type: 'string' },
      occurrence: { type: 'string' },
      step: { type: 'string' },
      cursor: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) {
    console.log('Usage: pnpm runs:resume --account ACCOUNT_ID --run RUN_ID --occurrence NUMBER --step STEP_ID [--cursor OLD_STEP_ID]')
    console.log('Resume a paused run using the occurrence from pnpm runs:list-paused.')
    return
  }

  const { account, run, occurrence, step, cursor } = values
  const occurrenceNumber = Number(occurrence)
  if (!account || !run || !step || !Number.isSafeInteger(occurrenceNumber) || occurrenceNumber < 1) {
    throw new Error('Provide --account, --run, --occurrence and --step. See pnpm runs:resume --help.')
  }

  const { automation, close } = await connect()
  try {
    const resumed = await automation.resumePausedRun({
      accountId: account,
      runId: run,
      occurrence: occurrenceNumber,
      stepId: step,
      expectedCursorStepId: cursor,
    })
    if (!resumed) {
      throw new Error('No eligible paused run for that account, occurrence and replacement.')
    }
    console.log('Resume queued.')
  } finally {
    await close()
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Could not resume the run.')
  process.exitCode = 1
})
