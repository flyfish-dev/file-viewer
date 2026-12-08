import { ref, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDemoCopy } from '../apps/viewer-demo/src/composables/useDemoCopy'
import { useDemoUrlField } from '../apps/viewer-demo/src/composables/useDemoUrlField'
import { useDemoViewerOperations } from '../apps/viewer-demo/src/composables/useDemoViewerOperations'
import type { DemoViewerSettings } from '../apps/viewer-demo/src/composables/useDemoViewerSettings'
import type { FileViewerPublicApi, FileViewerSearchState } from '@file-viewer/core'

const searchState = (query: string, total = 0): FileViewerSearchState => ({
  query,
  total,
  currentIndex: total > 0 ? 0 : -1,
  current: null,
  matches: []
})

function createSearchHarness(api: Pick<FileViewerPublicApi, 'searchDocument' | 'clearDocumentSearch'>) {
  const fileViewerRef = shallowRef<FileViewerPublicApi | null>(api as FileViewerPublicApi)
  const operations = useDemoViewerOperations({
    fileViewerRef,
    settings: ref({ searchEnabled: true } as DemoViewerSettings),
    fitMode: ref('default' as const),
    searchEnabled: () => true,
    copy: useDemoCopy(ref('en-US' as const)).copy,
    previewType: ref('PDF'),
    hasActivePreview: () => true,
    isMobileViewport: () => false,
    mobileMoreTrigger: ref(null),
    beforeOpenSearch: () => {},
    closeActionPanels: () => {},
    hideRecentPanel: () => {}
  })
  operations.viewerSearchOpen.value = true
  return { fileViewerRef, operations }
}

afterEach(() => vi.unstubAllGlobals())

describe('Demo source and search fields', () => {
  it('preserves the current source and focuses malformed drafts, then submits a relative path once', () => {
    vi.stubGlobal('document', { baseURI: 'https://example.com/team/demo/' })
    const source = ref('/example/original.pdf')
    const openPreview = vi.fn()
    const focus = vi.fn()
    const event = { currentTarget: { querySelector: () => ({ focus }) } } as unknown as SubmitEvent
    const field = useDemoUrlField(source, openPreview)

    for (const draft of ['   ', 'http://[']) {
      field.urlDraft.value = draft
      field.submitUrlDraft(event)
      expect(field.urlFieldInvalid.value).toBe(true)
      expect(field.resolvedUrlDraft.value).toBe('')
      expect(field.urlDraft.value).toBe(draft)
      expect(source.value).toBe('/example/original.pdf')
    }
    expect(focus).toHaveBeenCalledTimes(2)
    expect(openPreview).not.toHaveBeenCalled()

    field.urlDraft.value = '  reports/file.pdf  '
    expect(field.urlFieldInvalid.value).toBe(false)
    expect(field.resolvedUrlDraft.value).toBe('')
    field.submitUrlDraft(event)
    expect(openPreview).toHaveBeenCalledExactlyOnceWith('reports/file.pdf')
  })

  it('shows resolved context only when normalization changes the target', () => {
    vi.stubGlobal('document', { baseURI: 'https://example.com/' })
    vi.stubGlobal('window', { location: new URL('https://example.com/') })
    const field = useDemoUrlField(ref('/example/word.docx'), vi.fn())

    expect(field.resolvedUrlDraft.value).toBe('')
    field.urlDraft.value = 'https://example.com/example/word.docx'
    expect(field.resolvedUrlDraft.value).toBe('')
    field.urlDraft.value = '/example/calibre-demo.docx'
    expect(field.resolvedUrlDraft.value).toBe('https://example.com/example/en/calibre-demo.docx')
  })

  it('clears stale highlights before a newer query and announces only the latest count', async () => {
    const order: string[] = []
    let finishFirst!: (state: FileViewerSearchState) => void
    const first = new Promise<FileViewerSearchState>(resolve => { finishFirst = resolve })
    const { operations } = createSearchHarness({
      async searchDocument(query) {
        order.push(query)
        return query === 'old' ? first : searchState(query, 2)
      },
      async clearDocumentSearch() {
        order.push('clear')
        return searchState('')
      }
    })

    operations.updateViewerSearchQuery('old')
    const oldSearch = operations.runViewerSearch()
    await Promise.resolve()
    expect(operations.viewerSearchSummary.value).toBe('Searching…')

    operations.updateViewerSearchQuery('new')
    expect(operations.viewerSearchSummary.value).toBe('')
    const newSearch = operations.runViewerSearch()
    finishFirst(searchState('old', 6))
    await Promise.all([oldSearch, newSearch])
    expect(order).toEqual(['old', 'clear', 'new'])
    expect(operations.viewerSearchSummary.value).toBe('1/2')
    expect(operations.viewerSearchCanNavigate.value).toBe(true)
  })

  it('shows no matches for the current provider even while a disposed search is unresolved', async () => {
    let finishOld!: (state: FileViewerSearchState) => void
    const oldResult = new Promise<FileViewerSearchState>(resolve => { finishOld = resolve })
    const { operations, fileViewerRef } = createSearchHarness({
      searchDocument: () => oldResult,
      clearDocumentSearch: async () => searchState('')
    })
    operations.updateViewerSearchQuery('needle')
    const oldSearch = operations.runViewerSearch()
    await Promise.resolve()

    fileViewerRef.value = { searchDocument: async (query: string) => searchState(query) } as FileViewerPublicApi
    operations.handleViewerLoadStart()
    await operations.runViewerSearch()
    expect(operations.viewerSearchSummary.value).toBe('No matches')
    expect(operations.viewerSearchCanNavigate.value).toBe(false)
    finishOld(searchState('needle', 10))
    await oldSearch
    expect(operations.viewerSearchSummary.value).toBe('No matches')
  })
})
