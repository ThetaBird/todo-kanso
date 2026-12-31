import { randomBytes } from 'node:crypto'
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { IMAGE_CHUNK, IMAGE_MAX } from './images'

const directory = () => join(homedir(), '.todo-kanso', 'images')

function checkImage(data: string): void {
  const header = atob(data.slice(0, 24))
  const size = data.length * 3 / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
  const declared = new DataView(Uint8Array.from(header, (c) => c.charCodeAt(0)).buffer)
  if (header.slice(0, 4) !== 'RIFF' || !/^WEBPVP8[ XL]/.test(header.slice(8)) || size > IMAGE_MAX || declared.getUint32(4, true) + 8 !== size) {
    throw new Error('Invalid or oversized WebP image.')
  }
}

export async function readImage(name: unknown): Promise<string> {
  if (typeof name !== 'string' || !/^[a-f0-9]{32}\.webp$/.test(name)) throw new Error('Invalid image name.')
  const file = join(directory(), name)
  const info = await lstat(file)
  if (!info.isFile() || info.size > IMAGE_MAX) throw new Error('Invalid image file.')
  const data = await readFile(file, 'base64')
  checkImage(data)
  return data
}

export function imageUploader() {
  const uploads = new Map<string, { panel: string; data: string }>()
  return async (panel: string, { token, offset, chunk, last }: Record<string, unknown>) => {
    if (
      (token !== null && typeof token !== 'string') || typeof last !== 'boolean' ||
      typeof chunk !== 'string' || !chunk || chunk.length > IMAGE_CHUNK || chunk.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(chunk) || (!last && chunk.includes('='))
    ) throw new Error('Invalid image chunk.')
    const key = token ?? randomBytes(16).toString('hex')
    const upload = token === null ? { panel, data: '' } : uploads.get(key)
    if (!upload || upload.panel !== panel || upload.data.length !== offset) throw new Error('Image upload expired. Try again.')
    uploads.delete(key)
    upload.data += chunk
    if (upload.data.length > Math.ceil(IMAGE_MAX / 3) * 4) throw new Error('Image is too large.')
    if (!last) {
      if (uploads.size >= 8) uploads.delete(uploads.keys().next().value!)
      uploads.set(key, upload)
      return key
    }
    checkImage(upload.data)
    await mkdir(directory(), { recursive: true })
    const name = key + '.webp'
    await writeFile(join(directory(), name), upload.data, { encoding: 'base64', flag: 'wx', mode: 0o600 })
    return name
  }
}
