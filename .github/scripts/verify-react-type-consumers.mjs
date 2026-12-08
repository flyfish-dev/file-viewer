import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const require = createRequire(join(root, 'package.json'))
const tsc = require.resolve('typescript/bin/tsc')
const temporary = mkdtempSync(join(tmpdir(), 'file-viewer-react-types-'))

try {
  for (const [id, major, propsType, handleType] of [
    ['react', 19, 'FileViewerProps', 'FileViewerHandle'],
    ['react-full', 19, 'FileViewerProps', 'FileViewerHandle'],
    ['react-legacy', 17, 'FileViewerLegacyProps', 'FileViewerLegacyHandle'],
    ['react-legacy-full', 17, 'FileViewerLegacyProps', 'FileViewerLegacyHandle']
  ]) {
    const packageRoot = join(root, 'packages/components', id)
    const packageRequire = createRequire(join(packageRoot, 'package.json'))
    const reactRoot = dirname(packageRequire.resolve('react/package.json'))
    const typesRoot = dirname(packageRequire.resolve('@types/react/package.json'))
    const reactVersion = JSON.parse(readFileSync(join(reactRoot, 'package.json'), 'utf8')).version
    const typesVersion = JSON.parse(readFileSync(join(typesRoot, 'package.json'), 'utf8')).version
    assert.equal(Number(reactVersion.split('.')[0]), major, `${id}: unsupported host runtime`)
    assert.equal(Number(typesVersion.split('.')[0]), major, `${id}: types do not match its host`)
    assert.ok(
      readFileSync(join(packageRoot, 'dist/index.d.ts'), 'utf8').length,
      `${id}: build first`
    )

    const consumer = join(temporary, id)
    mkdirSync(join(consumer, 'node_modules/@file-viewer'), { recursive: true })
    mkdirSync(join(consumer, 'node_modules/@types'), { recursive: true })
    symlinkSync(packageRoot, join(consumer, 'node_modules/@file-viewer', id), 'dir')
    symlinkSync(reactRoot, join(consumer, 'node_modules/react'), 'dir')
    symlinkSync(typesRoot, join(consumer, 'node_modules/@types/react'), 'dir')
    writeFileSync(join(consumer, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
    writeFileSync(
      join(consumer, 'consumer.tsx'),
      `
import { createRef, type ReactElement } from 'react'
import FileViewer, { useFileViewer, type ${propsType}, type ${handleType} } from '@file-viewer/${id}'

const handle = createRef<${handleType}>()
const props: ${propsType} = {
  buffer: new Uint8Array([1, 2, 3]).buffer,
  name: 'example.pdf',
  onEvent(event) { const type: string = event.type; void type }
}
export const element: ReactElement = <FileViewer {...props} ref={handle} />
export function Consumer() {
  const viewer = useFileViewer({ name: 'example.pdf', options: { fit: 'width' } })
  void viewer
  return element
}
// Prove the consumer is actually type checked, including imported declarations.
// @ts-expect-error A scalar cannot be used as binary document contents.
const invalid: ${propsType} = { buffer: 42 }
void invalid
`
    )
    writeFileSync(
      join(consumer, 'tsconfig.json'),
      JSON.stringify(
        {
          compilerOptions: {
            strict: true,
            skipLibCheck: false,
            noEmit: true,
            target: 'ES2022',
            module: 'NodeNext',
            moduleResolution: 'NodeNext',
            jsx: 'react-jsx',
            lib: ['ES2022', 'DOM', 'DOM.Iterable'],
            types: ['react']
          },
          files: ['consumer.tsx']
        },
        null,
        2
      )
    )
    const result = spawnSync(process.execPath, [tsc, '-p', join(consumer, 'tsconfig.json')], {
      cwd: consumer,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024
    })
    assert.equal(
      result.status,
      0,
      `${id}: strict consumer failed\n${result.stdout}\n${result.stderr}`
    )
    console.log(
      `[react-consumer-types] ${id}: React ${reactVersion}, @types/react ${typesVersion}, strict declarations passed`
    )
  }
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
