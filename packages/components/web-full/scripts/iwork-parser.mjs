// The default parser already ships at this URL as an offline module Worker.
// If a host opts out of Workers, import the same file on the page. Only the
// renderer tag determines the module URL, never a document-supplied value.
const scriptURL = fileViewerRendererScript?.src
function loadParser() {
  if (!scriptURL) throw new Error('Cannot resolve the packaged iWork parser')
  const url = new URL('../vendor/iwork/iwork.worker.js', scriptURL).href
  return import(/* @vite-ignore */ url)
}

export const inspectIworkContainer = async (...args) => (await loadParser()).inspectIworkContainer(...args)
export const parseIworkDocument = async (...args) => (await loadParser()).parseIworkDocument(...args)
