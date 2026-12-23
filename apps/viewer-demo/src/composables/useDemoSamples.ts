import { computed, type Ref } from 'vue'
import { DEFAULT_REGISTERED_EXTENSIONS } from '@file-viewer/core'
import { extensionOf, safeDecodeURIComponent } from '@/composables/useDemoFileTypes'
import {
  allDemoPresetFiles,
  sampleGroupsByLocale
} from '@/data/demoSamples'
import type { DemoLocale } from '@/composables/useDemoCopy'

import extraUploadExtensions from '@/data/localFileAliases.json'

// A format can be registered without a sample. Keep both sources in the picker.
export const demoUploadAccept = Array.from(new Set([
  ...allDemoPresetFiles.map(item => extensionOf(item.url)),
  ...DEFAULT_REGISTERED_EXTENSIONS,
  ...extraUploadExtensions
]))
  .filter(Boolean)
  .map(extension => `.${extension}`)
  .join(',')

const localUrlBase = () => {
  // A browser origin makes relative and absolute same-origin sample URLs
  // comparable. The file fallback keeps pure Node tests deterministic.
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin
  }
  return 'file:///'
}

const deploymentPrefix = () => {
  if (typeof window === 'undefined' || !window.location?.href) return '/'
  return new URL('./', window.location.href).pathname
}

const catalogUrls = new Set(allDemoPresetFiles.map(item => item.url))

/**
 * Produce a stable key for local, absolute and encoded URLs.
 *
 * Sample selection compares identity rather than raw strings because customer
 * integrations often add query strings, hashes or percent-encoded filenames.
 */
export const sampleUrlKey = (target: string) => {
  const clean = target.split(/[?#]/)[0] || target
  try {
    const base = localUrlBase()
    const parsed = new URL(clean, base)
    const isLocal = parsed.origin === new URL(base).origin
    const originKey = isLocal ? '' : parsed.origin.toLowerCase()
    const prefix = deploymentPrefix()
    const path = isLocal && prefix !== '/' && parsed.pathname.startsWith(`${prefix}example/`)
      ? `/${parsed.pathname.slice(prefix.length)}`
      : parsed.pathname
    return `${originKey}${safeDecodeURIComponent(path)}`
  } catch {
    const path = clean.startsWith('/') ? clean : `/${clean}`
    return safeDecodeURIComponent(path)
  }
}

const legacyDemoUrlMap: Record<string, string> = {
  '/example/calibre-demo.docx': '/example/en/calibre-demo.docx'
}

/**
 * Keep old shared demo links working without rewriting third-party origins.
 */
export const normalizeDemoUrl = (target: string) => {
  const key = sampleUrlKey(target)
  const normalizedPath = legacyDemoUrlMap[key] || key
  if (!catalogUrls.has(normalizedPath)) {
    return target
  }
  try {
    const parsed = new URL(target, localUrlBase())
    const isRelative = !/^[a-z][a-z\d+\-.]*:/i.test(target)
    const isLocalOrigin = typeof window === 'undefined' || parsed.origin === window.location.origin
    if (!isRelative && !isLocalOrigin) {
      return target
    }
    return `${deploymentPrefix()}${normalizedPath.slice(1)}${parsed.search}${parsed.hash}`
  } catch {
    return normalizedPath
  }
}

export const isSameSampleUrl = (left: string, right: string) => (
  sampleUrlKey(left) === sampleUrlKey(right)
)

export type UseDemoSamplesOptions = {
  locale: Readonly<Ref<DemoLocale>>
  url: Readonly<Ref<string>>
  preview: Readonly<Ref<string>>
}

/**
 * Owns sample selection state derived from locale and the active remote URL.
 * Opening panels and mutating the active preview remain page-controller work.
 */
export function useDemoSamples(options: UseDemoSamplesOptions) {
  // Both locale catalogs share structure and URLs where possible, so switching
  // language does not reset the selected group or active format.
  const sampleGroups = computed(() => sampleGroupsByLocale[options.locale.value])
  const presetFiles = computed(() => sampleGroups.value.flatMap(group => group.items))
  const activePreset = computed(() => (
    presetFiles.value.find(item => isSameSampleUrl(item.url, options.url.value))
  ))
  const activeSampleGroupIndex = computed(() => {
    // Prefer the selected preset, then fall back to the editable/current URL.
    // `-1` is meaningful: the page opens the first group for external URLs.
    const target = activePreset.value?.url || options.url.value || options.preview.value
    return sampleGroups.value.findIndex(group => (
      group.items.some(item => isSameSampleUrl(item.url, target))
    ))
  })

  return {
    sampleGroups,
    allPresetFiles: allDemoPresetFiles,
    activePreset,
    activeSampleGroupIndex,
    uploadAccept: demoUploadAccept
  }
}
