import { assert, test } from 'orca/testing'
import { IMAGE_REF, imageMarkdown, insertionRange, removeImage } from './images'

const old = '![old](~/.todo-kanso/images/0123456789abcdef0123456789abcdef.webp)'
const name = 'abcdef0123456789abcdef0123456789/11111111111111111111111111111111.webp'
const ref = '![design.png](~/.todo-kanso/images/abcdef0123456789abcdef0123456789/11111111111111111111111111111111.webp)'

test('attachments round-trip across profiles, old task files and duplicate references', () => {
  assert.equal(imageMarkdown('design.png', name), ref)
  assert.deepEqual(Array.from((old + ref).matchAll(IMAGE_REF), m => m[2]), ['0123456789abcdef0123456789abcdef.webp', name])
  assert.equal(removeImage(old + ref + old, 1), old + old)
  assert.equal(removeImage('a ' + old + ' b ' + old, 1), 'a ' + old + ' b ')
  assert.equal(removeImage('before\n' + ref + '\nafter', 0), 'before\nafter')
  assert.equal('![bad](~/.todo-kanso/images/../11111111111111111111111111111111.webp)'.match(IMAGE_REF), null)
})

test('a delayed paste stays anchored while the user types and never removes edits to the selection', () => {
  const at = { text: 'first second', start: 6, end: 6 }
  assert.deepEqual(insertionRange(at, 'first second third'), [6, 6])
  assert.deepEqual(insertionRange(at, 'prefix first second'), [13, 13])
  assert.deepEqual(insertionRange(at, 'first new second'), [6, 6])
  assert.deepEqual(insertionRange({ ...at, end: 12 }, 'first changed'), [6, 6])
  assert.deepEqual(insertionRange({ ...at, end: 12 }, 'first second'), [6, 12])
})
