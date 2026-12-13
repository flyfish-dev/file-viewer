import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const checker = fileURLToPath(new URL('./check-bundled-types.mjs', import.meta.url))
const compiler = dirname(createRequire(import.meta.url).resolve('typescript/package.json'))

test('declarations bootstrap downstream checks without undoing bundled outputs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'file-viewer-check-types-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = file => join(root, file)
  const write = (file, data) => writeFile(path(file), data)
  const check = (expected = 0) => {
    const result = spawnSync(process.execPath, [checker], { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, expected, result.stdout + result.stderr)
    return result.stdout
  }
  await mkdir(path('node_modules'))
  await symlink(compiler, path('node_modules/typescript'), 'junction')
  await write('package.json', JSON.stringify({
    types: './dist/index.d.ts', exports: { '.': { import: './dist/index.js' } }
  }))
  await write('tsconfig.json', JSON.stringify({
    compilerOptions: { composite: true, outDir: 'dist', rootDir: '.', strict: true, skipLibCheck: true },
    include: ['*.ts']
  }))
  await write('index.ts', 'export const size: number = 2')
  await write('worker.ts', 'export const internal = true')
  check()
  assert.match(await readFile(path('dist/index.d.ts'), 'utf8'), /size: number/)
  assert.equal(existsSync(path('dist/index.js')), false)
  await rm(path('dist'), { recursive: true })
  check()
  assert.equal(existsSync(path('dist/index.d.ts')), true)
  await rm(path('dist/worker.d.ts'))
  await write('dist/index.js', 'export const size=2')
  await write('dist/index.d.ts', 'export { size } from "./types.js"')
  check()
  await write('index.ts', 'export const size: number = "invalid"')
  assert.match(check(2), /TS2322/)
  assert.deepEqual((await readdir(path('dist'))).sort(), ['index.d.ts', 'index.js'])
  assert.equal(await readFile(path('dist/index.js'), 'utf8'), 'export const size=2')
  assert.equal(await readFile(path('dist/index.d.ts'), 'utf8'), 'export { size } from "./types.js"')
})
