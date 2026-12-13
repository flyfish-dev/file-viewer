import type { createFileViewerTranslator } from '@file-viewer/core'
import { loadBundleInflater } from './textTools.js'

const MAX_OBJECTS = 2500
const MAX_DECODED_BYTES = 256 * 1024 * 1024
const MAX_HEADER_BYTES = 8 * 1024 * 1024
const decoder = new TextDecoder()

type InflateConstructor = typeof import('pako').Inflate

type BundleRef = { oid: string; name: string }
type BundlePrerequisite = { oid: string; subject: string }
export type PackObjectKind =
  'commit' | 'tree' | 'blob' | 'tag' | 'ofs-delta' | 'ref-delta' | 'unknown'

export interface BundleHeader {
  signature: string
  capabilities: string[]
  refs: BundleRef[]
  prerequisites: BundlePrerequisite[]
  packOffset: number
  objectFormat: 'sha1' | 'sha256'
}

export interface PackObject {
  oid?: string
  kind: PackObjectKind
  offset: number
  content: Uint8Array
  deltaKind?: Extract<PackObjectKind, 'ofs-delta' | 'ref-delta'>
}

export const toHex = (bytes: Uint8Array) => {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const readUInt32 = (bytes: Uint8Array, offset: number) => {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  )
}

type FileViewerTranslator = ReturnType<typeof createFileViewerTranslator>

const parseHeader = (bytes: Uint8Array, t: FileViewerTranslator): BundleHeader => {
  const lines: string[] = []
  const header = bytes.subarray(0, MAX_HEADER_BYTES)
  let offset = 0
  while (offset < header.length) {
    const next = header.indexOf(10, offset)
    if (next < 0) {
      throw new Error('Git bundle header is incomplete.')
    }
    const rawLine = bytes.subarray(offset, next)
    const line = decoder.decode(rawLine).replace(/\r$/, '')
    offset = next + 1
    if (line === '') {
      break
    }
    if (lines.length >= 65536) throw t.error('gitBundle.error.invalid')
    lines.push(line)
  }

  const signature = lines.shift() || ''
  if (!signature.startsWith('# v') || !signature.includes('git bundle')) {
    throw t.error('gitBundle.error.invalid')
  }

  const capabilities: string[] = []
  const refs: BundleRef[] = []
  const prerequisites: BundlePrerequisite[] = []
  let objectFormat: BundleHeader['objectFormat'] = 'sha1'

  for (const line of lines) {
    if (line.startsWith('@')) {
      capabilities.push(line.slice(1))
      const objectFormatMatch = line.match(/^@object-format=(sha1|sha256)$/)
      if (objectFormatMatch) {
        objectFormat = objectFormatMatch[1] as 'sha1' | 'sha256'
      } else if (line.startsWith('@object-format=')) {
        throw t.error('gitBundle.error.invalid')
      }
      continue
    }
    if (line.startsWith('-')) {
      const [oid = '', ...subject] = line.slice(1).split(/\s+/)
      prerequisites.push({ oid, subject: subject.join(' ') })
      continue
    }
    const [oid = '', ...name] = line.split(/\s+/)
    if (oid) {
      refs.push({ oid, name: name.join(' ') || oid })
    }
  }

  return {
    signature,
    capabilities,
    refs,
    prerequisites,
    packOffset: offset,
    objectFormat
  }
}

function requireBytes(bytes: Uint8Array, offset: number, length: number) {
  if (offset < 0 || length < 0 || offset + length > bytes.length) {
    throw new Error('Truncated Git pack data.')
  }
}

// Pack entries use four low bits for the first size group, delta sizes seven.
// Arithmetic avoids wrapping untrusted variable-length fields through int32.
function readSize(bytes: Uint8Array, offset: number, firstBits = 7) {
  let size = 0
  let scale = 1
  let bits = firstBits
  while (true) {
    requireBytes(bytes, offset, 1)
    const byte = bytes[offset++]
    size += (byte & ((1 << bits) - 1)) * scale
    if (size > MAX_DECODED_BYTES || scale > Number.MAX_SAFE_INTEGER) {
      throw new Error('Git object exceeds the preview limit.')
    }
    if (!(byte & 0x80)) return { size, offset }
    scale *= 2 ** bits
    bits = 7
  }
}

function readOffset(bytes: Uint8Array, offset: number, entry: number) {
  let distance = 0
  while (true) {
    requireBytes(bytes, offset, 1)
    const byte = bytes[offset++]
    distance = distance * 128 + (byte & 0x7f)
    if (distance > entry) throw new Error('Invalid Git delta base offset.')
    if (!(byte & 0x80)) return { base: entry - distance, offset }
    distance++
  }
}

function inflateObject(
  bytes: Uint8Array,
  start: number,
  size: number,
  Inflate: InflateConstructor
) {
  // Each object is one zlib stream. pako leaves the next object's header
  // unread in strm.next_in. Do not allocate a typed array view per input byte.
  const inflator = new Inflate({ windowBits: 15, chunkSize: Math.min(size + 1, 65536) })
  const content = new Uint8Array(size)
  let written = 0
  inflator.onData = (chunk) => {
    if (written + chunk.length > size) throw new Error('Git object exceeds its declared size.')
    content.set(chunk, written)
    written += chunk.length
  }
  inflator.push(bytes.subarray(start), true)
  const consumed = inflator.strm.next_in
  if (
    inflator.err ||
    !inflator.ended ||
    !Number.isSafeInteger(consumed) ||
    consumed <= 0 ||
    written !== size
  ) {
    throw new Error(inflator.msg || 'Git pack object is incomplete.')
  }
  requireBytes(bytes, start, consumed)
  return { content, nextOffset: start + consumed }
}

const kindName = (typeCode: number): PackObjectKind => {
  if (typeCode === 1) return 'commit'
  if (typeCode === 2) return 'tree'
  if (typeCode === 3) return 'blob'
  if (typeCode === 4) return 'tag'
  if (typeCode === 6) return 'ofs-delta'
  if (typeCode === 7) return 'ref-delta'
  return 'unknown'
}

async function digest(format: BundleHeader['objectFormat'], bytes: Uint8Array<ArrayBuffer>) {
  const hash = await globalThis.crypto.subtle.digest(
    format === 'sha256' ? 'SHA-256' : 'SHA-1',
    bytes
  )
  return toHex(new Uint8Array(hash))
}

async function hashObjectId(format: BundleHeader['objectFormat'], object: PackObject) {
  const header = new TextEncoder().encode(`${object.kind} ${object.content.byteLength}\0`)
  const bytes = new Uint8Array(header.length + object.content.length)
  bytes.set(header)
  bytes.set(object.content, header.length)
  return digest(format, bytes)
}

function applyDelta(base: Uint8Array, delta: Uint8Array, reserve: (bytes: number) => void) {
  const original = readSize(delta, 0)
  if (original.size !== base.length) throw new Error('Git delta base size mismatch.')
  const target = readSize(delta, original.offset)
  reserve(target.size)
  const content = new Uint8Array(target.size)
  let cursor = target.offset
  let written = 0
  while (cursor < delta.length) {
    const opcode = delta[cursor++]
    if (!opcode) throw new Error('Reserved Git delta opcode.')
    let source = delta
    let start = cursor
    let length = opcode
    if (opcode & 0x80) {
      source = base
      start = 0
      length = 0
      // Optional bytes keep their original position even when lower bytes are absent.
      for (let bit = 0; bit < 7; bit++) {
        if (!(opcode & (1 << bit))) continue
        requireBytes(delta, cursor, 1)
        if (bit < 4) start += delta[cursor++] * 256 ** bit
        else length += delta[cursor++] * 256 ** (bit - 4)
      }
      if (!length) length = 65536
    } else cursor += length
    requireBytes(source, start, length)
    requireBytes(content, written, length)
    content.set(source.subarray(start, start + length), written)
    written += length
  }
  if (written !== target.size) throw new Error('Git delta target size mismatch.')
  return content
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason || new DOMException('Git preview aborted.', 'AbortError')
}

export async function readGitPack(
  buffer: ArrayBuffer,
  t: FileViewerTranslator,
  signal?: AbortSignal
) {
  checkAbort(signal)
  const input = new Uint8Array(buffer)
  const header = parseHeader(input, t)
  const oidBytes = header.objectFormat === 'sha256' ? 32 : 20
  const bytes = input.subarray(header.packOffset, -oidBytes)
  if (bytes.length < 12 || readUInt32(bytes, 0) !== 0x5041434b)
    throw t.error('gitBundle.error.missingPack')
  const version = readUInt32(bytes, 4)
  if (version !== 2 && version !== 3) throw t.error('gitBundle.error.invalid')
  const count = readUInt32(bytes, 8)
  const Inflate = await loadBundleInflater()
  checkAbort(signal)
  const objects: PackObject[] = []
  const byId = new Map<string, PackObject>()
  const offsets = new Set<number>()
  const pending = new Map<number | string, PackObject[]>()
  const ready: PackObject[] = []
  let remaining = MAX_DECODED_BYTES
  const reserve = (size: number) => {
    if (size > remaining) throw new Error('Git preview exceeds the decoded data limit.')
    remaining -= size
  }
  let cursor = 12
  let checkpoint = performance.now()
  for (let index = 0; index < Math.min(count, MAX_OBJECTS); index++) {
    if (performance.now() - checkpoint >= 12) {
      await new Promise<void>((resume) => setTimeout(resume, 0))
      checkpoint = performance.now()
      checkAbort(signal)
    }
    const offset = cursor
    const { size, offset: body } = readSize(bytes, offset, 4)
    reserve(size)
    const kind = kindName((bytes[offset] >> 4) & 7)
    if (kind === 'unknown') throw t.error('gitBundle.error.invalid')
    cursor = body
    let key: number | string | undefined
    if (kind === 'ofs-delta') {
      const { base, offset: end } = readOffset(bytes, cursor, offset)
      if (!offsets.has(base)) throw t.error('gitBundle.error.invalid')
      key = base
      cursor = end
    } else if (kind === 'ref-delta') {
      requireBytes(bytes, cursor, oidBytes)
      key = toHex(bytes.subarray(cursor, cursor + oidBytes))
      cursor += oidBytes
    }
    const { content, nextOffset } = inflateObject(bytes, cursor, size, Inflate)
    cursor = nextOffset
    const item: PackObject = { offset, kind, content }
    objects.push(item)
    offsets.add(offset)
    if (key === undefined) ready.push(item)
    else {
      item.deltaKind = kind as 'ofs-delta' | 'ref-delta'
      if (!pending.has(key)) pending.set(key, [])
      pending.get(key)!.push(item)
    }
  }
  if (
    count <= MAX_OBJECTS &&
    (cursor !== bytes.length ||
      (await digest(header.objectFormat, bytes)) !== toHex(input.subarray(-oidBytes)))
  ) {
    throw t.error('gitBundle.error.invalid')
  }

  // A resolved delta can itself be a base. Visit dependants once, preserving
  // pack order in the UI and leaving genuinely external prerequisites unresolved.
  for (const base of ready) {
    checkAbort(signal)
    base.oid = await hashObjectId(header.objectFormat, base)
    checkAbort(signal)
    byId.set(base.oid, base)
    for (const key of [base.offset, base.oid]) {
      const children = pending.get(key)
      if (!children) continue
      pending.delete(key)
      for (const child of children) {
        child.content = applyDelta(base.content, child.content, reserve)
        child.kind = base.kind
        ready.push(child)
      }
    }
  }
  checkAbort(signal)
  return { header, objects, byId, oidBytes, declaredCount: count }
}
