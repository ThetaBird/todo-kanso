import { IMAGE_CHUNK, IMAGE_MAX } from '../images'

async function encode(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG or WebP image up to 16 MiB.')
  }
  const bitmap = await createImageBitmap(file)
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

export async function uploadImage(file: File): Promise<string> {
  const data = await encode(file)
  let token: string | null = null
  for (let offset = 0; offset < data.length; offset += IMAGE_CHUNK) {
    const chunk = data.slice(offset, offset + IMAGE_CHUNK)
    const last = offset + chunk.length === data.length
    const reply: unknown = await orca.plugin.request('images.upload', { token, offset, chunk, last })
    if (typeof reply !== 'string') throw new Error('Could not store the image.')
    token = reply
  }
  const label = file.name.replace(/[[\]\r\n|]/g, ' ').slice(0, 80) || 'Image'
  return `![${label}](~/.todo-kanso/images/${token})`
}

export function loadImages(box: HTMLElement): void {
  for (const image of box.querySelectorAll<HTMLImageElement>('img[data-image]:not([src])')) {
    const name = image.dataset.image
    if (!name) continue
    delete image.dataset.image
    const unavailable = () => image.replaceWith(document.createTextNode(`${image.alt} (image unavailable on this computer)`))
    image.onerror = unavailable
    void orca.plugin.request('images.read', { name }).then((data) => {
      if (typeof data !== 'string') return unavailable()
      image.src = 'data:image/webp;base64,' + data
    }, unavailable)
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
