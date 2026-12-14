import { spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

// A fresh checkout needs declarations for the next package in pnpm's graph.
// After a build, even declaration emit can overwrite NodeNext rewrites or
// recreate files deliberately removed when workers and codecs were bundled.
const require = createRequire(resolve('package.json'))
const { types, exports: entries } = require('./package.json')
const built = existsSync(entries['.'].import)
const info = built ? '.build/typecheck.tsbuildinfo' : '.build/declarations.tsbuildinfo'
// tsc -p trusts its incremental cache when a clean step removed dist.
if (!built && !existsSync(types)) rmSync(info, { force: true })
const result = spawnSync(process.execPath, [
  require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.json',
  ...(built ? ['--noEmit'] : ['--emitDeclarationOnly', '--noEmitOnError']),
  '--incremental', '--tsBuildInfoFile', info
], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
