import test from 'node:test'
import { verifyWordLazyDocEntry } from '../scripts/verify-lazy-doc-entry.mjs'

test('ordinary Word plugin defers binary DOC parsing and sanitization until use', async () => {
  await verifyWordLazyDocEntry()
})
