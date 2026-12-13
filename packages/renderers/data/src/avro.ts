import { Inflate } from 'pako'

// Avro object container files, writer schema only. No schema resolution,
// code generation, external references or RPC in the preview path.
// https://avro.apache.org/docs/1.12.0/specification/#object-container-files
const maxDepth = 64
const maxHeader = 1024 * 1024
const maxDecoded = 32 * 1024 * 1024
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const fail = (message: string): never => { throw new Error('Avro: ' + message) }

class Cursor {
  offset = 0
  private readonly view: DataView
  constructor(readonly bytes: Uint8Array, private readonly budget: { values: number }) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  get remaining() { return this.bytes.length - this.offset }

  take(count: number) {
    if (count < 0 || count > this.remaining) fail('Truncated or invalid byte range')
    const start = this.offset
    this.offset += count
    return this.bytes.subarray(start, this.offset)
  }

  byte() {
    if (!this.remaining) fail('Truncated value')
    return this.bytes[this.offset++]
  }

  long() {
    // Decode the entire signed 64-bit range before converting lengths to JS numbers.
    let value = 0n
    for (let shift = 0; shift <= 63; shift += 7) {
      const byte = this.byte()
      if (shift === 63 && byte > 1) fail('Invalid 64-bit integer')
      value |= BigInt(byte & 127) << BigInt(shift)
      if (byte < 128) return (value >> 1n) ^ -(value & 1n)
    }
    return fail('Invalid integer')
  }

  number() {
    const n = Number(this.long())
    if (!Number.isSafeInteger(n)) fail('Length or index out of range')
    return n
  }

  count() {
    const n = this.number()
    if (n < 0) fail('Negative length or index')
    return n
  }

  string() { return utf8.decode(this.take(this.count())) }

  float(size: 4 | 8) {
    const start = this.offset
    this.take(size)
    return size === 4 ? this.view.getFloat32(start, true) : this.view.getFloat64(start, true)
  }

  consume() {
    if (--this.budget.values < 0) fail('Too many values for a preview')
  }

  // Arrays, maps and the metadata header all use counted, zero-terminated blocks.
  collection(entry: () => void) {
    for (;;) {
      const n = this.number()
      if (!n) return
      if (Math.abs(n) > this.budget.values) fail('Collection exceeds the preview limit')
      let end: number | undefined
      if (n < 0) {
        const size = this.count()
        if (size > this.remaining) fail('Truncated collection')
        end = this.offset + size
      }
      for (let i = 0; i < Math.abs(n); i++) entry()
      if (end !== undefined && end !== this.offset) fail('Wrong collection size')
    }
  }
}

type Reader = (input: Cursor, depth: number) => unknown
type Fields = Record<string, unknown>
const dictionary = (): Fields => Object.create(null)
const isObject = (v: unknown): v is Fields => !!v && typeof v === 'object' && !Array.isArray(v)
const isName = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(s)
const qualify = (name: string, scope: string) => !scope || name.includes('.') ? name : scope + '.' + name
const namedTypes = new Set(['record', 'error', 'fixed', 'enum'])
const primitives = new Map<string, Reader>([
  ['null', () => null],
  ['boolean', input => {
    const b = input.byte()
    if (b > 1) fail('Invalid boolean')
    return !!b
  }],
  ['int', input => {
    const n = input.number()
    if (n < -2147483648 || n > 2147483647) fail('Invalid 32-bit integer')
    return n
  }],
  ['long', input => {
    const n = input.long()
    return Number.isSafeInteger(Number(n)) ? Number(n) : String(n)
  }],
  ['float', input => input.float(4)],
  ['double', input => input.float(8)],
  ['bytes', input => input.take(input.count())],
  ['string', input => input.string()]
])

function schemaReader(schema: unknown) {
  const named = new Map<string, Reader>()
  let nodes = 0
  function compile(value: unknown, namespace = '', level = 0): Reader {
    if (level > maxDepth || ++nodes > 8192) fail('Schema exceeds the preview limit')
    const child = (type: unknown, scope = namespace) => compileBounded(type, scope, level + 1)
    if (Array.isArray(value)) {
      if (!value.length || value.some(Array.isArray)) fail('Invalid union')
      const keys = new Set<string>()
      const branches = value.map(branch => {
        const reader = child(branch)
        // Unions distinguish named types by full name, but can contain only
        // one map or array, regardless of their respective value types.
        const type = isObject(branch) ? branch.type : branch
        if (typeof type !== 'string') return fail('Invalid union branch')
        const key = isObject(branch) && namedTypes.has(type) && typeof branch.name === 'string'
          ? qualify(branch.name, typeof branch.namespace === 'string' ? branch.namespace : namespace)
          : primitives.has(type) || type === 'map' || type === 'array' ? type : qualify(type, namespace)
        if (keys.has(key)) fail('Duplicate union branch')
        keys.add(key)
        return reader
      })
      return (input, depth) => {
        const read = branches[input.count()]
        if (!read) fail('Unknown union branch')
        return read(input, depth + 1)
      }
    }
    const type = isObject(value) ? value.type : value
    if (typeof type !== 'string') return fail('Invalid schema type')
    const primitive = primitives.get(type)
    if (primitive) return primitive
    if (isObject(value) && type === 'array') {
      const item = child(value.items)
      return (input, depth) => {
        const values: unknown[] = []
        input.collection(() => values.push(item(input, depth + 1)))
        return values
      }
    }
    if (isObject(value) && type === 'map') {
      const item = child(value.values)
      return (input, depth) => {
        const map = dictionary()
        input.collection(() => { map[input.string()] = item(input, depth + 1) })
        return map
      }
    }
    if (!isObject(value) || !namedTypes.has(type)) {
      return named.get(qualify(type, namespace)) ?? fail('Unknown named type')
    }
    const name = value.name
    if (typeof name !== 'string' || name.length > 512) return fail('Invalid type name')
    const fullName = qualify(name, typeof value.namespace === 'string' ? value.namespace : namespace)
    if (fullName.length > 512 || !fullName.split('.').every(isName) || named.has(fullName) || primitives.has(fullName)) {
      fail('Invalid or duplicate named type')
    }
    const scope = fullName.slice(0, Math.max(0, fullName.lastIndexOf('.')))
    // Register a placeholder first so recursive records can refer to themselves.
    let read: Reader
    named.set(fullName, (input, depth) => read(input, depth))
    if (type === 'fixed') {
      const size = value.size
      if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return fail('Invalid fixed size')
      read = input => input.take(size)
    } else if (type === 'enum') {
      const symbols = value.symbols
      if (!Array.isArray(symbols) || !symbols.length || !symbols.every(isName) || new Set(symbols).size !== symbols.length) {
        return fail('Invalid enum')
      }
      read = input => symbols[input.count()] ?? fail('Unknown enum symbol')
    } else {
      if (!Array.isArray(value.fields)) return fail('Record fields are missing')
      const seen = new Set<string>()
      const fields = value.fields.map(field => {
        if (!isObject(field) || !isName(field.name) || field.name.length > 512 || seen.has(field.name)) {
          return fail('Invalid or duplicate field name')
        }
        seen.add(field.name)
        return { name: field.name, reader: child(field.type, scope) }
      })
      read = (input, depth) => {
        const record = dictionary()
        for (const field of fields) record[field.name] = field.reader(input, depth + 1)
        return record
      }
    }
    return read
  }

  // Count every nested item, including zero-byte values and named references.
  function compileBounded(value: unknown, namespace = '', level = 0): Reader {
    const read = compile(value, namespace, level)
    return (input, depth) => {
      if (depth > maxDepth) fail('Value nesting exceeds the preview limit')
      input.consume()
      return read(input, depth)
    }
  }
  return compileBounded(schema)
}

function inflateBlock(bytes: Uint8Array, available: number) {
  const stream = new Inflate({ raw: true, chunkSize: 32768 })
  const chunks: Uint8Array[] = []
  let size = 0
  stream.onData = chunk => {
    size += chunk.byteLength
    if (size > available) fail('Inflated block exceeds the preview limit')
    chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk))
  }
  stream.push(bytes, true)
  const state = stream as Inflate & { ended: boolean; strm: { next_in: number } }
  if (stream.err || !state.ended || state.strm.next_in !== bytes.length) fail('Invalid deflate block')
  if (chunks.length === 1) return chunks[0]
  const result = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

export function readAvroPreview(bytes: Uint8Array, limit = 30) {
  const rows: Fields[] = []
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1024) fail('Invalid row limit')
  if (!bytes.length) return { rows, schema: '' }
  const header = new Cursor(bytes.subarray(0, maxHeader), { values: 1024 })
  if (header.byte() !== 79 || header.byte() !== 98 || header.byte() !== 106 || header.byte() !== 1) {
    fail('Invalid object container magic')
  }
  const metadata = new Map<string, Uint8Array>()
  header.collection(() => {
    header.consume()
    const key = header.string()
    if (metadata.has(key)) fail('Duplicate metadata key')
    metadata.set(key, header.take(header.count()))
  })
  const marker = header.take(16)
  const schema = utf8.decode(metadata.get('avro.schema') ?? fail('Missing schema'))
  const codec = metadata.has('avro.codec') ? utf8.decode(metadata.get('avro.codec')) : 'null'
  if (codec !== 'null' && codec !== 'deflate') fail('Unsupported compression codec')
  const read = schemaReader(JSON.parse(schema))
  const budget = { values: 100000 }
  const file = new Cursor(bytes.subarray(header.offset), budget)
  let available = maxDecoded
  while (file.remaining && rows.length < limit) {
    const count = file.count()
    if (!count) fail('Empty data block')
    const block = file.take(file.count())
    const sync = file.take(16)
    if (!marker.every((b, i) => b === sync[i])) fail('Invalid sync marker')
    if (block.length > maxDecoded) fail('Block exceeds the preview limit')
    const payload = codec === 'deflate' ? inflateBlock(block, available) : block
    if (payload.length > available) fail('Decoded data exceeds the preview limit')
    available -= payload.length
    const input = new Cursor(payload, budget)
    const take = Math.min(count, limit - rows.length)
    for (let i = 0; i < take; i++) {
      const value = read(input, 0)
      rows.push(isObject(value) && !(value instanceof Uint8Array) ? value : { value })
    }
    if (count === take && input.remaining) fail('Trailing bytes in data block')
  }
  return { rows, schema }
}
