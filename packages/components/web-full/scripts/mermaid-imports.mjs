import { load } from './renderer-imports.mjs'

// Both consumers initialize synchronously just before calling render.
// Capture that call's options before awaiting the shared script.
let settings
export default {
  initialize(options) {
    settings = options
  },
  async render(id, source) {
    const options = settings
    const engine = await load('mermaid.js')
    return engine.render(id, source, options)
  }
}
