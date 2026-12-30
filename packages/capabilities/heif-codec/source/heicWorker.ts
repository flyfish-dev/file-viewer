import createLibHeif from '../libheif.js';
import './heicProfile.runtime.js';
import './heicWorker.runtime.js';

type Profile = (png: Blob, profile?: Uint8Array<ArrayBuffer>) => Promise<Blob>;
type Install = (factory: typeof createLibHeif, profile: Profile, wasmUrl: URL) => void;
const registry = globalThis as unknown as Record<symbol, unknown>;
const install = registry[Symbol.for('file-viewer/heif/install')] as Install;
const profile = registry[Symbol.for('file-viewer/heif/profile')] as Profile;
// A modern bundler must preserve a separate, replaceable WASM asset.
install(createLibHeif, profile, new URL('../libheif.wasm?no-inline', import.meta.url));
