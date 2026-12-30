// The same factory bytes also run in a classic Worker through importScripts.
import './libheif.factory.js';
const factory = globalThis[Symbol.for('file-viewer/heif/factory')];
export default factory;
