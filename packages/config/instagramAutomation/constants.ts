import type { config } from "./config";

type WatchingPost = {
  accountId: string;
  flowId: (typeof config)["flows"][number]["id"];
  postId: string;
  keywords: string[];
};

export const SHOP_ACCOUNT_ID = "shop-ig";

export const WATCHING_POSTS = [
  {
    accountId: SHOP_ACCOUNT_ID,
    flowId: "pricing",
    postId: "*",
    keywords: ["pricing"],
  },
  {
    accountId: SHOP_ACCOUNT_ID,
    flowId: "catalog",
    postId: "post-42",
    keywords: ["catalog", "pricing"],
  },
] satisfies WatchingPost[];

export const PRICING_COPY = {
  emailPrompt: "What is your email address?",
  acknowledgment: "Sent you a DM!",
  invalidEmail: "Please send a valid email address.",
  link: "Pricing: https://example.com/pricing",
};

export const CATALOG_LINK = "Catalog: https://example.com/catalog";
