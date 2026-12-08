import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../apps/viewer-demo/cloudflare/_worker.js'

const origin = 'https://demo.file-viewer.app'
const repository = 'flyfish-dev/file-viewer'
const snapshot = { repository, count: 100, observedAt: '2026-12-08T08:00:00.000Z' }
const live = {
  full_name: repository,
  stargazers_count: 125,
  private: false
}

function edge() {
  const store = new Map<string, Response>()
  const cache = {
    match: vi.fn(async (request: Request) => store.get(request.url)?.clone()),
    put: vi.fn(async (request: Request, response: Response) => { store.set(request.url, response) })
  }
  const assets = vi.fn(async () => Response.json(snapshot))
  const upstream = vi.fn(async () => Response.json(live, { headers: { Date: 'Tue, 08 Dec 2026 09:00:00 GMT' } }))
  const waitUntil = vi.fn()
  vi.stubGlobal('caches', { default: cache })
  vi.stubGlobal('fetch', upstream)
  return {
    assets, upstream,
    get: (path: string) => worker.fetch(new Request(origin + path), { ASSETS: { fetch: assets } }, { waitUntil })
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('Demo repository stars', () => {
  it('caches the fixed public counter across requests with different query strings', async () => {
    const { get, upstream, assets } = edge()
    const first = await get('/api/github-stars.json?first')
    expect(first.headers.get('Cache-Control')).toBe('public, max-age=300')
    expect(await first.json()).toEqual({
      repository, count: 125, source: 'github', observedAt: '2026-12-08T09:00:00.000Z'
    })
    const again = await get('/api/github-stars.json?again')
    expect(await again.json()).toMatchObject({ count: 125, source: 'github' })
    expect(upstream).toHaveBeenCalledWith('https://api.github.com/repos/flyfish-dev/file-viewer',
      expect.objectContaining({ redirect: 'manual' }))
    expect(upstream).toHaveBeenCalledTimes(1)
    expect(assets).not.toHaveBeenCalled()
  })

  it('uses the bundled snapshot when GitHub rejects a live request', async () => {
    const { get, upstream, assets } = edge()
    upstream.mockResolvedValueOnce(new Response(null, { status: 429 }))
    expect(await (await get('/api/github-stars.json')).json()).toEqual(snapshot)
    expect(assets).toHaveBeenCalledWith(expect.objectContaining({ url: origin + '/github-stars.json' }))
  })

  it('serves document and renderer assets without contacting GitHub', async () => {
    const { get, upstream, assets } = edge()
    await get('/assets/viewer.wasm')
    expect(assets).toHaveBeenCalledWith(expect.objectContaining({ url: origin + '/assets/viewer.wasm' }))
    expect(upstream).not.toHaveBeenCalled()
  })
})
