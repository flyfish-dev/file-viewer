import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { normalizeRuntimeOnlyDeclarations } from './runtime-only-typescript.mjs'

test('Vue declarations resolve directory and SFC imports in NodeNext with or without API comments', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'fv-vue-declarations-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = name => join(directory, name)
  await mkdir(file('widget'))
  await writeFile(file('package.json'), '{"type":"module"}')
  await writeFile(file('LICENSE'), 'Test fixture')
  await writeFile(file('index.d.ts'), [
    '/** Public component API */',
    "export { default as Viewer } from './widget'",
    "export type Props = import('./widget/Viewer.vue').Props",
  ].join('\n'))
  await writeFile(file('widget/index.d.ts'), "export { default } from './Viewer.vue'")
  await writeFile(file('widget/Viewer.vue.d.ts'), 'export type Props = { url: string }; export default function Viewer(props: Props): void')
  await writeFile(file('consumer.ts'), "import { Viewer, type Props } from './index.js'\nViewer({ url: 'demo.msg' } satisfies Props)")
  const options = { ts, directory, legalDocumentPaths: [file('LICENSE')] }
  for (const mode of [{ preserveComments: true }, {}]) {
    const { declarationFileCount } = await normalizeRuntimeOnlyDeclarations({ ...options, ...mode })
    assert.equal(declarationFileCount, 3)
    const entry = await readFile(file('index.d.ts'), 'utf8')
    assert.equal(entry.includes('Public component API'), !!mode.preserveComments)
    const program = ts.createProgram([file('consumer.ts')], {
      strict: true, noEmit: true, types: [], target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    })
    const errors = ts.getPreEmitDiagnostics(program)
    assert.deepEqual(errors.map(error => ts.flattenDiagnosticMessageText(error.messageText, '\n')), [])
  }
})
