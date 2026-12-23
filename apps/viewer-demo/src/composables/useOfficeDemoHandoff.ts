import { normalizeFileViewerSourceUrl } from '@file-viewer/core'
import type { FileViewerFileRef, FileViewerLifecycleContext } from '@file-viewer/core'
import { computed, reactive, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { useDemoFileTypes, type DemoFileTarget } from './useDemoFileTypes'

const officeOrigin = 'https://demo.flyfish.group'
const channel = 'file-viewer.office-handoff.v1'
const officeFormats = new Set(['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'xlsb'])
type HandoffError = 'officePopupBlocked' | 'officeHandoffFailed'

/** A user click authorizes a single File for this specific new tab. */
export function useOfficeDemoHandoff() {
  const busy = ref(false)
  const error = ref<HandoffError | null>(null)
  let cancel: (() => void) | undefined
  let noticeTimer: number | undefined

  function showError(reason: HandoffError) {
    error.value = reason
    window.clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => { error.value = null }, 12000)
  }

  function open(locale: string, theme: string, readFile: (signal: AbortSignal) => Promise<File>) {
    if (busy.value) return
    error.value = null
    const id = crypto.randomUUID()
    const target = new URL('/handoff/', officeOrigin)
    target.search = new URLSearchParams({ lang: locale, theme }).toString()
    target.hash = new URLSearchParams({ handoff: id, origin: window.location.origin }).toString()
    // Open inside the original click, before waiting for the current file.
    let popup: Window | null
    try {
      popup = window.open(target.href, '_blank')
    } catch {
      popup = null
    }
    if (!popup) {
      showError('officePopupBlocked')
      return
    }

    busy.value = true
    const controller = new AbortController()
    let phase: 'waiting' | 'reading' | 'sent' = 'waiting'
    const header = { channel, id }
    const postError = () => popup.postMessage({ ...header, type: 'error' }, officeOrigin)
    function finish(failed = false) {
      controller.abort()
      window.clearTimeout(timeout)
      window.clearInterval(closedCheck)
      window.removeEventListener('message', onMessage)
      busy.value = false
      cancel = undefined
      if (failed) showError('officeHandoffFailed')
    }
    async function onMessage(event: MessageEvent) {
      if (event.origin !== officeOrigin || event.source !== popup || event.data?.channel !== channel || event.data.id !== id) return
      if (event.data.type === 'error') return finish(true)
      if (event.data.type === 'ack' && phase === 'sent') return finish()
      if (event.data.type !== 'ready' || phase !== 'waiting') return
      phase = 'reading'
      try {
        const file = await readFile(controller.signal)
        if (controller.signal.aborted) return
        popup!.postMessage({ ...header, type: 'file', file }, officeOrigin)
        phase = 'sent'
      } catch {
        if (controller.signal.aborted) return
        try { postError() } finally { finish(true) }
      }
    }
    window.addEventListener('message', onMessage)
    const timeout = window.setTimeout(() => { try { postError() } finally { finish(true) } }, 120000)
    const closedCheck = window.setInterval(() => { if (popup.closed) finish(true) }, 1000)
    cancel = () => { try { postError() } finally { finish() } }
  }

  function dispose() {
    cancel?.()
    window.clearTimeout(noticeTimer)
  }
  return { busy, error, open, dispose }
}

/** Office URL loads expose their original File through the viewer lifecycle.
 * Retain that immutable handle, including for an early click during rendering.
 * A renderer that fails before exposing bytes gets a normal source-side fetch. */
export function createOfficeRemoteFile(sourceUrl: string, filename: string) {
  let settle!: (file?: File) => void
  const rendered = new Promise<File | undefined>(resolve => { settle = resolve })
  return {
    settle,
    async read(signal: AbortSignal) {
      const file = await rendered
      signal.throwIfAborted()
      if (file) return file
      const response = await fetch(sourceUrl, { signal })
      if (!response.ok) throw new Error('File unavailable')
      const blob = await response.blob()
      return new File([blob], filename, { type: blob.type })
    }
  }
}

interface OfficePreviewHandoffOptions {
  file: Readonly<Ref<FileViewerFileRef | undefined>>
  preview: Readonly<Ref<string>>
  viewerRevision: Readonly<Ref<number>>
  filename: Readonly<Ref<string>>
  currentFileTarget: Readonly<Ref<DemoFileTarget>>
  locale: Readonly<Ref<string>>
  theme: Readonly<Ref<string>>
}

export function useOfficePreviewHandoff(options: OfficePreviewHandoffOptions) {
  const { file, preview, viewerRevision, filename, currentFileTarget, locale, theme } = options
  const { extensionOf, fileNameOf } = useDemoFileTypes()
  const { busy, error, open: openTab, dispose: disposeTab } = useOfficeDemoHandoff()
  const showLink = computed(() => Boolean(file.value || preview.value) &&
    officeFormats.has(extensionOf(currentFileTarget.value)))
  let remoteFile: ReturnType<typeof createOfficeRemoteFile> | undefined

  const stop = watch([file, preview, viewerRevision], () => {
    remoteFile?.settle()
    const source = normalizeFileViewerSourceUrl(preview.value)
    remoteFile = !file.value && source && officeFormats.has(extensionOf(source))
      ? createOfficeRemoteFile(source, fileNameOf(source))
      : undefined
  }, { flush: 'sync', immediate: true })

  function loadComplete(context: Pick<FileViewerLifecycleContext, 'source' | 'url' | 'file'>) {
    if (context?.source === 'url' && context.url === normalizeFileViewerSourceUrl(preview.value)) {
      remoteFile?.settle(context.file)
    }
  }

  function loadError() {
    remoteFile?.settle()
  }

  function open() {
    const local = file.value
    const remote = remoteFile
    const name = filename.value
    openTab(locale.value, theme.value, async signal => {
      if (local instanceof File) return local
      if (local) return new File([local], name, { type: local instanceof Blob ? local.type : '' })
      if (remote) return remote.read(signal)
      throw new Error('File unavailable')
    })
  }

  function dispose() {
    stop()
    disposeTab()
    remoteFile?.settle()
  }

  return reactive({ busy, error, showLink, loadComplete, loadError, open, dispose })
}
