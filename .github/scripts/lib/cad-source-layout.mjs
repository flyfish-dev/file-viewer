import assert from 'node:assert/strict'
import { CAD_PUBLIC_CORRESPONDING_SOURCE } from '../../../packages/build-support/cad-source-offer.mjs'

const snapshots = 'packages/build-support/cad-source-snapshots'
export const activeCadSource = CAD_PUBLIC_CORRESPONDING_SOURCE.buildDirectory

/** The manifest lists the payload, but does not list itself. */
export function cadSnapshotMembers(manifest) {
  return [...manifest.files.map((file) => file.path), 'SOURCE_MANIFEST.json'].sort()
}

/** Compare Git's index, not untracked output from a local standalone build. */
export function verifyCadSourceLayout(tracked, manifest) {
  const members = []
  for (const path of tracked) {
    if (!path.startsWith(`${snapshots}/`) || path === `${snapshots}/README.md`) continue
    assert.ok(
      path.startsWith(`${activeCadSource}/`),
      `Unexpected file outside the active CAD source: ${path}`
    )
    members.push(path.slice(activeCadSource.length + 1))
  }
  assert.deepEqual(
    members.sort(),
    cadSnapshotMembers(manifest),
    'Tracked CAD source files differ from the active manifest'
  )
}
