import { nextTick, onBeforeUnmount, ref, toValue } from 'vue'
import type { MaybeRefOrGetter, Ref } from 'vue'
import type {
  FileViewerCadDwfLineWeightMode,
  FileViewerCadOptions,
  FileViewerCadRenderer,
  FileViewerFitMode,
  FileViewerFitResize,
  FileViewerGeoBasemapPreset,
  FileViewerModelLinearUnit,
  FileViewerModelOptions,
  FileViewerPublicApi as FileViewerExpose,
  FileViewerSpreadsheetOptions,
  FileViewerStyleIsolation,
  FileViewerThemeMode,
  FileViewerUiDensity,
  FileViewerViewState
} from '@file-viewer/core'
import { extensionOf, getFileIconMeta, type DemoFileTarget } from './useDemoFileTypes'

export type DemoSettingsTab = 'display' | 'toolbar' | 'formats'

export type DemoFormatSettingsSection =
  | 'current'
  | 'none'
  | 'pdf'
  | 'word'
  | 'sheet'
  | 'text'
  | 'archive'
  | 'cad'
  | 'geo'
  | 'model'
  | 'drawing'

type DemoActiveFormatSettingsSection = Exclude<DemoFormatSettingsSection, 'current'>

// The binary renderer starts in page view. DOCX keeps its continuous reading default.
export const wordPaginationKey = (type: string) =>
  ['doc', 'dot'].includes(type.toLowerCase()) ? 'docVisualPagination' : 'docxVisualPagination'

export const resolveDemoFormatSettingsSection = (
  target: DemoFileTarget
): DemoActiveFormatSettingsSection => {
  // Icon families cover most formats; explicit extensions disambiguate geo
  // files that intentionally share a broader visual family.
  const extension = extensionOf(target)
  const family = getFileIconMeta(target).family
  if (family === 'word') return 'word'
  if (family === 'sheet') return 'sheet'
  if (family === 'pdf') return 'pdf'
  if (family === 'text' || family === 'code') return 'text'
  if (family === 'archive') return 'archive'
  if (family === 'cad') return 'cad'
  if (['geojson', 'kml', 'kmz', 'gpx', 'shp'].includes(extension)) return 'geo'
  if (family === 'model') return 'model'
  if (family === 'drawing') return 'drawing'
  return 'none'
}

type SpreadsheetTextEncoding = NonNullable<FileViewerSpreadsheetOptions['textEncoding']>
type DemoCadFitMode = NonNullable<FileViewerCadOptions['fitMode']>
type DemoModelDeflectionType = NonNullable<FileViewerModelOptions['linearDeflectionType']>
type MaybePromise<T> = T | Promise<T>

export type DemoViewerSettings = {
  theme: FileViewerThemeMode
  styleIsolation: FileViewerStyleIsolation
  density: FileViewerUiDensity
  surfaceBackground: 'transparent' | 'auto'
  fitMode: FileViewerFitMode | 'default'
  fitResize: FileViewerFitResize
  fitPadding: number
  fitMinScale: number
  fitMaxScale: number
  watermarkEnabled: boolean
  watermarkText: string
  watermarkOpacity: number
  watermarkRotate: number
  watermarkGapX: number
  watermarkGapY: number
  watermarkFontSize: number
  watermarkColor: string
  toolbarSearch: boolean
  toolbarZoom: boolean
  toolbarDownload: boolean
  toolbarPrint: boolean
  toolbarExportHtml: boolean
  searchEnabled: boolean
  searchCaseSensitive: boolean
  searchWholeWord: boolean
  searchMaxMatches: number
  archiveCache: boolean
  archiveEntryDownload: boolean
  archiveMaxSizeMb: number
  archiveMaxEntryPreviewMb: number
  textToolbar: boolean
  textHtmlView: 'preview' | 'source'
  textLineNumbers: boolean
  textVirtualizeAboveKb: number
  textMarkdownVirtualizeAboveKb: number
  textMaxRenderedLineKb: number
  textVirtualOverscanLines: number
  spreadsheetResizableColumns: boolean
  spreadsheetResizableRows: boolean
  spreadsheetTextEncoding: SpreadsheetTextEncoding
  spreadsheetWorkerThresholdMb: number
  pdfToolbar: boolean
  pdfNavigation: boolean
  pdfDefaultNavigationVisible: boolean
  pdfThumbnails: boolean
  pdfRotation: number
  pdfStreaming: boolean | 'same-origin'
  pdfCjkFontFallback: boolean
  pdfIdentityFontRepair: boolean
  docxProgressive: boolean
  docxReviewMode: 'all' | 'final' | 'original'
  docVisualPagination: boolean
  docxVisualPagination: boolean
  docxStrictWordCompatibility: boolean
  docxAwaitLayout: boolean
  docxHideWebHiddenContent: boolean
  docxIgnoreLastRenderedPageBreak: boolean
  cadRenderer: FileViewerCadRenderer
  cadFitMode: DemoCadFitMode
  cadFitPadding: number
  cadIncludePaperSpace: boolean
  cadDwfLineWeightMode: FileViewerCadDwfLineWeightMode
  geoBasemap: FileViewerGeoBasemapPreset
  geoInferProjection: boolean
  geoPreferMapEngine: boolean
  geoFitPadding: number
  modelUseWorker: boolean
  modelWorkerTimeoutSeconds: number
  modelLinearUnit: FileViewerModelLinearUnit
  modelLinearDeflectionType: DemoModelDeflectionType
  modelLinearDeflection: number
  modelAngularDeflection: number
  drawingPreferOfficial: boolean
}

export type DemoViewerFitSettings = Pick<
  DemoViewerSettings,
  'fitMode' | 'fitResize' | 'fitPadding' | 'fitMinScale' | 'fitMaxScale'
>

export type DemoViewerWatermarkSettings = Pick<
  DemoViewerSettings,
  | 'watermarkEnabled'
  | 'watermarkText'
  | 'watermarkOpacity'
  | 'watermarkRotate'
  | 'watermarkGapX'
  | 'watermarkGapY'
  | 'watermarkFontSize'
  | 'watermarkColor'
>

export type DemoViewerSettingsApplyContext = {
  previous: DemoViewerSettings
  next: DemoViewerSettings
  fitSettingsChanged: boolean
  needsRendererRefresh: boolean
  hasActivePreview: boolean
  previousViewState: FileViewerViewState | null
  fileViewer: FileViewerExpose | null
}

export type DemoViewerSettingsApplyResult = DemoViewerSettingsApplyContext & {
  rendererRefreshed: boolean
}

export type DemoViewerSettingsApplyErrorContext = {
  error: unknown
  previous: DemoViewerSettings
  next: DemoViewerSettings
}

export type UseDemoViewerSettingsOptions = {
  initialTheme: MaybeRefOrGetter<FileViewerThemeMode>
  initialDensity: MaybeRefOrGetter<FileViewerUiDensity>
  fileViewerRef: Ref<FileViewerExpose | null>
  hasActivePreview?: MaybeRefOrGetter<boolean>
  currentFormatSection?: MaybeRefOrGetter<DemoActiveFormatSettingsSection>
  initialSettings?: Partial<DemoViewerSettings>
  noticeDurationMs?: number
  applyTheme?: (
    theme: FileViewerThemeMode,
    context: DemoViewerSettingsApplyContext
  ) => MaybePromise<void>
  applyDensity?: (
    density: FileViewerUiDensity,
    context: DemoViewerSettingsApplyContext
  ) => MaybePromise<void>
  applyFit?: (
    fit: DemoViewerFitSettings,
    context: DemoViewerSettingsApplyContext
  ) => MaybePromise<void>
  applyWatermark?: (
    watermark: DemoViewerWatermarkSettings,
    context: DemoViewerSettingsApplyContext
  ) => MaybePromise<void>
  beforeApply?: (context: DemoViewerSettingsApplyContext) => MaybePromise<void>
  afterApply?: (result: DemoViewerSettingsApplyResult) => MaybePromise<void>
  onApplyError?: (context: DemoViewerSettingsApplyErrorContext) => MaybePromise<void>
  onViewStateRestored?: (
    restoredState: FileViewerViewState | null,
    requestedState: FileViewerViewState
  ) => MaybePromise<void>
}

export const createDefaultViewerSettings = (
  overrides: Partial<DemoViewerSettings> = {}
): DemoViewerSettings => ({
  // Defaults should make the demo useful immediately while remaining safe for
  // local/offline files and conservative on memory-heavy formats.
  theme: 'system',
  styleIsolation: 'auto',
  density: 'comfortable',
  surfaceBackground: 'transparent',
  fitMode: 'default',
  fitResize: 'until-interaction',
  fitPadding: 24,
  fitMinScale: 0.1,
  fitMaxScale: 8,
  watermarkEnabled: false,
  watermarkText: 'File Viewer',
  watermarkOpacity: 0.16,
  watermarkRotate: -24,
  watermarkGapX: 96,
  watermarkGapY: 88,
  watermarkFontSize: 16,
  watermarkColor: '#1f7a58',
  toolbarSearch: true,
  toolbarZoom: true,
  toolbarDownload: true,
  toolbarPrint: true,
  toolbarExportHtml: true,
  searchEnabled: true,
  searchCaseSensitive: false,
  searchWholeWord: false,
  searchMaxMatches: 1000,
  archiveCache: true,
  archiveEntryDownload: true,
  archiveMaxSizeMb: 512,
  archiveMaxEntryPreviewMb: 64,
  textToolbar: true,
  textHtmlView: 'preview',
  textLineNumbers: false,
  textVirtualizeAboveKb: 512,
  textMarkdownVirtualizeAboveKb: 0,
  textMaxRenderedLineKb: 16,
  textVirtualOverscanLines: 12,
  spreadsheetResizableColumns: true,
  spreadsheetResizableRows: true,
  spreadsheetTextEncoding: 'auto',
  spreadsheetWorkerThresholdMb: 1,
  pdfToolbar: true,
  pdfNavigation: true,
  pdfDefaultNavigationVisible: false,
  pdfThumbnails: true,
  pdfRotation: 0,
  pdfStreaming: 'same-origin',
  pdfCjkFontFallback: true,
  pdfIdentityFontRepair: true,
  docxProgressive: true,
  docxReviewMode: 'all',
  docVisualPagination: true,
  docxVisualPagination: false,
  docxStrictWordCompatibility: false,
  docxAwaitLayout: true,
  // DOCX uses print layout. Word often marks cached TOC page numbers as
  // webHidden, so hiding them by default also removes the TOC leader line.
  docxHideWebHiddenContent: false,
  docxIgnoreLastRenderedPageBreak: false,
  cadRenderer: 'auto',
  cadFitMode: 'best',
  cadFitPadding: 0.92,
  cadIncludePaperSpace: false,
  cadDwfLineWeightMode: 'adaptive',
  geoBasemap: 'offline',
  geoInferProjection: true,
  geoPreferMapEngine: true,
  geoFitPadding: 32,
  modelUseWorker: true,
  modelWorkerTimeoutSeconds: 120,
  modelLinearUnit: 'millimeter',
  modelLinearDeflectionType: 'bounding_box_ratio',
  modelLinearDeflection: 0.001,
  modelAngularDeflection: 0.5,
  drawingPreferOfficial: false,
  ...overrides
})

/**
 * Options in this list are read while core or a renderer is mounted. The demo
 * remounts only for these settings; presentation-only settings stay live.
 */
const GLOBAL_RENDERER_REFRESH_SETTINGS = [
  'styleIsolation',
  'searchEnabled',
  'searchCaseSensitive',
  'searchWholeWord',
  'searchMaxMatches'
] as const satisfies readonly (keyof DemoViewerSettings)[]

const FORMAT_RENDERER_REFRESH_SETTINGS = {
  none: [],
  archive: ['archiveCache', 'archiveEntryDownload', 'archiveMaxSizeMb', 'archiveMaxEntryPreviewMb'],
  text: [
    'textToolbar', 'textHtmlView', 'textLineNumbers', 'textVirtualizeAboveKb',
    'textMarkdownVirtualizeAboveKb', 'textMaxRenderedLineKb', 'textVirtualOverscanLines'
  ],
  sheet: ['spreadsheetResizableColumns', 'spreadsheetResizableRows', 'spreadsheetTextEncoding', 'spreadsheetWorkerThresholdMb'],
  pdf: [
    'pdfToolbar', 'pdfNavigation', 'pdfDefaultNavigationVisible', 'pdfThumbnails',
    'pdfRotation', 'pdfStreaming', 'pdfCjkFontFallback', 'pdfIdentityFontRepair'
  ],
  word: [
    'docxProgressive', 'docxReviewMode', 'docVisualPagination', 'docxVisualPagination', 'docxStrictWordCompatibility',
    'docxAwaitLayout', 'docxHideWebHiddenContent', 'docxIgnoreLastRenderedPageBreak'
  ],
  cad: ['cadRenderer', 'cadFitMode', 'cadFitPadding', 'cadIncludePaperSpace', 'cadDwfLineWeightMode'],
  geo: ['geoBasemap', 'geoInferProjection', 'geoPreferMapEngine', 'geoFitPadding'],
  model: [
    'modelUseWorker', 'modelWorkerTimeoutSeconds', 'modelLinearUnit',
    'modelLinearDeflectionType', 'modelLinearDeflection', 'modelAngularDeflection'
  ],
  drawing: ['drawingPreferOfficial']
} as const satisfies Record<DemoActiveFormatSettingsSection, readonly (keyof DemoViewerSettings)[]>

export const DEMO_RENDERER_REFRESH_SETTING_KEYS = [
  ...GLOBAL_RENDERER_REFRESH_SETTINGS,
  ...Object.values(FORMAT_RENDERER_REFRESH_SETTINGS).flat()
]

export const rendererSettingsChanged = (
  current: DemoViewerSettings,
  next: DemoViewerSettings,
  activeSection?: DemoActiveFormatSettingsSection
) => {
  const keys = activeSection
    ? [...GLOBAL_RENDERER_REFRESH_SETTINGS, ...FORMAT_RENDERER_REFRESH_SETTINGS[activeSection]]
    : DEMO_RENDERER_REFRESH_SETTING_KEYS
  return keys.some(key => current[key] !== next[key])
}

export const createDemoModelOptions = (
  settings: DemoViewerSettings,
  runtime: FileViewerModelOptions | undefined
): FileViewerModelOptions => ({
  ...runtime,
  useWorker: settings.modelUseWorker,
  workerTimeoutMs: settings.modelWorkerTimeoutSeconds * 1000,
  linearUnit: settings.modelLinearUnit,
  linearDeflectionType: settings.modelLinearDeflectionType,
  linearDeflection: settings.modelLinearDeflection,
  angularDeflection: settings.modelAngularDeflection
})

const cloneSettings = (settings: DemoViewerSettings): DemoViewerSettings => ({ ...settings })

const pickFitSettings = (settings: DemoViewerSettings): DemoViewerFitSettings => ({
  fitMode: settings.fitMode,
  fitResize: settings.fitResize,
  fitPadding: settings.fitPadding,
  fitMinScale: settings.fitMinScale,
  fitMaxScale: settings.fitMaxScale
})

const fitConfigurationChanged = (current: DemoViewerSettings, next: DemoViewerSettings) =>
  current.fitMode !== next.fitMode || (next.fitMode !== 'default' && (
    current.fitResize !== next.fitResize ||
    current.fitPadding !== next.fitPadding ||
    current.fitMinScale !== next.fitMinScale ||
    current.fitMaxScale !== next.fitMaxScale
  ))

const explicitFitOptions = (settings: DemoViewerSettings) => settings.fitMode === 'default'
  ? undefined
  : {
      mode: settings.fitMode,
      resize: settings.fitResize,
      padding: settings.fitPadding,
      minScale: settings.fitMinScale,
      maxScale: settings.fitMaxScale
    }

function prepareViewStateRestoration(
  context: DemoViewerSettingsApplyContext,
  activeSection?: DemoActiveFormatSettingsSection
): FileViewerViewState | null {
  if (!context.previousViewState) return null
  const state = { ...context.previousViewState }
  const { previous, next, fitSettingsChanged } = context
  const isGeo = state.renderer === 'geo' || activeSection === 'geo'
  if (isGeo && (previous.geoFitPadding !== next.geoFitPadding ||
    previous.geoInferProjection !== next.geoInferProjection ||
    (fitSettingsChanged && next.fitMode === 'default'))) {
    // The MapLibre snapshot includes an absolute center and zoom. Reusing it
    // would override the new bounds, projection or native fit.
    return null
  }
  const isPdf = state.renderer === 'pdf' || activeSection === 'pdf'
  const rotationChanged = isPdf && previous.pdfRotation !== next.pdfRotation
  const navigationChanged = isPdf && (previous.pdfNavigation !== next.pdfNavigation ||
    previous.pdfDefaultNavigationVisible !== next.pdfDefaultNavigationVisible)

  if (fitSettingsChanged) {
    delete state.scale
    delete state.zoom
  }
  if (rotationChanged) delete state.rotation
  if (navigationChanged && state.navigation) state.navigation = { mode: state.navigation.mode }
  if ((fitSettingsChanged || rotationChanged) && state.scroll) {
    // A page number is a stronger anchor than an old scroll position after a
    // geometry change. Other providers can use the same relative position.
    state.scroll = state.page === undefined
      ? { topRatio: state.scroll.topRatio, leftRatio: state.scroll.leftRatio }
      : undefined
  }
  return state
}

const pickWatermarkSettings = (settings: DemoViewerSettings): DemoViewerWatermarkSettings => ({
  watermarkEnabled: settings.watermarkEnabled,
  watermarkText: settings.watermarkText,
  watermarkOpacity: settings.watermarkOpacity,
  watermarkRotate: settings.watermarkRotate,
  watermarkGapX: settings.watermarkGapX,
  watermarkGapY: settings.watermarkGapY,
  watermarkFontSize: settings.watermarkFontSize,
  watermarkColor: settings.watermarkColor
})

export function useDemoViewerSettings(options: UseDemoViewerSettingsOptions) {
  /**
   * Settings use a draft/apply transaction:
   *
   * - opening copies current applied values into a disposable draft;
   * - cancelling never mutates the active viewer;
   * - applying updates live shell concerns immediately;
   * - renderer-owned changes remount once and restore the previous view state.
   */
  const initialSettings = createDefaultViewerSettings({
    ...options.initialSettings,
    theme: toValue(options.initialTheme),
    density: toValue(options.initialDensity)
  })

  const settingsPanelOpen = ref(false)
  const settingsActiveTab = ref<DemoSettingsTab>('display')
  const settingsFormatSection = ref<DemoFormatSettingsSection>('current')
  const appliedViewerSettings = ref<DemoViewerSettings>(cloneSettings(initialSettings))
  const settingsDraft = ref<DemoViewerSettings>(cloneSettings(initialSettings))
  const viewerRevision = ref(0)
  const pendingViewState = ref<FileViewerViewState | null>(null)
  const settingsNoticeVisible = ref(false)
  const settingsApplying = ref(false)
  const settingsApplyError = ref<unknown>(null)

  let settingsNoticeTimer: ReturnType<typeof setTimeout> | undefined
  let refreshSequence = 0
  let pendingSettingsRefresh: { context: DemoViewerSettingsApplyContext; restoring: boolean } | null = null

  function syncSettingsDraft(overrides: Partial<DemoViewerSettings> = {}) {
    settingsDraft.value = {
      ...cloneSettings(appliedViewerSettings.value),
      ...overrides
    }
  }

  function openSettingsPanel(overrides: Partial<DemoViewerSettings> = {}) {
    syncSettingsDraft(overrides)
    settingsApplyError.value = null
    settingsPanelOpen.value = true
  }

  function closeSettingsPanel() {
    settingsPanelOpen.value = false
  }

  function toggleSettingsPanel(overrides: Partial<DemoViewerSettings> = {}) {
    if (settingsPanelOpen.value) {
      closeSettingsPanel()
      return false
    }
    openSettingsPanel(overrides)
    return true
  }

  function resetSettingsDraft(overrides: Partial<DemoViewerSettings> = {}) {
    settingsDraft.value = {
      ...cloneSettings(initialSettings),
      ...overrides
    }
  }

  function patchAppliedSettings(
    patch: Partial<DemoViewerSettings>,
    syncDraft = !settingsPanelOpen.value
  ) {
    // Used by quick toolbar toggles outside the settings dialog. Keep the draft
    // synchronized only when the user is not actively editing it.
    appliedViewerSettings.value = {
      ...cloneSettings(appliedViewerSettings.value),
      ...patch
    }
    if (syncDraft) {
      settingsDraft.value = {
        ...cloneSettings(settingsDraft.value),
        ...patch
      }
    }
  }

  function clearPendingViewState() {
    refreshSequence += 1
    pendingViewState.value = null
    if (pendingSettingsRefresh) {
      pendingSettingsRefresh = null
      settingsApplying.value = false
    }
  }

  function requestRendererRefresh(viewState: FileViewerViewState | null = null) {
    // Changing the key remounts exactly one <file-viewer>. The captured state is
    // consumed by handleViewerLoadComplete after the new provider is ready.
    refreshSequence += 1
    pendingViewState.value = viewState
    viewerRevision.value += 1
  }

  function hideSettingsNotice() {
    settingsNoticeVisible.value = false
    if (settingsNoticeTimer) {
      clearTimeout(settingsNoticeTimer)
      settingsNoticeTimer = undefined
    }
  }

  function showSettingsNotice() {
    hideSettingsNotice()
    settingsNoticeVisible.value = true
    settingsNoticeTimer = setTimeout(() => {
      settingsNoticeVisible.value = false
      settingsNoticeTimer = undefined
    }, options.noticeDurationMs ?? 1800)
  }

  async function applySettings(patch?: Partial<DemoViewerSettings>): Promise<DemoViewerSettingsApplyResult | null> {
    // Prevent double submission because applying may await fit operations,
    // renderer teardown and consumer callbacks.
    if (settingsApplying.value) {
      return null
    }

    const previous = cloneSettings(appliedViewerSettings.value)
    const next = patch ? { ...previous, ...patch } : cloneSettings(settingsDraft.value)
    const hasActivePreview = options.hasActivePreview === undefined
      ? Boolean(options.fileViewerRef.value)
      : Boolean(toValue(options.hasActivePreview))
    const activeSection = toValue(options.currentFormatSection)
    const fitSettingsChanged = fitConfigurationChanged(previous, next)
    const needsRendererRefresh = rendererSettingsChanged(previous, next, activeSection) ||
      (fitSettingsChanged && next.fitMode === 'default')
    const previousViewState = needsRendererRefresh && hasActivePreview
      ? options.fileViewerRef.value?.getViewState() || null
      : null
    const context: DemoViewerSettingsApplyContext = {
      previous,
      next,
      fitSettingsChanged,
      needsRendererRefresh,
      hasActivePreview,
      previousViewState,
      fileViewer: options.fileViewerRef.value
    }

    if (!(Object.keys(next) as Array<keyof DemoViewerSettings>).some(key => previous[key] !== next[key])) {
      closeSettingsPanel()
      return { ...context, rendererRefreshed: false }
    }

    const applySequence = refreshSequence
    settingsApplying.value = true
    settingsApplyError.value = null
    hideSettingsNotice()

    try {
      await options.beforeApply?.(context)
      appliedViewerSettings.value = cloneSettings(next)

      await options.applyTheme?.(next.theme, context)
      await options.applyDensity?.(next.density, context)
      await options.applyWatermark?.(pickWatermarkSettings(next), context)

      if (fitSettingsChanged && options.applyFit) {
        await options.applyFit(pickFitSettings(next), context)
      } else if (fitSettingsChanged && !needsRendererRefresh && next.fitMode !== 'default') {
        await nextTick()
        if (applySequence === refreshSequence && context.fileViewer === options.fileViewerRef.value) {
          await context.fileViewer?.fitToView(explicitFitOptions(next))
        }
      }

      const result: DemoViewerSettingsApplyResult = {
        ...context,
        rendererRefreshed: needsRendererRefresh && hasActivePreview && applySequence === refreshSequence
      }
      await options.afterApply?.(result)
      closeSettingsPanel()
      if (result.rendererRefreshed && applySequence === refreshSequence) {
        // A new source can supersede this transaction while an apply hook runs.
        pendingSettingsRefresh = { context, restoring: false }
        requestRendererRefresh(prepareViewStateRestoration(context, activeSection))
      } else {
        result.rendererRefreshed = false
        showSettingsNotice()
      }
      return result
    } catch (error) {
      // Roll back applied state, preserve the draft for correction, and expose
      // the original error to the panel/consumer.
      appliedViewerSettings.value = cloneSettings(previous)
      settingsApplyError.value = error
      await options.onApplyError?.({ error, previous, next })
      return null
    } finally {
      if (!pendingSettingsRefresh) settingsApplying.value = false
    }
  }

  async function handleViewerLoadComplete() {
    // View restoration is one-shot. Clearing pending state before apply avoids
    // repeated restoration if a renderer emits load-complete more than once.
    const requestedState = pendingViewState.value
    const refresh = pendingSettingsRefresh
    if (refresh?.restoring || (!refresh && !requestedState)) return null
    if (refresh) refresh.restoring = true

    const sequence = refreshSequence
    pendingViewState.value = null
    await nextTick()
    const fileViewer = options.fileViewerRef.value
    if (sequence !== refreshSequence) return null
    if (!fileViewer) {
      if (refresh) clearPendingViewState()
      return null
    }
    const stillCurrent = () => sequence === refreshSequence && options.fileViewerRef.value === fileViewer

    try {
      const restoredState = requestedState
        ? await fileViewer.applyViewState(requestedState, { action: 'restore', source: 'viewer' })
        : null
      if (!stillCurrent()) return null
      if (refresh?.context.fitSettingsChanged && refresh.context.next.fitMode !== 'default') {
        // Applying a position can mark fit as manually changed. Reapply the
        // explicit configuration last so its resize policy stays active.
        await fileViewer.fitToView(explicitFitOptions(refresh.context.next))
      }
      if (!stillCurrent()) return null
      if (requestedState) await options.onViewStateRestored?.(restoredState, requestedState)
      if (refresh && stillCurrent()) {
        clearPendingViewState()
        showSettingsNotice()
      }
      return restoredState
    } catch (error) {
      if (stillCurrent()) {
        if (refresh) handleViewerLoadError(error)
        else settingsApplyError.value = error
      }
      return null
    }
  }

  function handleViewerLoadError(error: unknown) {
    if (!pendingSettingsRefresh) return
    clearPendingViewState()
    // The renderer owns the failure surface. Keep the applied preferences so
    // changing a setting or reopening this source remains an explicit action.
    settingsApplyError.value = error
  }

  onBeforeUnmount(() => {
    if (settingsNoticeTimer) {
      clearTimeout(settingsNoticeTimer)
      settingsNoticeTimer = undefined
    }
  })

  return {
    settingsPanelOpen,
    settingsActiveTab,
    settingsFormatSection,
    appliedViewerSettings,
    settingsDraft,
    viewerRevision,
    pendingViewState,
    settingsNoticeVisible,
    settingsApplying,
    settingsApplyError,
    syncSettingsDraft,
    openSettingsPanel,
    closeSettingsPanel,
    toggleSettingsPanel,
    resetSettingsDraft,
    patchAppliedSettings,
    rendererSettingsChanged,
    requestRendererRefresh,
    clearPendingViewState,
    showSettingsNotice,
    applySettings,
    handleViewerLoadComplete,
    handleViewerLoadError
  }
}
