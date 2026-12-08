// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createRendererRegistry, createViewer,
  type FileRenderContext, type FileViewerEvent, type FileViewerInstance,
  type FileViewerRenderStatus, type FileViewerRenderStatusReporter,
  type RendererDefinition, type RendererLoadContext,
} from '../packages/core/src'
import { mountViewer, type ViewerController } from '../packages/core/src/browser'

const viewers: FileViewerInstance[] = []
const controllers: ViewerController[] = []
const bytes = new Uint8Array([1, 2, 3]).buffer
const source = (filename = 'document.status') => ({ buffer: bytes, filename })
const fixture = (load?: RendererDefinition['load']) => {
  const contexts: RendererLoadContext[] = []
  const events: FileViewerEvent[] = []
  const host = document.createElement('main')
  document.body.append(host)
  const registry = createRendererRegistry([{
    id: 'async-fixture', label: 'Async fixture', category: 'document', extensions: ['status'],
    load: async context => {
      contexts.push(context)
      if (load) return load(context)
      context.renderStatus?.deferReady()
      return {}
    },
  }])
  const viewer = createViewer(host, {
    registry,
    options: { autoRenderers: false, styleIsolation: 'none' },
    onEvent: event => events.push(event),
  })
  viewers.push(viewer)
  return {
    viewer, registry, host, contexts, events,
    statuses: () => events.filter(event => event.type === 'render-status').map(event => event.payload as FileViewerRenderStatus),
  }
}

afterEach(async () => {
  controllers.splice(0).forEach(controller => controller.destroy())
  await Promise.all(viewers.splice(0).map(viewer => viewer.destroy()))
  document.body.replaceChildren()
})

describe('issue #546: public asynchronous render status', () => {
  it('separates mounted content from the first usable content and preserves load-complete', async () => {
    const f = fixture()
    await f.viewer.load(source())
    const reporter = f.contexts[0].renderStatus!
    expect(reporter).toBeDefined()
    expect(f.contexts[0].renderContext?.renderStatus).toBe(reporter)
    expect(f.viewer.getRenderStatus?.()).toMatchObject({
      state: 'loading', mounted: true, rendererId: 'async-fixture', scope: 'document', filename: 'document.status',
    })
    expect(f.events.filter(event => event.type === 'load-complete')).toHaveLength(1)
    reporter.ready()
    expect(f.viewer.getRenderStatus?.()).toMatchObject({ state: 'ready', mounted: true, readiness: 'renderer' })
    expect(f.statuses().every(value => value.loadId === reporter.loadId)).toBe(true)
    expect(reporter.rootLoadId).toBe(reporter.loadId)
  })

  it('reports a later failure as terminal without a later ready callback clearing it', async () => {
    const f = fixture()
    await f.viewer.load(source())
    const reporter = f.contexts[0].renderStatus!
    expect(reporter).toBeDefined()
    reporter.ready()
    const error = Error('worker stopped after first page')
    reporter.error(error)
    const count = f.statuses().length
    reporter.ready()
    reporter.deferReady()
    expect(f.statuses()).toHaveLength(count)
    expect(f.viewer.getRenderStatus?.()).toMatchObject({ state: 'error', error, mounted: true })
  })

  it('labels legacy readiness as load-complete and retains mount lifecycle ordering', async () => {
    const f = fixture(async ({ surface }) => { surface.container.textContent = 'Legacy content'; return {} })
    await f.viewer.load(source())
    expect(f.viewer.getRenderStatus?.()).toMatchObject({ state: 'ready', mounted: true, readiness: 'load-complete' })
    expect(f.events.filter(event => event.type === 'load-start' || event.type === 'load-complete').map(event => event.type))
      .toEqual(['load-start', 'load-complete'])
  })

  it.each(['replace', 'unload', 'destroy', 'session-destroy'] as const)('ignores delayed notifications after %s', async action => {
    const f = fixture()
    const session = await f.viewer.load(source('old.status'))
    const old = f.contexts[0].renderStatus!
    expect(old).toBeDefined()
    if (action === 'replace') await f.viewer.load(source('next.status'))
    else if (action === 'session-destroy') await session?.destroy?.()
    else await f.viewer[action]()
    const count = f.statuses().length
    old.ready(); old.error(Error('stale failure'))
    expect(old.isCurrent()).toBe(false)
    expect(f.statuses()).toHaveLength(count)
    if (action === 'replace') {
      expect(f.viewer.getRenderStatus?.()).toMatchObject({ filename: 'next.status', state: 'loading' })
      expect(f.contexts[1].renderStatus!.loadId).not.toBe(old.loadId)
    }
  })

  it('gives independent viewers distinct load identities', async () => {
    const a = fixture(), b = fixture()
    await Promise.all([a.viewer.load(source()), b.viewer.load(source())])
    expect(a.contexts[0].renderStatus).toBeDefined()
    expect(a.contexts[0].renderStatus!.loadId).not.toBe(b.contexts[0].renderStatus!.loadId)
    a.contexts[0].renderStatus!.ready()
    expect(b.viewer.getRenderStatus?.()?.state).toBe('loading')
  })

  it('ignores notifications from an unfinished mount after replacement', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const f = fixture(async context => {
      context.renderStatus?.deferReady()
      if (context.source.filename === 'old.status') await gate
      return {}
    })
    const pending = f.viewer.load(source('old.status'))
    await vi.waitFor(() => expect(f.contexts).toHaveLength(1))
    const old = f.contexts[0].renderStatus!
    await f.viewer.load(source('next.status'))
    const count = f.statuses().length
    old.ready(); old.error(Error('pending worker failure'))
    release()
    expect(await pending).toBeNull()
    expect(f.statuses()).toHaveLength(count)
    expect(f.viewer.getRenderStatus?.()).toMatchObject({ filename: 'next.status', state: 'loading' })
  })

  it('retains an explicit early ready signal when mounting finishes', async () => {
    const f = fixture(async context => {
      context.renderStatus?.ready()
      return {}
    })
    await f.viewer.load(source())
    expect(f.statuses()).toContainEqual(expect.objectContaining({ state: 'ready', mounted: false, readiness: 'renderer' }))
    expect(f.viewer.getRenderStatus?.()).toMatchObject({ state: 'ready', mounted: true, readiness: 'renderer' })
  })

  it.each(['loading', 'early-ready', 'mounted', 'error'] as const)(
    'honors cancellation or replacement from a synchronous %s status callback',
    async phase => {
      for (const action of ['unload', 'destroy', 'replace', 'abort'] as const) {
        const disposed = vi.fn()
        const f = fixture(async context => {
          if (context.source.filename === 'old.status') {
            if (phase === 'early-ready') context.renderStatus?.ready()
            if (phase === 'error') throw Error('controlled renderer failure')
            return { destroy: disposed }
          }
          return {}
        })
        const abort = new AbortController()
        let transition: Promise<unknown> | undefined
        let handled = false
        f.viewer.updateOptions({
          onRenderStatus: status => {
            const matches = phase === 'loading' ? status.state === 'loading' && !status.mounted
              : phase === 'early-ready' ? status.state === 'ready' && !status.mounted
                : phase === 'mounted' ? status.mounted
                  : status.state === 'error'
            if (handled || status.filename !== 'old.status' || !matches) return
            handled = true
            if (action === 'abort') abort.abort()
            else transition = action === 'replace' ? f.viewer.load(source('next.status')) : f.viewer[action]()
          },
        })
        expect(await f.viewer.load(source('old.status'), { signal: abort.signal }), `${phase}/${action}`).toBeNull()
        await transition
        expect(handled).toBe(true)
        expect(f.contexts.filter(context => context.source.filename === 'old.status')).toHaveLength(phase === 'loading' ? 0 : 1)
        expect(disposed).toHaveBeenCalledTimes(phase === 'early-ready' || phase === 'mounted' ? 1 : 0)
        expect(f.events.filter(event => event.type === 'load-complete'
          && (event.payload as { filename?: string })?.filename === 'old.status')).toHaveLength(0)
        if (action === 'replace') {
          expect(f.viewer.getSource()?.filename).toBe('next.status')
          expect(f.viewer.getRenderStatus?.()).toMatchObject({ filename: 'next.status', state: 'ready' })
        } else {
          expect(f.viewer.getSource()).toBeNull()
          expect(f.viewer.getRenderStatus?.()).toBeNull()
          expect(f.host.childElementCount).toBe(0)
        }
      }
    }
  )

  it('reports embedded status with its own identity without overwriting the outer status', async () => {
    const f = fixture()
    await f.viewer.load(source('outer.status'))
    const outer = f.contexts[0].renderStatus!
    expect(outer).toBeDefined()
    outer.ready()
    const target = document.createElement('div')
    f.host.append(target)
    const child = await f.contexts[0].renderContext!.renderNestedBuffer!(bytes, 'status', target, { filename: 'inner.status' })
    const inner = f.contexts[1].renderStatus!
    expect(inner.parentLoadId).toBe(outer.loadId)
    expect(inner.rootLoadId).toBe(outer.rootLoadId)
    expect(inner.loadId).not.toBe(outer.loadId)
    inner.ready(); inner.error(Error('embedded failure'))
    expect(f.statuses().at(-1)).toMatchObject({ scope: 'embedded', state: 'error', filename: 'inner.status' })
    expect(f.viewer.getRenderStatus?.()).toMatchObject({ scope: 'document', state: 'ready', filename: 'outer.status' })
    await child?.destroy?.()
    const count = f.statuses().length
    inner.ready(); inner.error(Error('closed'))
    expect(f.statuses()).toHaveLength(count)
  })

  it('invalidates an embedded reporter when its outer document is replaced', async () => {
    const f = fixture()
    await f.viewer.load(source('outer.status'))
    expect(f.contexts[0].renderStatus).toBeDefined()
    const target = document.createElement('div'); f.host.append(target)
    const child = await f.contexts[0].renderContext!.renderNestedBuffer!(bytes, 'status', target)
    const inner = f.contexts[1].renderStatus!
    await f.viewer.load(source('replacement.status'))
    const count = f.statuses().length
    inner.ready(); inner.error(Error('stale embedded failure'))
    expect(inner.isCurrent()).toBe(false)
    expect(f.statuses()).toHaveLength(count)
    await child?.destroy?.()
  })

  it('carries readiness through the renderer-plugin handler adapter', async () => {
    let context: FileRenderContext | undefined
    const host = document.createElement('main'); document.body.append(host)
    const viewer = createViewer(host, { options: {
      autoRenderers: false, rendererMode: 'replace',
      renderers: {
        id: 'fixture-plugin',
        definitions: [{ id: 'plugin-status', label: 'Plugin fixture', category: 'document', extensions: ['status'] }],
        handlers: [{ rendererId: 'plugin-status', handler: async (_buffer, _target, _type, value) => {
          context = value; value?.renderStatus?.deferReady(); return { destroy() {} }
        } }],
      },
    } })
    viewers.push(viewer)
    await viewer.load(source())
    expect(context?.renderStatus).toBeDefined()
    context!.renderStatus!.ready()
    expect(viewer.getRenderStatus?.()).toMatchObject({ state: 'ready', rendererId: 'plugin-status', readiness: 'renderer' })
  })

  it('updates browser host state after mounting, readiness and a later error', async () => {
    const f = fixture()
    const controller = mountViewer(f.host, { options: { toolbar: false, autoRenderers: false } }, { registry: f.registry })
    controllers.push(controller)
    await controller.load(source())
    const reporter = f.contexts[0].renderStatus as FileViewerRenderStatusReporter
    expect(reporter).toBeDefined()
    expect(controller.getState()).toMatchObject({ loading: true, ready: false, renderStatus: { mounted: true } })
    reporter.ready()
    expect(controller.getState()).toMatchObject({ loading: false, ready: true, error: null })
    const error = Error('late render failure')
    reporter.error(error)
    expect(controller.getState()).toMatchObject({ loading: false, ready: false, error })
  })
})
