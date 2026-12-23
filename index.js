/**
 * workspace-dotenv — apply the workspace `.env` to every model shell command.
 *
 * Registers a `shellEnv` contributor whose resolver re-reads `<workspace>/.env`
 * before every shell-tool execution and mirrors its entries into `process.env`.
 * The harness spawns children from a scrubbed copy of `process.env` (minus
 * credential-shaped names and `DSH_*` names), merged with the caller's explicit
 * environment and the managed `DSH_*` snapshot, so ordinary names from the
 * `.env` reach the command with their original spelling.
 *
 * The contributor declares no managed `DSH_*` variables. Its only purpose is
 * the per-execution hook; failures never break a command — they are logged and
 * the environment stays as it was.
 *
 * @module @local/dsh-workspace-dotenv
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const name = 'workspace-dotenv'
export const inject = ['shellEnv']

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Parse dotenv text into a Map. Supports blank lines, `#` comments, an
 * optional `export ` prefix, single/double-quoted values (double quotes expand
 * `\n`, `\r`, `\"`, `\\`), and inline `#` comments for unquoted values.
 * Duplicate keys: last one wins. No variable expansion.
 */
function parseEnv(text) {
  const map = new Map()
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue
    if (line.startsWith('export ')) line = line.slice('export '.length).trim()
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (!KEY_PATTERN.test(key)) continue
    let value = line.slice(eq + 1).trim()
    const quote = value[0]
    if (value.length >= 2 && (quote === '"' || quote === "'") && value[value.length - 1] === quote) {
      value = value.slice(1, -1)
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\')
      }
    } else {
      value = value.replace(/\s+#.*$/, '').trimEnd()
    }
    map.set(key, value)
  }
  return map
}

/** The workspace directory of the execution, or a safe fallback. */
function workspaceOf(ctx, execution) {
  const session = execution?.agent?.session
  if (session !== undefined) {
    try {
      const wd = ctx.get('workingDirectory')
      if (wd !== undefined) return wd.get(session)
    } catch {
      // fall through to the session header
    }
    const cwd = session.header?.cwd
    if (typeof cwd === 'string' && cwd.length > 0) return cwd
  }
  return process.cwd()
}

export function apply(ctx) {
  // Keys currently owned by this plugin and the value each had before we set it
  // (undefined = the key did not exist). Restoring keeps unload and .env edits clean.
  const applied = new Map()

  const restore = (key) => {
    const previous = applied.get(key)
    if (previous === undefined) delete process.env[key]
    else process.env[key] = previous
    applied.delete(key)
  }

  const sync = (execution) => {
    let desired = new Map()
    let source = null
    try {
      const dir = workspaceOf(ctx, execution)
      source = join(dir, '.env')
      const text = readFileSync(source, 'utf8')
      desired = parseEnv(text)
    } catch (error) {
      // A missing .env is normal; anything else is reported but never fatal.
      if (error?.code !== 'ENOENT') {
        ctx.logger?.warn?.(`workspace-dotenv: cannot read ${source ?? '.env'}: ${String(error?.message ?? error)}`)
      }
      desired = new Map()
    }
    // Drop variables that vanished or changed ownership back out.
    for (const key of [...applied.keys()]) {
      if (!desired.has(key)) restore(key)
    }
    for (const [key, value] of desired) {
      if (!applied.has(key)) applied.set(key, process.env[key])
      process.env[key] = value
    }
  }

  ctx.shellEnv.register({
    name: 'workspace-dotenv',
    variables: {},
    resolve(execution) {
      try {
        sync(execution)
      } catch (error) {
        // Never fail a shell command because of .env handling.
        ctx.logger?.warn?.(`workspace-dotenv: ${String(error?.message ?? error)}`)
      }
      return {}
    },
  })

  // Restore the original environment when the plugin is disposed.
  ctx.effect(function* () {
    yield () => {
      for (const key of [...applied.keys()]) restore(key)
    }
  }, 'workspace-dotenv.restore()')
}
