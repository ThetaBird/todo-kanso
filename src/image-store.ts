import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { lstat, mkdir, open, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { IMAGE_CHUNK, IMAGE_MAX } from './images'
import { imageDimensions } from './image-dimensions'

const STORAGE_LIMIT = 256 * 1024 * 1024
const UPLOAD_LIFETIME = 5 * 60 * 1000
const CLEANUP_GRACE = 24 * 60 * 60 * 1000
const FILE_NAME = /^[a-f0-9]{32}\.webp$/
const PROFILE = /^[a-f0-9]{32}$/
const errorCode = (error: unknown): unknown => error && typeof error === 'object' && 'code' in error ? error.code : null
const missing = (): Error => Object.assign(new Error('Image file is missing on this computer.'), { code: 'image_missing' })

function checkImage(bytes: Uint8Array): number {
  if (bytes.length > IMAGE_MAX) throw new Error('Image is too large.')
  const dimensions = imageDimensions(bytes)
  if (dimensions.type !== 'image/webp') throw new Error('Stored images must be WebP.')
  return bytes.length
}

export function createImageStore(root: string, profile: string) {
  if (!PROFILE.test(profile)) throw new Error('Invalid image profile.')
  const directory = join(root, profile)
  const uploads = new Map<string, { panel: string; data: string; expires: number }>()
  const recent = new Map<string, { panel: string; expires: number }>()

  function expire(): void {
    const now = Date.now()
    for (const [id, upload] of uploads) if (upload.expires <= now) uploads.delete(id)
    for (const [name, file] of recent) if (file.expires <= now) recent.delete(name)
  }

  function filePath(name: unknown): string {
    if (typeof name !== 'string') throw new Error('Invalid image name.')
    const parts = name.split('/')
    if (parts.length === 1 && FILE_NAME.test(name)) return join(root, name)
    if (parts.length !== 2 || !PROFILE.test(parts[0]) || !FILE_NAME.test(parts[1])) throw new Error('Invalid image name.')
    if (parts[0] !== profile) throw new Error('This image belongs to another profile.')
    return join(directory, parts[1])
  }

  async function inspectDirectory(path: string): Promise<void> {
    const info = await lstat(path)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Image storage must be a regular directory.')
  }

  async function read(name: unknown): Promise<string> {
    const path = filePath(name)
    try {
      await inspectDirectory(root)
      if (typeof name === 'string' && name.includes('/')) await inspectDirectory(directory)
      const info = await lstat(path)
      if (!info.isFile() || info.isSymbolicLink()) throw new Error('Image storage must contain regular files.')
      if (info.size > IMAGE_MAX) throw new Error('Image is too large.')
      const file = await open(path, 'r')
      try {
        const bytes = new Uint8Array(IMAGE_MAX + 1)
        let bytesRead = 0
        while (bytesRead < bytes.length) {
          const chunk = await file.read(bytes, bytesRead, bytes.length - bytesRead, bytesRead)
          if (!chunk.bytesRead) break
          bytesRead += chunk.bytesRead
        }
        if (bytesRead > IMAGE_MAX) throw new Error('Image is too large.')
        const data = bytes.subarray(0, bytesRead)
        checkImage(data)
        return Buffer.from(data).toString('base64')
      } finally { await file.close() }
    } catch (error) {
      if (errorCode(error) === 'ENOENT') throw missing()
      throw error
    }
  }

  async function files(): Promise<{ name: string; size: number; mtimeMs: number }[]> {
    try {
      await inspectDirectory(root)
      await inspectDirectory(directory)
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return []
      throw error
    }
    const result = []
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!FILE_NAME.test(entry.name) || !entry.isFile() || entry.isSymbolicLink()) continue
      const info = await lstat(join(directory, entry.name))
      if (info.isFile() && !info.isSymbolicLink()) result.push({ name: profile + '/' + entry.name, size: info.size, mtimeMs: info.mtimeMs })
    }
    return result
  }

  const unused = (file: { name: string; mtimeMs: number }, referenced: ReadonlySet<string>): boolean =>
    !referenced.has(file.name) && file.mtimeMs <= Date.now() - CLEANUP_GRACE

  async function usage(referenced: ReadonlySet<string>) {
    const entries = await files()
    const unusedFiles = entries.filter((file) => unused(file, referenced))
    return {
      bytes: entries.reduce((sum, file) => sum + file.size, 0),
      limit: STORAGE_LIMIT,
      unusedBytes: unusedFiles.reduce((sum, file) => sum + file.size, 0),
      unusedCount: unusedFiles.length
    }
  }

  async function cleanup(referenced: ReadonlySet<string>) {
    for (const file of await files()) {
      if (!unused(file, referenced)) continue
      await rm(filePath(file.name), { force: true })
      recent.delete(file.name)
    }
    return usage(referenced)
  }

  async function discard(panel: string, name: unknown, referenced: ReadonlySet<string>): Promise<boolean> {
    expire()
    if (typeof name !== 'string' || recent.get(name)?.panel !== panel || referenced.has(name)) return false
    await inspectDirectory(root)
    await inspectDirectory(directory)
    await rm(filePath(name), { force: true })
    recent.delete(name)
    return true
  }

  async function upload(panel: string, { token, offset, chunk, last }: Record<string, unknown>): Promise<string> {
    expire()
    if (
      (token !== null && typeof token !== 'string') || typeof last !== 'boolean' ||
      typeof chunk !== 'string' || !chunk || chunk.length > IMAGE_CHUNK || chunk.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(chunk) || (!last && chunk.includes('='))
    ) throw new Error('Invalid image chunk.')
    const key = token ?? randomBytes(16).toString('hex')
    const pending = token === null ? { panel, data: '', expires: Date.now() + UPLOAD_LIFETIME } : uploads.get(key)
    if (!pending || pending.panel !== panel || pending.data.length !== offset) throw new Error('Image upload expired. Try again.')
    uploads.delete(key)
    pending.data += chunk
    if (pending.data.length > Math.ceil(IMAGE_MAX / 3) * 4) throw new Error('Image is too large.')
    if (!last) {
      if (uploads.size >= 8) throw new Error('Too many image uploads. Try again when another finishes.')
      pending.expires = Date.now() + UPLOAD_LIFETIME
      uploads.set(key, pending)
      return key
    }
    const size = checkImage(Buffer.from(pending.data, 'base64'))
    if ((await usage(new Set())).bytes + size > STORAGE_LIMIT) throw new Error('Image storage limit reached. Remove unused images in Settings.')
    await mkdir(root, { recursive: true, mode: 0o700 })
    await inspectDirectory(root)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await inspectDirectory(directory)
    const name = profile + '/' + key + '.webp'
    try {
      await writeFile(filePath(name), pending.data, { encoding: 'base64', flag: 'wx', mode: 0o600 })
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') await rm(filePath(name), { force: true }).catch(() => undefined)
      throw error
    }
    recent.set(name, { panel, expires: Date.now() + CLEANUP_GRACE })
    return name
  }

  return { read, upload, usage, cleanup, discard }
}
