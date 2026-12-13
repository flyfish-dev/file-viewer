import type { FileRenderContext } from '@file-viewer/core'

type PropertiesPart = { props?: Record<string, unknown> }
type ParsedWordDocument = {
  corePropsPart?: PropertiesPart
  extendedPropsPart?: PropertiesPart
}

const coreFields = ['title', 'subject', 'creator', 'lastModifiedBy', 'created', 'modified'] as const

// Both the main-thread parser and the Worker snapshot already own these parts.
// Hand out only fresh scalar values, never the ZIP, DOM, or a live model object.
export function notifyDocumentProperties(
  document: ParsedWordDocument | undefined,
  extension?: string,
  context?: FileRenderContext
) {
  const notify = context?.options?.onDocumentProperties
  if (!notify || context?.signal?.aborted) return
  const type = extension?.toLowerCase()
  if (type !== 'docx' && type !== 'docm' && type !== 'dotx' && type !== 'dotm') return

  const core = document?.corePropsPart?.props
  const app = document?.extendedPropsPart?.props
  const result: Record<string, string> = {}
  const put = (key: string, value: unknown) => {
    if (typeof value === 'string' && value.trim()) result[key] = value.trim()
  }
  for (const field of coreFields) put(field, core?.[field])
  put('Application', app?.application)
  put('Company', app?.company)
  for (const field of ['pages', 'words']) {
    const count = app?.[field]
    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) {
      result[field === 'pages' ? 'Pages' : 'Words'] = String(count)
    }
  }
  try {
    const observed = notify(result, {
      type,
      filename: context?.filename,
      parentFilename: context?.rendererSelection?.parent?.source.filename
    })
    // An asynchronous consumer must not change the renderer's success state.
    void Promise.resolve(observed).catch(() => {})
  } catch {
    // A host metadata observer cannot invalidate an already rendered preview.
  }
}
