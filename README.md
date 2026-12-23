# Workspace dotenv

Loads `<workspace>/.env` into the environment of every model shell command (`pwsh`, `bash`,
and any other consumer of the `shell` seam that builds its child environment from the harness
process environment).

## How it works

The plugin registers a contributor with the `shellEnv` registry (`@deepseek-ai/dsh-shell-env`).
Before **every** shell-tool execution, its resolver

1. locates the calling session's workspace (the live `workingDirectory` registration, falling
   back to the session's recorded directory and then to the process cwd),
2. re-reads `<workspace>/.env` (so edits are picked up without a reload),
3. parses `KEY=VALUE` pairs (blank lines, `#` comments, optional `export ` prefix, single or
   double quotes; inline `#` comments for unquoted values; last duplicate wins; no variable
   expansion), and
4. mirrors them into `process.env` under their original names.

Child processes inherit the scrubbed harness environment plus explicit layers, so the variables
are visible as `$env:NAME` (pwsh) or `$NAME` (bash). Variables that disappear from the file are
removed again, and unloading the plugin restores the environment it found.

Failures never break a command: unreadable files are logged and skipped.

## Limits

- Variables whose names match `KEY`, `PASSWORD`, `SECRET` or `TOKEN` (case-insensitive) are
  stripped from the inherited environment by the harness child-process scrub and do not reach
  commands. `DSH_*` names are reserved for Harness-managed facts and are stripped as well.
  For those, use a different, explicit channel.
- Parsing is deliberately simple: no `${VAR}` expansion, no multiline values.
- Resolution happens synchronously per command; a very large `.env` adds a small per-call cost.
