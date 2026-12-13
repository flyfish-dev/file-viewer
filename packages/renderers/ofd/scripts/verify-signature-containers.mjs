import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { parseSesSignature } from '../vendor/dltech/ofd/ses_signature_parser.js'

const tlv = (tag, bytes) => {
  const value = Buffer.from(bytes)
  const length = value.length < 128 ? [value.length] : [0x82, value.length >> 8, value.length & 255]
  return Buffer.concat([Buffer.from([tag, ...length]), value])
}
const seq = (...children) => tlv(0x30, Buffer.concat(children))
const integer = value => tlv(2, [value])
const set = (...children) => tlv(0x31, Buffer.concat(children))
const oid = hex => tlv(6, Buffer.from(hex, 'hex'))
const oids = ['2a864886f70d010702', '2a811ccf550601040202']
const contentInfo = (type, content) => seq(oid(type), tlv(0xa0, content))
const signedData = () => seq(integer(3), set(seq(oid('2a811ccf55018311'))), seq(oid('2a864886f70d010701')), set())
async function parse(bytes) {
  const warnings = []
  const warn = console.warn
  console.warn = (...args) => warnings.push(args.map(String).join(' '))
  try {
    const zip = new JSZip().file('SignedValue.dat', bytes)
    return { value: await parseSesSignature(zip, 'SignedValue.dat'), warnings }
  } finally { console.warn = warn }
}
for (const [index, type] of oids.entries()) {
  test(`${index ? 'GM/T' : 'PKCS#7'} SignedData is recognized without inventing a seal or claiming verification`, async () => {
    const { value, warnings } = await parse(contentInfo(type, signedData()))
    assert.deepEqual(warnings, [])
    assert.equal(value.type, 'signed-data')
    assert.equal(value.verifyRet, null)
    assert.equal(value.verificationStatus, 'not-verified')
    assert.equal(value.SES_Signature.displayOnly, true)
    assert.equal(value.SES_Signature.contentType, index ? '1.2.156.10197.6.1.4.2.2' : '1.2.840.113549.1.7.2')
    assert.equal(value.ofdArray, undefined)
  })
}
test('SignedValue reads only the entry bytes, including a non-zero view offset', async () => {
  const data = contentInfo(oids[0], signedData())
  const bytes = new Uint8Array(data.byteLength + 7)
  bytes.set(data, 3)
  const calls = []
  const entry = {
    async: async type => {
      calls.push(type)
      return type === 'uint8array' ? bytes.subarray(3, 3 + data.byteLength) : data.toString('base64')
    }
  }
  const value = await parseSesSignature({}, 'sign.dat', () => entry)
  assert.equal(value.type, 'signed-data')
  assert.deepEqual(calls, ['uint8array'])
  assert.equal(value.verifyRet, null)
})

for (const [type, count, width, height, digest] of [
  ['png', 2, '40', '40', 'f7923fa914f8c9ae3d78569c5e18d8ef8e5d4a1ad2a893bf692798c84967728d'],
  ['ofd', 1, '30', '20', '0eb2c82610df00475234728eccde2845aa8ad5f1263d3e267f0d5cdc569972a6']
]) {
  test(`SES v4 ${type} retains the embedded picture and reads the signed structure version`, async () => {
    const zip = await JSZip.loadAsync(await readFile(new URL(`../test/fixtures/seal-${type}.ofd`, import.meta.url)))
    const entries = zip.file(/\/SignedValue\.dat$/i)
    assert.equal(entries.length, count)
    for (const entry of entries) {
      const { value, warnings } = await parse(await entry.async('uint8array'))
      assert.deepEqual(warnings, [])
      assert.equal(value.type, type)
      assert.equal(value.SES_Signature.realVersion, 4)
      assert.equal(value.SES_Signature.pictureWidth, width)
      assert.equal(value.SES_Signature.pictureHeight, height)
      assert.equal(value.SES_Signature.displayOnly, true)
      assert.equal(value.SES_Signature.verificationStatus, 'not-verified')
      assert.equal(value.verifyRet, null)
      assert.equal(createHash('sha256').update(value.ofdArray).digest('hex'), digest)
      assert.equal(value.ofdArray.buffer.byteLength, value.ofdArray.length)
    }
  })
}
test('SES v1 reads only the picture octets and compact metadata', async () => {
  const picture = seq(tlv(22, 'PNG'), tlv(4, [137, 80, 78, 71]), integer(8), integer(6))
  const info = seq(seq(tlv(22, 'ES'), integer(1)), tlv(22, 'id'), seq(integer(1), tlv(12, 'sample')), picture)
  const { value, warnings } = await parse(seq(seq(integer(1), seq(info))))
  assert.deepEqual(warnings, [])
  assert.equal(value.type, 'png')
  assert.deepEqual(value.SES_Signature, {
    realVersion: 1, displayOnly: true, verificationStatus: 'not-verified',
    pictureType: 'png', pictureWidth: '8', pictureHeight: '6', sealName: 'sample'
  })
  assert.deepEqual([...value.ofdArray], [137, 80, 78, 71])
  assert.equal(value.verifyRet, null)
})
test('wrong tags in a picture-shaped sequence cannot supply image bytes', async () => {
  const info = seq(seq(), tlv(22, 'id'), seq(), seq(tlv(22, 'png'), tlv(12, 'unexpected')))
  const result = await parse(seq(seq(integer(4), seq(info))))
  assert.deepEqual(result.value, {})
})
test('the packed notice retains the original ASN.1 grant verbatim', async () => {
  const notice = await readFile(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8')
  const grant = notice.match(/```text\n([\s\S]+?)```/)?.[1]
  assert.ok(grant)
  assert.equal(createHash('sha256').update(grant).digest('hex'), 'f4d552669aba9c9959a6fbfdbc66eb20f857e6efd4a42b19cb82131ea5899eb3')
})
test('matching OID with a malformed SignedData envelope is not silently accepted', async () => {
  for (const value of [seq(), seq(integer(3)), seq(integer(3), set(), seq(), set())]) {
    const result = await parse(contentInfo(oids[0], value))
    assert.deepEqual(result.value, {})
    assert.equal(result.warnings.length, 1)
    assert.match(result.warnings[0], /Malformed SignedData/)
  }
})
test('an unknown ContentInfo OID remains a visible unsupported format', async () => {
  const result = await parse(contentInfo('2a864886f70d010703', signedData()))
  assert.deepEqual(result.value, {})
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /Unsupported signature ContentInfo/)
})
test('truncated DER cannot masquerade as a parsed signature', async () => {
  const valid = contentInfo(oids[1], signedData())
  const result = await parse(valid.subarray(0, valid.length - 2))
  assert.deepEqual(result.value, {})
  assert.equal(result.warnings.length, 1)
})
test('missing SignedValue entry returns no visual stamp', async () => {
  assert.deepEqual(await parseSesSignature(new JSZip(), 'absent'), {})
})
if (process.env.OFD_SIGNATURE_SAMPLE_ZIP) {
  test('original issue #266 invoice SignedData and existing SES seal both parse without warnings', async () => {
    const input = await readFile(process.env.OFD_SIGNATURE_SAMPLE_ZIP)
    assert.equal(createHash('sha256').update(input).digest('hex'), '57345ed8469bfae8ccb066abb726a551d0c322f5af7527828771035551cff4cb')
    const archive = await JSZip.loadAsync(input)
    const seen = []
    for (const file of Object.values(archive.files).filter(file => file.name.endsWith('.ofd'))) {
      const zip = await JSZip.loadAsync(await file.async('uint8array'))
      const result = await parse(await zip.file('Doc_0/Signs/Sign_0/SignedValue.dat').async('uint8array'))
      assert.deepEqual(result.warnings, [])
      assert.equal(result.value.verifyRet, null)
      if (result.value.type === 'signed-data') assert.equal(result.value.ofdArray, undefined)
      else { assert.equal(result.value.type, 'png'); assert.equal(result.value.ofdArray.length, 12884) }
      seen.push(result.value.type)
    }
    assert.deepEqual(seen.sort(), ['png', 'signed-data'])
  })
}
