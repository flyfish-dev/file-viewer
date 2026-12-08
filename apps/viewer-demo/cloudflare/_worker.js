const route = '/api/github-stars.json'
const repository = 'flyfish-dev/file-viewer'
const githubApiUrl = `https://api.github.com/repos/${repository}`
const cacheSeconds = 300

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url)
    if (request.method !== 'GET' || url.pathname !== route) {
      return env.ASSETS.fetch(request)
    }

    const cacheKey = new Request(new URL(route, url.origin))
    try {
      const cache = caches.default
      const cached = await cache.match(cacheKey)
      if (cached) return cached

      const upstream = await fetch(githubApiUrl, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'File-Viewer-Demo' },
        redirect: 'manual',
        signal: AbortSignal.timeout(5_000),
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': cacheSeconds, '400-599': 60 } }
      })
      if (upstream.ok) {
        const data = await upstream.json()
        if (data?.full_name === repository && data.private === false &&
            Number.isSafeInteger(data.stargazers_count) && data.stargazers_count >= 0) {
          const observedAt = new Date(upstream.headers.get('Date') || Date.now())
          const response = Response.json({
            repository,
            count: data.stargazers_count,
            observedAt: observedAt.toISOString(),
            source: 'github'
          }, { headers: { 'Cache-Control': `public, max-age=${cacheSeconds}` } })
          context.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}))
          return response
        }
      }
    } catch {
      // Static hosting, upstream outages and exhausted rate limits share the snapshot.
    }
    return env.ASSETS.fetch(new Request(new URL('/github-stars.json', url.origin)))
  }
}
