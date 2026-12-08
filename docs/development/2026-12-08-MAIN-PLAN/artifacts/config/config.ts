import type { AutomationFlow } from '@my/api'
import { filterNewComment } from './filterNewComment'

export const config = {
  flows: [
    {
      id: 'catalog',
      filterNewComment: comment => filterNewComment('catalog', comment),
      steps: [
        { id: 'catalog-link', kind: 'privateReply', text: 'Catalog: https://example.com/catalog' },
      ],
    },
    {
      id: 'pricing',
      filterNewComment: comment => filterNewComment('pricing', comment),
      steps: [
        { id: 'ask', kind: 'privateReply', text: 'What is your email address?', replyFor: 'email' },
        { id: 'ack', kind: 'publicReply', text: 'Sent you a DM!' },
        { id: 'email', kind: 'waitForEmail', saveAs: 'email', invalidText: 'Please send a valid email address.' },
        { id: 'link', kind: 'directMessage', text: 'Pricing: https://example.com/pricing' },
      ],
    },
  ] satisfies AutomationFlow[],
}
