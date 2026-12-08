import { onBeforeUnmount, onMounted, shallowRef } from 'vue'

const repository = 'flyfish-dev/file-viewer'
export const githubRepositoryUrl = `https://github.com/${repository}`

const pollingInterval = 5 * 60_000
const requestTimeout = 8_000

type StarReading = {
  count: number
  observedAt: string
  source: 'github' | 'snapshot'
}

export function useDemoGithubStars() {
  const reading = shallowRef<StarReading | null>(null)
  const snapshotRequest = new AbortController()
  let request: AbortController | undefined
  let pollTimer: number | undefined
  let nextPollAt = 0
  let liveAvailable = false
  let disposed = false

  const canRefresh = () => liveAvailable && !disposed && document.visibilityState === 'visible' && navigator.onLine

  function schedulePoll() {
    window.clearTimeout(pollTimer)
    if (!canRefresh() || request) return
    pollTimer = window.setTimeout(() => void refresh(), Math.max(0, nextPollAt - Date.now()))
  }

  async function readStars(path: string, signal: AbortSignal) {
    const url = new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI)
    if (url.origin !== window.location.origin) return
    try {
      const response = await fetch(url, { mode: 'same-origin', credentials: 'omit', signal })
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/json')) return
      const data = await response.json() as (Partial<StarReading> & { repository?: unknown }) | null
      if (disposed || data?.repository !== repository || typeof data.count !== 'number' ||
          !Number.isSafeInteger(data.count) || data.count < 0 || typeof data.observedAt !== 'string') return

      const observedAt = Date.parse(data.observedAt)
      if (!Number.isFinite(observedAt) || (reading.value && observedAt < Date.parse(reading.value.observedAt))) return
      reading.value = {
        count: data.count,
        observedAt: data.observedAt,
        source: data.source === 'github' ? 'github' : 'snapshot'
      }
      return response.headers.get('X-File-Viewer-Live-Stars') === '1'
    } catch {
      // The repository link and last valid reading remain available offline.
    }
  }

  async function refresh() {
    if (!canRefresh() || request) return
    request = new AbortController()
    const activeRequest = request
    const timeout = window.setTimeout(() => activeRequest.abort(), requestTimeout)
    try {
      await readStars('api/github-stars.json', activeRequest.signal)
    } finally {
      window.clearTimeout(timeout)
      request = undefined
      nextPollAt = Date.now() + pollingInterval
      schedulePoll()
    }
  }

  onMounted(() => {
    if (window.parent !== window) return
    void readStars('github-stars.json', snapshotRequest.signal).then(supported => {
      liveAvailable = supported === true
      schedulePoll()
    })
    document.addEventListener('visibilitychange', schedulePoll)
    window.addEventListener('online', schedulePoll)
    window.addEventListener('offline', schedulePoll)
    schedulePoll()
  })

  onBeforeUnmount(() => {
    disposed = true
    document.removeEventListener('visibilitychange', schedulePoll)
    window.removeEventListener('online', schedulePoll)
    window.removeEventListener('offline', schedulePoll)
    window.clearTimeout(pollTimer)
    request?.abort()
    snapshotRequest.abort()
  })

  return reading
}
