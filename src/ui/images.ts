import { esc } from './html'
import { IMAGE_CHUNK, IMAGE_MAX, IMAGE_REF, imageMarkdown } from '../images'
import { imageDimensions } from '../image-dimensions'

async function encode(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG or WebP image up to 16 MiB.')
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (imageDimensions(bytes).type !== file.type) throw new Error('The image contents do not match its file type.')
  const bitmap = await createImageBitmap(new Blob([bytes], { type: file.type }))
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Cannot resize this image.')
    const longest = Math.max(bitmap.width, bitmap.height)
    for (let edge = Math.min(2560, longest); edge >= 1; edge = Math.floor(edge * 0.75)) {
      canvas.width = Math.max(1, Math.round(bitmap.width * edge / longest))
      canvas.height = Math.max(1, Math.round(bitmap.height * edge / longest))
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL('image/webp', 0.9)
      if (!url.startsWith('data:image/webp;base64,')) throw new Error('WebP encoding is unavailable.')
      const data = url.split(',')[1]
      if (data.length * 3 / 4 <= IMAGE_MAX) return data
    }
    throw new Error('Image is too large.')
  } finally {
    bitmap.close()
  }
}

export async function uploadImage(file: File): Promise<{ name: string; markdown: string }> {
  const data = await encode(file)
  let token: string | null = null
  for (let offset = 0; offset < data.length; offset += IMAGE_CHUNK) {
    const chunk = data.slice(offset, offset + IMAGE_CHUNK)
    const last = offset + chunk.length === data.length
    const reply: unknown = await orca.plugin.request('images.upload', { token, offset, chunk, last })
    if (typeof reply !== 'string') throw new Error('Could not store the image.')
    token = reply
  }
  if (!token) throw new Error('No image was saved.')
  return { name: token, markdown: imageMarkdown(file.name, token) }
}

export async function loadImage(button: HTMLButtonElement): Promise<void> {
  const name = button.dataset.image
  const img = button.querySelector('img')
  const status = button.querySelector('small')
  if (!name || !img || !status || button.disabled) return
  button.disabled = true
  status.textContent = 'Loading…'
  try {
    const data = await orca.plugin.request('images.read', { name })
    if (typeof data !== 'string') throw new Error('No image data returned.')
    img.src = 'data:image/webp;base64,' + data
    await img.decode()
    img.hidden = false
    status.hidden = true
    button.dataset.action = 'preview-image'
    button.title = img.alt
    button.setAttribute('aria-label', 'Preview ' + img.alt)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Could not load image.'
    const missing = (error as { code?: string } | null)?.code === 'image_missing' || /not found|missing|ENOENT/i.test(reason)
    status.textContent = missing ? 'Missing' : 'Retry'
    button.title = reason + ' Click to retry.'
    button.setAttribute('aria-label', button.title)
    button.dataset.action = 'retry-image'
  } finally {
    button.disabled = false
  }
}

export async function loadImages(box: HTMLElement): Promise<void> {
  const queue = box.querySelectorAll<HTMLButtonElement>('button[data-action="load-image"]')
  for (const button of queue) button.dataset.action = 'loading-image'
  for (const button of queue) {
    if (!button.isConnected) return
    await loadImage(button)
  }
}

export function previewImage(target: HTMLElement): void {
  const image = target.querySelector('img')
  if (!image?.src) return
  const dialog = document.createElement('dialog')
  dialog.className = 'image-preview'
  dialog.setAttribute('aria-label', image.alt)
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = 'Close'
  dialog.append(close, image.cloneNode())
  dialog.onclick = () => dialog.close()
  dialog.onclose = () => dialog.remove()
  dialog.onkeydown = (event) => event.stopPropagation()
  document.body.append(dialog)
  dialog.showModal()
}

export function imageStrip(text: string, first: number): string {
  return Array.from(text.matchAll(IMAGE_REF), ([, label, name], i) => {
    const n = first + i
    return `<div class="task-image">
      <button type="button" data-action="load-image" data-image="${name}" aria-label="Image #${n}"><img hidden alt="${esc(label || 'Image')} #${n}" /><small role="status"></small><span>#${n}</span></button>
      <button type="button" data-action="remove-image" data-index="${i}" aria-label="Remove image #${n}" title="Remove image">×</button>
    </div>`
  }).join('')
}

export async function showImageStorage(): Promise<void> {
  const dialog = document.createElement('dialog')
  dialog.className = 'image-preview image-storage'
  dialog.setAttribute('aria-label', 'Task image storage')
  dialog.innerHTML = `<strong>Task images</strong><p role="status"></p>
    <p>Cleanup permanently deletes copies older than 24 hours that no current task in this profile references.
    Disconnected folders and exported Markdown may still use them. Back up those images first.</p>
    <button type="button" class="text-btn danger" disabled>Remove unused images</button>
    <button type="button">Close</button>`
  const [remove, close] = dialog.querySelectorAll('button')
  const status = dialog.querySelector('p')!
  const size = (bytes: number) => bytes < 1024 ? bytes + ' B' : bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KiB' : (bytes / 1048576).toFixed(1) + ' MiB'
  async function refresh(clean: boolean): Promise<void> {
    remove.disabled = true
    status.textContent = clean ? 'Removing unused images…' : 'Checking storage…'
    try {
      const result = await orca.plugin.request(clean ? 'images.cleanup' : 'images.usage') as {
        bytes: number; limit: number; unusedCount: number; unusedBytes: number
      }
      status.textContent = `${size(result.bytes)} of ${size(result.limit)} used. Eligible for removal: ${result.unusedCount} (${size(result.unusedBytes)}).`
      remove.disabled = result.unusedCount === 0
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Could not check image storage.'
    }
  }
  remove.onclick = () => {
    if (remove.dataset.confirm) {
      delete remove.dataset.confirm
      remove.textContent = 'Remove unused images'
      void refresh(true)
    } else {
      remove.dataset.confirm = 'yes'
      remove.textContent = 'Permanently delete unused images'
    }
  }
  close.onclick = () => dialog.close()
  dialog.onkeydown = event => event.stopPropagation()
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
  await refresh(false)
}
