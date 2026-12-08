import type { InstagramComment } from './entities/instagram/comment'
import type { InstagramDirectMessage } from './entities/instagram/directMessage'

export type { InstagramComment } from './entities/instagram/comment'
export type { InstagramDirectMessage } from './entities/instagram/directMessage'
export { automationStepSchema, stableIdSchema } from './entities/instagramAutomation/flow'
export type { AutomationFlow, AutomationStep } from './entities/instagramAutomation/flow'

export type InstagramEvent = ({ kind: 'COMMENT' } & InstagramComment) | ({ kind: 'DM' } & InstagramDirectMessage)
