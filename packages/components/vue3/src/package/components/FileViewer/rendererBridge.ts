import {
  collectFileViewerRendererPlugins,
  createFileRenderHandlerLoader,
  createFileRenderHandlerRendererSession,
  createFileViewerCoreRendererRegistry,
  createFileViewerRenderStatusController,
  createRendererRegistry,
  installFileViewerRendererPlugins,
  listFileViewerAutoRendererPresets,
  normalizeSource,
  renderFileViewerHandler,
  resolveFileViewerRendererPresetInputs,
  resolveFileViewerRendererDefinition,
  selectFileViewerRendererAsync,
  syncFileViewerRenderSurfaceBackground,
  type FileRenderContext,
  type FileRenderHandler,
  type FileRenderHandlerRendererSession,
  type FileViewerRenderedInstance as Rendered,
  type FileViewerRendererPluginInput,
  type FileViewerRendererPresetInput,
  type RendererRegistry,
} from '@file-viewer/core'
import { vueRendererDispatcher, vueRendererRegistry } from '../../vendors/renders'

export type FileViewerVueRenderSession = FileRenderHandlerRendererSession<Rendered | undefined>
export type FileViewerVueSearchAvailabilityListener = (available: boolean) => void

type VueRenderHandler = FileRenderHandler<Rendered, HTMLDivElement>
type VueRendererPresetInput = FileViewerRendererPresetInput<VueRenderHandler>

const resolveAutoRenderersEnabled = (options: FileRenderContext['options'] = {}) => {
  const setting = options.autoRenderers
  if (typeof setting === 'boolean') {
    return setting
  }
  if (setting?.enabled !== undefined) {
    return setting.enabled
  }
  return (options.rendererMode || 'extend') !== 'replace'
}

const createRendererRegistryForContext = async (
  context?: FileRenderContext
): Promise<RendererRegistry> => {
  const options = context?.options || {}
  const registry = options.rendererMode === 'replace'
    ? createRendererRegistry([])
    : createFileViewerCoreRendererRegistry({
        builtinRenderers: options.builtinRenderers
      }).registry
  const rendererInputs: FileViewerRendererPluginInput<VueRenderHandler>[] = []

  if (resolveAutoRenderersEnabled(options)) {
    rendererInputs.push(...listFileViewerAutoRendererPresets<VueRenderHandler>())
  }

  const presetInput = options.preset as unknown as VueRendererPresetInput | undefined
  const presetsInput = options.presets as unknown as VueRendererPresetInput | undefined
  rendererInputs.push(
    ...resolveFileViewerRendererPresetInputs<VueRenderHandler>(presetInput),
    ...resolveFileViewerRendererPresetInputs<VueRenderHandler>(presetsInput)
  )

  if (options.renderers) {
    rendererInputs.push(options.renderers as FileViewerRendererPluginInput<VueRenderHandler>)
  }

  const plugins = collectFileViewerRendererPlugins<VueRenderHandler>(rendererInputs)

  if (!plugins.length) {
    return registry
  }

  await installFileViewerRendererPlugins({
    registry,
    plugins,
    registerHandler: registration => {
      const definition = registry.getById(registration.rendererId)
      if (!definition) return

      registry.register({
        ...definition,
        load: createFileRenderHandlerLoader({
          handler: registration.handler,
          rendererId: definition.id,
          allowUrlSource: definition.sourceAccess === 'stream-preferred',
          getTarget: loadContext => loadContext.surface.container as HTMLDivElement
        })
      })
    }
  })

  return registry
}

/**
 * Bridges the Vue renderer registry into the framework-neutral core renderer session.
 *
 * The Vue component package owns only lifecycle and the DOM surface. The actual renderer
 * registry is rebuilt from the current options for every load, so presets such as
 * @file-viewer/preset-all work in the native Vue component path without falling back to
 * the static core-only registry.
 */
export async function createVueRenderSession(
  buffer: ArrayBuffer,
  type: string,
  target: HTMLDivElement,
  context?: FileRenderContext,
  onSearchAvailabilityChange?: FileViewerVueSearchAvailabilityListener
): Promise<FileViewerVueRenderSession> {
  syncFileViewerRenderSurfaceBackground(target, context?.options)
  const registry = await createRendererRegistryForContext(context)
  const source = normalizeSource({
    buffer,
    filename: context?.filename || `preview.${type}`,
    type,
    url: context?.url
  })
  const { renderer: selectedRenderer, selection } = await selectFileViewerRendererAsync({
    registry,
    source,
    signal: context?.signal,
    options: context?.options,
    parent: context?.rendererSelection
  })
  context?.signal?.throwIfAborted()
  const renderer = selectedRenderer || resolveFileViewerRendererDefinition(vueRendererRegistry, {
    filename: context?.filename,
    extension: type
  })
  onSearchAvailabilityChange?.(!!renderer?.load && !!renderer.capabilities?.search)

  const renderStatus = createFileViewerRenderStatusController({
    rendererId: renderer?.id || type,
    filename: source.filename,
    parent: context?.renderStatus,
    isCurrent: () => !context?.signal?.aborted,
    onChange: status => context?.options?.onRenderStatus?.(status),
  })
  const nestedDelegate = context?.renderNestedBuffer
  const nestedRender: FileRenderContext['renderNestedBuffer'] = nestedDelegate
    ? (buffer, type, target, childContext) => nestedDelegate(buffer, type, target, {
        ...childContext,
        renderStatus: renderStatus.reporter,
        rendererSelection: selection,
        renderNestedBuffer: childContext?.renderNestedBuffer === nestedRender ? undefined : childContext?.renderNestedBuffer,
      })
    : undefined
  const renderContext: FileRenderContext = {
    ...context,
    rendererSelection: selection,
    renderStatus: renderStatus.reporter,
    renderNestedBuffer: nestedRender,
  }
  renderStatus.start()
  try {
    const session = renderer?.load ? await renderer.load({
      source,
      surface: {
        container: target,
        shadowRoot: context?.surface?.shadowRoot,
        styleIsolation: context?.surface?.styleIsolation
      },
      options: context?.options || {},
      signal: context?.signal,
      renderStatus: renderStatus.reporter,
      registerExportAdapter: context?.registerExportAdapter,
      renderContext,
    }) as FileViewerVueRenderSession : createFileRenderHandlerRendererSession(
      await renderFileViewerHandler<Rendered | undefined, HTMLDivElement>({
        dispatcher: vueRendererDispatcher, buffer, target, type, context: renderContext,
      })
    )
    renderStatus.mounted()
    let destruction: Promise<void> | undefined
    return {
      ...session,
      get rendered() { return session.rendered },
      getAvailability: session.getAvailability?.bind(session),
      destroy: () => {
        if (!destruction) {
          renderStatus.destroy()
          destruction = Promise.resolve().then(() => session.destroy?.())
        }
        return destruction
      },
    }
  } catch (error) {
    renderStatus.reporter.error(error)
    renderStatus.destroy()
    throw error
  }
}
