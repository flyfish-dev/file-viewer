import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const require = createRequire(import.meta.url)

// Run after building core, doc, renderer-word and react: this intentionally
// checks the emitted public declarations with the real TypeScript CLI.
test('official plugins compile in strict typed ViewerOptions without weakening custom handlers', () => {
  execFileSync(process.execPath, [
    require.resolve('typescript/bin/tsc'),
    '--project', fileURLToPath(new URL('./fixtures/renderer-options/tsconfig.json', import.meta.url)),
    '--pretty', 'false',
  ], { encoding: 'utf8', stdio: 'pipe' })
})
