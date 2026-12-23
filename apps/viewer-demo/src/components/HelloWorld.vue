<script setup lang='ts'>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import DemoLineIcon from '@/components/demo/DemoLineIcon.vue'
import { createDemoFileHandoff } from '@/components/utils'
import { useOfficePreviewHandoff } from '@/composables/useOfficeDemoHandoff'
import { useDemoVisualViewport } from '@/composables/useDemoVisualViewport'
import DemoDesktopMoreActions from '@/components/demo/DemoDesktopMoreActions.vue'
import DemoFileTypeIcon from '@/components/demo/DemoFileTypeIcon.vue'
import DemoGithubStarsLink from '@/components/demo/DemoGithubStarsLink.vue'
import DemoPageNumber from '@/components/demo/DemoPageNumber.vue'
import DemoRecentFiles from '@/components/demo/DemoRecentFiles.vue'
import DemoViewerSearch from '@/components/demo/DemoViewerSearch.vue'
import DemoWelcomeCard from '@/components/demo/DemoWelcomeCard.vue'
import type { DemoWelcomeSample } from '@/components/demo/DemoWelcomeCard.vue'
import samplePreviews from '@/data/demoSamplePreviews.json'
import {
  demoSampleParamFor,
  readDemoSampleParam,
  resolveDemoSampleParam,
  syncDemoSampleParam
} from '@/composables/useDemoSampleLink'
import { demoWelcomeCopy, shouldShowDemoWelcome } from '@/composables/useDemoWelcome'
import DemoViewerSettingsPanel from '@/components/demo/DemoViewerSettingsPanel.vue'
import { useDemoCopy } from '@/composables/useDemoCopy'
import { useDemoIntegrationSnippet } from '@/composables/useDemoIntegrationSnippet'
import { resolveDemoFileCapsuleMergeBounds, useDemoFileCapsuleMotion } from '@/composables/useDemoFileCapsuleMotion'
import { useDemoFileTypes } from '@/composables/useDemoFileTypes'
import { useDemoFloatingPanels } from '@/composables/useDemoFloatingPanels'
import { useDemoLocaleSwitcher } from '@/composables/useDemoLocaleSwitcher'
import { useDemoPreferences } from '@/composables/useDemoPreferences'
import { useDemoRecentFiles } from '@/composables/useDemoRecentFiles'
import { useDemoUrlField } from '@/composables/useDemoUrlField'
import {
  isSameSampleUrl,
  normalizeDemoUrl,
  sampleUrlKey,
  useDemoSamples
} from '@/composables/useDemoSamples'
import {
  resolveDemoFormatSettingsSection,
  useDemoViewerSettings
} from '@/composables/useDemoViewerSettings'
import { useDemoViewerOperations } from '@/composables/useDemoViewerOperations'
import { useDemoViewerOptions } from '@/composables/useDemoViewerOptions'
import type { DemoFormatSettingsSection } from '@/composables/useDemoViewerSettings'
import type { DemoLocale } from '@/composables/useDemoCopy'
import type { DemoSourcePanelAnchor } from '@/composables/useDemoFloatingPanels'
import type { DemoRecentFile } from '@/composables/useDemoRecentFiles'
import { PRODUCT_INTRO_SAMPLE_URL, type DemoPresetFile } from '@/data/demoSamples'
import { formatFileViewerDateTime } from '@file-viewer/core'
import type {
  FileViewerFileRef as FileRef,
  FileViewerFitMode,
  FileViewerLifecycleContext,
  FileViewerOptions,
  FileViewerPublicApi as FileViewerExpose
} from '@file-viewer/core'
import brandLogo from '@/assets/logo.png'

/**
 * Product-demo page controller.
 *
 * Domain-heavy work lives in composables and data modules. This file is kept
 * as the composition root because it alone knows how desktop panels, mobile
 * sheets and the renderer surface coordinate. When adding a feature, prefer:
 *
 * - `data/` for static catalogs and presentation metadata;
 * - `composables/` for state machines, persistence and viewer API adapters;
 * - `components/demo/` for independently styled visual regions;
 * - this file only for cross-region orchestration and page-level accessibility.
 */
const demoFileHandoff = createDemoFileHandoff()
const { extensionOf, fileNameOf, getFileIconMeta } = useDemoFileTypes()
const {
  recentFiles,
  hasRecentFiles,
  rememberUrl,
  rememberSample,
  rememberLocalFile,
  dismissRecentFile
} = useDemoRecentFiles()

// ── Entry mode and browser-shell preferences ───────────────────────────────
//
// An explicit URL is an integration entry, not a navigation action inside the
// product demo. Keep that contract synchronous so the full demo chrome never
// flashes before the standalone viewer mounts.
const immersiveMode = ref(demoFileHandoff.isImmersiveRequest)
const filename = ref('')
const file = ref<FileRef | undefined>()
const isMobileDemoViewport = () => window.matchMedia?.('(max-width: 720px)').matches ?? false
const recentPanelOpen = ref(false)
const wasMobileViewport = ref(isMobileDemoViewport())
const recentLocalReselectName = ref('')
const recentLocalFiles = new Map<string, File>()
// Preferences are browser-shell concerns. Keeping persistence and media-query
// subscriptions outside this component lets the page focus on UI orchestration.
const {
  locale: demoLocale,
  density: demoDensity,
  theme: demoTheme,
  resolvedTheme: resolvedDemoTheme,
  setLocale: persistDemoLocale,
  setTheme: persistDemoTheme,
  toggleTheme: toggleStoredDemoTheme
} = useDemoPreferences({
  onSystemThemeChange: () => syncDemoDocumentChrome()
})
const officialSiteUrl = computed(() => demoLocale.value.startsWith('zh') ? 'https://file-viewer.app/' : 'https://file-viewer.app/en/')
const { copy: demoCopy, getCopy: getDemoCopy } = useDemoCopy(demoLocale)
const {
  localeOptions: demoLocaleOptions, menuOpen: localeMenuOpen,
  switcherRef: localeSwitcherRef, triggerButtonRef: localeTriggerButtonRef,
  menuRef: localeMenuRef, triggerTitle: localeTriggerTitle,
  closeMenu: closeLocaleMenu, openMenu: openLocaleMenu, toggleMenu: toggleLocaleMenu,
  selectLocale: selectDemoLocale, handleMenuKeydown: handleLocaleMenuKeydown, handleFocusOut: handleLocaleSwitcherFocusOut
} = useDemoLocaleSwitcher({
  locale: demoLocale, getLanguageLabel: () => demoCopy.value.language,
  beforeOpen: () => {
    closeDesktopTransientUi('locale')
    mobileControlsOpen.value = mobileActionsOpen.value = recentPanelOpen.value = false
  },
  onSelect: setDemoLocale
})
// `?sample=` is a shareable navigation inside the full demo shell. It is
// ignored for embed/`?url=` integrations and only resolves bundled samples.
const sampleParam = demoFileHandoff.isEmbedRequest || demoFileHandoff.initialUrl ? null : readDemoSampleParam()
const initialSampleUrl = resolveDemoSampleParam(sampleParam, demoLocale.value)
const url = ref(demoFileHandoff.isEmbedRequest && !demoFileHandoff.initialUrl
  ? ''
  : initialSampleUrl || PRODUCT_INTRO_SAMPLE_URL)
const { urlDraft, urlFieldInvalid, resolvedUrlDraft, submitUrlDraft } = useDemoUrlField(url, openUrlPreview)
// Keep the document visible by default. The welcome card is available on
// request in the full demo, outside shared samples, embeds and URL handoffs.
const welcomeOpen = ref(!demoFileHandoff.isImmersiveRequest && !demoFileHandoff.isEmbedRequest && !demoFileHandoff.initialUrl && !initialSampleUrl && shouldShowDemoWelcome())
const welcomeSampleAliases = computed(() => demoLocale.value === 'en-US'
  ? ['dwg', 'word', 'xlsx', 'fox'] as const
  : ['dwg', 'pptx', 'xlsx', 'fox'] as const)
const welcomeCopy = computed(() => demoWelcomeCopy[demoLocale.value] ?? demoWelcomeCopy['en-US'])
const preview = ref('')

// ── Page overlays and responsive controls ──────────────────────────────────
//
// Page-level overlay state stays together because Escape, outside-click and
// responsive handoff rules must close or move several surfaces atomically.
const samplePickerOpen = ref(false)
const expandedSampleGroupIndex = ref<number | null>(0)
const samplePickerRef = ref<HTMLElement | null>(null)
const controlPanelRef = ref<HTMLElement | null>(null)
const settingsButtonRef = ref<HTMLButtonElement | null>(null)
const mobileMoreButtonRef = ref<HTMLButtonElement | null>(null)
const mobileActionsPanelRef = ref<HTMLElement | null>(null)
const morePanelRef = ref<InstanceType<typeof DemoDesktopMoreActions> | null>(null)
const fileIdentityButtonRef = ref<HTMLButtonElement | null>(null)
const topCapsuleNavigationRef = ref<HTMLElement | null>(null)
const linkTriggerButtonRef = ref<HTMLButtonElement | null>(null)
const uploadTriggerButtonRef = ref<HTMLButtonElement | null>(null)
const sampleRailButtonRef = ref<HTMLButtonElement | null>(null)
const watermarkEnabled = ref(false)
const desktopActionsOpen = ref(false)
const runtimeOptions = shallowRef<FileViewerOptions>({})
const mobileControlsOpen = ref(false)
const mobileActionsOpen = ref(false)
const {
  sourcePanelOpen: desktopSourcePanelOpen,
  sourcePanelMode: desktopSourceMode,
  sourcePanelAnchor,
  sourcePanelStyle,
  openSourcePanel,
  closeSourcePanel,
  toggleSourcePanel,
  updatePosition: updateDesktopSourcePanelPosition
} = useDemoFloatingPanels({
  linkTrigger: linkTriggerButtonRef,
  uploadTrigger: uploadTriggerButtonRef,
  samplesTrigger: sampleRailButtonRef,
  fileTrigger: fileIdentityButtonRef
})
const snippetDialogOpen = ref(false)
const snippetCloseRef = ref<HTMLButtonElement | null>(null)
const snippetDialogRef = ref<HTMLElement | null>(null)

const fileViewerRef = ref<FileViewerExpose | null>(null)

async function applyDemoDensity(density: typeof demoDensity.value) {
  if (demoDensity.value === density) return
  demoDensity.value = density
  await nextTick()
  resetFileCapsuleMotion()
}

// ── Settings and final File Viewer options ─────────────────────────────────
//
// Settings owns draft/apply/remount behavior. The page supplies the few effects
// that belong to the surrounding shell rather than to File Viewer itself.
const {
  settingsPanelOpen,
  settingsActiveTab,
  settingsFormatSection,
  appliedViewerSettings,
  settingsDraft,
  viewerRevision,
  settingsNoticeVisible,
  settingsApplying,
  settingsApplyError,
  openSettingsPanel: openViewerSettingsPanel,
  closeSettingsPanel: closeViewerSettingsPanel,
  resetSettingsDraft,
  clearPendingViewState,
  applySettings: applyViewerSettings,
  handleViewerLoadComplete: restoreSettingsAfterLoad,
  handleViewerLoadError: reportSettingsLoadError
} = useDemoViewerSettings({
  initialTheme: demoTheme,
  initialDensity: demoDensity,
  fileViewerRef,
  hasActivePreview: () => Boolean(file.value || preview.value),
  currentFormatSection: () => currentSettingsFormatSection.value,
  applyTheme: nextTheme => {
    persistDemoTheme(nextTheme)
    syncDemoDocumentChrome()
  },
  applyDensity: applyDemoDensity,
  applyWatermark: nextWatermark => { watermarkEnabled.value = nextWatermark.watermarkEnabled },
  beforeApply: ({ next }) => {
    if (!next.searchEnabled && viewerSearchOpen.value) return closeViewerSearch()
  },
  onApplyError: async ({ previous }) => {
    persistDemoTheme(previous.theme)
    syncDemoDocumentChrome()
    watermarkEnabled.value = previous.watermarkEnabled
    await applyDemoDensity(previous.density)
  }
})
const fitMode = computed(() => appliedViewerSettings.value.fitMode)
const {
  viewerDensity,
  externalToolbar: visibleExternalToolbar,
  searchEnabled,
  viewerOptions
} = useDemoViewerOptions({
  previewType: () => previewType.value,
  runtimeOptions,
  locale: demoLocale,
  demoTheme,
  demoDensity,
  immersiveMode,
  currentFormatSection: () => currentSettingsFormatSection.value,
  settings: appliedViewerSettings,
  fitMode,
  watermarkEnabled
})

// ── Desktop file-capsule motion ────────────────────────────────────────────
//
// The merge animation depends on live DOM geometry and therefore remains a
// page concern; its timing/state machine is isolated in the composable.
const desktopFileCapsuleMotionQuery = window.matchMedia?.(
  '(min-width: 721px) and (hover: hover) and (pointer: fine)'
)
const visualViewportStyle = useDemoVisualViewport()
const reducedFileCapsuleMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)')
const resolveFileCapsuleMergeTarget = () => {
  const trigger = uploadTriggerButtonRef.value
  if (!trigger) return null
  const bounds = trigger.getBoundingClientRect()
  const style = window.getComputedStyle(trigger)
  const configuredWidth = Number.parseFloat(
    style.getPropertyValue('--demo-file-capsule-merged-width')
  )
  // The navigation stays centered while its first slot grows. Compensating by
  // half the width delta gives the file capsule its exact resting rect before
  // the capsule morph starts, avoiding a final lateral jump.
  const transform = style.transform === 'none' ? null : new DOMMatrixReadOnly(style.transform)
  return resolveDemoFileCapsuleMergeBounds(bounds, configuredWidth, {
    x: transform?.m41 || 0,
    y: transform?.m42 || 0
  })
}
const {
  state: fileCapsuleState,
  motionStyle: fileCapsuleMotionStyle,
  stableMerged: fileCapsuleMerged,
  actionLocked: fileCapsuleActionLocked,
  reset: resetFileCapsuleMotion,
  handlePointerEnter: handleFileCapsulePointerEnter,
  handlePointerLeave: handleFileCapsulePointerLeave,
  handleFocusIn: handleFileCapsuleFocusIn,
  handleFocusOut: handleFileCapsuleFocusOut
} = useDemoFileCapsuleMotion({
  enabled: () => Boolean(
    desktopFileCapsuleMotionQuery?.matches &&
    !immersiveMode.value
  ),
  reducedMotion: () => Boolean(reducedFileCapsuleMotionQuery?.matches),
  canMerge: () => !(
    desktopSourcePanelOpen.value ||
    settingsPanelOpen.value ||
    desktopActionsOpen.value ||
    viewerSearchOpen.value ||
    localeMenuOpen.value ||
    mobileControlsOpen.value ||
    mobileActionsOpen.value ||
    snippetDialogOpen.value
  ),
  resolveFileBounds: () => fileIdentityButtonRef.value?.getBoundingClientRect() || null,
  resolveTriggerBounds: () => topCapsuleNavigationRef.value?.getBoundingClientRect() || null,
  resolveMergeTarget: resolveFileCapsuleMergeTarget
})

// ── Recent files and localized presentation state ──────────────────────────
//
// Date formatting is derived from locale, while recent-file persistence and
// deduplication remain owned by useDemoRecentFiles.
const recentDisplayEntries = computed(() => (
  recentFiles.value.slice(0, 3).map(entry => ({
    ...entry,
    ...getFileIconMeta(entry.source === 'local' ? { name: entry.iconTarget } : entry.iconTarget),
    timeLabel: formatFileViewerDateTime(demoLocale.value, new Date(entry.timestamp), {
      hour: '2-digit', minute: '2-digit'
    }),
    timeIso: new Date(entry.timestamp).toISOString()
  }))
))
const recentFilesCopy = computed(() => ({
  title: demoCopy.value.recentOpened,
  close: demoCopy.value.closeRecent,
  open: demoCopy.value.openRecent,
  dismiss: demoCopy.value.dismissRecent
}))
const recentLocalReselectNotice = computed(() => {
  if (!recentLocalReselectName.value) {
    return ''
  }
  return demoCopy.value.reselectLocalFile.replace('{name}', recentLocalReselectName.value)
})
const demoThemeButtonTitle = computed(() => {
  return resolvedDemoTheme.value === 'dark'
    ? demoCopy.value.themeToLight
    : demoCopy.value.themeToDark
})

// Sample catalog data and URL identity rules are independent of panel layout.
const {
  sampleGroups,
  allPresetFiles,
  activePreset,
  activeSampleGroupIndex,
  uploadAccept
} = useDemoSamples({ locale: demoLocale, url, preview })

// The snippet reflects the currently active input path. Local files cannot be
// represented as a URL, so that branch demonstrates the `file` prop instead.
const { integrationSnippet, snippetCopied, copyIntegrationSnippet } = useDemoIntegrationSnippet({
  file, preview, url, locale: demoLocale
})

const activeIconMeta = computed(() => {
  return getFileIconMeta(activePreset.value?.url || url.value)
})

// ── Active document identity ───────────────────────────────────────────────
//
// Keep one canonical target for icons and format-specific settings. A local
// File wins over remote URLs; `preview` wins over the editable URL field.
const currentFileTarget = computed(() => {
  if (file.value && filename.value) {
    return { name: filename.value }
  }
  return preview.value || url.value || displayName.value
})

const currentIconMeta = computed(() => getFileIconMeta(currentFileTarget.value))
const officeDemo = useOfficePreviewHandoff({
  file, preview, viewerRevision, filename, currentFileTarget, locale: demoLocale, theme: resolvedDemoTheme
})

function handleViewerLoadComplete(context: FileViewerLifecycleContext) {
  officeDemo.loadComplete(context)
  return restoreSettingsAfterLoad()
}

function handleViewerLoadError(error: unknown) {
  officeDemo.loadError()
  reportSettingsLoadError(error)
}

const fileSamplesOpen = computed(() => (
  wasMobileViewport.value
    ? mobileControlsOpen.value && desktopSourceMode.value === 'samples'
    : desktopSourcePanelOpen.value && desktopSourceMode.value === 'samples' && sourcePanelAnchor.value === 'file'
))

const currentSettingsFormatSection = computed<Exclude<DemoFormatSettingsSection, 'current'>>(() => {
  return resolveDemoFormatSettingsSection(currentFileTarget.value)
})

const desktopSourcePanelTitle = computed(() => {
  if (desktopSourceMode.value === 'upload') {
    return demoCopy.value.uploadPanelTitle
  }
  if (desktopSourceMode.value === 'samples') {
    return demoCopy.value.samplesPanelTitle
  }
  return demoCopy.value.linkPanelTitle
})

const desktopSourcePanelHint = computed(() => {
  return desktopSourceMode.value === 'upload'
    ? demoCopy.value.uploadPanelHint
    : demoCopy.value.linkPanelHint
})

const displayName = computed(() => {
  if (file.value && filename.value) {
    return filename.value
  }
  if (preview.value) {
    return fileNameOf(preview.value) || preview.value
  }
  return activePreset.value?.name || demoCopy.value.unselected
})

const displayPath = computed(() => {
  if (file.value && filename.value) {
    return filename.value
  }
  return preview.value || url.value || ''
})

const previewType = computed(() => {
  const ext = extensionOf(currentFileTarget.value)
  if (!ext) {
    return demoCopy.value.auto
  }
  return ext.toUpperCase()
})

const fileIdentityAriaLabel = computed(() => (
  `${displayName.value}, ${previewType.value}, ${demoCopy.value.openSamples}`
))

// A file change invalidates the old capsule geometry even when the URL changes
// without changing the surrounding responsive breakpoint.
// Existing toolbar actions take over from the guide instead of opening behind it.
watch([desktopSourcePanelOpen, desktopActionsOpen, settingsPanelOpen, mobileControlsOpen, mobileActionsOpen], (panels) => {
  if (panels.some(Boolean)) closeWelcome()
})

watch(currentFileTarget, (nextTarget, previousTarget) => {
  if (nextTarget !== previousTarget) {
    resetFileCapsuleMotion()
  }
})

// ── Renderer operation adapter ─────────────────────────────────────────────
//
const fitModeOptions = computed<Array<{ value: FileViewerFitMode | 'default'; label: string }>>(() => [
  { value: 'default', label: demoCopy.value.fitDefault },
  { value: 'auto', label: demoCopy.value.fitAuto },
  { value: 'contain', label: demoCopy.value.fitContain },
  { value: 'width', label: demoCopy.value.fitWidth },
  { value: 'height', label: demoCopy.value.fitHeight },
  { value: 'cover', label: demoCopy.value.fitCover },
  { value: 'actual', label: demoCopy.value.fitActual },
  { value: 'scale-down', label: demoCopy.value.fitScaleDown }
])

// The demo toolbar is only an adapter. Search, zoom, printing and page
// state stay in one composable so every renderer follows the same lifecycle.
const {
  viewerSearchOpen,
  viewerSearchQuery,
  viewerSearchPanelRef,
  viewerSearchTriggerRef,
  viewerSearchCanNavigate,
  viewerAvailability,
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
  nextViewerSearch,
  previousViewerSearch,
  handleViewerAvailabilityChange,
  handleViewerLoadStart,
  handleViewerSearchChange,
  handleViewerZoomChange,
  handleViewerViewStateChange
} = useDemoViewerOperations({
  fileViewerRef,
  settings: appliedViewerSettings,
  fitMode,
  searchEnabled: () => searchEnabled.value,
  copy: demoCopy,
  previewType,
  hasActivePreview: () => Boolean(file.value || preview.value),
  isMobileViewport: isMobileDemoViewport,
  mobileMoreTrigger: mobileMoreButtonRef,
  beforeOpenSearch: () => {
    closeDesktopTransientUi('search')
    mobileControlsOpen.value = mobileActionsOpen.value = false
  },
  closeActionPanels: () => {
    desktopActionsOpen.value = false
    mobileActionsOpen.value = false
  },
  hideRecentPanel: () => {
    recentPanelOpen.value = false
  }
})

// ── Overlay focus, dismissal and keyboard ownership ────────────────────────
//
const isVisibleControl = (element: HTMLElement | null): element is HTMLElement => (
  Boolean(element && element.getClientRects().length)
)

// Focus helpers are centralized here so dialogs and popovers always return to
// the control that is actually visible at the current responsive breakpoint.
function focusActionsTrigger() {
  const trigger = isVisibleControl(settingsButtonRef.value)
    ? settingsButtonRef.value
    : mobileMoreButtonRef.value
  trigger?.focus()
}

function focusSourceTrigger(anchor = sourcePanelAnchor.value) {
  const trigger = anchor === 'file'
    ? fileIdentityButtonRef.value
    : anchor === 'upload'
      ? uploadTriggerButtonRef.value
      : anchor === 'samples'
        ? sampleRailButtonRef.value
        : linkTriggerButtonRef.value
  if (isVisibleControl(trigger)) {
    trigger.focus()
  }
}

function focusSourcePanel(mode = desktopSourceMode.value) {
  const selector = mode === 'link'
    ? '#preview-url'
    : mode === 'upload'
      ? '.desktop-upload-dropzone input'
      : '.sample-card.active, .sample-group-header'
  controlPanelRef.value?.querySelector<HTMLElement>(selector)?.focus()
}

function closeDesktopSourcePanel(returnFocus = false) {
  const previousAnchor = sourcePanelAnchor.value
  closeSourcePanel()
  samplePickerOpen.value = false
  if (returnFocus) {
    void nextTick(() => focusSourceTrigger(previousAnchor))
  }
}

function closeSettingsPanel(returnFocus = false) {
  if (!settingsPanelOpen.value || settingsApplying.value) {
    return
  }
  closeViewerSettingsPanel()
  if (returnFocus) {
    void nextTick(focusActionsTrigger)
  }
}

function closeDesktopTransientUi(except?: 'source' | 'settings' | 'search' | 'more' | 'locale') {
  // Desktop surfaces are mutually exclusive. `except` lets the destination
  // remain open while every competing surface closes in the same tick.
  if (except !== 'source') {
    closeDesktopSourcePanel()
  }
  if (except !== 'settings') {
    closeSettingsPanel()
  }
  if (except !== 'more') {
    desktopActionsOpen.value = false
  }
  if (except !== 'search' && viewerSearchOpen.value) {
    void closeViewerSearch()
  }
  if (except !== 'locale') {
    closeLocaleMenu()
  }
}

async function toggleSettingsPanel() {
  // Opening settings snapshots live shell state into a draft. Applying is the
  // only path that may remount the renderer and restore its view state.
  if (settingsPanelOpen.value) {
    closeSettingsPanel(true)
    return
  }
  closeDesktopTransientUi('settings')
  mobileControlsOpen.value = false
  mobileActionsOpen.value = false
  recentPanelOpen.value = false
  openViewerSettingsPanel({
    theme: demoTheme.value,
    density: viewerDensity.value,
    watermarkEnabled: watermarkEnabled.value
  })
  await nextTick()
  controlPanelRef.value?.querySelector<HTMLElement>('.settings-tabs [aria-selected="true"]')?.focus()
}

async function applySettingsAndRestoreFocus() {
  const result = await applyViewerSettings()
  if (result) {
    await nextTick()
    focusActionsTrigger()
  }
}

function selectFitMode(event: Event) {
  const value = (event.target as HTMLSelectElement).value as typeof fitMode.value
  void applyViewerSettings({ fitMode: value })
}

// ── Integration snippet dialog and clipboard fallback ──────────────────────
//
// Clipboard access can stall or be denied in embedded/private contexts. The
// hidden textarea fallback keeps this demo action deterministic without
// weakening browser permissions.
async function openSnippetDialog() {
  closeDesktopTransientUi()
  mobileActionsOpen.value = false
  snippetDialogOpen.value = true
  await nextTick()
  snippetCloseRef.value?.focus()
}

function closeSnippetDialog() {
  if (!snippetDialogOpen.value) {
    return
  }
  snippetDialogOpen.value = false
  void nextTick(focusActionsTrigger)
}

async function toggleDesktopActions() {
  // The fan owns item navigation and returns focus to the visible trigger on close.
  if (!desktopActionsOpen.value) {
    closeDesktopTransientUi('more')
  }
  desktopActionsOpen.value = !desktopActionsOpen.value
  if (!desktopActionsOpen.value) {
    await nextTick()
    focusActionsTrigger()
    return
  }
  await nextTick()
  morePanelRef.value?.focusFirst()
}

const desktopMoreActions = {
  'print-direct': printDirect,
  'print-mask': printWithMask,
  'export-html': () => triggerViewerAction('exportHtml'),
  watermark: toggleWatermark,
  'reset-zoom': () => triggerViewerAction('resetZoom'),
  integration: openSnippetDialog,
  settings: toggleSettingsPanel
}

function selectDesktopMoreAction(action: keyof typeof desktopMoreActions) {
  void desktopMoreActions[action]()
  if (action !== 'integration' && action !== 'settings') void nextTick(focusActionsTrigger)
}

async function openDesktopSourcePanel(
  mode: 'link' | 'upload' | 'samples' = 'link',
  anchor: DemoSourcePanelAnchor = mode
) {
  // Desktop source panels are anchored popovers. Sample mode additionally
  // restores the active group so a large catalog never opens at a random spot.
  if (mode === 'upload') {
    recentLocalReselectName.value = ''
  }
  closeDesktopTransientUi('source')
  mobileActionsOpen.value = false
  await openSourcePanel(mode, anchor)

  if (mode === 'samples') {
    samplePickerOpen.value = true
    expandedSampleGroupIndex.value = activeSampleGroupIndex.value >= 0 ? activeSampleGroupIndex.value : 0
    await nextTick()
    focusSourcePanel(mode)
    return
  }

  samplePickerOpen.value = false
  await nextTick()
  focusSourcePanel(mode)
}

async function toggleDesktopSourcePanel(
  mode: 'link' | 'upload' | 'samples',
  anchor: DemoSourcePanelAnchor = mode
) {
  if (mode === 'upload') {
    recentLocalReselectName.value = ''
  }
  closeDesktopTransientUi('source')
  mobileActionsOpen.value = false
  const opened = await toggleSourcePanel(mode, anchor)
  samplePickerOpen.value = opened && mode === 'samples'
  if (samplePickerOpen.value) {
    expandedSampleGroupIndex.value = activeSampleGroupIndex.value >= 0 ? activeSampleGroupIndex.value : 0
    await nextTick()
    focusSourcePanel(mode)
  } else if (opened) {
    await nextTick()
    focusSourcePanel(mode)
  } else {
    focusSourceTrigger(anchor)
  }
}

// ── Mobile source sheet and single More menu ───────────────────────────────
//
async function openMobileControls(
  mode: 'link' | 'upload' | 'samples' = 'link',
  anchor: DemoSourcePanelAnchor = mode
) {
  // Mobile reuses source-panel content but clears desktop positioning. Only
  // the document viewport keeps scrolling while this bottom sheet is open.
  if (mode === 'upload') {
    recentLocalReselectName.value = ''
  }
  closeDesktopTransientUi()
  desktopSourceMode.value = mode
  sourcePanelAnchor.value = anchor
  sourcePanelStyle.value = {}
  mobileControlsOpen.value = true
  mobileActionsOpen.value = false
  recentPanelOpen.value = false
  if (mode === 'samples') {
    samplePickerOpen.value = true
    expandedSampleGroupIndex.value = activeSampleGroupIndex.value >= 0 ? activeSampleGroupIndex.value : 0
    await nextTick()
    focusSourcePanel(mode)
    return
  }
  samplePickerOpen.value = false
  await nextTick()
  focusSourcePanel(mode)
}

function closeMobileControls() {
  mobileControlsOpen.value = false
  samplePickerOpen.value = false
}

async function toggleMobileActions() {
  mobileActionsOpen.value = !mobileActionsOpen.value
  if (mobileActionsOpen.value) {
    mobileControlsOpen.value = false
    recentPanelOpen.value = false
    await nextTick()
    mobileActionsPanelRef.value?.querySelector<HTMLElement>(
      '.mobile-action-source-grid button:not([disabled]), select'
    )?.focus()
  } else {
    await nextTick()
    mobileMoreButtonRef.value?.focus()
  }
}

async function toggleFileSamples() {
  // The filename capsule is the shared sample entry: anchored popover on
  // desktop, bottom sheet on mobile.
  if (isMobileDemoViewport()) {
    if (mobileControlsOpen.value && desktopSourceMode.value === 'samples') {
      closeMobileControls()
      return
    }
    await openMobileControls('samples', 'file')
    return
  }
  await toggleDesktopSourcePanel('samples', 'file')
}

function toggleWatermark() {
  watermarkEnabled.value = !watermarkEnabled.value
  appliedViewerSettings.value = {
    ...appliedViewerSettings.value,
    watermarkEnabled: watermarkEnabled.value
  }
  desktopActionsOpen.value = false
  mobileActionsOpen.value = false
}

// ── External handoff and component lifecycle ───────────────────────────────
//
// Component integrations can hand off a File, URL and runtime options without
// reloading the page. Receiving a handoff always switches to immersive mode.
const stopDemoFileHandoff = demoFileHandoff.listen((body, target, options) => {
  immersiveMode.value = true
  runtimeOptions.value = options || {}
  samplePickerOpen.value = false
  settingsPanelOpen.value = false
  if (body || target) {
    clearPendingViewState()
  }
  if (body) {
    filename.value = body.name || ''
    file.value = body
  }
  if (target) {
    const normalizedTarget = normalizeDemoUrl(target)
    url.value = normalizedTarget
    preview.value = normalizedTarget
  }
})

// Document chrome is deliberately synchronized in one place. Renderer theme
// options are composed separately by useDemoViewerOptions.
function syncDemoDocumentChrome(nextLocale = demoLocale.value) {
  document.documentElement.lang = nextLocale
  document.documentElement.dataset.demoTheme = resolvedDemoTheme.value
  document.title = getDemoCopy(nextLocale).pageTitle
}
watch(demoLocale, () => syncDemoDocumentChrome())

onMounted(() => {
  // Global listeners exist only for page-level coordination. Renderer event
  // listeners are declared directly on <file-viewer> in the template.
  syncDemoDocumentChrome()
  document.addEventListener('pointerdown', handleDocumentPointerDown)
  document.addEventListener('keydown', handleDocumentKeydown)
  window.addEventListener('resize', handleWindowResize)
  desktopFileCapsuleMotionQuery?.addEventListener?.('change', handleFileCapsuleMotionPreferenceChange)
  reducedFileCapsuleMotionQuery?.addEventListener?.('change', handleFileCapsuleMotionPreferenceChange)
  if (url.value || !immersiveMode.value) {
    openUrlPreview(url.value, initialSampleUrl ? 'sample' : 'auto')
  }
})

onBeforeUnmount(() => {
  // Mirror every global subscription and discard memory-only File handles.
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  document.removeEventListener('keydown', handleDocumentKeydown)
  window.removeEventListener('resize', handleWindowResize)
  desktopFileCapsuleMotionQuery?.removeEventListener?.('change', handleFileCapsuleMotionPreferenceChange)
  reducedFileCapsuleMotionQuery?.removeEventListener?.('change', handleFileCapsuleMotionPreferenceChange)
  stopDemoFileHandoff()
  officeDemo.dispose()
  recentLocalFiles.clear()
})

type DemoRemoteRecentSource = 'auto' | 'url' | 'sample'

// ── Remote URL, local File and recent-history flows ────────────────────────
//
// Recent entries are product-shell history, not part of immersive integrations.
// Local File objects remain memory-only because browser storage cannot safely
// persist their permissions or contents.
function rememberRemotePreview(normalizedUrl: string, source: DemoRemoteRecentSource) {
  if (immersiveMode.value || !normalizedUrl) {
    return
  }
  const matchedSample = allPresetFiles.find(item => isSameSampleUrl(item.url, normalizedUrl))
  const input = {
    name: fileNameOf(normalizedUrl) || normalizedUrl,
    url: normalizedUrl,
    type: extensionOf(normalizedUrl),
    iconTarget: normalizedUrl
  }
  if (source === 'sample' || (source === 'auto' && matchedSample)) {
    rememberSample(input)
    return
  }
  rememberUrl(input)
}

function openUrlPreview(nextUrl = url.value, recentSource: DemoRemoteRecentSource = 'auto') {
  // One transition resets renderer view/search state and closes all source
  // surfaces before the new URL becomes observable by <file-viewer>.
  const normalizedUrl = normalizeDemoUrl(nextUrl)
  clearPendingViewState()
  file.value = undefined
  recentLocalReselectName.value = ''
  resetViewerSearch()
  url.value = normalizedUrl
  preview.value = normalizedUrl
  samplePickerOpen.value = false
  desktopSourcePanelOpen.value = false
  mobileControlsOpen.value = false
  mobileActionsOpen.value = false
  rememberRemotePreview(normalizedUrl, recentSource)
  if (!immersiveMode.value) {
    // Explicit sample picks become shareable `?sample=` links; anything else
    // (typed URLs, the locale default) removes a stale parameter.
    syncDemoSampleParam(recentSource === 'sample' ? demoSampleParamFor(normalizedUrl, demoLocale.value) : undefined, demoLocale.value)
  }
}

function setDemoLocale(nextLocale: DemoLocale) {
  // Locale changes preserve every chosen document, including the default sample.
  if (demoLocale.value === nextLocale) {
    persistDemoLocale(nextLocale)
    return
  }
  const selectedSample = resolveDemoSampleParam(readDemoSampleParam(), demoLocale.value)
  persistDemoLocale(nextLocale)
  syncDemoDocumentChrome(nextLocale)
  if (!file.value && selectedSample) {
    syncDemoSampleParam(demoSampleParamFor(url.value || preview.value, nextLocale), nextLocale)
    return
  }
}

function handleFileCapsuleMotionPreferenceChange() {
  resetFileCapsuleMotion()
}

function toggleDemoTheme() {
  // Shell and renderer settings are updated together so no light/dark frame
  // can appear between the surrounding UI and the document surface.
  const nextTheme = toggleStoredDemoTheme()
  appliedViewerSettings.value = {
    ...appliedViewerSettings.value,
    theme: nextTheme
  }
  syncDemoDocumentChrome()
}

function activateLocalFile(value: File) {
  // File objects are assigned directly to the viewer and cached only for this
  // page lifetime; recent-file metadata remains serializable.
  clearPendingViewState()
  closeWelcome()
  if (!immersiveMode.value) {
    syncDemoSampleParam(undefined)
  }
  samplePickerOpen.value = false
  desktopSourcePanelOpen.value = false
  mobileControlsOpen.value = false
  mobileActionsOpen.value = false
  recentLocalReselectName.value = ''
  resetViewerSearch()
  filename.value = value.name
  file.value = value
  const recent = rememberLocalFile(value, { iconTarget: value.name })
  if (recent) {
    recentLocalFiles.set(recent.id, value)
  }
  pruneRecentLocalFiles()
}

function pruneRecentLocalFiles() {
  const retainedIds = new Set(recentFiles.value.filter(entry => entry.source === 'local').map(entry => entry.id))
  for (const id of recentLocalFiles.keys()) {
    if (!retainedIds.has(id)) {
      recentLocalFiles.delete(id)
    }
  }
}

async function handleChange(e: Event) {
  const target = e.target as HTMLInputElement
  const value = target.files?.item(0)
  if (!value) {
    return
  }
  activateLocalFile(value)
  target.value = ''
}

async function openRecentFile(entry: DemoRecentFile) {
  // Remote history can reopen immediately. A local entry needs the in-memory
  // File handle or asks the user to reselect it after a reload.
  if (entry.source !== 'local') {
    if (entry.url) {
      openUrlPreview(entry.url, entry.source)
    }
    return
  }

  const runtimeFile = recentLocalFiles.get(entry.id)
  if (runtimeFile) {
    activateLocalFile(runtimeFile)
    return
  }

  recentPanelOpen.value = false
  if (isMobileDemoViewport()) {
    await openMobileControls('upload')
  } else {
    await openDesktopSourcePanel('upload', 'upload')
  }
  recentLocalReselectName.value = entry.name
}

function dismissRecentFileEntry(id: string) {
  dismissRecentFile(id)
  pruneRecentLocalFiles()
}

async function toggleSamplePicker() {
  samplePickerOpen.value = !samplePickerOpen.value
  if (samplePickerOpen.value) {
    expandedSampleGroupIndex.value = activeSampleGroupIndex.value >= 0 ? activeSampleGroupIndex.value : 0
  }
}

// ── Sample catalog interaction ─────────────────────────────────────────────
//
function toggleSampleGroup(index: number) {
  expandedSampleGroupIndex.value = expandedSampleGroupIndex.value === index ? null : index
}

const welcomeSamples = computed<DemoWelcomeSample[]>(() => welcomeSampleAliases.value.flatMap(alias => {
  const sampleUrl = resolveDemoSampleParam(alias, demoLocale.value)
  if (!sampleUrl) {
    return []
  }
  const normalizedUrl = normalizeDemoUrl(sampleUrl)
  const thumbnail = samplePreviews.previews.find(entry => entry.sources.includes(sampleUrlKey(normalizedUrl)))
  const kind = ({ dwg: 'drawing', word: 'document', pptx: 'presentation', xlsx: 'workbook', fox: 'model' } as const)[alias]
  const item = sampleGroups.value.flatMap(group => group.items).find(entry => isSameSampleUrl(entry.url, normalizedUrl))
  return [{
    url: normalizedUrl,
    name: item?.name || fileNameOf(normalizedUrl) || normalizedUrl,
    filename: fileNameOf(normalizedUrl) || normalizedUrl,
    kind,
    preview: thumbnail?.path,
    bytes: thumbnail?.sourceBytes,
    attribution: thumbnail?.attribution,
    ...getFileIconMeta(normalizedUrl)
  }]
}))

function closeWelcome() {
  if (!welcomeOpen.value) {
    return
  }
  welcomeOpen.value = false
}

function openWelcomeSample(sampleUrl: string) {
  closeWelcome()
  selectPreset(sampleUrl)
}

function openWelcomeFile(value: File) {
  closeWelcome()
  activateLocalFile(value)
}

function selectPreset(nextUrl: string) {
  // Selecting a sample is the same preview transition as entering a URL, with
  // the additional source tag used for recent-history presentation.
  const normalizedUrl = normalizeDemoUrl(nextUrl)
  const nextGroupIndex = sampleGroups.value.findIndex(group => group.items.some(item => isSameSampleUrl(item.url, normalizedUrl)))
  url.value = normalizedUrl
  expandedSampleGroupIndex.value = nextGroupIndex >= 0 ? nextGroupIndex : expandedSampleGroupIndex.value
  samplePickerOpen.value = false
  desktopSourcePanelOpen.value = false
  mobileControlsOpen.value = false
  mobileActionsOpen.value = false
  openUrlPreview(normalizedUrl, 'sample')
}

function isActivePreset(item: DemoPresetFile) {
  return !file.value && isSameSampleUrl(url.value, item.url)
}

function handleDocumentPointerDown(event: PointerEvent) {
  // Ignore clicks owned by active controls/dialogs. Everything else acts as an
  // outside click and closes transient surfaces without touching the viewer.
  if (
    !samplePickerOpen.value &&
    !desktopSourcePanelOpen.value &&
    !settingsPanelOpen.value &&
    !desktopActionsOpen.value &&
    !viewerSearchOpen.value &&
    !localeMenuOpen.value &&
    !mobileActionsOpen.value
  ) {
    return
  }
  const target = event.target
  if (
    target instanceof Element &&
    target.closest('.viewer-file-identity, .viewer-locale-switch, .immersive-more-menu, .viewer-search-popover, .mobile-action-dock')
  ) {
    return
  }
  if (
    target instanceof Node &&
    controlPanelRef.value?.contains(target)
  ) {
    return
  }
  if (target instanceof Node && samplePickerRef.value?.contains(target)) {
    return
  }
  closeDesktopSourcePanel()
  closeSettingsPanel()
  desktopActionsOpen.value = false
  localeMenuOpen.value = false
  mobileActionsOpen.value = false
  if (viewerSearchOpen.value) {
    void closeViewerSearch()
  }
}

// Global keyboard handling is intentionally limited to cross-panel behavior.
// Renderer-specific shortcuts stay inside core/renderers.
function handleDocumentKeydown(event: KeyboardEvent) {
  const key = event.key.toLowerCase()
  if (snippetDialogOpen.value) {
    if (event.key === 'Escape') {
      event.preventDefault()
      closeSnippetDialog()
      return
    }
    if (event.key === 'Tab') {
      const focusable = Array.from(snippetDialogRef.value?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') || [])
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first && last) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last && first) {
        event.preventDefault()
        first.focus()
      }
    }
    return
  }
  if ((event.metaKey || event.ctrlKey) && !event.altKey && key === 'f' && searchEnabled.value) {
    event.preventDefault()
    event.stopPropagation()
    if (viewerSearchOpen.value) {
      void closeViewerSearch(true)
      return
    }
    void openViewerSearch()
    return
  }

  const shellOverlayOpen = localeMenuOpen.value || settingsPanelOpen.value || desktopActionsOpen.value ||
    desktopSourcePanelOpen.value || mobileControlsOpen.value || mobileActionsOpen.value || viewerSearchOpen.value
  if (event.key === 'Escape' && shellOverlayOpen) {
    event.preventDefault()
    if (localeMenuOpen.value) {
      closeLocaleMenu(true)
      return
    }
    if (settingsPanelOpen.value) {
      closeSettingsPanel(true)
      return
    }
    if (desktopActionsOpen.value) {
      desktopActionsOpen.value = false
      void nextTick(focusActionsTrigger)
      return
    }
    if (desktopSourcePanelOpen.value) {
      closeDesktopSourcePanel(true)
      return
    }
    if (mobileControlsOpen.value) {
      closeMobileControls()
      return
    }
    if (mobileActionsOpen.value) {
      mobileActionsOpen.value = false
      void nextTick(focusActionsTrigger)
      return
    }
    if (viewerSearchOpen.value) {
      void closeViewerSearch(true)
    }
  }
}

function handleWindowResize() {
  // When crossing the mobile breakpoint, migrate the active source surface
  // instead of discarding the user's current link/upload/sample context.
  const mobile = isMobileDemoViewport()
  resetFileCapsuleMotion()
  if (mobile !== wasMobileViewport.value) {
    const sourceMode = desktopSourceMode.value
    const sourceAnchor = sourcePanelAnchor.value
    if (mobile && desktopSourcePanelOpen.value) {
      closeDesktopSourcePanel()
      void openMobileControls(sourceMode, sourceAnchor)
    } else if (!mobile && mobileControlsOpen.value) {
      closeMobileControls()
      void openDesktopSourcePanel(sourceMode, sourceAnchor)
    }
    if (mobile) {
      recentPanelOpen.value = false
      if (desktopActionsOpen.value) {
        desktopActionsOpen.value = false
        void nextTick(focusActionsTrigger)
      }
    }
    wasMobileViewport.value = mobile
  }
  if (desktopSourcePanelOpen.value) {
    void updateDesktopSourcePanelPosition()
  }
}

</script>

<template>
  <div
    class='demo-shell'
    :data-demo-density='viewerDensity'
    :data-demo-theme='resolvedDemoTheme'
    :data-demo-mode='immersiveMode ? "immersive" : "product"'
    :data-file-family='currentIconMeta.family'
    :data-file-capsule-state='fileCapsuleState'
    :style='[fileCapsuleMotionStyle, visualViewportStyle]'
    :class="{
      hidden: immersiveMode,
      'mobile-controls-open': mobileControlsOpen,
      'mobile-actions-open': mobileActionsOpen,
      'settings-overlay-open': settingsPanelOpen,
      'sample-picker-open': samplePickerOpen
    }"
  >
    <main class='workspace'>
      <!-- Full product shell: source controls, settings, viewer and responsive actions. -->
      <div v-if='!immersiveMode' class='layout-shell'>
        <!--
          Desktop top cluster. The navigation and file capsule are separate in
          the expanded state and share geometry during the merge animation.
        -->
        <div class='top-capsule-cluster'>
          <nav
            ref='topCapsuleNavigationRef'
            class='rail-navigation'
            :aria-label='demoCopy.previewActions'
            @pointerenter='handleFileCapsulePointerEnter'
            @pointerleave='handleFileCapsulePointerLeave'
            @focusin='handleFileCapsuleFocusIn'
            @focusout='handleFileCapsuleFocusOut'
          >
            <button
              ref='linkTriggerButtonRef'
              type='button'
              class='rail-nav-button rail-nav-button--link'
              :class='{ active: desktopSourcePanelOpen && desktopSourceMode === "link" }'
              :aria-label='demoCopy.openFromLink'
              :aria-pressed='desktopSourcePanelOpen && desktopSourceMode === "link"'
              @click='toggleDesktopSourcePanel("link")'
            >
              <DemoLineIcon name='link-2' :size='21' />
              <span>{{ demoCopy.pasteLink }}</span>
            </button>
            <button
              ref='uploadTriggerButtonRef'
              type='button'
              class='rail-nav-button rail-nav-button--upload'
              :class='{ active: desktopSourcePanelOpen && desktopSourceMode === "upload" }'
              :aria-hidden='fileCapsuleMerged || fileCapsuleActionLocked ? "true" : undefined'
              :aria-label='demoCopy.openFromDevice'
              :aria-pressed='desktopSourcePanelOpen && desktopSourceMode === "upload"'
              :tabindex='fileCapsuleMerged || fileCapsuleActionLocked ? -1 : undefined'
              @click='toggleDesktopSourcePanel("upload")'
            >
              <DemoLineIcon name='folder-open' :size='21' />
              <span>{{ demoCopy.openFile }}</span>
            </button>
            <button
              ref='sampleRailButtonRef'
              type='button'
              class='rail-nav-button rail-nav-button--samples'
              :class='{ active: desktopSourcePanelOpen && desktopSourceMode === "samples" }'
              :aria-label='demoCopy.openSamples'
              :aria-pressed='desktopSourcePanelOpen && desktopSourceMode === "samples"'
              @click='toggleDesktopSourcePanel("samples", "samples")'
            >
              <DemoLineIcon name='sparkles' :size='21' />
              <span>{{ demoCopy.samples }}</span>
            </button>
          </nav>

          <div class='viewer-toolbar'>
            <div
              class='viewer-file-identity'
              @pointerenter='handleFileCapsulePointerEnter'
              @pointerleave='handleFileCapsulePointerLeave'
              @focusin='handleFileCapsuleFocusIn'
              @focusout='handleFileCapsuleFocusOut'
            >
              <button
                ref='fileIdentityButtonRef'
                type='button'
                class='viewer-copy'
                :class='{ active: fileSamplesOpen }'
                aria-haspopup='dialog'
                :aria-expanded='fileSamplesOpen'
                :aria-label='fileIdentityAriaLabel'
                :tabindex='fileCapsuleActionLocked ? -1 : undefined'
                @click='toggleFileSamples'
              >
                <DemoFileTypeIcon class='viewer-current-file-icon' :meta='currentIconMeta' :size='32' />
                <span class='viewer-file-copy'>
                  <strong :title='displayName'>{{ displayName }}</strong>
                </span>
                <span class='viewer-type'>{{ previewType }}</span>
                <DemoLineIcon name='chevron-down' class='viewer-file-chevron' :size='17' aria-hidden='true' />
              </button>
            </div>
            <div class='viewer-path'>{{ displayPath }}</div>
          </div>
          </div>

        <!--
          Shared source/settings rail. CSS presents it as an anchored desktop
          popover or a mobile bottom sheet without duplicating its form state.
        -->
        <aside
          ref='controlPanelRef'
          class='control-panel'
          :class='{ "desktop-source-open": desktopSourcePanelOpen, "settings-open": settingsPanelOpen }'
          :data-source-mode='desktopSourceMode'
        >
          <a
            class='rail-brand'
            :href='officialSiteUrl'
            target='_blank'
            rel='noreferrer'
            :aria-label='demoCopy.openSiteAria'
          >
            <span class='brand-mark'>
              <img :src='brandLogo' alt='' />
            </span>
            <h1>File Viewer Demo</h1>
          </a>

          <Transition name='demo-panel' @before-leave="element => element.setAttribute('inert', '')">
            <div
              v-if='desktopSourcePanelOpen || mobileControlsOpen'
              class='panel-body'
              role='dialog'
              :aria-label='desktopSourcePanelTitle'
              :data-source-anchor='sourcePanelAnchor'
              :style='sourcePanelStyle'
            >
              <header class='source-panel-header'>
                <span>
                  <strong>{{ desktopSourcePanelTitle }}</strong>
                  <small v-if='desktopSourceMode !== "samples"'>{{ desktopSourcePanelHint }}</small>
                </span>
                <button
                  type='button'
                  class='demo-icon-button'
                  :aria-label='demoCopy.closePanel'
                  @click='mobileControlsOpen ? closeMobileControls() : closeDesktopSourcePanel(true)'
                >
                  <DemoLineIcon name='x' :size='17' />
                </button>
              </header>

              <!-- Remote URL mode: editable address plus the resolved path context. -->
              <template v-if='desktopSourceMode === "link"'>
                <form class='source-command source-command--focused' novalidate @submit.prevent='submitUrlDraft'>
                  <label class='field-label' for='preview-url'>{{ demoCopy.address }}</label>
                  <div class='source-command-row'>
                    <input
                      id='preview-url'
                      v-model='urlDraft'
                      class='compact-field demo-field'
                      type='url'
                      inputmode='url'
                      autocomplete='url'
                      :placeholder='demoCopy.addressPlaceholder'
                      :aria-invalid='urlFieldInvalid || undefined'
                      :aria-describedby='urlFieldInvalid ? "preview-url-error" : undefined'
                    />
                    <button type='submit' class='primary-button demo-button demo-button--primary'>
                      {{ demoCopy.preview }}
                    </button>
                  </div>
                  <p v-if='urlFieldInvalid' id='preview-url-error' class='source-command-error demo-field-error' role='alert'>
                    {{ demoCopy.invalidFileUrl }}
                  </p>
                </form>
                <div v-if='resolvedUrlDraft' class='source-context-row'>
                  <DemoLineIcon name='link-2' :size='17' />
                  <span>
                    <small>{{ demoCopy.filePath }}</small>
                    <strong :title='resolvedUrlDraft'>{{ resolvedUrlDraft }}</strong>
                  </span>
                </div>
              </template>

              <!-- Local mode: the File object is passed directly and never uploaded. -->
              <template v-else-if='desktopSourceMode === "upload"'>
                <label class='desktop-upload-dropzone'>
                  <input type='file' :accept='uploadAccept' @change='handleChange' />
                  <span class='desktop-upload-icon'>
                    <DemoLineIcon name='upload' :size='23' />
                  </span>
                  <strong>{{ demoCopy.chooseFile }}</strong>
                  <small role='status'>{{ recentLocalReselectNotice || demoCopy.uploadPanelHint }}</small>
                  <em>{{ filename || demoCopy.openLocal }}</em>
                </label>
              </template>

              <!-- Sample mode: one expanded group keeps the large catalog compact. -->
              <template v-else>
                <div ref='samplePickerRef' class='sample-picker' :class='{ open: samplePickerOpen }'>
                  <button
                    type='button'
                    class='sample-trigger'
                    aria-controls='sample-menu'
                    :aria-expanded="samplePickerOpen ? 'true' : 'false'"
                    @click='toggleSamplePicker'
                  >
                    <DemoFileTypeIcon :meta='activeIconMeta' :size='44' />
                    <span class='sample-trigger-copy'>
                      <span>{{ demoCopy.sampleFile }}</span>
                      <strong>{{ activePreset?.name || fileNameOf(url) }}</strong>
                      <em>{{ activePreset ? fileNameOf(activePreset.url) : url }}</em>
                    </span>
                    <span class='sample-trigger-action'>{{ samplePickerOpen ? demoCopy.collapse : demoCopy.open }}</span>
                  </button>

                  <div
                    v-if='samplePickerOpen'
                    id='sample-menu'
                    class='sample-menu'
                  >
                    <section
                      v-for='(group, groupIndex) in sampleGroups'
                      :key='group.title'
                      class='sample-group'
                      :class="{ 'sample-group--open': expandedSampleGroupIndex === groupIndex }"
                      :data-family='group.family'
                    >
                      <button
                        type='button'
                        class='sample-group-header'
                        :aria-expanded="expandedSampleGroupIndex === groupIndex ? 'true' : 'false'"
                        :aria-controls='`sample-group-panel-${groupIndex}`'
                        @click='toggleSampleGroup(groupIndex)'
                      >
                        <span class='sample-group-title'>{{ group.title }}</span>
                        <em>{{ group.description }}</em>
                        <strong>{{ group.items.length }}</strong>
                        <i aria-hidden='true' />
                      </button>
                      <div
                        v-if='expandedSampleGroupIndex === groupIndex'
                        :id='`sample-group-panel-${groupIndex}`'
                        class='sample-group-grid'
                      >
                        <button
                          v-for='item in group.items'
                          :key='item.url'
                          type='button'
                          class='sample-card'
                          :class='{ active: isActivePreset(item) }'
                          :aria-current='isActivePreset(item) ? "true" : undefined'
                          @click='selectPreset(item.url)'
                        >
                          <DemoFileTypeIcon :meta='getFileIconMeta(item.url)' :size='36' />
                          <span class='sample-card-copy'>
                            <strong>{{ item.name }}</strong>
                            <span>{{ fileNameOf(item.url) }}</span>
                          </span>
                        </button>
                      </div>
                    </section>
                  </div>
                </div>
              </template>
            </div>
          </Transition>

          <!-- Settings are draft-based; renderer-affecting changes apply atomically. -->
          <Transition name='demo-panel' @before-leave="element => element.setAttribute('inert', '')">
            <DemoViewerSettingsPanel
              v-if='settingsPanelOpen'
              v-model:settings='settingsDraft'
              v-model:active-tab='settingsActiveTab'
              v-model:format-section='settingsFormatSection'
              :copy='demoCopy'
              :preview-type='previewType'
              :current-format-section='currentSettingsFormatSection'
              :fit-mode-options='fitModeOptions'
              :applying='settingsApplying'
              :error='settingsApplyError'
              @close='closeSettingsPanel(true)'
              @reset='resetSettingsDraft()'
              @apply='applySettingsAndRestoreFocus'
            />
          </Transition>
        </aside>

        <!-- Main document surface and the demo-owned external toolbar. -->
        <section class='viewer-panel'>
          <!-- Repository and locale are global shell actions, not renderer actions. -->
          <div class='viewer-global-actions'>
            <DemoGithubStarsLink :locale='demoLocale' :repository-label='demoCopy.openRepositoryAria' />
            <div
              ref='localeSwitcherRef'
              class='viewer-locale-switch'
              :class='{ open: localeMenuOpen }'
              @focusout='handleLocaleSwitcherFocusOut'
            >
              <button
                ref='localeTriggerButtonRef'
                type='button'
                class='viewer-locale-trigger'
                :title='localeTriggerTitle'
                :aria-label='localeTriggerTitle'
                aria-haspopup='menu'
                aria-controls='viewer-locale-menu'
                :aria-expanded='localeMenuOpen'
                @click='toggleLocaleMenu'
                @keydown.down.prevent='openLocaleMenu("first")'
                @keydown.up.prevent='openLocaleMenu("last")'
              >
                <DemoLineIcon name='globe' :size='21' aria-hidden='true' />
              </button>
              <Transition name='viewer-locale-menu'>
                <div
                  v-if='localeMenuOpen'
                  id='viewer-locale-menu'
                  ref='localeMenuRef'
                  class='viewer-locale-menu'
                  role='menu'
                  :aria-label='demoCopy.language'
                  @keydown='handleLocaleMenuKeydown'
                >
                  <button
                    v-for='option in demoLocaleOptions'
                    :key='option.value'
                    type='button'
                    role='menuitemradio'
                    class='viewer-locale-option'
                    :class='{ active: demoLocale === option.value }'
                    :data-locale='option.value'
                    :aria-checked='demoLocale === option.value'
                    @click='selectDemoLocale(option.value)'
                  >
                    <span class='viewer-locale-option-short' aria-hidden='true'>{{ option.shortLabel }}</span>
                    <span class='viewer-locale-option-name'>{{ option.label }}</span>
                    <DemoLineIcon
                      name='check'
                      class='viewer-locale-option-check'
                      :class='{ visible: demoLocale === option.value }'
                      :size='16'
                      :stroke-width='2.4'
                      aria-hidden='true'
                    />
                  </button>
                </div>
              </Transition>
            </div>
          </div>

          <!-- Each action reflects public API availability from the active renderer. -->
          <nav class='immersive-right-toolbar' :aria-label='demoCopy.previewActions'>
            <button
              v-if='visibleExternalToolbar.search'
              ref='viewerSearchTriggerRef'
              type='button'
              :class='{ active: viewerSearchOpen }'
              :data-tooltip='demoCopy.search'
              :aria-label='demoCopy.searchDocument'
              @click='openViewerSearch'
            >
              <DemoLineIcon name='search' :size='21' />
            </button>
            <button
              type='button'
              :data-tooltip='demoCopy.theme'
              :aria-label='demoThemeButtonTitle'
              :aria-pressed='resolvedDemoTheme === "dark"'
              @click='toggleDemoTheme'
            >
              <DemoLineIcon name='sun' v-if='resolvedDemoTheme === "dark"' :size='21' />
              <DemoLineIcon name='moon' v-else :size='21' />
            </button>
            <button
              v-if='visibleExternalToolbar.download'
              type='button'
              :disabled='viewerActionDisabled || !viewerAvailability.download'
              :data-tooltip='demoCopy.download'
              :aria-label='demoCopy.downloadTitle'
              @click='triggerViewerAction("download")'
            >
              <DemoLineIcon name='download' :size='21' />
            </button>
            <div class='immersive-more-menu'>
              <button
                ref='settingsButtonRef'
                type='button'
                data-viewer-action='more'
                :class='{ active: desktopActionsOpen }'
                :data-tooltip='desktopActionsOpen ? undefined : demoCopy.more'
                :aria-label='desktopActionsOpen ? demoCopy.closePanel : demoCopy.openMoreActions'
                aria-haspopup='menu'
                aria-controls='demo-desktop-more'
                :aria-expanded='desktopActionsOpen'
                @click='toggleDesktopActions'
              >
                <span class='demo-more-glyph' aria-hidden='true'>
                  <DemoLineIcon name='more-horizontal' class='demo-more-dots' :size='21' />
                  <DemoLineIcon name='x' class='demo-more-close' :size='21' />
                </span>
              </button>
              <DemoDesktopMoreActions
                ref='morePanelRef'
                :open='desktopActionsOpen'
                :copy='demoCopy'
                :show-print='visibleExternalToolbar.print'
                :show-html='visibleExternalToolbar.exportHtml'
                :show-zoom='visibleExternalToolbar.zoom'
                :availability='viewerAvailability'
                :watermark-enabled='watermarkEnabled'
                @select='selectDesktopMoreAction'
                @dismiss='toggleDesktopActions'
              />
            </div>
          </nav>

          <Transition name='settings-notice'>
            <div v-if='officeDemo.error' class='settings-notice office-handoff-notice' role='alert'>
              {{ demoCopy[officeDemo.error] }}
            </div>
            <div v-else-if='settingsNoticeVisible' class='settings-notice' role='status'>
              <DemoLineIcon name='check' :size='16' />
              <span>{{ demoCopy.settingsApplied }}</span>
            </div>
          </Transition>

          <!-- Search state is renderer-backed and shared with the Cmd/Ctrl+F shortcut. -->
          <Transition name='demo-search' @before-leave="element => element.setAttribute('inert', '')">
            <DemoViewerSearch
              v-if='viewerSearchOpen'
              ref='viewerSearchPanelRef'
              :copy='demoCopy'
              :query='viewerSearchQuery'
              :summary='viewerSearchSummary'
              :can-navigate='viewerSearchCanNavigate'
              @update:query='updateViewerSearchQuery'
              @search='runViewerSearch'
              @previous='previousViewerSearch'
              @next='nextViewerSearch'
              @close='closeViewerSearch(true)'
            />
          </Transition>

          <!--
            This is the only scrolling content region. The surrounding shell,
            source controls and action docks remain fixed for immersion.
          -->
          <div class='viewport'>
            <file-viewer
              :key='viewerRevision'
              ref='fileViewerRef'
              :file='file'
              :url='preview'
              :options='viewerOptions'
              @load-start='handleViewerLoadStart'
              @operation-availability-change='handleViewerAvailabilityChange'
              @load-complete='handleViewerLoadComplete'
              @error='handleViewerLoadError'
              @search-change='handleViewerSearchChange'
              @view-state-change='handleViewerViewStateChange'
              @zoom-change='handleViewerZoomChange'
            />
          </div>
          <button
            v-if='officeDemo.showLink && !mobileActionsOpen && !mobileControlsOpen && !settingsPanelOpen && !welcomeOpen'
            class='office-demo-link'
            type='button'
            :aria-busy='officeDemo.busy'
            :disabled='officeDemo.busy'
            @click='officeDemo.open'
            :aria-label='demoCopy.openOfficeDemo'
            :title='demoCopy.openOfficeDemo'
          >
            <DemoLineIcon name='crown' :size='18' />
            <span class='office-demo-link-label'>{{ demoCopy.openOfficeDemo }}</span>
            <span class='office-demo-link-short' aria-hidden='true'>{{ demoCopy.officeEdition }}</span>
            <DemoLineIcon class='office-demo-link-arrow' name='arrow-up-right' :size='14' />
          </button>
          <!-- Stable page/zoom feedback remains outside renderer-specific toolbars. -->
          <div class='viewer-status-dock' :aria-label='demoCopy.previewActions'>
            <DemoPageNumber v-if='docPage' v-bind='docPage' :label='demoCopy.goToPage' @navigate='navigateDocPage' />
            <span v-else class='viewer-status-context'>{{ viewerPageLabel }}</span>
            <i v-if='visibleExternalToolbar.zoom' class='viewer-status-divider' aria-hidden='true' />
            <div
              v-if='visibleExternalToolbar.zoom'
              class='viewer-zoom-controls'
              role='group'
              :aria-label='demoCopy.zoomControls'
            >
              <button
                type='button'
                class='viewer-zoom-button'
                data-demo-zoom-action='out'
                :disabled='viewerActionDisabled || !viewerAvailability.zoomOut'
                :title='demoCopy.zoomOut'
                :aria-label='demoCopy.zoomOut'
                @click='triggerViewerAction("zoomOut")'
              >
                <DemoLineIcon name='zoom-out' :size='17' aria-hidden='true' />
              </button>
              <button
                type='button'
                class='viewer-zoom-meter'
                data-demo-zoom-action='reset'
                :disabled='viewerActionDisabled || !viewerAvailability.zoomReset'
                :title='viewerZoomResetLabel'
                :aria-label='viewerZoomResetLabel'
                @click='triggerViewerAction("resetZoom")'
              >
                <span aria-live='polite' aria-atomic='true'>{{ viewerZoomDisplayLabel }}</span>
              </button>
              <button
                type='button'
                class='viewer-zoom-button'
                data-demo-zoom-action='in'
                :disabled='viewerActionDisabled || !viewerAvailability.zoomIn'
                :title='demoCopy.zoomIn'
                :aria-label='demoCopy.zoomIn'
                @click='triggerViewerAction("zoomIn")'
              >
                <DemoLineIcon name='zoom-in' :size='17' aria-hidden='true' />
              </button>
              <button
                type='button'
                class='viewer-zoom-button viewer-zoom-fit'
                data-demo-zoom-action='fit'
                :disabled='viewerActionDisabled || !viewerAvailability.zoom'
                :title='demoCopy.fitAction'
                :aria-label='demoCopy.fitAction'
                @click='fitCurrentDocument'
              >
                <DemoLineIcon name='scan' :size='17' aria-hidden='true' />
              </button>
            </div>
          </div>
        </section>

        <!-- Optional welcome card for the full demo. -->
        <DemoWelcomeCard
          v-if='welcomeOpen'
          :copy='welcomeCopy'
          :samples='welcomeSamples'
          @close='closeWelcome'
          @sample='openWelcomeSample'
          @file='openWelcomeFile'
        />

        <!-- Recent history is product-mode UI and never appears in URL/embed mode. -->
        <DemoRecentFiles
          v-if='recentPanelOpen && recentDisplayEntries.length'
          :entries='recentDisplayEntries'
          :copy='recentFilesCopy'
          @open='openRecentFile'
          @dismiss='dismissRecentFileEntry'
          @close='recentPanelOpen = false'
        />
        <button
          v-else-if='hasRecentFiles'
          type='button'
          class='recent-history-fab'
          :title='demoCopy.showRecent'
          :aria-label='demoCopy.showRecent'
          @click='recentPanelOpen = true'
        >
          <DemoLineIcon name='history' :size='20' aria-hidden='true' />
        </button>

        <button
          v-if='mobileControlsOpen'
          type='button'
          class='mobile-control-backdrop'
          :aria-label='demoCopy.closeMobileControls'
          @click='closeMobileControls'
        />

        <!--
          Mobile primary entries stay visible next to More so opening a file or
          the sample library does not require discovering the overflow menu.
        -->
        <nav
          v-if='!mobileActionsOpen && !mobileControlsOpen && !settingsPanelOpen && !welcomeOpen'
          class='mobile-entry-actions'
          :aria-label='demoCopy.previewActions'
        >
          <button
            type='button'
            class='mobile-entry-trigger'
            :aria-label='demoCopy.uploadLocalFile'
            @click='openMobileControls("upload")'
          >
            <DemoLineIcon name='upload' :size='20' aria-hidden='true' />
            <span>{{ demoCopy.upload }}</span>
          </button>
          <button
            type='button'
            class='mobile-entry-trigger'
            :aria-label='demoCopy.openSamples'
            @click='openMobileControls("samples", "samples")'
          >
            <DemoLineIcon name='file-search' :size='20' aria-hidden='true' />
            <span>{{ demoCopy.samples }}</span>
          </button>
        </nav>

        <!--
          Mobile exposes one More entry. It contains source selection, viewer
          operations, theme, integration help and the complete settings panel.
        -->
        <nav class='mobile-action-dock' :aria-label='demoCopy.previewActions'>
          <Transition name='demo-mobile-menu'>
            <div
              v-show='mobileActionsOpen'
              id='demo-mobile-more'
              ref='mobileActionsPanelRef'
              class='mobile-action-panel'
              role='dialog'
              :aria-label='demoCopy.openMoreActions'
              :inert='!mobileActionsOpen'
            >
              <header class='mobile-action-header'>
                <span>
                  <DemoLineIcon name='more-horizontal' :size='19' aria-hidden='true' />
                  <strong>{{ demoCopy.more }}</strong>
                </span>
                <DemoPageNumber v-if='docPage' v-bind='docPage' :label='demoCopy.goToPage' @navigate='navigateDocPage' />
                <button type='button' class='demo-icon-button' :aria-label='demoCopy.closeMobileControls' @click='toggleMobileActions'>
                  <DemoLineIcon name='x' :size='17' aria-hidden='true' />
                </button>
              </header>

              <div class='mobile-action-source-grid'>
                <button type='button' :aria-label='demoCopy.openLinkSettings' @click='openMobileControls("link")'>
                  <DemoLineIcon name='link-2' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.link }}</span>
                </button>
                <button type='button' :aria-label='demoCopy.uploadLocalFile' @click='openMobileControls("upload")'>
                  <DemoLineIcon name='upload' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.upload }}</span>
                </button>
                <button type='button' :aria-label='demoCopy.openSamples' @click='openMobileControls("samples", "samples")'>
                  <DemoLineIcon name='file-search' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.samples }}</span>
                </button>
              </div>

              <div v-if='visibleExternalToolbar.zoom' class='mobile-action-zoom-grid' role='group' :aria-label='demoCopy.zoomControls'>
                <label class='mobile-fit-control' :class='{ "mobile-fit-control--disabled": settingsApplying }'>
                  <span aria-hidden='true'>
                    <DemoLineIcon name='panel-top' :size='18' />
                    <DemoLineIcon name='chevron-down' :size='12' />
                  </span>
                  <select
                    :aria-label='demoCopy.fitMode'
                    :title='demoCopy.fitMode'
                    :value='fitMode'
                    :disabled='settingsApplying'
                    @change='selectFitMode'
                  >
                    <option v-for='option in fitModeOptions' :key='option.value' :value='option.value'>
                      {{ option.label }}
                    </option>
                  </select>
                </label>
                <button
                  type='button'
                  :disabled='viewerActionDisabled || !viewerAvailability.zoomOut'
                  :aria-label='demoCopy.zoomOut'
                  :title='demoCopy.zoomOut'
                  @click='triggerViewerAction("zoomOut")'
                >
                  <DemoLineIcon name='zoom-out' :size='18' aria-hidden='true' />
                </button>
                <button
                  type='button'
                  class='mobile-zoom-reset'
                  :disabled='viewerActionDisabled || !viewerAvailability.zoomReset'
                  :title='viewerZoomResetLabel'
                  :aria-label='viewerZoomResetLabel'
                  @click='triggerViewerAction("resetZoom")'
                >
                  <DemoLineIcon name='rotate-ccw' :size='18' aria-hidden='true' />
                  <span>{{ viewerZoomDisplayLabel }}</span>
                </button>
                <button
                  type='button'
                  :disabled='viewerActionDisabled || !viewerAvailability.zoomIn'
                  :aria-label='demoCopy.zoomIn'
                  :title='demoCopy.zoomIn'
                  @click='triggerViewerAction("zoomIn")'
                >
                  <DemoLineIcon name='zoom-in' :size='18' aria-hidden='true' />
                </button>
                <button
                  type='button'
                  :disabled='viewerActionDisabled || !viewerAvailability.zoom'
                  :aria-label='demoCopy.fitAction'
                  :title='demoCopy.fitAction'
                  @click='fitCurrentDocument'
                >
                  <DemoLineIcon name='scan' :size='18' aria-hidden='true' />
                </button>
              </div>

              <div class='mobile-action-tool-grid'>
                <button
                  v-if='visibleExternalToolbar.search'
                  type='button'
                  :aria-label='demoCopy.searchCurrentDocument'
                  @click='openViewerSearch'
                >
                  <DemoLineIcon name='search' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.search }}</span>
                </button>
                <button
                  v-if='visibleExternalToolbar.download'
                  type='button'
                  :disabled='viewerActionDisabled || !viewerAvailability.download'
                  @click='triggerViewerAction("download")'
                >
                  <DemoLineIcon name='download' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.download }}</span>
                </button>
                <button
                  v-if='visibleExternalToolbar.print'
                  type='button'
                  :disabled='viewerActionDisabled || !viewerAvailability.print'
                  @click='printDirect'
                >
                  <DemoLineIcon name='printer' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.printDirect }}</span>
                </button>
                <button
                  v-if='visibleExternalToolbar.print'
                  type='button'
                  :disabled='viewerActionDisabled || !viewerAvailability.print'
                  @click='printWithMask'
                >
                  <DemoLineIcon name='stamp' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.printMask }}</span>
                </button>
                <button
                  v-if='visibleExternalToolbar.exportHtml'
                  type='button'
                  :disabled='viewerActionDisabled || !viewerAvailability.exportHtml'
                  @click='triggerViewerAction("exportHtml")'
                >
                  <DemoLineIcon name='code-2' :size='18' aria-hidden='true' />
                  <span>HTML</span>
                </button>
                <button type='button' :class='{ active: watermarkEnabled }' :aria-pressed='watermarkEnabled' @click='toggleWatermark'>
                  <DemoLineIcon name='droplet' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.watermark }}</span>
                </button>
              </div>

              <footer class='mobile-action-settings-grid'>
                <button type='button' @click='toggleDemoTheme'>
                  <DemoLineIcon name='sun' v-if='resolvedDemoTheme === "dark"' :size='18' aria-hidden='true' />
                  <DemoLineIcon name='moon' v-else :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.theme }}</span>
                </button>
                <button type='button' @click='openSnippetDialog'>
                  <DemoLineIcon name='code-2' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.integration }}</span>
                </button>
                <button type='button' data-viewer-action='settings' :aria-label='demoCopy.fullSettings' @click='toggleSettingsPanel'>
                  <DemoLineIcon name='settings-2' :size='18' aria-hidden='true' />
                  <span>{{ demoCopy.settings }}</span>
                </button>
              </footer>
            </div>
          </Transition>

          <button
            ref='mobileMoreButtonRef'
            type='button'
            class='mobile-more-trigger'
            :class='{ active: mobileActionsOpen }'
            :aria-label='mobileActionsOpen ? demoCopy.closeMobileControls : demoCopy.openMoreActions'
            aria-haspopup='dialog'
            aria-controls='demo-mobile-more'
            :aria-expanded='mobileActionsOpen'
            @click='toggleMobileActions'
          >
            <span class='demo-more-glyph' aria-hidden='true'>
              <DemoLineIcon name='more-horizontal' class='demo-more-dots' :size='20' />
              <DemoLineIcon name='x' class='demo-more-close' :size='20' />
            </span>
            <span class='mobile-more-label'>{{ demoCopy.more }}</span>
          </button>
        </nav>
      </div>

      <!-- Explicit URL/embed entry: keep the caller's renderer toolbar and omit demo chrome. -->
      <section v-else class='viewer-panel standalone'>
        <!-- Search is the only demo overlay retained for the standalone surface. -->
        <Transition name='demo-search' @before-leave="element => element.setAttribute('inert', '')">
          <DemoViewerSearch
            v-if='viewerSearchOpen'
            ref='viewerSearchPanelRef'
            standalone
            :copy='demoCopy'
            :query='viewerSearchQuery'
            :summary='viewerSearchSummary'
            :can-navigate='viewerSearchCanNavigate'
            @update:query='updateViewerSearchQuery'
            @search='runViewerSearch'
            @previous='previousViewerSearch'
            @next='nextViewerSearch'
            @close='closeViewerSearch(true)'
          />
        </Transition>
        <div class='viewport'>
          <file-viewer
            :key='viewerRevision'
            ref='fileViewerRef'
            :file='file'
            :url='preview'
            :options='viewerOptions'
            @load-start='handleViewerLoadStart'
            @operation-availability-change='handleViewerAvailabilityChange'
            @load-complete='handleViewerLoadComplete'
            @search-change='handleViewerSearchChange'
            @view-state-change='handleViewerViewStateChange'
            @zoom-change='handleViewerZoomChange'
          />
        </div>
      </section>
    </main>

    <!-- Teleport prevents transformed viewer ancestors from clipping the modal. -->
    <Teleport to='body'>
      <Transition name='snippet-dialog'>
        <div
          v-if='snippetDialogOpen'
          class='snippet-dialog-backdrop'
          :data-demo-theme='resolvedDemoTheme'
          @click.self='closeSnippetDialog'
        >
          <section
            ref='snippetDialogRef'
            id='integration-snippet-dialog'
            class='snippet-dialog-panel'
            role='dialog'
            aria-modal='true'
            aria-labelledby='integration-snippet-title'
            aria-describedby='integration-snippet-description'
          >
            <header class='snippet-dialog-header'>
              <span class='snippet-dialog-icon'>
                <DemoLineIcon name='code-2' :size='21' />
              </span>
              <span class='snippet-dialog-title'>
                <strong id='integration-snippet-title'>{{ demoCopy.integrationSnippet }}</strong>
                <em id='integration-snippet-description'>{{ demoCopy.integrationSnippetDescription }}</em>
              </span>
              <button
                ref='snippetCloseRef'
                type='button'
                class='snippet-dialog-close demo-icon-button'
                :aria-label='demoCopy.closeIntegrationSnippet'
                @click='closeSnippetDialog'
              >
                <DemoLineIcon name='x' :size='18' />
              </button>
            </header>

            <pre class='snippet-dialog-code'><code>{{ integrationSnippet }}</code></pre>

            <footer class='snippet-dialog-footer'>
              <span role='status'>{{ snippetCopied ? demoCopy.copiedSnippet : demoCopy.integrationSnippetHint }}</span>
              <button
                type='button'
                class='snippet-dialog-copy demo-button demo-button--primary'
                :class='{ copied: snippetCopied }'
                :title='snippetCopied ? demoCopy.copiedSnippet : demoCopy.copySnippet'
                @click='copyIntegrationSnippet'
              >
                <DemoLineIcon name='check' v-if='snippetCopied' :size='16' />
                <DemoLineIcon name='copy' v-else :size='16' />
                <strong>{{ snippetCopied ? demoCopy.copiedSnippet : demoCopy.copySnippet }}</strong>
              </button>
            </footer>
          </section>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style src='../assets/demo-shell-base.css'></style>

<style scoped src='../assets/demo-shell-immersive.css'></style>
<style scoped src='../assets/demo-shell-loading.css'></style>
