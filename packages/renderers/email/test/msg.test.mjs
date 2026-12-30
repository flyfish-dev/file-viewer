import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createMsgFixture, createPropertyMsgFixture, writeCompoundFile, rtfEnvelope, PNG } from './fixtures/msg-fixture.mjs';

// The default command exercises the emitted reader. UNIT_ONLY is an
// explicitly reported offline subset, never a substitute for the integration gate.
const dist = process.env.MSG_TEST_DIST ? pathToFileURL(resolve(process.env.MSG_TEST_DIST) + '/') : new URL('../dist/', import.meta.url);
const { inspectMsgContainer, openMsgContainer } = await import(new URL('msgCfb.js', dist));
const { decompressMsgRtf, extractMsgRtf, rtfCrc32 } = await import(new URL('msgRtf.js', dist));
const { decodeEmailHtmlBytes } = await import(new URL('msgEncoding.js', dist));
const { createEmailImageResource } = await import(new URL('emailHtml.js', dist));
const { normalizeMsg, captureMsgProperty, parseMsg, safeMsgAttachmentName } = await import(new URL('msg.js', dist));
const text = new TextEncoder(), decode = bytes => new TextDecoder().decode(bytes);
const unitOnly = process.env.MSG_UNIT_ONLY === '1';
const view = buffer => new DataView(buffer);
const fields = extra => ({ dataType: 'msg', subject: 'Subject', body: 'Body', recipients: [], attachments: [], ...extra });
const resources = t => { const urls = []; t.after(() => urls.forEach(url => URL.revokeObjectURL(url))); return [urls, new Map()]; };
const reader = load => ({ getFileData: () => fields(), getAttachment: load || (() => { throw new Error('unexpected extraction'); }) });

for (const version of [3, 4]) {
  test(`CFB v${version}: directory, normal streams and MiniFAT are accepted`, () => {
    assert.deepEqual(inspectMsgContainer(createMsgFixture({ version, largeAttachment: 8193 })), { messageCodepage: 65001, internetCodepage: 65001 });
  });
}
test('CFB: ANSI codepage is available before MsgReader decodes strings', () => assert.equal(inspectMsgContainer(createMsgFixture({ ansi: true })).messageCodepage, 936));
test('CFB: DIFAT continuation sectors are validated', () => {
  const fixture = createMsgFixture({ largeAttachment: 8 * 1024 * 1024 });
  assert.ok(view(fixture).getUint32(72, true) > 0);
  assert.equal(inspectMsgContainer(fixture).messageCodepage, 65001);
});
test('CFB: arbitrary OLE/Excel data is not treated as MSG', () => assert.throws(() => inspectMsgContainer(writeCompoundFile({ Workbook: text.encode('not a message') })), /not an Outlook/));
for (const [name, corrupt] of [
  ['signature', buffer => new Uint8Array(buffer)[0] = 0],
  ['FAT count', buffer => view(buffer).setUint32(44, 0, true)],
  ['directory cycle', buffer => { const v = view(buffer), fat = (v.getUint32(76, true) + 1) * 512, dir = v.getUint32(48, true); v.setUint32(fat + dir * 4, dir, true); }],
  ['directory child cycle', buffer => { const v = view(buffer), dir = (v.getUint32(48, true) + 1) * 512; v.setUint32(dir + 76, 0, true); }],
  ['MiniFAT cycle', buffer => { const v = view(buffer), mini = (v.getUint32(60, true) + 1) * 512; v.setUint32(mini, 0, true); }],
  ['DIFAT count', buffer => view(buffer).setUint32(72, 0xffffffff, true)],
]) test(`CFB rejects ${name}`, () => { const buffer = createMsgFixture(); corrupt(buffer); assert.throws(() => inspectMsgContainer(buffer), /Invalid Outlook MSG/); });
test('CFB rejects truncated sectors and empty input', () => {
  assert.throws(() => inspectMsgContainer(createMsgFixture().slice(0, -1)), /truncated sector/);
  assert.throws(() => inspectMsgContainer(new ArrayBuffer(0)), /size limit/);
});
test('invalid MSG fails before loading the parser dependency', async () => assert.rejects(parseMsg(new ArrayBuffer(12), 'invalid.msg', [], new Map()), /Invalid Outlook MSG/));

test('the emitted single-byte tables preserve every iconv-lite alias and all 256 values', async () => {
  const require = createRequire(import.meta.url);
  const iconv = require('iconv-lite');
  const sources = {
    ...require('iconv-lite/encodings/sbcs-data-generated.js'),
    ...require('iconv-lite/encodings/sbcs-data.js'),
  };
  const { supports, decodeSingleByte } = await import(new URL('msgLegacy.js', dist));
  const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  assert.equal(Object.keys(sources).length, 345);
  for (const label of Object.keys(sources)) {
    assert.ok(supports(label), label);
    assert.equal(decodeSingleByte(bytes, label), iconv.decode(bytes, label), label);
  }
});

test('HTML: Unicode string and UTF-8 bytes have identical bodies', () => {
  const html = '<h1>中文 日本語 😀</h1>';
  assert.equal(decodeEmailHtmlBytes(text.encode(html)), html);
  assert.equal(decodeEmailHtmlBytes(html + '\0'), html);
});
test('HTML: typed-array byte offsets are honored', () => {
  const data = text.encode('xx<h1>Body</h1>yy');
  assert.equal(decodeEmailHtmlBytes(data.subarray(2, -2)), '<h1>Body</h1>');
});
test('HTML: BOM takes precedence over conflicting codepage metadata', () => {
  const data = Uint8Array.from(Buffer.from('\ufeff<p>中文</p>', 'utf16le'));
  assert.equal(decodeEmailHtmlBytes(data, 1252), '<p>中文</p>');
});
test('HTML: Outlook codepage, HTML charset and legacy fallback decode', () => {
  assert.equal(decodeEmailHtmlBytes(Uint8Array.of(0xd6, 0xd0, 0xce, 0xc4), 936), '中文');
  assert.equal(decodeEmailHtmlBytes(Uint8Array.from(Buffer.from('<meta charset="windows-1252">caf\xe9', 'latin1'))), '<meta charset="windows-1252">café');
  assert.equal(decodeEmailHtmlBytes(Uint8Array.of(0xe9)), 'é');
});
test('HTML: oversized and invalid values are rejected', () => {
  assert.throws(() => decodeEmailHtmlBytes(new Uint8Array(32 * 1024 * 1024 + 1)), /oversized/);
  assert.throws(() => decodeEmailHtmlBytes({}), /Invalid/);
});

test('packed MSG legacy tables preserve every iconv-lite single-byte mapping and alias', async () => {
  const { supports, decodeSingleByte } = await import(new URL('msgLegacy.js', dist));
  const { default: generated } = await import('iconv-lite/encodings/sbcs-data-generated.js');
  const { default: supplemental } = await import('iconv-lite/encodings/sbcs-data.js');
  const original = { ...generated, ...supplemental };
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  const identity = String.fromCharCode(...bytes);
  assert.equal(Object.keys(original).length, 345);
  for (const label of Object.keys(original)) {
    let data = original[label];
    for (let i = 0; i < 8 && typeof data === 'string'; i++) data = original[data];
    assert.equal(data.type, '_sbcs', label);
    assert.ok(supports(label), label);
    assert.equal(decodeSingleByte(bytes, label), identity.slice(0, 256 - data.chars.length) + data.chars, label);
  }
  assert.equal(decodeSingleByte(Uint8Array.of(130), 'CP-437'), 'é');
  assert.equal(supports('unsupported'), false);
  assert.throws(() => decodeSingleByte(bytes, 'unsupported'), RangeError);
});

test('native MSG bodies skip legacy data and preserve byte-order marks over conflicting headers', async () => {
  const unexpected = () => assert.fail('unexpected legacy table load');
  const utf8 = text.encode('\ufeff<p>中文</p>');
  assert.equal(await decodeEmailHtmlBytes(utf8, 437, 437, unexpected), '<p>中文</p>');
  assert.equal(await decodeEmailHtmlBytes(text.encode('native'), 65001, 437, unexpected), 'native');
  const original = "{\\rtf1\\ansi\\ansicpg1252 A\\'80{\\ansicpg1251 \\'c0}\\'80}";
  assert.equal((await extractMsgRtf(text.encode(original), 1252, unexpected)).text, 'A€А€');
});

test('each binary HTML body loads legacy tables at most once across code page and charset fallbacks', async () => {
  let requests = 0;
  const load = () => { requests++; return import(new URL('msgLegacy.js', dist)); };
  const body = Uint8Array.from(Buffer.from('<meta charset="cp437">Caf\x82\0', 'latin1'));
  assert.equal(await decodeEmailHtmlBytes(body, 99999, 1252, load), '<meta charset="cp437">Café');
  assert.equal(requests, 1);
  for (const page of [28591, 819]) assert.equal(await decodeEmailHtmlBytes(Uint8Array.of(130), page, 1252, load), '\x82');
  assert.equal(await decodeEmailHtmlBytes(Uint8Array.of(130), undefined, 437, load), 'é');
  assert.equal(await decodeEmailHtmlBytes(Uint8Array.of(130), 99999, 1252, load), '‚');
  assert.equal(requests, 5);
});

test('RTF CRC uses the MS-OXRTFCP initialization and finalization', () => assert.equal(rtfCrc32(text.encode('123456789')), 0x2dfd2d88));
for (const compressed of [false, true]) test(`RTF: ${compressed ? 'LZFu' : 'MELA'} body decodes exactly`, () => {
  const input = '{\\rtf1\\ansi Test \\b bold\\b0\\par Next line}';
  assert.equal(decode(decompressMsgRtf(rtfEnvelope(input, compressed))), input);
});
test('RTF: LZFu ring wraps beyond 4096 bytes', () => {
  const input = '{\\rtf1\\ansi ' + 'abcdefgh'.repeat(1500) + '}';
  assert.equal(decode(decompressMsgRtf(rtfEnvelope(input, true))), input);
});
test('RTF: references can use the prescribed initial dictionary', () => {
  const payload = Uint8Array.of(3, 0, 15, 14, 0), compressed = new Uint8Array(16 + payload.length), v = view(compressed.buffer);
  v.setUint32(0, compressed.length - 4, true); v.setUint32(4, 17, true); v.setUint32(8, 0x75465a4c, true); v.setUint32(12, rtfCrc32(payload), true); compressed.set(payload, 16);
  assert.equal(decode(decompressMsgRtf(compressed)), '{\\rtf1\\ansi\\mac\\deff0'.slice(0, 17));
});
test('RTF: CRC mismatch, expansion limit and truncation are rejected', () => {
  const a = rtfEnvelope('{\\rtf1 test}', true); a[12] ^= 1;
  assert.throws(() => decompressMsgRtf(a), /CRC/);
  const b = rtfEnvelope('{\\rtf1 test}', true); view(b.buffer).setUint32(4, 0xffffffff, true);
  assert.throws(() => decompressMsgRtf(b), /limit/);
  assert.throws(() => decompressMsgRtf(rtfEnvelope('{\\rtf1 test}', true).subarray(0, -1)), /mismatch/);
});
test('RTF: text extraction respects Unicode fallback, destinations and paragraphs', () => {
  const rtf = String.raw`{\rtf1\ansi\uc1{\fonttbl{\f0 Hidden Font;}}\u20013?\u25991?\par Visible {\*\unknown hidden}next\tab end}`;
  assert.equal(extractMsgRtf(text.encode(rtf)).text, '中文\nVisible next\tend');
});
test('RTF: CJK hex byte runs are not split at 8192 bytes', () => {
  const raw = String.raw`{\rtf1\ansi\ansicpg65001 ` + 'a'.repeat(8191) + String.raw`\'e4\'b8\'ad}`;
  assert.equal(extractMsgRtf(text.encode(raw)).text, 'a'.repeat(8191) + '中');
});
test('RTF: font charset selects the code page for hex byte runs', () => {
  const fonts = String.raw`{\fonttbl{\f0\fswiss\fcharset0 Arial;}{\f4\fswiss\fcharset134 Simsun;}}`;
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252\deff0` + fonts + String.raw`A{\f4 \'b6\'a6\'be\'fc}\'e9\f4\'b6\'a6\plain\'e9\f4\'b6\'a6\f0\'e9}`;
  assert.equal(extractMsgRtf(text.encode(rtf)).text, 'A鼎军é鼎é鼎é');
  const html = String.raw`{\rtf1\ansi\ansicpg1252\fromhtml1\deff0` + fonts + String.raw`{\*\htmltag19 <p>}{\f4\fs24\htmlrtf0 \'b6\'a6\'be\'fc}{\*\htmltag19 </p>}}`;
  assert.equal(extractMsgRtf(text.encode(html), 1252).html, '<p>鼎军</p>');
  const deff = String.raw`{\rtf1\ansi\ansicpg1252\deff4` + fonts + String.raw`\'b6\'a6{\f0 \'e9}}`;
  assert.equal(extractMsgRtf(text.encode(deff)).text, '鼎é');
});
test('RTF: font code pages without a native decoder load the legacy tables', async () => {
  const load = () => import(new URL('msgLegacy.js', dist));
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0\fcharset0 Arial;}{\f1\fcharset255\cpg437 Terminal;}}\'82{\f1 \'82}}`;
  assert.equal((await extractMsgRtf(text.encode(rtf), 1252, load)).text, '‚é');
});
test('RTF: literal, discarded and unused font declarations need no optional tables', () => {
  const unavailable = () => assert.fail('unexpected legacy table request');
  for (const [rtf, expected] of [
    [String.raw`{\rtf1\ansi Show \\cpg437 and \\ansicpg437 literally}`, String.raw`Show \cpg437 and \ansicpg437 literally`],
    [String.raw`{\rtf1\ansi Body{\cpg437\fcharset254 \'e9}}`, 'Bodyé'],
    [String.raw`{\rtf1\ansi{\fonttbl{\f0\fcharset0 Arial;}{\f1\cpg437 Terminal;}}\f0 Caf\'e9}`, 'Café'],
    [String.raw`{\rtf1\ansi{\fonttbl{\f1\cpg437 Terminal;}}{\*\comment\f1 \'82}Body}`, 'Body'],
    [String.raw`{\rtf1\ansi{\*\comment{\fonttbl{\f4\cpg437 Hidden;}}}\f4 \'e9}`, 'é'],
    [String.raw`{\rtf1\ansi{\fonttbl{\f0\fcharset0{\*\falt\cpg437 Hidden;} Arial;}}\f0 \'e9}`, 'é'],
    [String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0\fcharset0 Arial;}{\f4\cpg437 DOS;}}{\*\comment\deff4}\plain\'e9}`, 'é'],
    [String.raw`{\rtf1\ansi A\bin7 \cpg437B}`, 'AB'],
    [String.raw`{\rtf1\ansi\ansicpg437\uc1\u-24818?}`, '鼎'],
  ]) {
    assert.equal(extractMsgRtf(text.encode(rtf), 1252, unavailable).text, expected);
  }
});
test('RTF: a real legacy font is loaded once and nested fonts restore their caller', async () => {
  let loads = 0;
  const load = () => { loads++; return import(new URL('msgLegacy.js', dist)); };
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252\deff4{\fonttbl{\f0\fcharset0 Arial;}{\f4\fcharset134 GBK;}{\f2\cpg437\fcharset255 DOS;}}\'b6\'a6{\f2 \'82{\f0 \'e9}\'82}\plain\'b6\'a6}`;
  assert.equal((await extractMsgRtf(text.encode(rtf), 1252, load)).text, '鼎ééé鼎');
  assert.equal(loads, 1);
});
test('installed reader: compressed RTF-only MSG uses the font charset for its Body tab', {
  skip: unitOnly && 'installed reader unavailable',
}, async t => {
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0\fswiss\fcharset0 Arial;}{\f4\fswiss\fcharset134 Simsun;}}A{\f4 \'b6\'a6}B}`;
  const input = createMsgFixture({ html: false, text: '', attachments: false, rtf, compressedRtf: true });
  const parsed = await parseMsg(input, 'font-charset.msg', ...resources(t));
  assert.equal(parsed.text, 'A鼎B');
  assert.equal(parsed.html || '', '');
  assert.equal(decode(parsed.rtf), rtf);
});
test('RTF: encapsulated HTML excludes htmlrtf fallback content', () => {
  const rtf = String.raw`{\rtf1\ansi\fromhtml1{\*\htmltag1 <p>}Body{\*\htmltag1 </p>}\htmlrtf1 ignored\htmlrtf0}`;
  assert.equal(extractMsgRtf(text.encode(rtf)).html, '<p>Body</p>');
});
test('RTF: truncated groups and binary blocks are rejected', () => {
  assert.throws(() => extractMsgRtf(text.encode('{\\rtf1')), /Truncated/);
  assert.throws(() => extractMsgRtf(text.encode('{\\rtf1\\bin999 x}')), /binary/);
  assert.throws(() => extractMsgRtf(text.encode('{\\rtf1' + '{'.repeat(129) + '}'.repeat(130))), /nesting/);
});

test('MSG: To, Cc and Bcc stay separate; SMTP is preferred over Exchange DN', async t => {
  const parsed = await normalizeMsg(reader(), fields({ senderName: 'Sender', senderEmail: '/O=EX', senderSmtpAddress: 'sender@example.test', recipients: [
    { name: 'To', smtpAddress: 'to@example.test', email: '/O=EX', recipType: 'to' },
    { email: 'cc@example.test', recipType: 2 }, { email: 'bcc@example.test', recipType: 'bcc' },
  ] }), 'email.msg', ...resources(t));
  assert.equal(parsed.from[0].address, 'sender@example.test');
  assert.deepEqual(parsed.to.map(a => a.address), ['to@example.test']);
  assert.deepEqual(parsed.cc.map(a => a.address), ['cc@example.test']);
  assert.deepEqual(parsed.bcc.map(a => a.address), ['bcc@example.test']);
});
test('MSG: Unicode bodyHtml wins; binary HTML is not coerced to comma-separated numbers', async t => {
  assert.equal((await normalizeMsg(reader(), fields({ bodyHtml: '<p>Unicode</p>', html: text.encode('<p>Binary</p>') }), 'email.msg', ...resources(t))).html, '<p>Unicode</p>');
  assert.equal((await normalizeMsg(reader(), fields({ html: text.encode('<p>中文</p>') }), 'email.msg', ...resources(t))).html, '<p>中文</p>');
});
test('MSG: HTML-encapsulated RTF supplies both HTML and fallback text', async t => {
  const rtf = String.raw`{\rtf1\ansi\fromhtml1{\*\htmltag1 <b>}Body{\*\htmltag1 </b>}}`;
  const parsed = await normalizeMsg(reader(), fields({ body: '', compressedRtf: rtfEnvelope(rtf, true) }), 'email.msg', ...resources(t));
  assert.equal(parsed.html, '<b>Body</b>'); assert.equal(parsed.text, 'Body'); assert.ok(parsed.rtf instanceof ArrayBuffer);
});
test('MSG: corrupt RTF preserves a usable body with a notice', async t => {
  const parsed = await normalizeMsg(reader(), fields({ compressedRtf: Uint8Array.of(1) }), 'email.msg', ...resources(t));
  assert.equal(parsed.text, 'Body'); assert.deepEqual(parsed.warnings, ['email.msg.rtfUnavailable']);
});
test('MSG: raster CID attachments are registered; ordinary and nested attachments remain lazy', async t => {
  let extractions = 0;
  const load = attachment => { extractions++; return { fileName: attachment.fileName, content: attachment.pidContentId ? PNG : text.encode('Exact attachment bytes') }; };
  const [urls, cids] = resources(t);
  const parsed = await normalizeMsg(reader(load), fields({ attachments: [
    { fileName: 'inline.png', attachMimeTag: 'image/png', pidContentId: '<logo@example.test>', contentLength: PNG.length },
    { fileName: '../../report.txt', contentLength: 22 },
    { name: 'Forwarded', innerMsgContent: true, innerMsgContentFields: fields() },
  ] }), 'email.msg', urls, cids);
  assert.equal(extractions, 1); assert.equal(urls.length, 0); assert.ok(cids.get('logo@example.test').startsWith('data:image/png;base64,'));
  assert.deepEqual(Buffer.from(cids.get('logo@example.test').split(',')[1], 'base64'), Buffer.from(PNG));
  assert.deepEqual(parsed.attachments.map(a => [a.name, a.mimeType]), [['inline.png', 'image/png'], ['report.txt', 'text/plain'], ['Forwarded.msg', 'application/vnd.ms-outlook']]);
  assert.equal(decode(await parsed.attachments[1].load()), 'Exact attachment bytes'); assert.equal(extractions, 2);
});
test('MSG: attachment views respect typed-array offsets and unique names', async t => {
  const raw = text.encode('xxPAYLOADyy');
  const parsed = await normalizeMsg(reader(() => ({ fileName: 'same.txt', content: raw.subarray(2, -2) })), fields({ attachments: [{ fileName: 'same.txt' }, { fileName: 'same.txt' }] }), 'email.msg', ...resources(t));
  assert.notEqual(parsed.attachments[0].id, parsed.attachments[1].id);
  assert.equal(decode(await parsed.attachments[0].load()), 'PAYLOAD');
});
test('MSG: unavailable inline attachment preserves message and download entry', async t => {
  const parsed = await normalizeMsg(reader(() => { throw new Error('missing data'); }), fields({ attachments: [{ fileName: 'a.png', pidContentId: 'a' }] }), 'email.msg', ...resources(t));
  assert.equal(parsed.text, 'Body'); assert.equal(parsed.attachments.length, 1); assert.deepEqual(parsed.warnings, ['email.msg.inlineUnavailable']);
});
test('MSG: drafts synthesize explicitly labeled MAPI metadata, not invented transport headers', async t => {
  const parsed = await normalizeMsg(reader(), fields({ subject: 'Title\r\nInjected: value' }), 'email.msg', ...resources(t));
  assert.match(parsed.headers, /not transport headers/); assert.ok(!parsed.headers.includes('\r\nInjected:'));
});
test('MSG: existing raw headers are kept exactly', async t => {
  const headers = 'X-Unknown: one\r\n continuation\r\nX-Unknown: two\r\n';
  assert.equal((await normalizeMsg(reader(), fields({ headers }), 'email.msg', ...resources(t))).headers, headers);
});
test('MSG: empty/protected item gets explicit capability notices', async t => {
  const parsed = await normalizeMsg(reader(), fields({ body: '', messageClass: 'IPM.Note.SMIME' }), 'email.msg', ...resources(t));
  assert.deepEqual(parsed.warnings, ['email.msg.noBody', 'email.msg.protected']);
});
test('MSG: parser errors, recursive data and resource excess are rejected', async t => {
  await assert.rejects(normalizeMsg(reader(), fields({ error: 'Not MSG' }), 'email.msg', ...resources(t)), /Not MSG/);
  const cyclic = fields(); cyclic.attachments = [{ innerMsgContentFields: cyclic }];
  await assert.rejects(normalizeMsg(reader(), cyclic, 'email.msg', ...resources(t)), /nesting/);
  await assert.rejects(normalizeMsg(reader(), fields({ recipients: Array(4097).fill({}) }), 'email.msg', ...resources(t)), /limit/);
});
test('MSG: cancellation prevents parsing and attachment extraction', async t => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(normalizeMsg(reader(), fields(), 'email.msg', ...resources(t), controller.signal), { name: 'AbortError' });
});
test('MSG: attachment basenames strip paths, control and bidi characters', () => {
  assert.equal(safeMsgAttachmentName('C:\\folder\\invoice\u202epdf.txt', 'fallback'), 'invoicepdf.txt');
  assert.equal(safeMsgAttachmentName('../..', 'fallback'), 'fallback');
});


test('HTML: sandbox images preserve bytes without allocating parent-origin blob URLs', t => {
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = () => { throw new Error('Sandbox images must not depend on parent-origin blobs'); };
  URL.revokeObjectURL = () => { throw new Error('No sandbox image blob should need revoking'); };
  t.after(() => { URL.createObjectURL = create; URL.revokeObjectURL = revoke; });
  const bytes = new Uint8Array(50001).map((_, i) => i % 251), urls = [];
  const data = createEmailImageResource(bytes.buffer, 'image/png', urls);
  assert.deepEqual(new Uint8Array(Buffer.from(data.split(',')[1], 'base64')), bytes);
  assert.deepEqual(urls, []);
});
test('HTML: unsupported inline MIME types cannot become image resources', () => {
  for (const mime of ['image/svg+xml', 'text/html', 'image/png;charset=utf-8', 'image/png;base64,evil']) {
    assert.throws(() => createEmailImageResource(new ArrayBuffer(0), mime, []), /Unsupported inline/);
  }
});
test('HTML: inline image encoding is bounded before base64 allocation', t => {
  const encode = globalThis.btoa;
  globalThis.btoa = () => { throw new Error('Encoding must not start for an over-budget image'); };
  t.after(() => { globalThis.btoa = encode; });
  assert.throws(() => createEmailImageResource(new ArrayBuffer(36 * 1024 * 1024), 'image/png', []), /expansion limit/);
});
test('HTML: inline image budget is aggregate, exact and scoped to the preview', () => {
  const limit = 48 * 1024 * 1024, prefix = 'data:image/png;base64,', urls = [];
  const bytes = new ArrayBuffer(3 * Math.floor((limit - 2 * prefix.length) / 8));
  const first = createEmailImageResource(bytes, 'image/png', urls);
  const remainder = new ArrayBuffer(3 * Math.floor((limit - first.length - prefix.length) / 4));
  const second = createEmailImageResource(remainder, 'image/png', urls);
  assert.equal(first.length + second.length, limit);
  assert.throws(() => createEmailImageResource(new ArrayBuffer(0), 'image/png', urls), /expansion limit/);
  assert.equal(createEmailImageResource(new ArrayBuffer(0), 'image/png', []), prefix);
  assert.deepEqual(urls, []);
});
test('HTML: BOM-less UTF-16 HTML is detected', () => assert.equal(decodeEmailHtmlBytes(Uint8Array.from(Buffer.from('<p>中文</p>', 'utf16le'))), '<p>中文</p>'));
test('MAPI: property observer captures Unicode and ANSI supplemental metadata only', () => {
  const f = fields();
  captureMsgProperty(f, 0x0042001f, Uint8Array.from(Buffer.from('Author\noverflow\0', 'utf16le')));
  assert.equal(f.sentRepresentingName, 'Author\noverflow');
  captureMsgProperty(f, 0x3713001e, text.encode('images/inline.png\0'));
  assert.equal(f.contentLocation, 'images/inline.png');
  captureMsgProperty(f, 0x0e04001f, Uint8Array.from(Buffer.from('Alice\0', 'utf16le')));
  captureMsgProperty(f, 0x0e04001f, Uint8Array.of(2, 0, 0, 0, 3, 0, 0, 0));
  assert.equal(f.displayTo, 'Alice');
  captureMsgProperty(f, 0x0e03001f, Uint8Array.of(2, 0, 0, 0, 3, 0, 0, 0));
  assert.equal(f.displayCc, undefined);
  captureMsgProperty(f, 0x3001001f, text.encode('ignored'));
  assert.equal(f.name, undefined);
  assert.throws(() => captureMsgProperty(f, 0x0042001f, new Uint8Array(65537)), /limit/);
});
test('MSG: on-behalf-of identity keeps author and transport sender distinct', async t => {
  const parsed = await normalizeMsg(reader(), fields({ senderName: 'Assistant', senderSmtpAddress: 'assistant@example.test', sentRepresentingName: 'Author', sentRepresentingSmtpAddress: 'author@example.test' }), 'mail.msg', ...resources(t));
  assert.deepEqual(parsed.from, [{ name: 'Author', address: 'author@example.test' }]);
  assert.deepEqual(parsed.sender, [{ name: 'Assistant', address: 'assistant@example.test' }]);
});
test('MSG: draft display lists remain display text rather than invented addresses', async t => {
  const parsed = await normalizeMsg(reader(), fields({ displayTo: 'Alice; Bob', displayCc: 'Carol', displayBcc: 'David' }), 'draft.msg', ...resources(t));
  assert.deepEqual(parsed.to, [{ name: 'Alice; Bob' }]); assert.deepEqual(parsed.bcc, [{ name: 'David' }]);
});
test('MSG: Content-Location and unique filenames resolve local images', async t => {
  const [urls, cids] = resources(t);
  await normalizeMsg(reader(() => ({ fileName: 'inline.png', content: PNG })), fields({ html: '<img src="images/inline.png">', attachments: [{ fileName: 'inline.png', contentLocation: 'images/inline.png', attachMimeTag: 'image/png' }] }), 'mail.msg', urls, cids);
  assert.ok(cids.get('images/inline.png')); assert.equal(cids.get('inline.png'), cids.get('images/inline.png'));
});
test('MSG: unknown attachment sizes are not falsely reported as zero', async t => {
  const parsed = await normalizeMsg(reader(() => ({ fileName: 'data.bin', content: Uint8Array.of(1, 2, 3) })), fields({ attachments: [{ fileName: 'data.bin' }] }), 'mail.msg', ...resources(t));
  assert.equal(parsed.attachments[0].size, -1); await parsed.attachments[0].load(); assert.equal(parsed.attachments[0].size, 3);
});

test('installed reader: binary HTML and ANSI properties honor their own encodings concurrently', {
  skip: unitOnly && 'installed parser integration'
}, async t => {
  const cafe = Uint8Array.of(67, 97, 102, 130, 0);
  const html = Uint8Array.from(Buffer.from('<p>Caf\x82</p>', 'latin1'));
  const read = options => parseMsg(createMsgFixture({ attachments: false, ...options }), 'mail.msg', ...resources(t));
  const [dos, unicode, mixed, bom] = await Promise.all([
    read({ ansi: true, ansiCodepage: 437, ansiBytes: cafe, representedAnsi: cafe, internetCodepage: 437, html }),
    read({ internetCodepage: 437, html }),
    read({ ansi: true, ansiCodepage: 437, ansiBytes: cafe, internetCodepage: 1252, html }),
    read({ internetCodepage: 437, html: text.encode('\ufeff<p>中文</p>') })
  ]);
  assert.equal(dos.subject, 'Café');
  assert.equal(dos.html, '<p>Café</p>');
  assert.equal(dos.from[0].name, 'Café');
  assert.equal(unicode.html, '<p>Café</p>');
  assert.equal(mixed.html, '<p>Caf‚</p>');
  assert.equal(mixed.subject, 'Café');
  assert.equal(bom.html, '<p>中文</p>');
});

// Independent stored bodies prove that a valid Rich Text tab is not a repair
// for a misdecoded plain body. Bytes are authored, not extracted from email.
const gbkLabel = Uint8Array.of(0xb9, 0xab, 0xca, 0xbd, 0x3a, 0x20, 0xd6, 0xd0, 0xce, 0xc4, 0);
const gbkName = Uint8Array.of(0xd6, 0xd0, 0xce, 0xc4, 0);
const rawLabel = String.fromCharCode(...gbkLabel.slice(0, -1));
const readTags = (entries, recipients = []) => {
  const unicode = !entries.some(([tag]) => (tag & 0xffff) === 0x1e);
  const props = [[0x340d0003, unicode ? 0x40000 : 0], [unicode ? 0x001a001f : 0x001a001e, 'IPM.Note'], ...entries];
  return parseMsg(createPropertyMsgFixture(props, recipients), 'test.msg', [], new Map());
};
const compressed = source => [0x10090102, rtfEnvelope(source, true)];
const rtf936 = compressed(String.raw`{\rtf1\ansi\ansicpg936{\fonttbl{\f0\fcharset134 SimSun;}}\f0 RTF: \'d6\'d0\'ce\'c4}`);
const envelope = [[0x0037001e, gbkLabel], [0x1000001e, gbkName]];
test('MSG #623: a missing message code page may use a validated root RTF header; binary HTML keeps its own page', async () => {
  const msg = await readTags([...envelope, [0x0c1a001e, gbkName], [0x0042001e, gbkLabel],
    [0x3fde0003, 1252], [0x10130102, Buffer.from('<p>Caf\xe9</p>', 'latin1')], rtf936],
    [[[0x3001001e, gbkName], [0x39fe001e, 'team@example.test'], [0x0c150003, 1]]]);
  assert.equal(msg.subject, '公式: 中文');
  assert.equal(msg.text, '中文');
  assert.equal(msg.from[0].name, '公式: 中文');
  assert.equal(msg.sender[0].name, '中文');
  assert.equal(msg.to[0].name, '中文');
  assert.equal(msg.to[0].address, 'team@example.test');
  assert.equal(msg.html, '<p>Café</p>');
  assert.equal(extractMsgRtf(new Uint8Array(msg.rtf)).text, 'RTF: 中文');
});
test('MSG #623: declared message code pages, including folder-context zero, are not replaced by RTF', async () => {
  const dos = Uint8Array.of(67, 97, 102, 0x82, 0);
  const msg = await readTags([[0x3ffd0003, 437], [0x0037001e, dos], [0x1000001e, dos], rtf936]);
  assert.equal(msg.subject, 'Café');
  assert.equal(msg.text, 'Café');
  assert.equal(extractMsgRtf(new Uint8Array(msg.rtf)).text, 'RTF: 中文');
  const zero = await readTags([[0x3ffd0003, 0], ...envelope, rtf936]);
  assert.equal(zero.subject, rawLabel);
  assert.equal(zero.text, 'ÖÐÎÄ');
});
test('MSG #623: InternetCodepage is body-specific, not an encoding for subject or recipients', async () => {
  const cafe = Uint8Array.of(67, 97, 102, 0x82, 0);
  const props = [[0x0037001e, gbkLabel], [0x1000001e, cafe], [0x3fde0003, 437]];
  const plain = await readTags([...props, rtf936]);
  assert.equal(plain.subject, '公式: 中文'); assert.equal(plain.text, 'Café');
  const noRtf = await readTags(props);
  assert.equal(noRtf.subject, rawLabel); assert.equal(noRtf.text, 'Café');
  const both = await readTags([...envelope, [0x1013001e, cafe], [0x3fde0003, 437], rtf936]);
  assert.equal(both.subject, '公式: 中文'); assert.equal(both.text, '中文'); assert.equal(both.html, 'Café');
});
test('MSG #623: Unicode, BOM and HTML-authored charset do not inherit the RTF hint', async () => {
  const fields = [[0x0037001f, '件名 • 日本語'], [0x1000001f, '正文 • Ω'], rtf936];
  const declared = '<meta charset="windows-1252"><p>Caf\xe9</p>';
  const outputs = await Promise.all([
    readTags([...fields, [0x10130102, Buffer.from(declared, 'latin1')]]),
    readTags([...fields, [0x3fde0003, 1252], [0x10130102, Buffer.from('\ufeff<p>Ω</p>', 'utf16le')]]),
    readTags([...fields, [0x1013001f, '<p>日本語</p>']]),
  ]);
  for (const msg of outputs) { assert.equal(msg.subject, '件名 • 日本語'); assert.equal(msg.text, '正文 • Ω'); }
  assert.deepEqual(outputs.map(msg => msg.html), [declared, '<p>Ω</p>', '<p>日本語</p>']);
});
test('MSG #623: absent, untrustworthy and unsupported RTF hints preserve the no-label mapping', async () => {
  const variants = [
    [], [compressed(String.raw`{\rtf1\ansi Body}`)],
    [compressed(String.raw`{\rtf1\ansi{\*\comment\ansicpg936 hidden}Body}`)],
    [compressed(String.raw`{\rtf1\ansi \\ansicpg936 as text}`)],
    [compressed(String.raw`{\rtf1\ansi\bin11 \ansicpg9360Body}`)],
    [compressed(String.raw`{\rtf1\ansi\ansicpg93600 Enough}`)],
    [compressed(String.raw`{\rtf1\ansi\ansicpg936x Invalid delimiter}`)],
    [compressed(String.raw`{\rtf1\ansi\ansicpg1200 Not an ANSI page}`)],
    [compressed('{\\rtf1\\ansi' + ' '.repeat(4096) + '\\ansicpg936 Late}')],
    [compressed(String.raw`{\rtf1\ansi\ansicpg936 incomplete`)],
    [[0x10090102, Uint8Array.of(1)]],
  ];
  for (const extra of variants) {
    const msg = await readTags([...envelope, ...extra]);
    assert.equal(msg.subject, rawLabel); assert.equal(msg.text, 'ÖÐÎÄ');
  }
});

test('MSG #623: a well-formed RTF page cannot corrupt otherwise correct western fields', async () => {
  const ansi = value => Buffer.from(value + '\0', 'latin1');
  for (const page of [936, 1251]) {
    // 936 fails strict decoding; 1251 produces plausible Cyrillic without a
    // replacement character. Neither is evidence for the MAPI field's page.
    for (const body of [String.raw`Caf\u233?`, 'Bonjour']) {
      const msg = await readTags([[0x0037001e, ansi('Café')], [0x1000001e, ansi('Café')],
        [0x0c1a001e, ansi('André')], compressed(`{\\rtf1\\ansi\\ansicpg${page}\\uc1 ${body}}`)],
        [[[0x3001001e, ansi('Zoë')], [0x0c150003, 1]]]);
      assert.deepEqual([msg.subject, msg.text, msg.from[0].name, msg.to[0].name], ['Café', 'Café', 'André', 'Zoë']);
    }
  }
});
test('MSG #623: evidence for the body is not carte blanche for unrelated ANSI fields', async () => {
  const msg = await readTags([...envelope, [0x0c1a001e, Buffer.from('André\0', 'latin1')], rtf936]);
  assert.equal(msg.subject, '公式: 中文'); assert.equal(msg.text, '中文'); assert.equal(msg.from[0].name, 'André');
  const unrelated = await readTags([...envelope, compressed(String.raw`{\rtf1\ansi\ansicpg936 Bonjour}`)]);
  assert.equal(unrelated.subject, rawLabel); assert.equal(unrelated.text, 'ÖÐÎÄ');
});
test('MSG #623: a corroborated subject or plain body cannot re-label its unrelated sibling', async () => {
  const beijing = Uint8Array.of(0xb1, 0xb1, 0xbe, 0xa9, 0);
  const previous = '±±¾©';
  for (const [subject, body, expected] of [
    [beijing, gbkName, [previous, '中文']],
    [gbkName, beijing, ['中文', previous]],
  ]) {
    const result = await readTags([[0x0037001e, subject], [0x1000001e, body], rtf936]);
    assert.deepEqual([result.subject, result.text], expected);
  }
});
// Independent, authored CFB fixtures: do not use customer addresses or mail.
// A valid RTF code page alone is insufficient evidence to re-label MAPI.
const recoveryIconv = createRequire(import.meta.url)('iconv-lite');
const recoveryBytes = value => Buffer.concat([recoveryIconv.encode(value, 'gbk'), Buffer.from([0])]);
const recoveryRaw = value => recoveryBytes(value).subarray(0, -1).toString('latin1');
const encodedWord = value => '=?UTF-8?B?' + Buffer.from(value).toString('base64') + '?=';
const recoveryRtf = value => {
  const escaped = Array.from(recoveryIconv.encode(value, 'gbk'), byte => "\\'" + byte.toString(16).padStart(2, '0')).join('');
  return compressed(String.raw`{\rtf1\ansi\ansicpg936{\fonttbl{\f0\fcharset134 SimSun;}}\f0 ` + escaped + '}');
};
const recoverySubject = '部署报告';
const recoveryPlain = '配置 已 启用';
const recoveryFields = [[0x0037001e, recoveryBytes(recoverySubject)], [0x1000001e, recoveryBytes(recoveryPlain)]];
const recoveryTransport = value => [0x007d001e, value];
const recoveryPerson = (name, address, type) => [[0x3001001e, recoveryBytes(name)], [0x39fe001e, address], [0x0c150003, type]];
test('MSG #623: independently witnessed subject, whitespace-only body differences, and the same SMTP names recover together', async () => {
  const transport = [
    'Subject: ' + encodedWord('部署') + '\r\n\t' + encodedWord('报告'),
    'From: ' + encodedWord('王五') + ' <represented@example.test>',
    'Sender: ' + encodedWord('张三') + ' <sender@EXAMPLE.TEST>',
    'To: ' + encodedWord('李四') + ' <recipient@example.test>',
    'Cc: ' + encodedWord('赵六') + ' <copy@example.test>', '', ''
  ].join('\r\n');
  const result = await readTags([...recoveryFields, recoveryTransport(transport), recoveryRtf('配置已启用'),
    [0x0c1a001e, recoveryBytes('张三')], [0x5d01001e, 'sender@example.test'],
    [0x0042001e, recoveryBytes('王五')], [0x5d02001e, 'represented@example.test']],
    [recoveryPerson('李四', 'recipient@example.test', 1), recoveryPerson('赵六', 'copy@example.test', 2)]);
  assert.equal(result.subject, recoverySubject); assert.equal(result.text, recoveryPlain);
  assert.deepEqual(result.from, [{ name: '王五', address: 'represented@example.test' }]);
  assert.deepEqual(result.sender, [{ name: '张三', address: 'sender@example.test' }]);
  assert.deepEqual(result.to, [{ name: '李四', address: 'recipient@example.test' }]);
  assert.deepEqual(result.cc, [{ name: '赵六', address: 'copy@example.test' }]);
});
test('MSG #623: exact subject and full-body evidence never re-label unrelated sibling fields', async () => {
  const good = 'Subject: ' + encodedWord(recoverySubject) + '\r\n\r\n';
  const body = await readTags([...recoveryFields, recoveryTransport(good), recoveryRtf('配置已启用了')]);
  assert.equal(body.subject, recoverySubject); assert.equal(body.text, recoveryRaw(recoveryPlain));
  const subject = await readTags([...recoveryFields, recoveryTransport('Subject: ' + encodedWord('其他报告') + '\r\n\r\n'), recoveryRtf('配置已启用')]);
  assert.equal(subject.subject, recoveryRaw(recoverySubject)); assert.equal(subject.text, recoveryPlain);
  // Even when a matching name occurs in transport text, unrelated metadata
  // with valid but ambiguous GBK bytes must retain its original mapping.
  const names = await readTags([...recoveryFields, recoveryTransport('To: ' + encodedWord('李四') + ' <other@example.test>\r\n\r\n'), recoveryRtf('配置已启用')],
    [recoveryPerson('李四', 'recipient@example.test', 1)]);
  assert.equal(names.to[0].name, recoveryRaw('李四'));
});
test('MSG #623: duplicate, body-injected, malformed, oversized and mismatched transport subjects provide no evidence', async () => {
  const line = 'Subject: ' + encodedWord(recoverySubject);
  const variants = [
    line + '\r\nsubject: ' + encodedWord('冲突') + '\r\n\r\n',
    'From: a@example.test\r\n\r\n' + line,
    'not a header\r\n' + line + '\r\n\r\n',
    'X-Long: ' + 'x'.repeat(65536) + '\r\n' + line + '\r\n\r\n',
    'Subject: ' + encodedWord('其他报告') + '\r\n\r\n',
    'Subject: ' + encodedWord(recoverySubject + '\n') + '\r\n\r\n',
  ];
  for (const header of variants) {
    const msg = await readTags([...recoveryFields, recoveryTransport(header), recoveryRtf('配置已启用')]);
    assert.equal(msg.subject, recoveryRaw(recoverySubject)); assert.equal(msg.text, recoveryPlain);
  }
});
test('MSG #623: display-name recovery requires an identical mailbox, correct role and unambiguous transport name', async () => {
  const from = 'From: ' + encodedWord('张三') + ' <sender@example.test>';
  const to = 'To: ' + encodedWord('李四') + ' <recipient@example.test>';
  const variants = [
    [from + ', ' + encodedWord('其他人') + ' <sender@example.test>', to + ', ' + encodedWord('其他人') + ' <recipient@example.test>'],
    [from + '\r\nSender: ' + encodedWord('其他人') + ' <sender@example.test>', to.replace('To:', 'Cc:')],
    [from + '\r\nSender: ' + encodedWord('张三') + ' <sender@example.test>\r\nSender: ' + encodedWord('其他人') + ' <sender@example.test>', 'To: ' + encodedWord('李四') + ' <Recipient@example.test>'],
    [from.replace('sender@example.test', 'other@example.test'), to.replace('recipient@example.test', 'other@example.test')],
  ];
  for (const lines of variants) {
    const msg = await readTags([...recoveryFields, recoveryTransport(lines.join('\r\n') + '\r\n\r\n'), recoveryRtf('配置已启用'),
      [0x0c1a001e, recoveryBytes('张三')], [0x5d01001e, 'sender@example.test']], [recoveryPerson('李四', 'recipient@example.test', 1)]);
    assert.equal(msg.from[0].name, recoveryRaw('张三')); assert.equal(msg.to[0].name, recoveryRaw('李四'));
    assert.equal(msg.from[0].address, 'sender@example.test'); assert.equal(msg.to[0].address, 'recipient@example.test');
  }
});
test('MSG #623: mailbox witnesses must follow the address actually selected for display', async () => {
  const transport = recoveryTransport([
    'From: ' + encodedWord('张三') + ' <sender@example.test>',
    'To: ' + encodedWord('李四') + ' <recipient@example.test>', '', ''
  ].join('\r\n'));
  const base = [[0x0037001e, 'Subject'], [0x1000001e, 'Body'], transport,
    compressed(String.raw`{\rtf1\ansi\ansicpg936 Body}`), [0x0c1a001e, recoveryBytes('张三')],
    [0x0c1f001e, 'sender@example.test']];
  const recipient = [[0x3001001e, recoveryBytes('李四')], [0x3003001e, 'recipient@example.test'], [0x0c150003, 1]];
  const invalidAddress = 'not-an-smtp-mailbox';
  const cases = [
    { sender: [[0x5d01001e, invalidAddress]], recipient: [[0x39fe001e, invalidAddress]], shown: [invalidAddress, invalidAddress], recovered: false },
    { sender: [], recipient: [], shown: ['sender@example.test', 'recipient@example.test'], recovered: true },
    { sender: [[0x5d01001e, '']], recipient: [[0x39fe001f, '']], shown: ['sender@example.test', 'recipient@example.test'], recovered: true },
    { sender: [[0x5d01001f, 'sender@example.test']], recipient: [[0x39fe001f, 'recipient@example.test']], shown: ['sender@example.test', 'recipient@example.test'], recovered: true },
    { sender: [[0x5d01001e, 'other@example.test'], [0x5d01001f, 'sender@example.test']], recipient: [[0x39fe001e, 'other@example.test'], [0x39fe001f, 'recipient@example.test']], shown: ['sender@example.test', 'recipient@example.test'], recovered: false },
    { sender: [[0x5d01001e, 'sender@example.test'], [0x5d01001f, 'sender@example.test']], recipient: [[0x39fe001e, 'recipient@example.test'], [0x39fe001f, 'recipient@example.test']], shown: ['sender@example.test', 'recipient@example.test'], recovered: true },
    { sender: [[0x5d01001e, 'sender@example.test'], [0x5d01001f, 'other@example.test']], recipient: [[0x39fe001e, 'recipient@example.test'], [0x39fe001f, 'other@example.test']], shown: ['other@example.test', 'other@example.test'], recovered: false },
  ];
  for (const row of cases) {
    const msg = await readTags([...base, ...row.sender], [[...recipient, ...row.recipient]]);
    assert.deepEqual([msg.from[0].address, msg.to[0].address], row.shown);
    assert.deepEqual([msg.from[0].name, msg.to[0].name], row.recovered ? ['张三', '李四'] : [recoveryRaw('张三'), recoveryRaw('李四')]);
  }
  // The represented sender uses the same preferred-SMTP display contract.
  const represent = 'From: ' + encodedWord('王五') + ' <represented@example.test>\r\n\r\n';
  for (const primary of [invalidAddress, '']) {
    const msg = await readTags([[0x0042001e, recoveryBytes('王五')], [0x5d02001e, primary],
      [0x0065001e, 'represented@example.test'], recoveryTransport(represent), compressed(String.raw`{\rtf1\ansi\ansicpg936 Body}`)]);
    assert.equal(msg.from[0].name, primary ? recoveryRaw('王五') : '王五');
    assert.equal(msg.from[0].address, primary || 'represented@example.test');
  }
});

test('MSG #623: ambiguous case-variant or competing transport streams never supply a name or subject witness', async () => {
  const good = 'Subject: ' + encodedWord(recoverySubject) + '\r\n\r\n';
  const bad = 'Subject: ' + encodedWord('完全不同') + '\r\n\r\n';
  const entries = [[0x340d0003, 0], [0x001a001e, 'IPM.Note'], [0x0037001e, recoveryBytes(recoverySubject)],
    [0x1000001e, 'Body'], compressed(String.raw`{\rtf1\ansi\ansicpg936 Body}`)];
  const base = createPropertyMsgFixture([...entries, recoveryTransport(good)]);
  const flatten = (storage, prefix = '') => Object.fromEntries(storage.children.flatMap(item => 'read' in item
    ? [[prefix + item.name, item.read()]] : Object.entries(flatten(item, prefix + item.name + '/'))));
  for (const [first, duplicate] of [[good, bad], [bad, good]]) {
    const streams = flatten(openMsgContainer(base).message);
    streams['__substg1.0_007D001E'] = text.encode(first);
    streams['__substg1.0_007d001e'] = text.encode(duplicate);
    const msg = await parseMsg(writeCompoundFile(streams), 'synthetic-duplicate.msg', [], new Map());
    // Keep the established reader's displayed raw header; refuse to use the
    // ambiguous other representation as corroboration for a subject.
    assert.equal(msg.headers, duplicate); assert.equal(msg.subject, recoveryRaw(recoverySubject));
  }
  for (const unicode of [good, bad]) {
    const msg = await parseMsg(createPropertyMsgFixture([...entries, recoveryTransport(good), [0x007d001f, unicode]]), 'synthetic-mixed.msg', [], new Map());
    assert.equal(msg.headers, unicode); assert.equal(msg.subject, recoveryRaw(recoverySubject));
  }
  for (const header of [recoveryTransport(good), [0x007d001f, good]]) {
    const msg = await parseMsg(createPropertyMsgFixture([...entries, header]), 'synthetic-unique.msg', [], new Map());
    assert.equal(msg.headers, good); assert.equal(msg.subject, recoverySubject);
  }
});

test('MSG #623: transport witnesses cannot override explicit page metadata, Unicode, or an invalid RTF hint', async () => {
  const transport = recoveryTransport('Subject: ' + encodedWord(recoverySubject) + '\r\n\r\n');
  for (const page of [0, 1252]) {
    const msg = await readTags([[0x3ffd0003, page], ...recoveryFields, transport, recoveryRtf('配置已启用')]);
    const decode = bytes => page ? new TextDecoder('windows-1252').decode(bytes).split('\0', 1)[0] : bytes.subarray(0, -1).toString('latin1');
    assert.equal(msg.subject, decode(recoveryBytes(recoverySubject))); assert.equal(msg.text, decode(recoveryBytes(recoveryPlain)));
  }
  const unicode = await readTags([...recoveryFields, [0x0037001f, 'Unicode 件名'], [0x1000001f, 'Unicode 正文'], transport, recoveryRtf('配置已启用')]);
  assert.equal(unicode.subject, 'Unicode 件名'); assert.equal(unicode.text, 'Unicode 正文');
  const invalid = await readTags([...recoveryFields, transport, compressed(String.raw`{\rtf1\ansi Text not declaring a page}`)]);
  assert.equal(invalid.subject, recoveryRaw(recoverySubject)); assert.equal(invalid.text, recoveryRaw(recoveryPlain));
  const western = await readTags([[0x0037001e, Buffer.from('Café\0', 'latin1')], [0x1000001e, Buffer.from('André\0', 'latin1')], transport, recoveryRtf('配置已启用')]);
  assert.equal(western.subject, 'Café'); assert.equal(western.text, 'André');
});

test('installed reader: the RTF code page can differ from the Unicode message', {
  skip: unitOnly && 'installed parser integration'
}, async t => {
  const rtf = "{\\rtf1\\ansi\\ansicpg437 Caf\\'82{\\ansicpg1252 \\'82}\\'82}";
  const parsed = await parseMsg(createMsgFixture({ attachments: false, html: false, text: '', rtf }), 'mail.msg', ...resources(t));
  assert.equal(parsed.text, 'Café‚é');
});

test('split ESM reader: DOS code pages, mixed encodings and embedded messages work without a Node global', {
  skip: unitOnly && 'installed parser integration'
}, async t => {
  const read = async (options) => {
    const [urls, cids] = resources(t);
    const message = await parseMsg(createMsgFixture({ ...options, ansi: true, html: false }), 'mail.msg', urls, cids);
    const nested = await parseMsg(await message.attachments[2].load(), 'nested.msg', urls, new Map());
    assert.equal(nested.subject, 'Nested message');
    return [message.subject, message.text];
  };
  const cp437 = { ansiCodepage: 437, ansiBytes: Uint8Array.of(67, 97, 102, 130, 0) };
  assert.deepEqual(await Promise.all([read(cp437), read({}), read(cp437)]), [
    ['Café','Café'], ['中文','中文'], ['Café','Café']
  ]);
});

for (const [name, options] of [
  ['Unicode binary HTML', {}], ['Unicode string HTML', { unicodeHtml: true }],
  ['ANSI Chinese', { ansi: true, html: false }], ['CFB v4', { version: 4 }],
  ['compressed RTF', { html: false, text: '', rtf: String.raw`{\rtf1\ansi Rich \b body\b0}`, compressedRtf: true }],
]) test(`installed MsgReader: ${name}, recipients, CID and nested MSG round-trip`, { skip: unitOnly && 'offline unit subset; installed parser integration is required separately' }, async t => {
  const [urls, cids] = resources(t);
  const parsed = await parseMsg(createMsgFixture(options), 'fixture.msg', urls, cids);
  assert.equal(parsed.subject, options.ansi ? '中文' : 'MSG preview — 中文 日本語');
  assert.deepEqual(parsed.to.map(a => a.address), ['alice@example.test']);
  assert.deepEqual(parsed.cc.map(a => a.address), ['carol@example.test']);
  assert.deepEqual(parsed.bcc.map(a => a.address), ['bob@example.test']);
  assert.equal(parsed.from[0].address, 'sender@example.test');
  if (options.ansi) assert.equal(parsed.text, '中文');
  else if (options.rtf) { assert.equal(parsed.text, 'Rich body'); assert.ok(parsed.rtf); }
  else assert.match(parsed.html, /HTML body, not comma-separated bytes/);
  assert.equal(parsed.attachments.length, 3); assert.ok(cids.has('logo@example.test'));
  assert.equal(decode(await parsed.attachments[1].load()), 'Attachment bytes\n');
  const nested = await parseMsg(await parsed.attachments[2].load(), parsed.attachments[2].name, urls, new Map());
  assert.equal(nested.subject, 'Nested message'); assert.equal(nested.text, 'Nested Outlook body');
});

// Keep the former dependency as an independent consumer. A round trip through
// only our own reader could hide a matching error in the two directions.
async function referenceReader(buffer, ansiEncoding) {
  const { default: { default: Reader } } = await import('@kenjiuno/msgreader');
  const ref = new Reader(buffer);
  ref.parserConfig = { ansiEncoding };
  return ref;
}

for (const version of [3, 4]) test(`CFB v${version}: independent MSG reader agrees on recipients, time, ANSI and nested downloads`, async t => {
  const buffer = createMsgFixture({ version, ansi: true });
  const ref = await referenceReader(buffer, 'cp936');
  const original = ref.getFileData();
  const actual = await parseMsg(buffer, 'input.msg', ...resources(t));
  assert.equal(actual.subject, original.subject);
  assert.equal(actual.text, original.body);
  assert.equal(actual.date, original.clientSubmitTime);
  assert.equal(actual.headers, original.headers);
  for (const row of original.recipients) {
    assert.deepEqual(actual[row.recipType], [{ name: row.name, address: row.smtpAddress }]);
  }
  assert.deepEqual(actual.attachments.map(a => a.name), ['inline.png', 'report.txt', 'Nested message.msg']);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(new Uint8Array(await actual.attachments[i].load()), ref.getAttachment(i).content);
  }
  const embedded = await actual.attachments[2].load();
  const independent = (await referenceReader(embedded)).getFileData();
  assert.equal(independent.subject, 'Nested message');
  assert.equal(independent.body, 'Nested Outlook body');
  assert.equal(independent.clientSubmitTime, original.clientSubmitTime);
  const fromReference = ref.getAttachment(2).content;
  const reparsed = await parseMsg(new Uint8Array(fromReference).buffer, 'nested.msg', ...resources(t));
  assert.equal(reparsed.subject, independent.subject);
  assert.equal(reparsed.text, independent.body);
});

const embeddedPath = '__attach_version1.0_#00000000/__substg1.0_3701000D/';
const rootProps = '__properties_version1.0';
const utf16 = value => Uint8Array.from(Buffer.from(value + '\0', 'utf16le'));

test('control characters are stripped from names and only tab and line breaks survive in metadata', () => {
  for (const code of [...Array.from({ length: 32 }, (_, i) => i), 127]) {
    const value = `📨${String.fromCharCode(code)}a.txt`;
    assert.equal(safeMsgAttachmentName(value, 'fallback'), '📨a.txt');
    const row = {};
    captureMsgProperty(row, 0x0042001f, utf16(value));
    assert.equal(row.sentRepresentingName, [9, 10, 13].includes(code) ? value : undefined);
  }
});

test('embedded MSG: mini, regular and DIFAT streams survive export without parent data', async t => {
  const secret = 'Only in parent';
  const streams = {
    [rootProps]: new Uint8Array(32),
    '__substg1.0_0037001F': utf16(secret),
    '__nameid_version1.0/__substg1.0_00040102': utf16('shared property'),
    // The eight extra header bytes promote this stream from MiniFAT to FAT.
    [embeddedPath + rootProps]: new Uint8Array(4088),
    [embeddedPath + '__substg1.0_0037001F']: utf16('Child 📨'),
    [embeddedPath + embeddedPath + rootProps]: new Uint8Array(24),
    [embeddedPath + embeddedPath + '__substg1.0_0037001F']: utf16('Grandchild'),
  };
  const payloads = [0, 63, 64, 65, 4095, 4096, 4097, 8 * 1024 * 1024 + 3].map((size, i) => {
    const key = embeddedPath + '__attach_version1.0_#' + (i + 1).toString(16).padStart(8, '0') + '/';
    const bytes = new Uint8Array(size).fill(i + 1);
    if (size) bytes[size - 1] = 0xaa;
    streams[key + '__substg1.0_3707001F'] = utf16(`${i}.bin`);
    streams[key + '__substg1.0_37010102'] = bytes;
    return bytes;
  });
  const read = data => parseMsg(data, 'embedded.msg', ...resources(t));
  const parent = await read(writeCompoundFile(streams, 4));
  assert.equal(parent.subject, secret);
  const buffer = await parent.attachments[0].load();
  assert.ok(view(buffer).getUint32(72, true) > 0);
  assert.equal(Buffer.from(buffer).includes(utf16(secret)), false);
  assert.ok(Buffer.from(buffer).includes(utf16('shared property')));
  const child = await read(buffer);
  assert.equal(child.subject, 'Child 📨');
  assert.equal((await read(await child.attachments[0].load())).subject, 'Grandchild');
  const ref = await referenceReader(buffer);
  assert.equal(ref.getFileData().subject, child.subject);
  for (const [i, bytes] of payloads.entries()) {
    const item = child.attachments[i + 1];
    assert.equal(item.name, `${i}.bin`);
    assert.equal(item.size, bytes.length);
    assert.deepEqual(new Uint8Array(await item.load()), bytes);
    assert.deepEqual(ref.getAttachment(i + 1).content, bytes);
  }
});

test('embedded MSG: an invalid property header cannot produce a download', async t => {
  const buffer = writeCompoundFile({ [rootProps]: new Uint8Array(32), [embeddedPath + rootProps]: new Uint8Array(30) });
  const msg = await parseMsg(buffer, 'parent.msg', ...resources(t));
  await assert.rejects(msg.attachments[0].load(), /Invalid embedded MSG properties/);
});

test('embedded MSG: duplicate directory names are rejected case-insensitively', async t => {
  const buffer = writeCompoundFile({
    [rootProps]: new Uint8Array(32),
    [embeddedPath + rootProps]: new Uint8Array(24),
    [embeddedPath + '__substg1.0_0037001f']: utf16('one'),
    [embeddedPath + '__substg1.0_0037001F']: utf16('two'),
  });
  const msg = await parseMsg(buffer, 'parent.msg', ...resources(t));
  await assert.rejects(msg.attachments[0].load(), /Duplicate embedded MSG entry/);
});

test('embedded MSG: enforce attachment limits before opening the child', () => {
  const streams = { [rootProps]: new Uint8Array(32), [embeddedPath + rootProps]: new Uint8Array(24) };
  for (let i = 0; i <= 1024; i++) streams[embeddedPath + '__attach_version1.0_#' + i + '/' + rootProps] = new Uint8Array(8);
  assert.throws(() => inspectMsgContainer(writeCompoundFile(streams)), /recipient\/attachment limit/);
});

test('installed reader: missing PidTagMessageCodepage falls back to the RTF header code page', { skip: unitOnly && 'installed parser integration' }, async t => {
  const gbk = Uint8Array.of(0xb9, 0xab, 0xca, 0xbd, 0x3a, 0x20, 0xd6, 0xd0, 0xce, 0xc4, 0x00); // "公式: 中文"
  const rtf = String.raw`{\rtf1\ansi\ansicpg936{\fonttbl{\f0\fswiss\fcharset134 Simsun;}}\f0 \'b9\'ab\'ca\'bd: \'d6\'d0\'ce\'c4}`;
  const parsed = await parseMsg(createMsgFixture({
    attachments: false, html: false, ansi: true, ansiBytes: gbk, representedAnsi: gbk, omitMessageCodepage: true, rtf, compressedRtf: true,
  }), 'mail.msg', ...resources(t));
  assert.equal(parsed.subject, '公式: 中文');
  assert.equal(parsed.text, '公式: 中文');
  assert.equal(parsed.from[0]?.name, '公式: 中文');
});

test('installed reader: explicit PidTagMessageCodepage takes precedence over RTF header code page', { skip: unitOnly && 'installed parser integration' }, async t => {
  const gbk = Uint8Array.of(0xd6, 0xd0, 0xce, 0xc4, 0x00); // "中文" in GBK (cp936)
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0 Arial;}}\f0 hello}`;
  const parsed = await parseMsg(createMsgFixture({
    attachments: false, html: false, ansi: true, ansiCodepage: 936, ansiBytes: gbk, rtf, compressedRtf: true,
  }), 'mail.msg', ...resources(t));
  assert.equal(parsed.subject, '中文');
  assert.equal(parsed.text, '中文');
});
