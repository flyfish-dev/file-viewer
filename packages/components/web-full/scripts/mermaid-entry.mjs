import mermaid from '@file-viewer/capability-mermaid/engine'

// Mermaid's configuration is mutable. Keep each initialize/render pair
// together, including when Markdown and a standalone drawing overlap.
let ready = Promise.resolve()

export function render(id, source, options) {
  const result = ready.then(async () => {
    mermaid.initialize(options)
    const { svg } = await mermaid.render(id, source)
    return { svg }
  })
  ready = result.then(() => {}, () => {})
  return result
}
