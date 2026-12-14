// Keep one async boundary per format. Web Full resolves the same four
// functions from sibling scripts next to its self-hosted renderer.
/** @internal */
export const loadAvro = () => import('./avro.js')
/** @internal */
export const loadParquet = () => import('../dist/vendor/parquet.js')
/** @internal */
export const loadPsd = () => import('../dist/vendor/psd.js')
/** @internal */
export const loadSqlite = () => import('../dist/vendor/sql-wasm.cjs').then(module => module.default)
