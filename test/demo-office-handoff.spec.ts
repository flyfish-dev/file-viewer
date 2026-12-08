import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createOfficeRemoteFile, useOfficeDemoHandoff, useOfficePreviewHandoff } from '../apps/viewer-demo/src/composables/useOfficeDemoHandoff'

const destination = 'https://demo.flyfish.group'
const senderOrigin = 'https://demo.file-viewer.app'
const channel = 'file-viewer.office-handoff.v1'

function setupPopup(blocked = false) {
  const popup = { closed: false, postMessage: vi.fn() }
  const open = vi.fn((_url: string, _target: string) => blocked ? null : popup)
  const listeners = new Map<string, (event: object) => Promise<void>>()
  vi.stubGlobal('window', {
    location: { origin: senderOrigin }, open,
    setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener: (name: string, listener: (event: object) => Promise<void>) => listeners.set(name, listener),
    removeEventListener: (name: string) => listeners.delete(name)
  })
  function send(type: string, changes: { id?: string, origin?: string, source?: object } = {}) {
    const url = new URL(open.mock.calls[0][0])
    const id = new URLSearchParams(url.hash.slice(1)).get('handoff')
    return listeners.get('message')?.({
      origin: changes.origin ?? destination, source: changes.source ?? popup,
      data: { channel, type, id: changes.id ?? id }
    })
  }
  return { popup, open, send, listeners }
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('commercial Office handoff', () => {
  it('shows the action for the active Office preview and sends its matching load result', async () => {
    const { popup, send } = setupPopup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const preview = ref('/book.pdf')
    const handoff = useOfficePreviewHandoff({
      file: ref<File>(), preview, viewerRevision: ref(0), filename: ref(''),
      currentFileTarget: preview, locale: ref('en-US'), theme: ref('light')
    })
    try {
      expect(handoff.showLink).toBe(false)
      preview.value = '/book.xlsx?download=1'
      expect(handoff.showLink).toBe(true)
      handoff.open()
      const ready = send('ready')
      const stale = new File(['older response'], 'other.xlsx')
      const active = new File(['active response'], 'book.xlsx')
      handoff.loadComplete({ source: 'url', url: '/other.xlsx', file: stale })
      handoff.loadComplete({ source: 'url', url: preview.value, file: active })
      await ready
      expect(popup.postMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ type: 'file', file: active }), destination
      )
      expect(handoff.busy).toBe(true)
      expect(fetch).not.toHaveBeenCalled()
      await send('ack')
      expect(handoff.busy).toBe(false)
    } finally { handoff.dispose() }
  })

  it('opens synchronously and sends exact bytes once, to the bound tab, origin and nonce', async () => {
    const { popup, open, send, listeners } = setupPopup()
    const handoff = useOfficeDemoHandoff()
    const snapshot = new File(['same bytes'], 'private book.xlsx')
    const read = vi.fn(async () => snapshot)
    handoff.open('de-DE', 'dark', read)
    try {
      expect(open).toHaveBeenCalledOnce()
      const url = new URL(open.mock.calls[0][0])
      expect(url.origin + url.pathname).toBe(destination + '/handoff/')
      expect(Object.fromEntries(url.searchParams)).toEqual({ lang: 'de-DE', theme: 'dark' })
      expect(url.href).not.toContain('private')
      const params = new URLSearchParams(url.hash.slice(1))
      expect(params.get('origin')).toBe(senderOrigin)
      expect(params.get('handoff')).toMatch(/^[a-f0-9-]{36}$/)
      await send('ready', { origin: 'https://example.org' })
      await send('ready', { source: {} })
      await send('ready', { id: 'unrelated' })
      await send('ack')
      expect(read).not.toHaveBeenCalled()
      await Promise.all([send('ready'), send('ready')])
      expect(read).toHaveBeenCalledOnce()
      expect(popup.postMessage).toHaveBeenCalledExactlyOnceWith({ channel, id: params.get('handoff'), type: 'file', file: snapshot }, destination)
      expect(handoff.busy.value).toBe(true)
      await send('ack')
      expect(handoff.busy.value).toBe(false)
      expect(listeners.size).toBe(0)
    } finally { handoff.dispose() }
  })

  it('reports popup/source failures without sending a substitute file', async () => {
    const handoff = useOfficeDemoHandoff()
    const read = vi.fn(async () => { throw new Error('unavailable') })
    setupPopup(true)
    handoff.open('en-US', 'light', read)
    expect(handoff.error.value).toBe('officePopupBlocked')
    expect(read).not.toHaveBeenCalled()
    const { send, popup } = setupPopup()
    handoff.open('en-US', 'light', read)
    await send('ready')
    expect(popup.postMessage.mock.calls[0][0].type).toBe('error')
    expect(handoff.error.value).toBe('officeHandoffFailed')
    handoff.dispose()
  })

  it('reuses the original URL response, including when the user clicks during load', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const copy = createOfficeRemoteFile('/samples/book.xlsx?private=123', 'book.xlsx')
    const read = copy.read(new AbortController().signal)
    const original = new File(['first version'], 'book.xlsx')
    copy.settle(original)
    expect(await read).toBe(original)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reads from the original URL on the source side if the renderer could not expose a File', async () => {
    const fetch = vi.fn(async () => new Response('original source bytes'))
    vi.stubGlobal('fetch', fetch)
    const copy = createOfficeRemoteFile('/book.xlsx?private=123', 'book.xlsx')
    const controller = new AbortController()
    copy.settle()
    const result = await copy.read(controller.signal)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/book.xlsx?private=123', { signal: controller.signal })
    expect(result.name).toBe('book.xlsx')
    expect(await result.text()).toBe('original source bytes')
  })
})
