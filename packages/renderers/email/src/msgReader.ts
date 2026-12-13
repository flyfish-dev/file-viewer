// Bundled as a separate ESM entry. Serving unoptimized CommonJS directly
// through a browser's import() fails before the reader can be constructed.
export { default } from '@kenjiuno/msgreader'
export { decode, resolveEncoding } from './msgCodec.js'
