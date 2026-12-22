import type { FileViewerResolvedLocale } from '../locales'

/** Infer the exact key union while checking all translations for each key.
 * Avoid expanding seven identical locale signatures per message in declarations. */
export function defineRows<K extends string>(rows: Record<K, Record<FileViewerResolvedLocale, string>>) {
  return rows
}
