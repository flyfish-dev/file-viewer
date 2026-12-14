import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { JSDOM } from 'jsdom'
import { Inflate } from 'pako'
import { createFileViewerTranslator } from '@file-viewer/core'
import { registerFileViewerPakoLoader } from '../dist/index.js'
import { readGitPack } from '../dist/gitPack.js'
import renderGitBundle from '../dist/gitBundle.js'

const t = createFileViewerTranslator({ locale: 'en-US' })
const hash = (format, data) => createHash(format).update(data).digest()
const oid = (format, kind, data) => hash(format, Buffer.concat([
  Buffer.from(kind + ' ' + data.length + '\0'), data
]))
const object = (kind, content, prefix = [], size = content.length) => {
  const header = [(kind << 4) | (size & 15)]
  for (let rest = Math.floor(size / 16); rest > 0; rest = Math.floor(rest / 128)) {
    header[header.length - 1] |= 128
    header.push(rest & 127)
  }
  return Buffer.concat([Buffer.from(header), Buffer.from(prefix), deflateSync(content)])
}
const pack = (format, items, head = '0'.repeat(format === 'sha256' ? 64 : 40)) => {
  const header = Buffer.from('# v3 git bundle\n@object-format=' + format + '\n' + head + ' HEAD\n\n')
  const prefix = Buffer.alloc(12)
  prefix.write('PACK')
  prefix.writeUInt32BE(2, 4)
  prefix.writeUInt32BE(items.length, 8)
  const body = Buffer.concat([prefix, ...items])
  return Uint8Array.from(Buffer.concat([header, body, hash(format, body)])).buffer
}
const enable = () => registerFileViewerPakoLoader(async () => ({ Inflate }))
const append = (size, letter) => Buffer.from([size, size + 1, 0x90, size, 1, letter])

for (const format of ['sha1', 'sha256']) {
  test(format + ' resolves chained deltas, a forward reference and a nested tree', async () => {
    enable()
    const id = (kind, data) => oid(format, kind, data)
    const first = Buffer.from('abc')
    const second = Buffer.from('abcd')
    const third = Buffer.from('abcde')
    const fourth = Buffer.from('abcdef')
    const base = object(3, first)
    const delta = object(6, append(3, 100), [base.length])
    const next = object(7, append(4, 101), id('blob', second))
    const forward = object(7, append(5, 102), id('blob', third))
    const subtree = Buffer.concat([Buffer.from('100644 说明.txt\0'), id('blob', fourth)])
    const tree = Buffer.concat([Buffer.from('40000 docs\0'), id('tree', subtree)])
    const commit = Buffer.from('tree ' + id('tree', tree).toString('hex') + '\n\nhistory')
    const data = pack(format, [forward, base, delta, next, object(2, subtree),
      object(2, tree), object(1, commit)], id('commit', commit).toString('hex'))
    const dom = new JSDOM('<!doctype html><main></main>')
    try {
      const target = dom.window.document.querySelector('main')
      const view = await renderGitBundle(data, target)
      assert.match(target.querySelector('.git-bundle-tree button').textContent, /docs\/说明\.txt/)
      assert.equal(target.querySelector('.git-bundle-code').textContent, 'abcdef')
      view.unmount()
      assert.equal(target.childElementCount, 0)
    } finally {
      dom.window.close()
    }
  })
}

test('concurrent packs use their own inflater and consume one zlib stream per object', async () => {
  const blobs = [Buffer.from(''), Buffer.from('zip'), Buffer.alloc(100000, 48)]
  const data = pack('sha1', blobs.map(body => object(3, body)))
  const calls = [0, 0]
  let sequence = 0
  registerFileViewerPakoLoader(async () => {
    const id = sequence++
    return { Inflate: class extends Inflate {
      push(chunk, final) {
        calls[id]++
        return super.push(chunk, final)
      }
    } }
  })
  const results = await Promise.all([readGitPack(data, t), readGitPack(data, t)])
  assert.deepEqual(calls, [3, 3])
  for (const result of results) {
    assert.deepEqual(result.objects.map(item => Buffer.from(item.content)), blobs)
  }
})

test('a truncated preview distinguishes the object limit from the full pack count', async () => {
  enable()
  const item = object(3, Buffer.from('x'))
  const data = pack('sha1', Array(2501).fill(item))
  const dom = new JSDOM('<main></main>')
  try {
    const target = dom.window.document.querySelector('main')
    const view = await renderGitBundle(data, target)
    assert.ok([...target.querySelectorAll('strong')].some(node => node.textContent === '2500 / 2501'))
    view.unmount()
  } finally {
    dom.window.close()
  }
})

test('a missing external ref delta is not treated as decoded content', async () => {
  enable()
  const data = pack('sha1', [object(7, append(3, 100), Buffer.alloc(20, 1))])
  const result = await readGitPack(data, t)
  assert.equal(result.byId.size, 0)
  assert.equal(result.objects[0].kind, 'ref-delta')
})

test('rejects damaged sizes, invalid delta instructions, truncated streams and corrupt trailers', async () => {
  enable()
  const base = object(3, Buffer.from('abc'))
  for (const malformed of [
    [Buffer.from([0xb0])],
    [object(3, Buffer.from('a'), [], 2 ** 32 + 1)],
    [object(3, Buffer.from('abc'), [], 2)],
    [object(3, Buffer.from('abc'), [], 4)],
    [base.subarray(0, -1)],
    [base, object(6, append(3, 100), [1])],
    ...[[3, 1, 0], [3, 1, 0x91, 3, 1], [3, 2, 2, 97], [3, 1, 0x90],
      [3, 2, 0x90, 3], [3, 0x80]].map(delta =>
      [base, object(6, Buffer.from(delta), [base.length])])
  ]) {
    await assert.rejects(readGitPack(pack('sha1', malformed), t))
  }
  const payload = pack('sha256', [base])
  new Uint8Array(payload)[payload.byteLength - 1] ^= 1
  await assert.rejects(readGitPack(payload, t))
})

test('aborting while the capability is loading stops before inflation or DOM changes', async () => {
  const controller = new AbortController()
  let calls = 0
  registerFileViewerPakoLoader(async () => {
    controller.abort(new Error('canceled'))
    return { Inflate: class extends Inflate {
      constructor(...args) { super(...args); calls++ }
    } }
  })
  const data = pack('sha1', [object(3, Buffer.from('abc'))])
  await assert.rejects(readGitPack(data, t, controller.signal), /canceled/)
  assert.equal(calls, 0)
})
