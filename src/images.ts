// Keep the base64 reply under Orca's 1 MiB result limit and each upload under 64 KiB.
export const IMAGE_MAX = 512 * 1024
export const IMAGE_CHUNK = 48 * 1024

export const IMAGE_REF = /!\[([^\]\r\n]*)\]\(~\/\.todo-kanso\/images\/((?:[a-f0-9]{32}\/)?[a-f0-9]{32}\.webp)\)/g

export function imageMarkdown(filename: string, name: string): string {
  const label = filename.replace(/[[\]\r\n|]/g, ' ').slice(0, 80) || 'Image'
  return `![${label}](~/.todo-kanso/images/${name})`
}

export function removeImage(text: string, index: number): string {
  const match = Array.from(text.matchAll(IMAGE_REF))[index]
  if (!match) return text
  const start = match.index
  const end = start + match[0].length
  const alone = (!start || text[start - 1] === '\n') && (end === text.length || text[end] === '\n')
  if (alone && end === text.length) return text.slice(0, Math.max(0, start - 1))
  return text.slice(0, start) + text.slice(alone ? end + 1 : end)
}

export type Edit = { text: string; start: number; end: number }

/** Move the original paste point with edits before it. Never overwrite a changed selection. */
export function insertionRange({ text, start, end }: Edit, current: string): [number, number] {
  if (text === current) return [start, end]
  if (current.startsWith(text.slice(0, start))) {
    return [start, current.startsWith(text.slice(0, end)) ? end : start]
  }
  if (current.endsWith(text.slice(start))) {
    const shift = current.length - text.length
    return [start + shift, end + shift]
  }
  throw new Error('The text around the paste changed. Please attach the image again.')
}
