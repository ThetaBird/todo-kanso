import { IMAGE_REF, removeImage, type Edit } from '../images'
import { TEXT_MAX, type TextField } from '../model'
import { continueList } from './markdown'

const raw = new WeakMap<Node, string>()
const source = (node: Node): string => raw.get(node) ?? node.textContent ?? ''

/** Keep selections and history in Markdown offsets, including the full source of each atomic chip. */
export class MarkdownEditor {
  readonly area = document.createElement('div')
  private undo: Edit[] = []
  private redo: Edit[] = []
  private before?: Edit
  private typing = false
  private value: string

  constructor(readonly field: TextField, text: string, private first: number, private error: (message: string) => void) {
    this.value = text
    const area = this.area
    area.className = 'md-editor'
    area.contentEditable = 'plaintext-only'
    area.setAttribute('role', 'textbox')
    area.setAttribute('aria-multiline', 'true')
    area.setAttribute('aria-label', field === 'description' ? 'Description' : 'Notes')
    area.dataset.placeholder = field === 'description' ? 'Write a description… Markdown and - [ ] checklists work.' : 'Notes…'
    area.oncopy = area.oncut = (event) => {
      if (!event.clipboardData) return
      const { start, end } = this.selection()
      if (start === end) return
      event.preventDefault()
      event.clipboardData.setData('text/plain', this.value.slice(start, end))
      if (event.type === 'cut') this.replace(start, end, '')
    }
    area.onpaste = (event) => {
      if (!event.clipboardData || event.clipboardData.files.length) return
      event.preventDefault()
      const text = event.clipboardData.getData('text/plain')
      if (!text) return
      const { start, end } = this.selection()
      this.replace(start, end, text.replace(/\r\n?/g, '\n'))
    }
    area.ondragstart = event => event.preventDefault()
    area.onkeydown = (event) => {
      if (event.isComposing) return
      const command = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      if (command && !event.altKey && (key === 'z' || key === 'y')) {
        event.preventDefault()
        this.history(key === 'y' || event.shiftKey)
      } else if (event.key === 'Enter' && !command) {
        event.preventDefault()
        const { start, end } = this.selection()
        const line = this.value.slice(this.value.lastIndexOf('\n', start - 1) + 1, start)
        const marker = event.shiftKey ? null : continueList(line)
        if (marker === '') this.replace(start - line.length, start, '')
        else this.replace(start, end, '\n' + (marker ?? ''))
      }
    }
    area.onbeforeinput = (event) => {
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
        event.preventDefault()
        this.history(event.inputType === 'historyRedo')
      } else this.before = this.selection()
    }
    area.oninput = (event) => {
      if (!(event instanceof InputEvent)) return
      const text = [...area.childNodes].map(source).join('')
      if (text === this.value) return
      const previous = this.before ?? this.selection()
      if (text.length > TEXT_MAX) {
        this.restore(previous)
        this.error(`Text must be at most ${TEXT_MAX} characters.`)
        return
      }
      const typing = event.inputType === 'insertText' && previous.start === previous.end
      if (!typing || !this.typing) this.remember(previous)
      this.typing = typing
      this.value = text
      this.number(this.first)
    }
    this.draw()
  }

  get text(): string { return this.value }

  number(first: number): void {
    this.first = first
    this.area.querySelectorAll('.image-chip').forEach((chip, index) => {
      const label = `Image #${first + index}`
      if (chip.textContent !== label) chip.textContent = label
    })
  }

  selection(): Edit {
    const text = this.value
    const selection = getSelection()
    if (!selection?.rangeCount || !this.area.contains(selection.anchorNode)) return { text, start: text.length, end: text.length }
    const range = selection.getRangeAt(0)
    const offset = (node: Node, position: number, end: boolean) => {
      let n = 0
      for (const [i, child] of this.area.childNodes.entries()) {
        if (node === this.area && i === position) return n
        if (raw.has(child) && child.contains(node)) return n + (end ? source(child).length : 0)
        if (child === node) return n + position
        n += source(child).length
      }
      return n
    }
    return { text, start: offset(range.startContainer, range.startOffset, false), end: offset(range.endContainer, range.endOffset, !range.collapsed) }
  }

  select(start: number, end = start): void {
    this.area.focus()
    const point = (offset: number): [Node, number] => {
      for (const child of this.area.childNodes) {
        const size = source(child).length
        if (child instanceof Text && offset <= size) return [child, Math.max(0, offset)]
        offset -= size
      }
      return [this.area, this.area.childNodes.length]
    }
    getSelection()?.setBaseAndExtent(...point(start), ...point(end))
  }

  replace(start: number, end: number, insert: string): void {
    const previous = this.selection()
    const text = this.value.slice(0, start) + insert + this.value.slice(end)
    if (text.length > TEXT_MAX) return this.error(`Text must be at most ${TEXT_MAX} characters.`)
    this.remember(previous)
    const move = (offset: number) => offset < start ? offset : Math.max(offset, end) + insert.length - (end - start)
    this.restore({ text, start: move(previous.start), end: move(previous.end) })
  }

  remove(index: number): void {
    const match = Array.from(this.value.matchAll(IMAGE_REF))[index]
    if (!match) return
    this.remember(this.selection())
    const text = removeImage(this.value, index)
    const at = Math.min(match.index, text.length)
    this.restore({ text, start: at, end: at })
  }

  /** A rejected task save must not leave a dangling reference in the draft or undo stack. */
  forget(discarded: string[], replaced: string): void {
    const keep = (entry: Edit) => !discarded.some(markdown => entry.text.includes(markdown))
    this.undo = this.undo.filter(keep)
    this.redo = this.redo.filter(keep)
    const batch = discarded.join('\n')
    const target = this.value.includes(batch) ? batch : discarded[0]
    const at = Math.max(0, this.value.indexOf(target))
    let text = this.value.replace(target, () => replaced)
    for (const markdown of discarded) text = text.replaceAll(markdown, '')
    if (text !== this.value) this.restore({ text, start: at, end: at + replaced.length })
  }

  private remember(previous: Edit): void {
    this.undo.push(previous)
    if (this.undo.length > 100) this.undo.shift()
    this.redo = []
  }

  private history(forward: boolean): void {
    const entry = (forward ? this.redo : this.undo).pop()
    if (!entry) return
    const other = forward ? this.undo : this.redo
    other.push(this.selection())
    this.restore(entry)
  }

  private restore(entry: Edit): void {
    this.value = entry.text
    this.typing = false
    this.before = undefined
    this.draw()
    this.select(entry.start, entry.end)
    this.area.dispatchEvent(new Event('input', { bubbles: true }))
  }

  private draw(): void {
    const nodes = document.createDocumentFragment()
    let start = 0
    for (const match of this.value.matchAll(IMAGE_REF)) {
      const chip = document.createElement('span')
      chip.className = 'image-chip'
      chip.contentEditable = 'false'
      raw.set(chip, match[0])
      nodes.append(this.value.slice(start, match.index), chip)
      start = match.index + match[0].length
    }
    if (this.value) nodes.append(this.value.slice(start))
    // The caret on a final blank line needs a layout box without another saved newline.
    if (this.value.endsWith('\n')) nodes.append(document.createElement('br'))
    this.area.replaceChildren(nodes)
    this.number(this.first)
  }
}
