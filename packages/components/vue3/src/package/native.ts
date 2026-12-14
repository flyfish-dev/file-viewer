import { installLightDomStyles } from './componentStyles'
import { vueRendererRegistry } from './vendors/renders'
import {
  mountViewer,
  type ViewerController,
  type ViewerMountOptions,
  type ViewerCoreOptions,
  type ViewerSourceInput
} from './controller'

export interface CreateFlyfishFileViewerOptions extends ViewerMountOptions {
  source?: ViewerSourceInput
  autoLoad?: boolean
  fetchFile?: ViewerCoreOptions['fetchFile']
  onError?: ViewerCoreOptions['onError']
}

export type FlyfishFileViewerNativeController = ViewerController
export type FlyfishFileViewerNativeSource = ViewerSourceInput

/**
 * Mount the full Flyfish renderer stack directly into a DOM container.
 *
 * This is the native integration base used by framework component packages. Component packages keep
 * their own component lifecycle and call the shared core controller for loading,
 * teardown, search, zoom, print and export.
 */
export const createFlyfishFileViewer = (
  container: HTMLElement,
  options: CreateFlyfishFileViewerOptions = {}
) => {
  installLightDomStyles(container)
  const source = options.source || options
  const initialOptions: ViewerMountOptions = {
    ...(options.autoLoad === false
      ? {}
      : {
          url: source.url,
          file: source.file,
          buffer: source.buffer,
          name: source.name || options.name,
          filename: source.filename || options.filename,
          type: source.type || options.type,
          size: source.size ?? options.size
        }),
    options: options.options,
    onEvent: options.onEvent,
    onStateChange: options.onStateChange
  }
  return mountViewer(container, initialOptions, {
    registry: vueRendererRegistry,
    fetchFile: options.fetchFile,
    onError: options.onError
  })
}

export const mountFlyfishFileViewer = createFlyfishFileViewer
