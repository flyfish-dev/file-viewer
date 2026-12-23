import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageDir = realpathSync(resolve(process.env.ARCHIVE_PACKAGE_DIR || fileURLToPath(new URL('../', import.meta.url))));
const require = createRequire(`${packageDir}/package.json`);
const { readZipMemberWithinLimit, loadArchiveEntriesWithoutWorker } = await import(
  pathToFileURL(`${packageDir}/dist/archiveFallback.js`)
);
const JSZip = require('jszip');
const message = new TextEncoder().encode('abc');

function ordinaryReader(parts) {
  const events = new Map();
  const calls = { opened: 0, paused: 0 };
  const stream = {
    on(name, handler) { events.set(name, handler); return this; },
    pause() { calls.paused++; return this; },
    resume() {
      queueMicrotask(() => {
        for (const part of parts) {
          if (calls.paused) break;
          events.get('data')(part);
        }
        events.get('end')();
      });
      return this;
    },
  };
  return { calls, file: { internalStream() { calls.opened++; return stream; } } };
}

for (const declared of [undefined, 3]) {
  test(`a normal three-byte file fits the exact budget (listed size: ${declared})`, async () => {
    const { file, calls } = ordinaryReader([message.subarray(0, 1), message.subarray(1)]);
    const bytes = await readZipMemberWithinLimit(file, 'note.txt', declared, 3);
    assert.deepEqual(new Uint8Array(bytes), message);
    assert.equal(calls.paused, 0);
  });
}

test('a zero byte limit permits an ordinary empty document', async () => {
  const { file } = ordinaryReader([]);
  assert.equal((await readZipMemberWithinLimit(file, 'blank.txt', 0, 0)).byteLength, 0);
});

test('a known file larger than the chosen limit is rejected before opening', async () => {
  const { file, calls } = ordinaryReader([message]);
  await assert.rejects(readZipMemberWithinLimit(file, 'note.txt', 3, 2), RangeError);
  assert.equal(calls.opened, 0);
});

test('a limit still applies when the decoder omits the listed file size', async () => {
  const { file, calls } = ordinaryReader([message.subarray(0, 1), message.subarray(1)]);
  await assert.rejects(readZipMemberWithinLimit(file, 'note.txt', undefined, 2), RangeError);
  assert.equal(calls.paused, 1);
});

test('a decoder without a bounded reader is not asked to read the whole file', async () => {
  let calls = 0;
  const incomplete = { async() { calls++; return Promise.resolve(new ArrayBuffer(0)); } };
  for (const size of [undefined, 0, 3]) {
    await assert.rejects(readZipMemberWithinLimit(incomplete, 'note.txt', size, 3), /streaming/i);
  }
  assert.equal(calls, 0);
});

test('a real two-entry ZIP can list both files without extracting either', async () => {
  const zip = new JSZip();
  zip.file('note.txt', message);
  zip.file('empty.txt', '');
  const archive = await zip.generateAsync({ type: 'arraybuffer' });
  const entries = await loadArchiveEntriesWithoutWorker(archive, 'notes.zip', { maxEntryPreviewSize: 2 });
  assert.deepEqual(entries.map(x => x.name).sort(), ['empty.txt', 'note.txt']);
  const note = entries.find(x => x.name === 'note.txt');
  const empty = entries.find(x => x.name === 'empty.txt');
  assert.equal(note.size, 3);
  assert.equal((await empty.compressedFile.extract()).size, 0);
  await assert.rejects(note.compressedFile.extract(), RangeError);
  assert.deepEqual(new Uint8Array(await note.readWithinLimit(3)), message);
});
