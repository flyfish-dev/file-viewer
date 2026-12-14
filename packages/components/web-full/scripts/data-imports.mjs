import { load } from './renderer-imports.mjs'

export const loadAvro = () => load('data-avro.js')
export const loadParquet = () => load('data-parquet.js')
export const loadPsd = () => load('data-psd.js')
export const loadSqlite = () => load('data-sqlite.js').then(module => module.default)
