# CLI SCRIPTS

## Scope

Apply these rules to standalone CLI scripts in any language, including shell, TypeScript, and Python. Apply the layout and header rules to their helper modules and test scripts. Treat an entry point intended for people to run directly as a user-facing command.

Follow the application's conventions for application code, configuration, build tooling, bundler plugins, and application tests and their helpers. Classify files by purpose even when Node, Yarn, or a `package.json` script launches them.

## Files and execution

- Use the repository's `scripts/` for repository-wide commands and `<service-dir>/scripts/` for commands specific to a service or application. Use the same layout in either tree.
- Place user-facing shell commands directly in `<scope>/`. Name the scope for the area its commands manage, such as `db` or `deploy`.

```text
scripts/
  utils/                       # global utility scripts which can be reused in any scope
  <scope>/
    <command>.sh               # user-facing shell command
    utils/                     # runtime utilities and modules for this scope
      <utility>.<ext>
      <domain>/                # multiple utilities for the same domain
    tests/                     # CLI tests, runners, fixtures, and test-only helpers
```

- Place an extracted runtime helper in `scripts/utils/` when multiple scopes use it or the task explicitly calls for reuse across scopes. Otherwise, use `scripts/<scope>/utils/`. For callers in different services, share one copy in the repository's `scripts/utils/`.
- Keep each scope's CLI tests, runners, fixtures, and test-only helpers in `scripts/<scope>/tests/`. Create directories when they have files to hold.
- Use `snake_case` filenames and the extension for the file's language. Preserve existing public command names.
- Put the interpreter shebang on line one and set the executable bit on scripts intended for direct execution, including user-facing shell commands. Resolve helpers and bundled files relative to the script so it runs from any working directory.
- When moving files, limit the move to the requested scope. Preserve how commands resolve user-supplied paths and access configuration and data. Leave dependency, vendor, and generated files in place.

## Simplicity and responsibility

- Expose each independently runnable user operation as its own shell command. Keep status, logs, stop, backup, and restore individually callable when a scope provides them.
- Implement simple operations in the shell command. Keep local steps and functions there. Extract an executable utility only for an independent operation with defined inputs and results. Put shared runtime functions in an importable module.
- When a command needs another language, delegate from the shell entry point to a runtime utility. Use the project's existing language for that work when available. Change an existing script's language only when the task requires it. In agent workflows, invoke executable utilities directly as needed.

## Script headers

- Start every script, including internal utilities and test scripts, with a short comment block immediately after any shebang and required language directives. State why someone would use the script, what it does, and what it outputs or changes.
- Include a runnable example of normal use in the header, with any required arguments. If the script accepts optional inputs, show a second invocation using one. For sourced or imported helpers, show how to load and use them. For tests managed by a runner, show the runner command.
- State the starting directory for each set of usage examples. From the repository root, a service-local example can use `cd services/api && ./scripts/db/status.sh`.

```sh
#!/bin/sh
# Inspect database logs when a connection fails.
# Print recent log entries from the configured database container.
# Run from the repository root
#   ./scripts/db/logs.sh
#   ./scripts/db/logs.sh --tail 20
```

## User-facing help

- Implement `--help` for every user-facing command, including wrappers. Handle it before validating required arguments, loading configuration or credentials, checking external tools, or prompting.
- Print the command's purpose, invocation syntax, supported arguments and options, non-secret defaults, and basic usage examples to stdout. Exit with status `0` without making network calls or changing state.
- Verify this behavior for each new or changed user-facing command. Invoke its entry point with only `--help` from outside the repository, with stdin closed and required settings unset.

## Confirmation and input

- Validate each required input before the request or change that depends on it. Validate non-secret inputs before requesting secrets. Keep secrets out of command-line arguments, logs, and documentation.
- When prompting for a value, display its default if it has one and accept Enter for that default. Retry an invalid response at the same prompt. Reject unknown options and invalid CLI arguments. If required input is missing in a non-interactive run, exit with an error identifying what to supply.
- Before the first change, show the target and planned actions, including any access, downloads, and persistent settings. Obtain one explicit confirmation for the whole plan, including its helpers. On refusal, an empty response, or end of input, exit before making changes.
- If a conflict or an action outside the confirmed plan arises, stop and explain what needs a decision. On retries, preserve existing data and keys, reuse settings and resources, and skip completed changes.

## Output and documentation

- Write results to stdout and prompts and diagnostics to stderr. Limit default output to required input, significant results, and the next action. If supported, use `--verbose` for detailed diagnostics and `--check` for checks that leave state unchanged.
- Exit with status `0` on success. On failure, report the cause and next action to stderr, stop dependent work, and exit with a nonzero status.
- Keep README instructions to prerequisites, a command, and the next step. Link to canonical process documentation. Keep the header, `--help`, and README examples consistent with the implemented arguments.
