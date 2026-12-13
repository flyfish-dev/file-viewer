// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import {
  createFileRenderHandlerRegistry,
  createRendererRegistry,
  createViewer,
  installFileViewerRendererPlugins,
  listFileViewerZipEntries,
  normalizeSource,
  parseFileViewerOptions,
  selectFileViewerRenderer,
  selectFileViewerRendererAsync,
  type FileViewerInstance,
  type FileViewerOptions,
  type FileViewerRendererSelection,
  type RendererDefinition,
  type RendererLoadContext,
  type RendererRegistry
} from '../packages/core/src'
import { archiveRenderer } from '../packages/renderers/archive/src'
import { createVueRenderSession } from '../packages/components/vue3/src/package/components/FileViewer/rendererBridge'

const viewers: FileViewerInstance[] = []
afterEach(async () => {
  await Promise.all(viewers.splice(0).map((viewer) => viewer.destroy()))
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const source = { buffer: new TextEncoder().encode('sample text').buffer, filename: 'sample.txt' }
const definition = (id: string, selectionOnly = false): RendererDefinition => ({
  id,
  label: id,
  category: 'document',
  extensions: ['txt'],
  selectionOnly,
  load: vi.fn(async ({ surface }) => {
    surface.container.textContent = id
    return {}
  })
})
const mount = (registry: RendererRegistry, options: FileViewerOptions = {}) => {
  const host = document.createElement('main')
  document.body.append(host)
  const viewer = createViewer(host, {
    registry,
    options: { autoRenderers: false, styleIsolation: 'none', ...options }
  })
  viewers.push(viewer)
  return { host, viewer }
}

describe('per-document installed renderer selection (#545)', () => {
  it('probes the contents of a ZIP before choosing a specialist, with ordinary fallback (#571)', async () => {
    const regular = { ...definition('archive'), extensions: ['zip'] }
    const board = { ...definition('pcb', true), extensions: ['zip'] }
    const selected = vi.fn()
    const { viewer, host } = mount(createRendererRegistry([regular, board]), {
      async selectRenderer({ source, signal, availableRendererIds }) {
        expect(availableRendererIds).toEqual(['archive', 'pcb'])
        const names = await listFileViewerZipEntries(source, { signal })
        return names?.some((name) => /\.gtl$/i.test(name)) ? 'pcb' : undefined
      },
      onRendererSelected: selected
    })
    for (const entry of ['Board/Top.GTL', 'other.txt']) {
      const buffer = await new JSZip()
        .file(entry, 'contents')
        .generateAsync({ type: 'arraybuffer' })
      await viewer.load({ filename: 'same.zip', buffer })
      expect(host.textContent).toBe(entry.endsWith('GTL') ? 'pcb' : 'archive')
    }
    expect(regular.load).toHaveBeenCalledOnce()
    expect(board.load).toHaveBeenCalledOnce()
    expect(selected.mock.calls.map(([item]) => item.rendererId)).toEqual(['pcb', 'archive'])
    expect(selected.mock.calls[1][0].requestedRendererId).toBeUndefined()
  })

  it('falls back to the archive handler for an ordinary File without requiring a caller buffer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    const { viewer, host } = mount(createRendererRegistry([]), {
      rendererMode: 'replace',
      renderers: [archiveRenderer],
      async selectRenderer({ source, signal }) {
        const entries = await listFileViewerZipEntries(source, { signal })
        expect(entries).toEqual(['readme.txt'])
        return undefined
      }
    })
    const zip = new JSZip().file('readme.txt', 'notes')
    const file = new File([await zip.generateAsync({ type: 'arraybuffer' })], 'input.zip')
    await viewer.load({ file })
    expect(viewer.getRenderer()?.id).toBe('archive')
    await vi.waitFor(() => expect(host.querySelector('.archive-entry')?.textContent).toContain('readme.txt'))
  })

  it('aborts a pending selector on replacement and suppresses stale results and diagnostics', async () => {
    const regular = definition('regular'),
      alternative = definition('alternative', true)
    const pending = Promise.withResolvers<string>()
    const started = Promise.withResolvers<void>()
    const selected = vi.fn(),
      diagnostic = vi.fn()
    const selector = vi.fn(({ signal }: { signal?: AbortSignal }) => {
      started.resolve()
      return pending.promise
    })
    const { viewer, host } = mount(createRendererRegistry([regular, alternative]), {
      selectRenderer: selector,
      onRendererSelected: selected,
      onDiagnostic: diagnostic
    })
    const obsolete = viewer.load(source).catch((error) => error)
    await started.promise
    expect(selector.mock.calls[0][0].signal?.aborted).toBe(false)
    await viewer.load(source, { rendererId: 'regular' })
    expect(selector.mock.calls[0][0].signal?.aborted).toBe(true)
    expect(selector).toHaveBeenCalledOnce()
    expect(await obsolete).toBeNull()
    pending.resolve('absent')
    await Promise.resolve()
    expect(diagnostic).not.toHaveBeenCalled()
    expect(selected).toHaveBeenCalledOnce()
    expect(regular.load).toHaveBeenCalledOnce()
    expect(alternative.load).not.toHaveBeenCalled()
    expect(host.textContent).toBe('regular')
  })

  it('keeps the synchronous helper explicit and forwards async failures without using fallback', async () => {
    const regular = definition('regular')
    const registry = createRendererRegistry([regular])
    const input = { registry, source: normalizeSource(source) }
    expect(selectFileViewerRenderer(input).renderer?.id).toBe('regular')
    const options = { selectRenderer: async () => 'missing' }
    expect(() => selectFileViewerRenderer({ ...input, options })).toThrow(
      /selectFileViewerRendererAsync/
    )
    await expect(selectFileViewerRendererAsync({ ...input, options })).rejects.toMatchObject({
      code: 'renderer-selection-unavailable',
      rendererId: 'missing'
    })
    const error = new Error('Unable to inspect entries')
    const { viewer } = mount(registry, {
      selectRenderer: async () => {
        throw error
      }
    })
    await expect(viewer.load(source)).rejects.toBe(error)
    expect(regular.load).not.toHaveBeenCalled()
  })

  it('awaits a content selector in the Vue bridge and retains the parent identity', async () => {
    const regular = definition('regular'),
      alternative = definition('alternative', true)
    const host = document.createElement('div')
    const parent = {
      source: normalizeSource({ ...source, filename: 'archive.zip' }),
      rendererId: 'archive',
      availableRendererIds: ['archive']
    }
    const session = await createVueRenderSession(source.buffer, 'txt', host, {
      filename: source.filename,
      rendererSelection: parent,
      options: {
        rendererMode: 'replace',
        autoRenderers: false,
        renderers: [{ id: 'fixture', definitions: [regular, alternative] }],
        async selectRenderer({ parent }) {
          await Promise.resolve()
          return parent?.rendererId === 'archive' ? 'alternative' : undefined
        }
      }
    })
    expect(host.textContent).toBe('alternative')
    expect(regular.load).not.toHaveBeenCalled()
    await session.destroy?.()
  })

  it('keeps alternative registrations out of default extension and filename routing', async () => {
    const regular = definition('regular')
    const alternative = { ...definition('alternative', true), filenamePatterns: ['sample.txt'] }
    for (const definitions of [
      [regular, alternative],
      [alternative, regular]
    ]) {
      const registry = createRendererRegistry(definitions)
      const { viewer } = mount(registry)
      await viewer.load(source)
      expect(viewer.getRenderer()?.id).toBe('regular')
      expect(registry.getByExtension('txt')?.id).toBe('regular')
      expect(registry.unregister('alternative')).toBe(true)
      expect(registry.getByExtension('txt')?.id).toBe('regular')
    }
    expect(alternative.load).not.toHaveBeenCalled()
    const registry = createRendererRegistry([regular])
    expect(() => registry.register(definition('conflicting-default'))).toThrow('already registered')
    expect(registry.getById('conflicting-default')).toBeUndefined()
  })

  it('isolates two viewers and applies a load override to only one document', async () => {
    const regular = definition('regular'),
      alternative = definition('alternative', true)
    const registry = createRendererRegistry([regular, alternative])
    const a = mount(registry),
      b = mount(registry)
    await Promise.all([a.viewer.prepare!(), b.viewer.prepare!()])
    expect(regular.load).not.toHaveBeenCalled()
    expect(alternative.load).not.toHaveBeenCalled()
    await Promise.all([a.viewer.load(source, { rendererId: 'alternative' }), b.viewer.load(source)])
    expect(a.host.textContent).toBe('alternative')
    expect(b.host.textContent).toBe('regular')
    expect(a.viewer.getRenderer()?.id).toBe('alternative')
    expect(b.viewer.getRenderer()?.id).toBe('regular')
    await a.viewer.load(source)
    expect(a.viewer.getRenderer()?.id).toBe('regular')
    expect(registry.getByExtension('txt')?.id).toBe('regular')
  })

  it('retains fallback ownership when a specialist is installed only for explicit selection', async () => {
    const regular = definition('regular')
    const alternative = {
      ...definition('specialist', true),
      extensions: [],
      enhancesRendererId: 'regular',
      enhancesExtensions: ['txt']
    }
    const registry = createRendererRegistry([regular])
    await installFileViewerRendererPlugins({
      registry,
      plugins: [{ id: 'specialist-plugin', definitions: [alternative] }]
    })
    expect(registry.getByExtension('txt')?.id).toBe('regular')
    const { viewer, host } = mount(registry)
    await viewer.load(source, { rendererId: 'specialist' })
    expect(host.textContent).toBe('specialist')
    expect(regular.load).not.toHaveBeenCalled()
  })

  it('reports the compatible installed choices without loading unused engines', async () => {
    const regular = definition('regular'),
      alternative = definition('alternative', true)
    const unusedProbe = vi.fn()
    alternative.resolveSourceType = unusedProbe
    const selected = vi.fn(),
      selector = vi.fn(() => 'alternative')
    const { viewer } = mount(createRendererRegistry([regular, alternative]), {
      selectRenderer: selector,
      onRendererSelected: selected
    })
    await viewer.load(source)
    expect(selector).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultRendererId: 'regular',
        availableRendererIds: ['regular', 'alternative'],
        source: expect.objectContaining({ filename: 'sample.txt' })
      })
    )
    expect(selected).toHaveBeenCalledWith(
      expect.objectContaining({
        rendererId: 'alternative',
        requestedRendererId: 'alternative'
      })
    )
    expect(regular.load).not.toHaveBeenCalled()
    expect(unusedProbe).not.toHaveBeenCalled()
    await viewer.load(source, { rendererId: 'regular' })
    expect(selector).toHaveBeenCalledTimes(1)
    expect(viewer.getRenderer()?.id).toBe('regular')
  })

  it('does not deserialize executable selector callbacks from URL/JSON options', () => {
    expect(
      parseFileViewerOptions(
        JSON.stringify({
          locale: 'en-US',
          selectRenderer: 'alternative',
          onRendererSelected: { fake: true }
        })
      )
    ).toEqual({ locale: 'en-US' })
  })

  it.each([
    ['missing', 'renderer-selection-unavailable'],
    ['metadata-only', 'renderer-selection-unavailable'],
    ['incompatible', 'renderer-selection-incompatible']
  ])('rejects %s without invoking the default renderer', async (rendererId, code) => {
    const regular = definition('regular')
    const incompatible = { ...definition('incompatible'), extensions: ['pdf'] }
    const metadataOnly = { ...definition('metadata-only', true), load: undefined }
    const diagnostic = vi.fn()
    const { viewer } = mount(createRendererRegistry([regular, incompatible, metadataOnly]), {
      onDiagnostic: diagnostic
    })
    await expect(viewer.load(source, { rendererId })).rejects.toMatchObject({
      name: 'FileViewerRendererSelectionError',
      code,
      rendererId
    })
    expect(regular.load).not.toHaveBeenCalled()
    expect(incompatible.load).not.toHaveBeenCalled()
    expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ code, level: 'error' }))
  })

  it('honors selection when loaders were created through the shared handler dispatcher', async () => {
    const regular = vi.fn(async (_buffer, target) => {
      target.textContent = 'regular'
      return { $el: target }
    })
    const alternative = vi.fn(async (_buffer, target) => {
      target.textContent = 'alternative'
      return { $el: target }
    })
    const { registry } = createFileRenderHandlerRegistry({
      definitions: [definition('regular'), definition('alternative', true)],
      handlers: [
        { rendererId: 'regular', handler: regular },
        { rendererId: 'alternative', handler: alternative }
      ]
    })
    const { viewer, host } = mount(registry)
    await viewer.load(source, { rendererId: 'alternative' })
    expect(host.textContent).toBe('alternative')
    expect(regular).not.toHaveBeenCalled()
  })

  it('does not follow a renderer redirect after an explicit engine fails', async () => {
    const failure = Object.assign(new Error('selected engine rejected this document'), {
      actualRendererId: 'regular'
    })
    const regular = vi.fn(async () => ({}))
    const alternative = vi.fn(async () => {
      throw failure
    })
    const { registry } = createFileRenderHandlerRegistry({
      definitions: [definition('regular'), definition('alternative', true)],
      handlers: [
        { rendererId: 'regular', handler: regular },
        { rendererId: 'alternative', handler: alternative }
      ]
    })
    const { viewer } = mount(registry)
    await expect(viewer.load(source, { rendererId: 'alternative' })).rejects.toBe(failure)
    expect(alternative).toHaveBeenCalledOnce()
    expect(regular).not.toHaveBeenCalled()
  })

  it.each(['board.GTL', 'pcb.r2#rev2.GTL', 'part.r2?d3%23.GTL', 'nonstandard.yly'])(
    'delegates literal ZIP entry %s to an installed specialist without handing it the archive',
    async filename => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
      const specialist = definition('specialist')
      const render = vi.fn(async ({ source, surface, renderContext }: RendererLoadContext) => {
        surface.container.textContent = source.filename
        expect(source.file).toBeUndefined()
        expect(renderContext?.sourceFile).toBeUndefined()
        expect(source.url).toBeFalsy()
        expect(new TextDecoder().decode(source.buffer)).toBe('layer')
        return {}
      })
      const { viewer, host } = mount(createRendererRegistry([]), {
        rendererMode: 'replace',
        renderers: [archiveRenderer, {
          id: 'layers',
          definitions: [{ ...specialist, extensions: ['gtl', 'yly'], load: render }]
        }]
      })
      const zip = new JSZip().file('board/' + filename, 'layer')
      await viewer.load({ buffer: await zip.generateAsync({ type: 'arraybuffer' }), filename: 'pcb.zip' })
      await vi.waitFor(() => expect(host.querySelector('.archive-entry')).not.toBeNull())
      ;(host.querySelector('.archive-entry') as HTMLButtonElement).click()
      await vi.waitFor(() => expect(host.querySelector('.archive-nested-content')?.textContent).toBe(filename))
      expect(viewer.getRenderer()?.id).toBe('archive')
      expect(render).toHaveBeenCalledOnce()
    }
  )

  it.each(['replace', 'destroy'])(
    'cancels a ZIP entry probe on %s without reporting stale selections (#571)',
    async (action) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('', { status: 404 }))
      )
      const regular = definition('regular')
      const selected: string[] = []
      const diagnostics = vi.fn()
      let entrySignal: AbortSignal | undefined
      let finish!: (value: string) => void
      const probe = new Promise<string>((resolve) => {
        finish = resolve
      })
      const { viewer, host } = mount(createRendererRegistry([]), {
        rendererMode: 'replace',
        renderers: [archiveRenderer, { id: 'texts', definitions: [regular] }],
        selectRenderer({ source, signal }) {
          if (source.filename !== 'first.txt') return
          entrySignal = signal
          return probe
        },
        onRendererSelected: ({ source }) => selected.push(source.filename),
        onDiagnostic: diagnostics
      })
      const buffer = await new JSZip()
        .file('first.txt', 'first')
        .file('second.txt', 'second')
        .generateAsync({ type: 'arraybuffer' })
      await viewer.load({ buffer, filename: 'container.zip' })
      const open = (name: string) =>
        Array.from(host.querySelectorAll<HTMLButtonElement>('.archive-entry'))
          .find((node) => node.textContent?.includes(name))!
          .click()
      await vi.waitFor(() => expect(host.querySelectorAll('.archive-entry')).toHaveLength(2))
      open('first.txt')
      await vi.waitFor(() => expect(entrySignal?.aborted).toBe(false))
      if (action === 'replace') {
        open('second.txt')
        await vi.waitFor(() =>
          expect(host.querySelector('.archive-nested-content')?.textContent).toBe('regular')
        )
      } else {
        await viewer.destroy()
      }
      const wasAborted = entrySignal?.aborted
      finish('missing')
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(wasAborted).toBe(true)
      expect(selected).toEqual(
        action === 'replace' ? ['container.zip', 'second.txt'] : ['container.zip']
      )
      expect(regular.load).toHaveBeenCalledTimes(action === 'replace' ? 1 : 0)
      expect(diagnostics).not.toHaveBeenCalledWith(
        expect.objectContaining({ code: 'renderer-selection-unavailable' })
      )
    }
  )

  it('keeps ZIP routing while selecting and reporting an extracted document separately', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 }))
    )
    const regular = definition('regular'),
      alternative = definition('alternative', true)
    const selections: FileViewerRendererSelection[] = []
    const { viewer, host } = mount(createRendererRegistry([]), {
      rendererMode: 'replace',
      renderers: [archiveRenderer, { id: 'text-fixtures', definitions: [regular, alternative] }],
      selectRenderer: ({ source }) => (source.extension === 'txt' ? 'alternative' : undefined),
      onRendererSelected: (selection) => selections.push(selection)
    })
    const zip = new JSZip().file('inside.txt', 'sample text')
    await viewer.load(
      {
        buffer: await zip.generateAsync({ type: 'arraybuffer' }),
        filename: 'container.zip'
      },
      { rendererId: 'archive' }
    )
    await vi.waitFor(() => expect(host.querySelector('.archive-entry')).not.toBeNull())
    ;(host.querySelector('.archive-entry') as HTMLButtonElement).click()
    await vi.waitFor(() =>
      expect(host.querySelector('.archive-nested-content')?.textContent).toBe('alternative')
    )
    expect(viewer.getRenderer()?.id).toBe('archive')
    expect(regular.load).not.toHaveBeenCalled()
    expect(selections.map((selection) => selection.rendererId)).toEqual(['archive', 'alternative'])
    expect(selections[1].source.filename).toBe('inside.txt')
    expect(selections[1].parent).toMatchObject({
      rendererId: 'archive',
      source: { filename: 'container.zip' }
    })
  })

  it('supplies the immediate parent selection when custom nested callers pass only a filename', async () => {
    const contexts = new Map<string, RendererLoadContext>()
    const selections: FileViewerRendererSelection[] = []
    const capture = (renderer: RendererDefinition): RendererDefinition => ({
      ...renderer,
      load: async context => {
        contexts.set(context.source.filename, context)
        context.surface.container.textContent = renderer.id
        return {}
      }
    })
    const outer = { ...capture(definition('container')), extensions: ['outer'] }
    const { viewer, host } = mount(createRendererRegistry([
      outer, capture(definition('regular')), capture(definition('alternative', true))
    ]), {
      selectRenderer: ({ parent }) => parent?.rendererId === 'container' ? 'alternative' : undefined,
      onRendererSelected: selection => selections.push(selection)
    })
    await viewer.load({ ...source, filename: 'container.outer' })
    const childTarget = document.createElement('div')
    host.append(childTarget)
    const child = await contexts.get('container.outer')!.renderContext!.renderNestedBuffer!(
      source.buffer, 'txt', childTarget, { filename: 'inside.txt' }
    )
    const grandchildTarget = document.createElement('div')
    childTarget.append(grandchildTarget)
    const grandchild = await contexts.get('inside.txt')!.renderContext!.renderNestedBuffer!(
      source.buffer, 'txt', grandchildTarget, { filename: 'grandchild.txt' }
    )
    try {
      expect(selections.map(selection => selection.rendererId)).toEqual(['container', 'alternative', 'regular'])
      expect(selections[1].parent).toMatchObject({ rendererId: 'container', source: { filename: 'container.outer' } })
      expect(selections[2].parent).toMatchObject({ rendererId: 'alternative', source: { filename: 'inside.txt' } })
      expect(viewer.getRenderer()?.id).toBe('container')
    } finally {
      await grandchild?.destroy?.()
      await child?.destroy?.()
    }
  })

  it('reports an unavailable embedded selection without falling back or replacing the outer ZIP', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 }))
    )
    const regular = definition('regular')
    const diagnostic = vi.fn()
    const { viewer, host } = mount(createRendererRegistry([]), {
      rendererMode: 'replace',
      renderers: [archiveRenderer, { id: 'text-fixture', definitions: [regular] }],
      selectRenderer: ({ parent }) => (parent ? 'not-installed' : undefined),
      onDiagnostic: diagnostic
    })
    const zip = new JSZip().file('inside.txt', 'sample text')
    await viewer.load({
      buffer: await zip.generateAsync({ type: 'arraybuffer' }),
      filename: 'outer.zip'
    })
    await vi.waitFor(() => expect(host.querySelector('.archive-entry')).not.toBeNull())
    ;(host.querySelector('.archive-entry') as HTMLButtonElement).click()
    await vi.waitFor(() =>
      expect(host.textContent).toContain('Selected renderer "not-installed" is not installed')
    )
    expect(viewer.getRenderer()?.id).toBe('archive')
    expect(regular.load).not.toHaveBeenCalled()
    expect(diagnostic).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'renderer-selection-unavailable' })
    )
  })

  it('uses the same explicit selection and error behavior in the native Vue bridge', async () => {
    const regular = definition('regular'),
      alternative = definition('alternative', true)
    const host = document.createElement('div')
    const selection = vi.fn()
    const context = {
      filename: source.filename,
      options: {
        rendererMode: 'replace' as const,
        autoRenderers: false,
        renderers: [{ id: 'text-fixtures', definitions: [regular, alternative] }],
        selectRenderer: () => 'alternative',
        onRendererSelected: selection
      }
    }
    const session = await createVueRenderSession(source.buffer, 'txt', host, context)
    expect(host.textContent).toBe('alternative')
    expect(selection).toHaveBeenCalledWith(expect.objectContaining({ rendererId: 'alternative' }))
    await session.destroy?.()
    await expect(
      createVueRenderSession(source.buffer, 'txt', host, {
        ...context,
        options: { ...context.options, selectRenderer: () => 'absent' }
      })
    ).rejects.toMatchObject({ code: 'renderer-selection-unavailable' })
    expect(regular.load).not.toHaveBeenCalled()
  })
})
