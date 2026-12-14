// Older DOS and regional Windows code pages aren't part of the Encoding
// Standard. Load only iconv-lite's single-byte data, not its Node codecs or
// multibyte tables. Its supplemental entries take precedence over generated ones.
import generated from 'iconv-lite/encodings/sbcs-data-generated.js'
import supplemental from 'iconv-lite/encodings/sbcs-data.js'

const tables = { ...generated, ...supplemental }

function tableFor(label: string) {
  let key = label.toLowerCase().replace(/[^a-z0-9]/g, '')
  for (let i = 0; i < 8; i++) {
    const entry = tables[key]
    if (typeof entry === 'string') key = entry
    else return entry?.chars
  }
}

export function supports(label: string) {
  return !!tableFor(label)
}

export function decodeSingleByte(bytes: Uint8Array, label: string): string {
  const chars = tableFor(label)
  if (!chars) throw new RangeError('Unsupported MSG code page')
  const offset = 256 - chars.length
  const chunk = new Uint16Array(Math.min(bytes.length, 4096))
  let result = ''
  for (let i = 0; i < bytes.length; i += chunk.length) {
    const length = Math.min(bytes.length - i, chunk.length)
    for (let j = 0; j < length; j++) {
      const byte = bytes[i + j]
      chunk[j] = byte < offset ? byte : chars.charCodeAt(byte - offset)
    }
    result += String.fromCharCode(...chunk.subarray(0, length))
  }
  return result
}
