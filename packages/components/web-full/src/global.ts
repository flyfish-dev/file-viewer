import * as sharedCore from '@file-viewer/core'
import {
  createViewerControllerHandle,
  defineFileViewerElement,
  FileViewerElement,
  FILE_VIEWER_ELEMENT_TAG,
  FileViewerFullElement,
  fileViewerFullPreset,
  getDefaultFullAssetBaseUrl,
  getFullRendererScriptUrl,
  mountViewer,
  preloadFullRenderer,
  resetDefaultFullAssetBaseUrl,
  setDefaultFullAssetBaseUrl,
  withFullMountOptions,
  withFullViewerOptions
} from './iife'

const FlyfishFileViewerWebFull = {
  createViewerControllerHandle,
  defineFileViewerElement,
  FileViewerElement,
  FileViewerFullElement,
  FILE_VIEWER_ELEMENT_TAG,
  fileViewerFullPreset,
  getDefaultFullAssetBaseUrl,
  getFullRendererScriptUrl,
  mountViewer,
  preloadFullRenderer,
  resetDefaultFullAssetBaseUrl,
  setDefaultFullAssetBaseUrl,
  withFullMountOptions,
  withFullViewerOptions
}

type FlyfishFileViewerWebFullGlobal = typeof FlyfishFileViewerWebFull

declare global {
  interface Window {
    FlyfishFileViewerWebFull?: FlyfishFileViewerWebFullGlobal
  }
}

declare const __FILE_VIEWER_CORE_CHANNEL__: string

if (typeof window !== 'undefined') {
  window.FlyfishFileViewerWebFull = FlyfishFileViewerWebFull
  if (typeof __FILE_VIEWER_CORE_CHANNEL__ !== 'undefined') {
    const channel = __FILE_VIEWER_CORE_CHANNEL__
    Object.defineProperty(window, Symbol.for(channel), { configurable: true, value: sharedCore })
    window.dispatchEvent(new Event(channel))
  }
  defineFileViewerElement()
}

export {
  createViewerControllerHandle,
  defineFileViewerElement,
  FileViewerElement,
  FileViewerFullElement,
  FILE_VIEWER_ELEMENT_TAG,
  fileViewerFullPreset,
  getDefaultFullAssetBaseUrl,
  getFullRendererScriptUrl,
  mountViewer,
  preloadFullRenderer,
  resetDefaultFullAssetBaseUrl,
  setDefaultFullAssetBaseUrl,
  withFullMountOptions,
  withFullViewerOptions
}

export default FlyfishFileViewerWebFull
