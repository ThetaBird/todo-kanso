import { execFile } from 'node:child_process'
import { env, platform } from 'node:process'

import { parseBot, type Bot } from './bot-model'

export function parseRoster(value: unknown): Bot[] {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { bots?: unknown }).bots)) throw new Error('Orca returned an invalid bot list.')
  return (value as { bots: unknown[] }).bots.flatMap((value) => {
    if (!value || typeof value !== 'object') return []
    const row = value as Record<string, unknown>
    if (row.paused === true) return []
    const server = row.server as { on?: unknown } | undefined
    if (row.server !== undefined && (!server || typeof server.on !== 'string' || !server.on)) return []
    const bot = parseBot({ id: row.id, name: row.name, ...(server ? { server: server.on } : {}) })
    return bot ? [bot] : []
  })
}

export async function botCli(args: string[], body?: string): Promise<unknown> {
  const command = env.ORCA_CLI_COMMAND?.trim() || (env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : platform === 'linux' ? 'orca-ide' : 'orca')
  if (/\.(cmd|bat)$/i.test(command)) throw new Error('Set ORCA_CLI_COMMAND to the Orca executable, not a Windows shell wrapper.')
  return new Promise((resolve, reject) => {
    const child = execFile(command, [...args, '--json'], { encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      let reply: { ok?: boolean; result?: unknown; error?: { message?: string } }
      try { reply = JSON.parse(stdout) } catch {
        reject(new Error(error ? stderr.trim() || error.message : 'Orca returned invalid JSON.'))
        return
      }
      if (!reply || typeof reply !== 'object' || Array.isArray(reply)) {
        reject(new Error('Orca returned invalid JSON.'))
        return
      }
      if (error || reply.ok === false || reply.error) {
        reject(new Error(reply.error?.message || stderr.trim() || error?.message || 'Orca refused the request.'))
      } else if (!('result' in reply)) reject(new Error('Orca returned no result.'))
      else resolve(reply.result)
    })
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(body ?? '')
  })
}

export const listBots = async (): Promise<Bot[]> => parseRoster(await botCli(['bot', 'list']))

export async function sendBot(bot: Bot, subject: string, body: string): Promise<string> {
  const result = await botCli([
    'orchestration', 'send', '--from', 'todo-kanso', '--to', `bot:${bot.id}`, '--type', 'handoff',
    '--subject', subject, '--body-file', '-', ...(bot.server ? ['--on', bot.server] : [])
  ], body)
  const r = result as { messageId?: unknown; message?: { id?: unknown } } | null
  const id = r?.messageId ?? r?.message?.id
  if (typeof id !== 'string' || !id) throw new Error('Orca returned no delivery receipt. Check the bot before sending again.')
  return id
}
