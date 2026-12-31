import { assert, test } from 'orca/testing'
import { imageDimensions } from './image-dimensions'

const png = () => Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO1cAAAAASUVORK5CYII='), (c) => c.charCodeAt(0))
const jpeg = () => Uint8Array.from([255, 216, 255, 192, 0, 11, 8, 0, 2, 0, 3, 1, 1, 17, 0, 255, 218, 0, 8, 1, 1, 0, 0, 63, 0, 0, 255, 217])
const webp = () => Uint8Array.from([82, 73, 70, 70, 18, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 76, 5, 0, 0, 0, 47, 2, 64, 0, 0, 0])

test('reads PNG, JPEG and lossless WebP dimensions before allocating decoded pixels', () => {
  assert.deepEqual(imageDimensions(png()), { width: 1, height: 1, type: 'image/png' })
  assert.deepEqual(imageDimensions(jpeg()), { width: 3, height: 2, type: 'image/jpeg' })
  assert.deepEqual(imageDimensions(webp()), { width: 3, height: 2, type: 'image/webp' })
})

test('rejects zero dimensions, decoded images over 32 megapixels and truncated chunks', () => {
  const large = png()
  new DataView(large.buffer).setUint32(16, 8000)
  new DataView(large.buffer).setUint32(20, 8000)
  assert.throws(() => imageDimensions(large), /32 megapixels/)
  const zero = jpeg()
  zero[9] = zero[10] = 0
  assert.throws(() => imageDimensions(zero), /dimensions/)
  for (const bytes of [png().slice(0, 25), jpeg().slice(0, 20), webp().slice(0, 23), new Uint8Array(0)]) {
    assert.throws(() => imageDimensions(bytes), /Invalid|Unsupported/)
  }
  const hugeChunk = webp()
  hugeChunk.fill(255, 16, 20)
  assert.throws(() => imageDimensions(hugeChunk), /Invalid/)
})

test('rejects animated PNG and animated WebP before decoding', () => {
  const animatedPng = png()
  animatedPng.set([97, 99, 84, 76], 37)
  assert.throws(() => imageDimensions(animatedPng), /Animated/)
  const animatedWebp = webp()
  animatedWebp.set([65, 78, 73, 77], 12)
  assert.throws(() => imageDimensions(animatedWebp), /Animated/)
})

test('checks WebP extended canvas against the actual image dimensions', () => {
  const bytes = new Uint8Array(44)
  bytes.set(webp().slice(0, 12))
  bytes[4] = 36
  bytes.set([86, 80, 56, 88, 10, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 1, 0, 0], 12)
  bytes.set(webp().slice(12), 30)
  assert.deepEqual(imageDimensions(bytes), { width: 3, height: 2, type: 'image/webp' })
  bytes[24] = 1
  assert.throws(() => imageDimensions(bytes), /dimensions/)
  bytes[20] = 2
  assert.throws(() => imageDimensions(bytes), /Animated/)
})
