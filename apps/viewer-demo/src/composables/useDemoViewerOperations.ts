import { computed, nextTick, ref, type Ref } from 'vue'
import type { DemoCopy } from '@/composables/useDemoCopy'
import type { DemoViewerSettings } from '@/composables/useDemoViewerSettings'
import type {
  FileViewerFitMode,
  FileViewerOperationAvailability,
  FileViewerPublicApi,
  FileViewerSearchState,
  FileViewerViewState,
  FileViewerViewStateChange,
  FileViewerZoomState
} from '@file-viewer/core'

export type DemoViewerAction =
  | 'download'
  | 'print'
  | 'exportHtml'
  | 'zoomIn'
  | 'zoomOut'
  | 'resetZoom'

export type UseDemoViewerOperationsOptions = {
  fileViewerRef: Ref<FileViewerPublicApi | null>
  settings: Ref<DemoViewerSettings>
  fitMode: Readonly<Ref<FileViewerFitMode | 'default'>>
  searchEnabled: () => boolean
  copy: Readonly<Ref<DemoCopy>>
  previewType: Readonly<Ref<string>>
  hasActivePreview: () => boolean
  isMobileViewport: () => boolean
  mobileMoreTrigger: Ref<HTMLButtonElement | null>
  beforeOpenSearch: () => void
  closeActionPanels: () => void
  hideRecentPanel: () => void
}

const emptyAvailability = (): FileViewerOperationAvailability => ({
  download: false,
  print: false,
  exportHtml: false,
  zoom: false,
  zoomIn: false,
  zoomOut: false,
  zoomReset: false
})

const emptyZoomState = (): FileViewerZoomState => ({
  scale: 1,
  label: '100%',
  canZoomIn: false,
  canZoomOut: false,
  canReset: false
})

const emptySearchState = (): FileViewerSearchState => ({
  query: '',
  total: 0,
  currentIndex: -1,
  current: null,
  matches: []
})

function activeViewerElement() {
  let element = document.activeElement
  while (element?.shadowRoot?.activeElement) {
    element = element.shadowRoot.activeElement
  }
  return element
}

/**
 * Adapter between the product shell and File Viewer's public imperative API.
 *
 * This composable owns search, zoom, fit, print and operation availability.
 * Panel placement and file selection stay in the page controller, so renderer
 * operations can be tested without recreating the entire demo shell.
 */
export function useDemoViewerOperations(options: UseDemoViewerOperationsOptions) {
  // These refs form the renderer-independent toolbar state. Renderer events
  // update them; the page only binds them to desktop/mobile controls.
  const viewerSearchOpen = ref(false)
  const viewerSearchQuery = ref('')
  const viewerSearchPanelRef = ref<{ focus(select?: boolean): void } | null>(null)
  const viewerSearchTriggerRef = ref<HTMLButtonElement | null>(null)
  const viewerSearchState = ref<FileViewerSearchState>(emptySearchState())
  const viewerSearchPhase = ref<'idle' | 'searching' | 'complete' | 'failed'>('idle')
  const viewerSearchPending = ref(false)
  const viewerAvailability = ref<FileViewerOperationAvailability>(emptyAvailability())
  const viewerZoomState = ref<FileViewerZoomState>(emptyZoomState())
  const viewerViewState = ref<FileViewerViewState>({})

  // Providers can change while an async fit/zoom promise is pending. The epoch
  // prevents a late result from the previous file overwriting the new state.
  let providerEpoch = 0
  let searchRequest = 0
  let searchQueue = Promise.resolve()
  let searchReturnTarget: HTMLElement | null = null

  const viewerActionDisabled = computed(() => !options.hasActivePreview())
  const viewerZoomDisplayLabel = computed(() => (
    !viewerActionDisabled.value && viewerAvailability.value.zoom
      ? viewerZoomState.value.label
      : '—'
  ))
  const viewerZoomResetLabel = computed(() => (
    `${options.copy.value.resetZoom}: ${viewerZoomDisplayLabel.value}`
  ))
  const viewerSearchSummary = computed(() => {
    const copy = options.copy.value
    if (viewerSearchPhase.value === 'searching') return copy.searchInProgress
    if (viewerSearchPhase.value === 'failed') return copy.searchFailed
    if (viewerSearchPhase.value !== 'complete') return ''
    const state = viewerSearchState.value
    return state.total ? `${state.currentIndex + 1}/${state.total}` : copy.searchNoMatches
  })
  const viewerSearchCanNavigate = computed(() => (
    !viewerSearchPending.value && viewerSearchPhase.value === 'complete' && viewerSearchState.value.total > 0
  ))
  const docPage = computed(() => {
    const { renderer, page, pageCount } = viewerViewState.value
    return renderer === 'office-word-binary' && page && pageCount && pageCount > 1
      ? { page, count: pageCount } : null
  })

  async function navigateDocPage(page: number) {
    if (!docPage.value || viewerActionDisabled.value) return
    await options.fileViewerRef.value?.applyViewState({ page }, { source: 'user', action: 'page-change' })
  }

  const viewerPageLabel = computed(() => {
    // Page-aware renderers report page/pageCount. Other formats fall back to a
    // stable format label instead of showing a misleading 1 / 1.
    const pageCount = viewerViewState.value.pageCount
    return pageCount && pageCount > 0
      ? `${viewerViewState.value.page || 1} / ${pageCount}`
      : options.previewType.value
  })

  const syncZoomAndAvailability = () => {
    // Read both snapshots from the same active provider after an operation so
    // disabled states cannot lag behind the displayed zoom label.
    const viewer = options.fileViewerRef.value
    if (!viewer) return
    viewerZoomState.value = viewer.getZoomState()
    viewerAvailability.value = viewer.getOperationAvailability()
  }

  async function fitCurrentDocument() {
    // `default` means “ask the renderer for its preferred automatic fit” when
    // the user presses Fit; explicit settings use their selected mode.
    options.closeActionPanels()
    const requestEpoch = providerEpoch
    const settings = options.settings.value
    const mode = options.fitMode.value === 'default' ? 'auto' : options.fitMode.value
    const result = await options.fileViewerRef.value?.fitToView({
      mode,
      resize: settings.fitResize,
      padding: settings.fitPadding,
      minScale: settings.fitMinScale,
      maxScale: settings.fitMaxScale
    })
    if (requestEpoch === providerEpoch && result?.applied) {
      syncZoomAndAvailability()
    }
  }

  async function printDirect() {
    options.closeActionPanels()
    await options.fileViewerRef.value?.printRenderedHtml()
  }

  async function printWithMask() {
    options.closeActionPanels()
    await options.fileViewerRef.value?.printWithMask()
  }

  function triggerViewerAction(action: DemoViewerAction) {
    // Download/print/export are fire-and-forget public actions. Zoom returns a
    // state snapshot that is applied only if the provider is still current.
    options.closeActionPanels()
    if (action === 'download') {
      void options.fileViewerRef.value?.downloadOriginalFile()
      return
    }
    if (action === 'print') {
      void printDirect()
      return
    }
    if (action === 'exportHtml') {
      void options.fileViewerRef.value?.exportRenderedHtml()
      return
    }

    const requestEpoch = providerEpoch
    const nextAction = action === 'zoomIn'
      ? options.fileViewerRef.value?.zoomIn()
      : action === 'zoomOut'
        ? options.fileViewerRef.value?.zoomOut()
        : options.fileViewerRef.value?.resetZoom()
    void nextAction?.then(state => {
      if (requestEpoch !== providerEpoch) return
      viewerZoomState.value = state
      viewerAvailability.value = options.fileViewerRef.value?.getOperationAvailability()
        || viewerAvailability.value
    })
  }

  function invalidateViewerSearch() {
    searchRequest += 1
    viewerSearchPhase.value = 'idle'
    viewerSearchPending.value = false
    viewerSearchState.value = emptySearchState()
  }

  function queueSearchAction(
    viewer: FileViewerPublicApi,
    action: () => Promise<FileViewerSearchState>,
    isCurrent = () => true
  ) {
    const epoch = providerEpoch
    // Serialize actions within one provider so a pending search cannot put old
    // highlights back after a clear or a new query. A new file gets its own queue.
    const result = searchQueue.then(() => {
      if (epoch === providerEpoch && viewer === options.fileViewerRef.value && isCurrent()) return action()
    })
    searchQueue = result.then(() => undefined, () => undefined)
    return result
  }

  async function clearViewerSearchHighlights() {
    const viewer = options.fileViewerRef.value
    if (!viewer) return
    // The shell resets immediately, even if a renderer can no longer clear.
    await queueSearchAction(viewer, () => viewer.clearDocumentSearch()).catch(() => undefined)
  }

  function updateViewerSearchQuery(value: string) {
    const previous = viewerSearchQuery.value.trim()
    viewerSearchQuery.value = value
    const query = value.trim()
    if (query === previous) return
    const hadSearch = viewerSearchPhase.value !== 'idle'
    invalidateViewerSearch()
    if (hadSearch) void clearViewerSearchHighlights()
  }

  async function requestViewerSearch(action: 'search' | 'next' | 'previous') {
    const query = viewerSearchQuery.value.trim()
    const viewer = options.fileViewerRef.value
    if (!viewer || !query || viewerSearchPending.value) return
    const request = ++searchRequest
    const isCurrent = () => request === searchRequest && viewerSearchOpen.value
    viewerSearchPending.value = true
    if (action === 'search') viewerSearchPhase.value = 'searching'

    try {
      const result = await queueSearchAction(viewer, () => {
        if (action === 'next') return viewer.nextSearchResult()
        if (action === 'previous') return viewer.previousSearchResult()
        return viewer.searchDocument(query)
      }, isCurrent)
      if (!isCurrent() || !result) return
      viewerSearchState.value = result.query === query ? result : emptySearchState()
      viewerSearchPhase.value = 'complete'
    } catch {
      if (isCurrent()) viewerSearchPhase.value = 'failed'
    } finally {
      if (isCurrent()) viewerSearchPending.value = false
    }
  }

  async function runViewerSearch() {
    if (viewerSearchQuery.value.trim()) {
      await requestViewerSearch('search')
    } else {
      await clearViewerSearchHighlights()
    }
  }

  async function openViewerSearch(event?: Event) {
    if (!options.searchEnabled()) return
    if (!viewerSearchOpen.value) {
      const activeElement = event && options.isMobileViewport()
        ? options.mobileMoreTrigger.value
        : event?.currentTarget || activeViewerElement()
      searchReturnTarget = activeElement instanceof HTMLElement && activeElement !== document.body ? activeElement : null
      options.beforeOpenSearch()
      if (options.isMobileViewport()) options.hideRecentPanel()
      viewerSearchOpen.value = true
    }
    await nextTick()
    viewerSearchPanelRef.value?.focus(true)
  }

  async function closeViewerSearch(restoreFocus = false) {
    const wasOpen = viewerSearchOpen.value
    viewerSearchOpen.value = false
    invalidateViewerSearch()
    const previousTarget = searchReturnTarget
    searchReturnTarget = null
    if (!wasOpen) return
    if (restoreFocus) {
      void nextTick(() => {
        if (viewerSearchOpen.value) return
        const fallback = options.isMobileViewport() ? options.mobileMoreTrigger.value : viewerSearchTriggerRef.value
        const target = previousTarget?.getClientRects().length ? previousTarget : fallback
        if (target?.getClientRects().length) target.focus()
      })
    }
    await clearViewerSearchHighlights()
  }

  function resetViewerSearch() {
    viewerSearchQuery.value = ''
    void closeViewerSearch()
  }

  function handleViewerAvailabilityChange(availability: FileViewerOperationAvailability) {
    viewerAvailability.value = availability
    viewerZoomState.value = options.fileViewerRef.value?.getZoomState() || viewerZoomState.value
  }

  function handleViewerLoadStart() {
    // Clear all provider-derived UI before a new renderer becomes ready. This
    // prevents controls for the previous format remaining briefly enabled.
    providerEpoch += 1
    searchQueue = Promise.resolve()
    invalidateViewerSearch()
    viewerAvailability.value = emptyAvailability()
    viewerZoomState.value = emptyZoomState()
    viewerViewState.value = {}
  }

  const handleViewerSearchChange = (state: FileViewerSearchState) => {
    if (
      viewerSearchOpen.value && !viewerSearchPending.value && viewerSearchPhase.value === 'complete' &&
      state.query === viewerSearchQuery.value.trim()
    ) {
      viewerSearchState.value = state
    }
  }
  const handleViewerZoomChange = (state: FileViewerZoomState) => {
    viewerZoomState.value = state
  }
  const handleViewerViewStateChange = (change: FileViewerViewStateChange) => {
    viewerViewState.value = change.state
  }

  return {
    viewerSearchOpen,
    viewerSearchQuery,
    viewerSearchPanelRef,
    viewerSearchTriggerRef,
    viewerSearchCanNavigate,
    viewerAvailability,
    viewerZoomState,
    viewerViewState,
    viewerActionDisabled,
    viewerZoomDisplayLabel,
    viewerZoomResetLabel,
    viewerSearchSummary,
    docPage,
    navigateDocPage,
    viewerPageLabel,
    fitCurrentDocument,
    printDirect,
    printWithMask,
    triggerViewerAction,
    updateViewerSearchQuery,
    runViewerSearch,
    openViewerSearch,
    closeViewerSearch,
    resetViewerSearch,
    nextViewerSearch: () => requestViewerSearch('next'),
    previousViewerSearch: () => requestViewerSearch('previous'),
    handleViewerAvailabilityChange,
    handleViewerLoadStart,
    handleViewerSearchChange,
    handleViewerZoomChange,
    handleViewerViewStateChange
  }
}
