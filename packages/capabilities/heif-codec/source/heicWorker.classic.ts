// Legacy consumers copy the same relative asset tree, not an embedded second
// decoder. The dedicated classic Worker requires no inline code or Blob script.
(() => {
  const scope = self as unknown as { importScripts(...urls: string[]): void; location: Location };
  scope.importScripts('../libheif.factory.js', './heicProfile.runtime.js', './heicWorker.runtime.js');
  type Factory = (options: { wasmBinary: Uint8Array }) => unknown;
  type Profile = (png: Blob, profile?: Uint8Array<ArrayBuffer>) => Promise<Blob>;
  type Install = (factory: Factory, profile: Profile, wasmUrl: URL) => void;
  const registry = globalThis as unknown as Record<symbol, unknown>;
  const install = registry[Symbol.for('file-viewer/heif/install')] as Install;
  const factory = registry[Symbol.for('file-viewer/heif/factory')] as Factory;
  const profile = registry[Symbol.for('file-viewer/heif/profile')] as Profile;
  install(factory, profile, new URL('../libheif.wasm', scope.location.href));
})();
