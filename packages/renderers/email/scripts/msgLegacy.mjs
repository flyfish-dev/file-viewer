// Only build-msg-reader.mjs loads this entry: its plugin replaces both
// inputs with arrays of [aliases, base page, edits]. Vite source consumers
// continue to use src/msgLegacy.ts with iconv-lite's original objects.
import generated from 'iconv-lite/encodings/sbcs-data-generated.js'
import supplemental from 'iconv-lite/encodings/sbcs-data.js'

function expandTables() {
  const tables = new Map()
  const pages = [Uint16Array.from({ length: 256 }, (_, i) => i)]
  for (const [aliases, base, edits] of [...generated, ...supplemental]) {
    const page = pages[base].slice()
    // Decimal skip, optional run, then a signed delta in 5-bit groups.
    const edit = /(\d*)(?:~(\d+))?([\x5e-\x7d]*[\x3e-\x5d])/g
    let cursor = 0, previous = 0, match
    while ((match = edit.exec(edits))) {
      cursor += Number(match[1])
      let value = 0
      for (const char of match[3]) value = value * 32 + ((char.charCodeAt(0) - 62) & 31)
      const first = previous + ((value >>> 1) ^ -(value & 1))
      const count = Number(match[2] || 1)
      for (let i = 0; i < count; i++) page[cursor++] = first + i
      previous = first + count - 1
    }
    pages.push(page)
    for (const alias of aliases.split(' ')) tables.set(alias, page)
  }
  return tables
}

const tables = expandTables()

function tableFor(label) {
  return tables.get(label.toLowerCase().replace(/[^a-z0-9]/g, ''))
}

export function supports(label) {
  return !!tableFor(label)
}

export function decodeSingleByte(bytes, label) {
  const chars = tableFor(label)
  if (!chars) throw new RangeError('Unsupported MSG code page')
  const chunk = new Uint16Array(Math.min(bytes.length, 4096))
  let result = ''
  for (let i = 0; i < bytes.length; i += chunk.length) {
    const length = Math.min(bytes.length - i, chunk.length)
    for (let j = 0; j < length; j++) {
      chunk[j] = chars[bytes[i + j]]
    }
    result += String.fromCharCode(...chunk.subarray(0, length))
  }
  return result
}
