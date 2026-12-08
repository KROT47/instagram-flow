import type { AutomationFlow, ConfiguredInstagramAccount } from "@my/api";
import { CATALOG_LINK, PRICING_COPY, SHOP_ACCOUNT_ID } from "./constants";
import { filterNewComment } from "./filterNewComment";

const baseFlowConfig = {
  /**
   * The flow will reuse the active run if it exists, instead of creating a new one.
   * This happens when a user sends two similar comments for the same post.
   * And if this is true, then only one direct message will be sent.
   */
  reuseActiveRun: true,
};

export const config = {
  accounts: [
    {
      id: SHOP_ACCOUNT_ID,
      customerId: "shop",
      tokenRef: "INSTAGRAM_TOKEN_SHOP",
    },
  ],
  flows: [
    {
      ...baseFlowConfig,
      id: "catalog",
      filterNewComment: (comment) => filterNewComment("catalog", comment),
      steps: [{ id: "catalog-link", kind: "privateReply", text: CATALOG_LINK }],
    },
    {
      ...baseFlowConfig,
      id: "pricing",
      filterNewComment: (comment) => filterNewComment("pricing", comment),
      steps: [
        {
          id: "ask",
          kind: "privateReply",
          text: PRICING_COPY.emailPrompt,
          replyFor: "email",
        },
        { id: "ack", kind: "publicReply", text: PRICING_COPY.acknowledgment },
        {
          id: "email",
          kind: "waitForEmail",
          saveAs: "email",
          invalidText: PRICING_COPY.invalidEmail,
        },
        { id: "link", kind: "directMessage", text: PRICING_COPY.link },
      ],
    },
  ],
} as const satisfies {
  accounts: ConfiguredInstagramAccount[];
  flows: AutomationFlow[];
};
