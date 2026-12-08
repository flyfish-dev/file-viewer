// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { FileRenderContext, FileViewerOptions, FileViewerRenderStatus } from '../packages/core/src'
import { createVueRenderSession } from '../packages/components/vue3/src/package/components/FileViewer/rendererBridge'
import { renderNestedBuffer } from '../packages/components/vue3/src/package/vendors/nestedRender'

const instances: Array<{ destroy?: () => void | Promise<void> }> = []
afterEach(async () => {
  await Promise.all(instances.splice(0).map(instance => instance.destroy?.()))
  document.body.replaceChildren()
})
const bytes = new Uint8Array([1]).buffer
const fixture = () => {
  const contexts: FileRenderContext[] = []
  const statuses: FileViewerRenderStatus[] = []
  const options: FileViewerOptions = {
    autoRenderers: false,
    rendererMode: 'replace',
    onRenderStatus: status => statuses.push(status),
    renderers: {
      id: 'vue-async-fixture',
      definitions: [{ id: 'vue-async', label: 'Vue async fixture', category: 'document', extensions: ['status'] }],
      handlers: [{ rendererId: 'vue-async', handler: async (_bytes, _target, _type, context) => {
        contexts.push(context!)
        context!.renderStatus?.deferReady()
        return { destroy() {} }
      } }],
    },
  }
  const host = document.createElement('div'); document.body.append(host)
  return { host, options, contexts, statuses }
}

describe('Vue renderer bridge asynchronous status', () => {
  it('publishes explicit readiness and later failures through shared public options', async () => {
    const f = fixture()
    const session = await createVueRenderSession(bytes, 'status', f.host, { filename: 'document.status', options: f.options })
    instances.push(session)
    expect(f.statuses.at(-1)).toMatchObject({ state: 'loading', mounted: true, rendererId: 'vue-async', scope: 'document' })
    const reporter = f.contexts[0].renderStatus!
    reporter.ready()
    expect(f.statuses.at(-1)).toMatchObject({ state: 'ready', readiness: 'renderer' })
    reporter.error(Error('late Vue worker failure'))
    expect(f.statuses.at(-1)).toMatchObject({ state: 'error' })
    await session.destroy?.()
    const count = f.statuses.length
    reporter.ready(); reporter.error(Error('closed'))
    expect(f.statuses).toHaveLength(count)
  })

  it('binds nested previews to their immediate parent even when child context omits it', async () => {
    const f = fixture()
    const outer = await renderNestedBuffer(bytes, 'status', f.host, { filename: 'outer.status', options: f.options })
    instances.push(outer)
    const target = document.createElement('div'); f.host.append(target)
    const child = await f.contexts[0].renderNestedBuffer!(bytes, 'status', target, { filename: 'inner.status' })
    instances.push(child!)
    const inner = f.contexts[1].renderStatus!, root = f.contexts[0].renderStatus!
    expect(inner.parentLoadId).toBe(root.loadId)
    inner.ready()
    expect(f.statuses.at(-1)).toMatchObject({ state: 'ready', scope: 'embedded', filename: 'inner.status' })
    const grandTarget = document.createElement('div'); target.append(grandTarget)
    const grand = await f.contexts[1].renderNestedBuffer!(bytes, 'status', grandTarget, {
      ...f.contexts[1], filename: 'grand.status',
    })
    instances.push(grand!)
    expect(f.contexts[2].renderStatus!.parentLoadId).toBe(inner.loadId)
    expect(f.contexts[2].renderStatus!.rootLoadId).toBe(root.loadId)
    await outer.destroy?.()
    const count = f.statuses.length
    inner.error(Error('stale child')); f.contexts[2].renderStatus!.ready()
    expect(f.statuses).toHaveLength(count)
  })
})
