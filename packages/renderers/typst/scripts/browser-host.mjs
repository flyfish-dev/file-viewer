// The 0.7.0 wasm-bindgen imports ask JavaScript to construct default
// filesystem callbacks before the memory-backed provider is installed.
// Resolve only those ABI constants. Never evaluate a string or install a
// global replacement. Unknown bindings, including new upstream ones, fail.
function typstHostFunction(...args) {
  if (args.length === 1) {
    switch (args[0]) {
      case 'return 0':
        return () => 0
      case 'return true':
        return () => true
      case "throw new Error('Dummy AccessModel, please initialize compiler with withAccessModel()')":
        return () => {
          throw new Error('Typst memory access is not initialized')
        }
      case "throw new Error('Dummy Registry, please initialize compiler with withPackageRegistry()')":
        return () => {
          throw new Error('Typst package registry is not available offline')
        }
    }
  }
  if (args.length === 2) {
    if (args[0] === 'path' && args[1] === 'return path') return (path) => path
    // The browser font loader constructs this Node fallback eagerly.
    if (args[0] === 'm' && args[1] === 'return import(m)') {
      return () => {
        throw new Error('Node module loading is unavailable in the browser')
      }
    }
  }
  throw new Error('Unsupported Typst WebAssembly host callback')
}

// esbuild scopes the binding to the module graph of the browser engine.
export { typstHostFunction as Function }
