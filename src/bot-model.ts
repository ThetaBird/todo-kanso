export type Bot = { id: string; name: string; server?: string }
export type BotAssignment = Bot & { delivery?: 'sending' | 'sent' | 'unknown'; messageId?: string }

export function parseBot(value: unknown): BotAssignment | null {
  if (!value || typeof value !== 'object') return null
  const r = value as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id || r.id.length > 200 || typeof r.name !== 'string' || !r.name || r.name.length > 200) return null
  if (r.server !== undefined && (typeof r.server !== 'string' || !r.server || r.server.length > 200)) return null
  return {
    id: r.id, name: r.name, ...(typeof r.server === 'string' ? { server: r.server } : {}),
    ...(['sending', 'sent', 'unknown'].includes(String(r.delivery)) ? { delivery: r.delivery as BotAssignment['delivery'] } : {}),
    ...(typeof r.messageId === 'string' ? { messageId: r.messageId } : {})
  }
}

export const botKey = (bot: Bot): string => JSON.stringify([bot.server ?? '', bot.id])
