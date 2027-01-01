type Dimensions = { width: number; height: number; type: string }

/** Header inspection bounds allocation; the browser still validates the compressed image. */
export function imageDimensions(bytes: Uint8Array): Dimensions {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const invalid = (): never => { throw new Error('Invalid image header or truncated image.') }
  const animated = (): never => { throw new Error('Animated images are not supported.') }
  const has = (at: number, text: string): boolean => [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0))
  const dimensions = (width: number, height: number, type: string): Dimensions => {
    if (!width || !height) throw new Error('Invalid image dimensions.')
    if (width * height > 32_000_000) throw new Error('Images must be at most 32 megapixels.')
    return { width, height, type }
  }
  const le24 = (at: number): number => bytes[at] + bytes[at + 1] * 256 + bytes[at + 2] * 65536

  if (has(0, '\x89PNG\r\n\x1a\n')) {
    if (bytes.length < 33 || view.getUint32(8) !== 13 || !has(12, 'IHDR')) invalid()
    const result = dimensions(view.getUint32(16), view.getUint32(20), 'image/png')
    const depths: Record<number, readonly number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }
    if (!depths[bytes[25]]?.includes(bytes[24]) || bytes[26] || bytes[27] || bytes[28] > 1) invalid()
    let data = false
    for (let at = 33; at + 12 <= bytes.length;) {
      const size = view.getUint32(at)
      const end = at + size + 12
      if (end > bytes.length) invalid()
      if (has(at + 4, 'acTL') || has(at + 4, 'fcTL') || has(at + 4, 'fdAT')) animated()
      if (has(at + 4, 'IHDR')) invalid()
      if (has(at + 4, 'IDAT')) data = true
      if (has(at + 4, 'IEND')) {
        if (!data || size !== 0 || end !== bytes.length) invalid()
        return result
      }
      at = end
    }
    return invalid()
  }

  if (bytes[0] === 255 && bytes[1] === 216) {
    let result: Dimensions | undefined
    let components = 0
    for (let at = 2; at + 4 <= bytes.length;) {
      if (bytes[at++] !== 255) invalid()
      while (bytes[at] === 255) at++
      const marker = bytes[at++]
      if (at + 2 > bytes.length || marker === 0 || marker === 216 || marker === 217) invalid()
      const size = view.getUint16(at)
      if (size < 2 || at + size > bytes.length) invalid()
      if ([192, 193, 194].includes(marker)) {
        if (result || size < 8 || bytes[at + 2] !== 8) invalid()
        components = bytes[at + 7]
        if (![1, 3, 4].includes(components) || size !== 8 + 3 * components) invalid()
        result = dimensions(view.getUint16(at + 5), view.getUint16(at + 3), 'image/jpeg')
      } else if (marker === 218) {
        if (!result || size < 6 || bytes[at + 2] < 1 || bytes[at + 2] > components || size !== 6 + 2 * bytes[at + 2] ||
            bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) invalid()
        return result!
      } else if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker)) invalid()
      at += size
    }
    return invalid()
  }

  if (has(0, 'RIFF') && has(8, 'WEBP')) {
    if (bytes.length < 20 || view.getUint32(4, true) + 8 !== bytes.length) invalid()
    let canvas: Dimensions | undefined
    let result: Dimensions | undefined
    let at = 12
    for (; at + 8 <= bytes.length;) {
      const size = view.getUint32(at + 4, true)
      const data = at + 8
      const end = data + size + size % 2
      if (end > bytes.length) invalid()
      if (has(at, 'ANIM') || has(at, 'ANMF')) animated()
      if (has(at, 'VP8X')) {
        if (canvas || at !== 12 || size !== 10) invalid()
        if (bytes[data] & 2) animated()
        if ((bytes[data] & 0xc1) || bytes[data + 1] || bytes[data + 2] || bytes[data + 3]) invalid()
        canvas = dimensions(le24(data + 4) + 1, le24(data + 7) + 1, 'image/webp')
      } else if (has(at, 'VP8L')) {
        if (result || size < 5 || bytes[data] !== 47 || bytes[data + 4] & 0xe0) invalid()
        const bits = view.getUint32(data + 1, true)
        result = dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, 'image/webp')
      } else if (has(at, 'VP8 ')) {
        if (result || size < 10 || bytes[data] & 1 || !has(data + 3, '\x9d\x01\x2a')) invalid()
        result = dimensions(view.getUint16(data + 6, true) & 0x3fff, view.getUint16(data + 8, true) & 0x3fff, 'image/webp')
      }
      at = end
    }
    if (at !== bytes.length || !result) invalid()
    if (canvas && (canvas.width !== result!.width || canvas.height !== result!.height)) throw new Error('WebP canvas and image dimensions differ.')
    return result!
  }
  throw new Error('Unsupported image format. Choose PNG, JPEG or WebP.')
}
