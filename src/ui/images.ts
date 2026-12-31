import { esc } from './html'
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
    const unavailable = () => {
      const button = image.closest('button')
      if (button) {
        button.title = `${image.alt} is unavailable on this computer`
        button.setAttribute('aria-label', button.title)
        button.disabled = true
      }
      image.replaceWith(document.createTextNode('Missing'))
    }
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

export const IMAGE_REF = /!\[([^\]\r\n]*)\]\(~\/\.todo-kanso\/images\/([a-f0-9]{32}\.webp)\)/g

export function imageStrip(text: string, first: number): string {
  return Array.from(text.matchAll(IMAGE_REF), ([, label, name], i) => {
    const n = first + i
    return `<div class="task-image">
      <button type="button" data-action="preview-image" aria-label="Preview image #${n}" title="${esc(label)}"><img data-image="${name}" alt="${esc(label || 'Image')}" /><span>#${n}</span></button>
      <button type="button" data-action="remove-image" data-index="${i}" aria-label="Remove image #${n}" title="Remove image">×</button>
    </div>`
  }).join('')
}

function chip(n: number, markdown: string): HTMLElement {
  const span = document.createElement('span')
  span.className = 'image-chip'
  span.contentEditable = 'false'
  span.dataset.markdown = markdown
  span.textContent = `Image #${n}`
  return span
}

export function imageEditor(text: string, first: number): HTMLElement {
  const area = document.createElement('div')
  area.contentEditable = 'plaintext-only'
  area.setAttribute('role', 'textbox')
  area.setAttribute('aria-multiline', 'true')
  let start = 0
  for (const match of text.matchAll(IMAGE_REF)) {
    area.append(text.slice(start, match.index), chip(first++, match[0]))
    start = match.index + match[0].length
  }
  // Chromium keeps a final newline as a caret placeholder in plaintext-only editors.
  area.append(text.slice(start) + (text.endsWith('\n') ? '\n' : ''))
  return area
}

export function editorText(area: HTMLElement): string {
  if (area instanceof HTMLTextAreaElement) return area.value
  return [...area.childNodes].map(nodeText).join('').replace(/\n$/, '')
}

function nodeText(node: Node): string {
  if (node instanceof HTMLElement && node.dataset.markdown) return node.dataset.markdown
  return node.textContent ?? ''
}

export function editorSelection(area: HTMLElement): [number, number] {
  if (area instanceof HTMLTextAreaElement) return [area.selectionStart, area.selectionEnd]
  const selection = getSelection()
  if (!selection?.rangeCount || !area.contains(selection.anchorNode)) {
    const end = editorText(area).length
    return [end, end]
  }
  const range = selection.getRangeAt(0)
  function offset(node: Node, position: number): number {
    const before = document.createRange()
    before.setStart(area, 0)
    before.setEnd(node, position)
    return [...before.cloneContents().childNodes].map(nodeText).join('').length
  }
  return [offset(range.startContainer, range.startOffset), offset(range.endContainer, range.endOffset)]
}

export function setCaret(area: HTMLElement, at: number): void {
  area.focus()
  if (area instanceof HTMLTextAreaElement) return area.setSelectionRange(at, at)
  for (const node of area.childNodes) {
    const length = nodeText(node).length
    if (node instanceof Text && at <= length) {
      getSelection()?.collapse(node, at)
      return
    }
    at -= length
  }
}

export function linkImageNumbers(body: HTMLElement, first: number, count: number): void {
  if (!count) return
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (node.data.includes('[Image #') && !node.parentElement?.closest('button, a, code')) nodes.push(node)
  }
  for (const node of nodes) {
    const parts = node.data.split(/(\[Image #\d+\])/g)
    node.replaceWith(...parts.map((part, i) => {
      if (i % 2 === 0) return part
      const index = Number(part.slice(8, -1)) - first
      if (index < 0 || index >= count) return part
      const link = document.createElement('button')
      link.type = 'button'
      link.dataset.action = 'preview-image'
      link.dataset.index = String(index)
      link.className = 'image-ref'
      link.append('[Image ')
      const number = document.createElement('span')
      number.textContent = part.slice(7, -1)
      link.append(number, ']')
      return link
    }))
  }
}
