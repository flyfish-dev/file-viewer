// The worker is a self-contained ES2017 module. Both public parser paths use
// the same decoder, including when a host explicitly disables Workers.
export { inspectIworkContainer, parseIworkDocument } from './iwork.worker.js';
