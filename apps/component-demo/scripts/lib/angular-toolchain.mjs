import assert from 'node:assert/strict'

/**
 * Read Vite from the Angular builder's dependency graph, not the workspace.
 * Overriding it independently once kept the consumer on an affected release
 * even after the upstream builder had pinned a fixed version.
 */
export function assertAngularViteToolchain(fixture, builderVite, installedVite) {
  const overrides = fixture.overrides || {}
  assert.equal(overrides.vite, undefined, 'The fixture must not override the builder Vite')
  assert.equal(
    overrides['@angular/build']?.vite,
    undefined,
    'The fixture must not downgrade the Vite chosen by @angular/build'
  )
  const version = /^8\.(\d+)\.(\d+)$/.exec(builderVite)
  assert.ok(version, 'Expected a reviewed, exact Vite 8 builder dependency')
  const minor = Number(version[1])
  const patch = Number(version[2])
  assert.ok(minor > 3 || (minor === 3 && patch >= 7), 'Use a patched Vite 8.3.7 or newer')
  assert.equal(installedVite, builderVite, 'Physical Vite must match the Angular builder pin')
}
