# DeepSeek Harness Workspace DotEnv Plugin

[![Security](https://github.com/mr-grant/dsh-workspace-dotenv/actions/workflows/security.yml/badge.svg)](https://github.com/mr-grant/dsh-workspace-dotenv/actions/workflows/security.yml)

A plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) that
loads `<workspace>/.env` into the environment of every model shell command (`pwsh`, `bash`,
and any other consumer of the `shell` seam that builds its child environment from the harness
process environment). Without it, variables defined only in a workspace `.env` are invisible to
the commands the agent runs; with it, they are picked up on each command with their original
names.

## Installation

From a local checkout, any of the following works:

- In the DSH desktop/web app: **Plugins** → **Add plugin** → pick (or paste the path of) this
  bundle directory.
- From the CLI: `dsh plugin --profile <name> add <path-to-this-directory>`.

The bundle inserts a single plugin row (`workspace-dotenv`) with no configuration and no
dependencies. It activates in every session of the profile once enabled.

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

## Security

Every push and pull request runs the [Security workflow](https://github.com/mr-grant/dsh-workspace-dotenv/actions/workflows/security.yml):

- **Secret scan (gitleaks)** — the full git history is scanned for committed credentials,
  keys, tokens and other secrets.
- **Dependency audit (npm audit)** — the dependency tree is resolved and audited for known
  vulnerabilities (this package ships with no runtime dependencies, so the audit is expected
  to stay clean).
- **CodeQL (javascript, `security-and-quality`)** — static analysis of the plugin source for
  vulnerabilities and bugs.

The badge at the top of this README reflects the latest audit result on `main`; see the
[Actions page](https://github.com/mr-grant/dsh-workspace-dotenv/actions) for the full log.

## Limits

- Variables whose names match `KEY`, `PASSWORD`, `SECRET` or `TOKEN` (case-insensitive) are
  stripped from the inherited environment by the harness child-process scrub and do not reach
  commands. `DSH_*` names are reserved for Harness-managed facts and are stripped as well.
  For those, use a different, explicit channel.
- Parsing is deliberately simple: no `${VAR}` expansion, no multiline values.
- Resolution happens synchronously per command; a very large `.env` adds a small per-call cost.
