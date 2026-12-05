import type { ViewerOptions } from '@file-viewer/react'
import type {
  FileRenderHandler,
  FileViewerOptions,
  FileViewerRendererPlugin,
  FileViewerRendererPreset,
} from '@file-viewer/core'
import { wordRenderer } from '@file-viewer/renderer-word'

// The exact typed consumer from #534 must compile without a cast.
export const options: ViewerOptions = {
  rendererMode: 'replace',
  renderers: [wordRenderer],
}

const genericHandler: FileRenderHandler = async (_buffer, target) => {
  target.textContent = 'custom'
  return { destroy() { target.replaceChildren() } }
}
const custom: FileViewerRendererPlugin = {
  id: 'custom',
  handlers: [{ rendererId: 'custom', handler: genericHandler }],
  install(context) {
    context.registerHandler?.({ rendererId: 'custom', handler: genericHandler })
  },
}
const preset: FileViewerRendererPreset = { id: 'custom-office', renderers: [wordRenderer, custom] }

export const nested: FileViewerOptions = {
  renderers: [wordRenderer, [custom, preset]],
  preset: [preset, wordRenderer],
  presets: preset,
}

const canvasPlugin: FileViewerRendererPlugin<FileRenderHandler<unknown, HTMLCanvasElement>> = {
  id: 'canvas-only',
  handlers: [{ rendererId: 'canvas-only', handler: async (_buffer, target) => target.getContext('2d') }],
}
export const rejectsCanvas: FileViewerOptions = {
  // @ts-expect-error The viewer supplies a div, so a canvas-only handler is unsafe.
  renderers: [canvasPlugin],
}
export const rejectsInvalid: FileViewerOptions = {
  // @ts-expect-error Buffer and target argument types remain checked.
  renderers: {
    id: 'invalid',
    handlers: [{ rendererId: 'invalid', handler: async (_buffer: string, _target: number) => null }],
  },
}

// General-purpose handlers keep their original HTMLElement contract.
const divHandler: FileRenderHandler<unknown, HTMLDivElement> = async (_buffer, target) => target.align
// @ts-expect-error A div-only handler must not become usable with arbitrary HTMLElements.
const unsafeGeneralHandler: FileRenderHandler = divHandler
void unsafeGeneralHandler
