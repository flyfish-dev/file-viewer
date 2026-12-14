import type { LoadMsgCodepages, MsgCodepages } from './msgEncoding.js'

// Resolve the message's ANSI code page before reading synchronous MAPI
// properties. No document bytes or parser state are shared.
let legacy: MsgCodepages | undefined
let cached: { label: string; decoder: TextDecoder } | undefined

function nativeDecoder(label: string) {
  if (cached?.label !== label) cached = { label, decoder: new TextDecoder(label) }
  return cached.decoder
}

export async function resolveEncoding(label: string | undefined, codepage: string, load: LoadMsgCodepages) {
  // WHATWG maps ISO-8859-1 and its aliases to Windows-1252. MSG's explicit
  // Latin-1 page instead preserves controls in the 0x80–0x9f range.
  if (label && label !== 'iso-8859-1') {
    try {
      nativeDecoder(label)
      return label
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
    }
  }
  legacy ??= await load()
  return legacy.supports(codepage) ? codepage : label || codepage
}

export function decode(bytes: Uint8Array, label?: string) {
  // Preserve the previous reader's byte values when no ANSI page is given.
  if (!label) {
    let result = ''
    for (let i = 0; i < bytes.length; i += 4096) result += String.fromCharCode(...bytes.subarray(i, i + 4096))
    return result
  }
  if (legacy && label.startsWith('cp')) return legacy.decodeSingleByte(bytes, label)
  try {
    return nativeDecoder(label).decode(bytes)
  } catch (error) {
    if (!legacy || !(error instanceof RangeError)) throw error
    return legacy.decodeSingleByte(bytes, label)
  }
}
