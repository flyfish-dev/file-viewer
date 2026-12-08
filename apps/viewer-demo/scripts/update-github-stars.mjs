import { execFileSync } from 'node:child_process'
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const repository = 'flyfish-dev/file-viewer'
const result = JSON.parse(execFileSync('gh', [
  'repo', 'view', repository, '--json', 'nameWithOwner,stargazerCount,isPrivate'
], { encoding: 'utf8', timeout: 30_000 }))

if (result.nameWithOwner !== repository || result.isPrivate !== false ||
    !Number.isSafeInteger(result.stargazerCount) || result.stargazerCount < 0) {
  throw new Error(`GitHub did not return a valid public star count for ${repository}`)
}

const snapshot = { repository, count: result.stargazerCount, observedAt: new Date().toISOString() }
const outputPath = fileURLToPath(new URL('../public/github-stars.json', import.meta.url))
const temporaryPath = `${outputPath}.${process.pid}.tmp`

try {
  writeFileSync(temporaryPath, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx' })
  renameSync(temporaryPath, outputPath)
} finally {
  rmSync(temporaryPath, { force: true })
}

console.log(`${repository} · ${snapshot.count} stars · ${snapshot.observedAt}`)
