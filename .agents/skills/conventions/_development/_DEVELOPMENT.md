# DEVELOPMENT

- Before adding a new dependency, technology, or service, check whether its provider publishes official agent skills.
  - Install every applicable skill before starting that work.
  - If no official skill is available, say so in the change summary.
- Install skills with `npx skills` into `.agents/skills/` in the same change.

## Routing

| Action | Read |
| --- | --- |
| Create or work in a monorepo; create or initialize a monorepo; or add applications or third-party services, or extend deployment in an existing monorepo | [MONOREPO](./_monorepo/_MONOREPO.md) |
| Configure environment variables or service ports | [ENV](./ENV.md) |
| Add, change, or remove workarounds, or update dependencies | [WORKAROUNDS](./WORKAROUNDS.md) |
| Write, refactor, or review code, including standalone CLI scripts | [CODE_COMMON](./CODE_COMMON.md) |
| Organize or change modular code, interfaces, or imports | [CODE_STRUCTURE](./CODE_STRUCTURE.md) |
| Add or change logging within a service or application | [SHARED_LOGGER](./SHARED_LOGGER.md) |
| Set up JavaScript or TypeScript tooling, choose a Node package manager, or manage Node dependencies; write or review JavaScript or TypeScript code; or set up TypeScript or change its source layout or imports | [JS TS](./_js_ts/_JS_TS.md) |
| Choose a language for, create, change, or document CLI scripts | [CLI_SCRIPTS](./CLI_SCRIPTS.md) |
