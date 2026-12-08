import type { AutomationFlow, ConfiguredInstagramAccount } from '@my/api'
import { CATALOG_LINK, PRICING_COPY, SHOP_ACCOUNT_ID } from './constants'
import { filterNewComment } from './filterNewComment'

export const config: { accounts: ConfiguredInstagramAccount[]; flows: AutomationFlow[] } = {
  accounts: [
    { id: SHOP_ACCOUNT_ID, customerId: 'shop', tokenRef: 'INSTAGRAM_TOKEN_SHOP' },
  ],
  flows: [
    {
      id: 'catalog',
      filterNewComment: comment => filterNewComment('catalog', comment),
      steps: [
        { id: 'catalog-link', kind: 'privateReply', text: CATALOG_LINK },
      ],
    },
    {
      id: 'pricing',
      filterNewComment: comment => filterNewComment('pricing', comment),
      steps: [
        { id: 'ask', kind: 'privateReply', text: PRICING_COPY.emailPrompt, replyFor: 'email' },
        { id: 'ack', kind: 'publicReply', text: PRICING_COPY.acknowledgment },
        { id: 'email', kind: 'waitForEmail', saveAs: 'email', invalidText: PRICING_COPY.invalidEmail },
        { id: 'link', kind: 'directMessage', text: PRICING_COPY.link },
      ],
    },
  ],
}
