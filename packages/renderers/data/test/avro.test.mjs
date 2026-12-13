import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import avsc from 'avsc'
import { readAvroPreview } from '../dist/avro.js'

async function encode(schema, rows, codec) {
  const output = new avsc.streams.BlockEncoder(schema, { codec, blockSize: 96 })
  const chunks = []
  output.on('data', chunk => chunks.push(chunk))
  const done = once(output, 'end')
  for (const row of rows) output.write(row)
  output.end()
  await done
  return Buffer.concat(chunks)
}

function long(value) {
  const n = BigInt(value)
  let bits = (n << 1n) ^ (n >> 63n)
  const out = []
  while (bits >= 128n) {
    out.push(128 | Number(bits & 127n))
    bits >>= 7n
  }
  return Buffer.from([...out, Number(bits)])
}

const concat = (...args) => Buffer.concat(args)
const bytes = b => concat(long(b.length), b)
const text = s => bytes(Buffer.from(s))
const sync = Buffer.alloc(16, 123)
const block = (data, count = 1) => concat(long(count), bytes(data), sync)
function header(schema, codec = 'null') {
  const entries = concat(text('avro.schema'), text(JSON.stringify(schema)), text('avro.codec'), text(codec))
  return concat(Buffer.from([79, 98, 106, 1]), long(-2), bytes(entries), long(0), sync)
}
function container(schema, data, count = 1, codec = 'null') {
  return concat(header(schema, codec), block(data, count))
}
const fields = [
  { name: 'id', type: 'long' },
  { name: 'note', type: ['null', 'string'] },
  { name: 'status', type: { type: 'enum', name: 'Status', symbols: ['done', 'pending'] } },
  { name: 'flags', type: { type: 'array', items: 'boolean' } },
  { name: 'scores', type: { type: 'map', values: 'double' } },
  { name: 'fraction', type: 'float' },
  { name: 'digest', type: { type: 'fixed', name: 'Digest', size: 3 } },
  { name: 'detail', type: { type: 'record', name: 'Detail', fields: [{ name: 'step', type: 'int' }] } },
  { name: 'more', type: ['null', 'Detail'] }
]
const schema = { type: 'record', name: 'examples.Log', fields }
const rows = Array.from({ length: 97 }, (_, i) => ({
  id: i - 48, note: i % 5 === 0 ? null : '记录😀' + i,
  status: i % 2 ? 'pending' : 'done', flags: [true, false],
  scores: { first: -i / 32, second: 42.25 }, fraction: i / 8, digest: Buffer.from([0, 255, i]),
  detail: { step: -1500000000 }, more: i % 3 === 0 ? { step: i } : null
}))

for (const codec of ['null', 'deflate']) {
  test(`Avro ${codec}: compare nested records and named references with an independent encoder`, async () => {
    const packed = await encode(schema, rows, codec)
    const preview = readAvroPreview(packed)
    assert.equal(preview.rows.length, 30)
    assert.equal(JSON.parse(preview.schema).name, 'examples.Log')
    const full = readAvroPreview(new Uint8Array(packed), rows.length)
    assert.equal(full.rows.length, rows.length)
    for (const [i, record] of full.rows.entries()) {
      assert.deepEqual([...record.digest], [...rows[i].digest])
      const normalize = data => JSON.parse(JSON.stringify({ ...data, digest: undefined }))
      assert.deepEqual(normalize(record), normalize(rows[i]))
      if (i < 30) assert.deepEqual(normalize(preview.rows[i]), normalize(rows[i]))
    }
  })
}

test('exact signed 64-bit extremes, recursive names and logical types', () => {
  const ints = [-(1n << 63n), -1n, 0n, (1n << 63n) - 1n]
  const input = container({ type: 'long', logicalType: 'timestamp-micros' }, concat(...ints.map(long)), 4)
  assert.deepEqual(readAvroPreview(input).rows.map(r => r.value),
    ['-9223372036854775808', -1, 0, '9223372036854775807'])
  const recursive = { type: 'record', name: 'example.Item', fields: [
    { name: 'label', type: 'string' }, { name: 'next', type: ['null', 'Item'] }
  ] }
  const value = container(recursive, concat(text('A'), long(1), text('B'), long(0)))
  assert.equal(readAvroPreview(value).rows[0].next.label, 'B')
})

test('negative array counts include a checked byte size, empty values are bounded', () => {
  const schema = { type: 'array', items: 'int' }
  const values = concat(long(7), long(1024))
  const data = concat(long(-2), bytes(values), long(1), long(-3), long(0))
  assert.deepEqual(readAvroPreview(container(schema, data)).rows[0].value, [7, 1024, -3])
  const wrong = Buffer.from(data)
  wrong[1] = 0
  assert.throws(() => readAvroPreview(container(schema, wrong)), /collection size/)
  assert.throws(() => readAvroPreview(container({ type: 'array', items: 'null' }, long(100001))), /Collection/)
  assert.deepEqual(readAvroPreview(Buffer.alloc(0)).rows, [])
  assert.deepEqual(readAvroPreview(header(schema)).rows, [])
})

test('record and map keys remain plain data even for inherited names', () => {
  const input = container({ type: 'map', values: 'int' },
    concat(long(2), text('__proto__'), long(17), text('constructor'), long(2), long(0)))
  const [obj] = readAvroPreview(input).rows
  assert.equal(Object.getPrototypeOf(obj), null)
  assert.equal(obj.__proto__, 17)
  assert.equal(obj.constructor, 2)
  const named = container({ type: 'record', name: 'Record', fields: [{ name: '__proto__', type: 'int' }] }, long(18))
  assert.equal(readAvroPreview(named).rows[0].__proto__, 18)
})

test('no reads past the preview: the selected block must still have a valid sync marker', () => {
  const input = concat(header('int'), block(Buffer.alloc(30), 30), Buffer.from([0xff]))
  assert.equal(readAvroPreview(input).rows.length, 30)
  assert.throws(() => readAvroPreview(input, 31), /Truncated/)
  input[input.length - 2] ^= 1
  assert.throws(() => readAvroPreview(input), /sync marker/)
  assert.throws(() => readAvroPreview(input, Infinity), /limit/)
})

test('reject invalid schemas, invalid UTF-8, invalid indexes and malformed container framing', () => {
  assert.throws(() => readAvroPreview(header({ type: 'enum', name: 'E', symbols: [] })), /enum/)
  for (const union of [
    ['string', { type: 'string' }],
    [{ type: 'map', values: 'long' }, { type: 'map', values: 'double' }],
    [{ type: 'record', name: 'X', fields: [] }, 'X']
  ]) assert.throws(() => readAvroPreview(header(union)), /union/)
  const schema = { type: 'record', name: 'R', fields: [{ name: 'value', type: 'R' }] }
  assert.throws(() => readAvroPreview(container(schema, Buffer.alloc(0))), /nesting/)
  assert.throws(() => readAvroPreview(header({ ...schema, fields: [...schema.fields, ...schema.fields] })), /duplicate field/)
  for (const raw of [
    Buffer.from('FAIL'), header('Unknown'), header('int', 'unknown'), header([['int']]),
    container('string', bytes(Buffer.from([0xc0]))), container('int', Buffer.alloc(10, 255)),
    container('long', long(42).subarray(0, 0)), container('int', long(1n << 34n)),
    container(['null', 'int'], long(2)), container('boolean', Buffer.from([2])),
    container('int', Buffer.alloc(2)), container('double', Buffer.alloc(7)),
    container({ type: 'enum', name: 'E', symbols: ['one'] }, long(1)),
    container('int', long(1), -1), container('bytes', long(-1)), header('int').subarray(0, -1)
  ]) assert.throws(() => readAvroPreview(raw))
})

test('raw DEFLATE checks input exhaustion, truncation and output budget', () => {
  const decode = b => readAvroPreview(container('int', b, 1, 'deflate'))
  const valid = deflateRawSync(long(42))
  assert.equal(decode(valid).rows[0].value, 42)
  assert.throws(() => decode(valid.subarray(0, -1)), /deflate/)
  assert.throws(() => decode(concat(valid, Buffer.from([22]))), /deflate/)
  assert.throws(() => decode(deflateRawSync(Buffer.alloc(32 * 1024 * 1024 + 1))), /Inflated block/)
})
