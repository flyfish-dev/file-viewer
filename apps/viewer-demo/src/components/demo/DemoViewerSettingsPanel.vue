<script setup lang='ts'>
import { computed, ref } from 'vue'
import DemoLineIcon from '@/components/demo/DemoLineIcon.vue'
import type { FileViewerFitMode } from '@file-viewer/core'
import { wordPaginationKey } from '@/composables/useDemoViewerSettings'
import type { DemoCopy } from '@/composables/useDemoCopy'
import type {
  DemoFormatSettingsSection,
  DemoSettingsTab,
  DemoViewerSettings
} from '@/composables/useDemoViewerSettings'

/**
 * Pure settings editor.
 *
 * This component edits a draft through v-model and emits intent only. Applying,
 * renderer refreshes and view-state restoration belong to
 * useDemoViewerSettings, keeping the visual panel free of renderer lifecycle.
 */
const props = defineProps<{
  copy: DemoCopy
  previewType: string
  currentFormatSection: Exclude<DemoFormatSettingsSection, 'current'>
  fitModeOptions: Array<{ value: FileViewerFitMode | 'default'; label: string }>
  applying?: boolean
  error?: unknown
}>()

const emit = defineEmits<{
  close: []
  reset: []
  apply: []
}>()

const settings = defineModel<DemoViewerSettings>('settings', { required: true })
const activeTab = defineModel<DemoSettingsTab>('activeTab', { required: true })
const formatSection = defineModel<DemoFormatSettingsSection>('formatSection', { required: true })

const activeFormatSection = computed(() => {
  // “Current format” follows the active file; explicit sections let users
  // inspect every configurable renderer even when another format is open.
  return formatSection.value === 'current' ? props.currentFormatSection : formatSection.value
})
const activeTabId = computed(() => `viewer-settings-tab-${activeTab.value}`)
const settingsTabOrder: DemoSettingsTab[] = ['display', 'toolbar', 'formats']
const settingsPanelBody = ref<HTMLElement | null>(null)
const toolbarToggles = computed(() => [
  ['toolbarSearch', props.copy.showSearch],
  ['toolbarZoom', props.copy.showZoom],
  ['toolbarDownload', props.copy.showDownload],
  ['toolbarPrint', props.copy.showPrint],
  ['toolbarExportHtml', props.copy.showExportHtml]
] as const)
const pdfToggles = computed(() => [
  ['pdfToolbar', props.copy.pdfToolbar, false],
  ['pdfNavigation', props.copy.pdfNavigation, false],
  ['pdfDefaultNavigationVisible', props.copy.defaultNavigationVisible, !settings.value.pdfNavigation],
  ['pdfThumbnails', props.copy.pdfThumbnails, !settings.value.pdfNavigation],
  ['pdfCjkFontFallback', props.copy.cjkFontFallback, false],
  ['pdfIdentityFontRepair', props.copy.identityFontRepair, false]
] as const)
const geoBasemapSelection = computed({
  get: () => settings.value.geoPreferMapEngine && settings.value.geoBasemap !== 'none'
    ? settings.value.geoBasemap
    : 'offline',
  set: (value: DemoViewerSettings['geoBasemap']) => { settings.value.geoBasemap = value }
})

function validateActiveFields() {
  // Other tabs unmount their fields, so validate before leaving as well as on submit.
  return settingsPanelBody.value?.querySelector<HTMLInputElement>('input:invalid')?.reportValidity() ?? true
}

function selectTab(tab: DemoSettingsTab) {
  if (props.applying || !validateActiveFields()) return false
  activeTab.value = tab
  return true
}

function selectFormatSection(event: Event) {
  const field = event.target as HTMLSelectElement
  if (validateActiveFields()) formatSection.value = field.value as DemoFormatSettingsSection
  else field.value = formatSection.value
}

const handleTabKeydown = (event: KeyboardEvent) => {
  // Implement the ARIA tabs keyboard pattern independently from pointer
  // navigation, including wrap-around and Home/End.
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    return
  }
  const currentIndex = settingsTabOrder.indexOf(activeTab.value)
  const nextIndex = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? settingsTabOrder.length - 1
      : event.key === 'ArrowLeft'
        ? (currentIndex - 1 + settingsTabOrder.length) % settingsTabOrder.length
        : (currentIndex + 1) % settingsTabOrder.length
  const nextTab = settingsTabOrder[nextIndex]
  if (!nextTab) {
    return
  }
  event.preventDefault()
  if (!selectTab(nextTab)) return
  requestAnimationFrame(() => document.getElementById(`viewer-settings-tab-${nextTab}`)?.focus())
}
</script>

<template>
  <form class='settings-panel' role='dialog' aria-labelledby='viewer-settings-title' :aria-busy='applying' @submit.prevent='emit("apply")'>
    <header class='settings-panel-header'>
      <h2 id='viewer-settings-title'>{{ copy.settingsTitle }}</h2>
      <button type='button' class='demo-icon-button' :aria-label='copy.closeSettings' :disabled='applying' @click='emit("close")'>
        <DemoLineIcon name='x' :size='17' />
      </button>
    </header>

    <nav class='settings-tabs demo-segmented' role='tablist' :aria-label='copy.settingsTitle' @keydown='handleTabKeydown'>
      <button id='viewer-settings-tab-display' type='button' class='demo-button' role='tab' aria-controls='viewer-settings-panel-body' :aria-selected='activeTab === "display"' :tabindex='activeTab === "display" ? 0 : -1' :disabled='applying' @click='selectTab("display")'>
        {{ copy.settingsDisplayTab }}
      </button>
      <button id='viewer-settings-tab-toolbar' type='button' class='demo-button' role='tab' aria-controls='viewer-settings-panel-body' :aria-selected='activeTab === "toolbar"' :tabindex='activeTab === "toolbar" ? 0 : -1' :disabled='applying' @click='selectTab("toolbar")'>
        {{ copy.settingsToolbarTab }}
      </button>
      <button id='viewer-settings-tab-formats' type='button' class='demo-button' role='tab' aria-controls='viewer-settings-panel-body' :aria-selected='activeTab === "formats"' :tabindex='activeTab === "formats" ? 0 : -1' :disabled='applying' @click='selectTab("formats")'>
        {{ copy.settingsFormatsTab }}
      </button>
    </nav>

    <div id='viewer-settings-panel-body' ref='settingsPanelBody' class='settings-panel-body' role='tabpanel' :aria-labelledby='activeTabId' :inert='applying || undefined'>
      <template v-if='activeTab === "display"'>
        <section class='settings-section'>
          <header><strong>{{ copy.displaySettings }}</strong></header>

          <div class='settings-control-row settings-control-row--stacked'>
            <span>{{ copy.themeMode }}</span>
            <div class='settings-segmented demo-segmented' role='group' :aria-label='copy.themeMode'>
              <button type='button' class='demo-button' :aria-pressed='settings.theme === "system"' @click='settings.theme = "system"'>
                {{ copy.systemTheme }}
              </button>
              <button type='button' class='demo-button' :aria-pressed='settings.theme === "light"' @click='settings.theme = "light"'>
                {{ copy.lightTheme }}
              </button>
              <button type='button' class='demo-button' :aria-pressed='settings.theme === "dark"' @click='settings.theme = "dark"'>
                {{ copy.darkTheme }}
              </button>
            </div>
          </div>

          <label class='settings-control-row'>
            <span>{{ copy.styleIsolation }}</span>
            <select class='demo-field' v-model='settings.styleIsolation'>
              <option value='auto'>AUTO</option>
              <option value='shadow'>Shadow DOM</option>
              <option value='scoped'>Scoped</option>
              <option value='none'>None</option>
            </select>
          </label>

          <div class='settings-control-row settings-control-row--stacked'>
            <span>{{ copy.density }}</span>
            <div class='settings-segmented demo-segmented' role='group' :aria-label='copy.density'>
              <button type='button' class='demo-button' :aria-pressed='settings.density === "comfortable"' @click='settings.density = "comfortable"'>
                {{ copy.comfortable }}
              </button>
              <button type='button' class='demo-button' :aria-pressed='settings.density === "compact"' @click='settings.density = "compact"'>
                {{ copy.compact }}
              </button>
            </div>
          </div>

          <div class='settings-control-row settings-control-row--stacked'>
            <span>{{ copy.surfaceBackground }}</span>
            <div class='settings-segmented demo-segmented' role='group' :aria-label='copy.surfaceBackground'>
              <button type='button' class='demo-button' :aria-pressed='settings.surfaceBackground === "transparent"' @click='settings.surfaceBackground = "transparent"'>
                {{ copy.surfaceTransparent }}
              </button>
              <button type='button' class='demo-button' :aria-pressed='settings.surfaceBackground === "auto"' @click='settings.surfaceBackground = "auto"'>
                {{ copy.surfaceDefault }}
              </button>
            </div>
          </div>

          <label class='settings-control-row'>
            <span>{{ copy.fitMode }}</span>
            <select class='demo-field' v-model='settings.fitMode' data-viewer-setting='fit-mode'>
              <option v-for='option in fitModeOptions' :key='option.value' :value='option.value'>{{ option.label }}</option>
            </select>
          </label>

          <label class='settings-control-row'>
            <span>{{ copy.fitResize }}</span>
            <select class='demo-field' v-model='settings.fitResize' :disabled='settings.fitMode === "default"'>
              <option value='until-interaction'>{{ copy.fitUntilInteraction }}</option>
              <option value='always'>{{ copy.fitAlways }}</option>
              <option value='initial'>{{ copy.fitInitial }}</option>
            </select>
          </label>

          <label class='settings-control-row settings-control-row--range'>
            <span>{{ copy.fitPadding }}</span>
            <input class='demo-control' v-model.number='settings.fitPadding' type='range' min='0' max='64' step='4' :disabled='settings.fitMode === "default"' :aria-valuetext='`${settings.fitPadding}px`' />
            <output aria-hidden='true'>{{ settings.fitPadding }}px</output>
          </label>

          <div class='settings-control-row' role='group' aria-labelledby='viewer-fit-scale-label'>
            <span id='viewer-fit-scale-label'>{{ copy.fitScaleRange }}</span>
            <div class='settings-number-pair'>
              <label class='settings-pair-field'>
                <span>{{ copy.settingsMinimum }}</span>
                <input class='demo-field' v-model.number='settings.fitMinScale' type='number' min='0.05' max='1' step='0.05' required :disabled='settings.fitMode === "default"' />
              </label>
              <label class='settings-pair-field'>
                <span>{{ copy.settingsMaximum }}</span>
                <input class='demo-field' v-model.number='settings.fitMaxScale' type='number' min='1' max='20' step='0.5' required :disabled='settings.fitMode === "default"' />
              </label>
            </div>
          </div>
        </section>

        <section class='settings-section'>
          <header><strong>{{ copy.watermarkSettings }}</strong></header>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.watermarkEnabled' @click='settings.watermarkEnabled = !settings.watermarkEnabled'>
            <span>{{ copy.watermarkTitle }}</span>
            <span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
          <template v-if='settings.watermarkEnabled'>
            <label class='settings-control-row'>
              <span>{{ copy.watermarkText }}</span>
              <input class='demo-field' v-model.trim='settings.watermarkText' type='text' maxlength='48' pattern='.*\S.*' required />
            </label>
            <label class='settings-control-row settings-control-row--range'>
              <span>{{ copy.watermarkOpacity }}</span>
              <input class='demo-control' v-model.number='settings.watermarkOpacity' type='range' min='0.06' max='0.42' step='0.02' :aria-valuetext='`${Math.round(settings.watermarkOpacity * 100)}%`' />
              <output aria-hidden='true'>{{ Math.round(settings.watermarkOpacity * 100) }}%</output>
            </label>
            <label class='settings-control-row settings-control-row--range'>
              <span>{{ copy.watermarkRotation }}</span>
              <input class='demo-control' v-model.number='settings.watermarkRotate' type='range' min='-90' max='90' step='3' :aria-valuetext='`${settings.watermarkRotate}°`' />
              <output aria-hidden='true'>{{ settings.watermarkRotate }}°</output>
            </label>
            <div class='settings-control-row' role='group' aria-labelledby='viewer-watermark-spacing-label'>
              <span id='viewer-watermark-spacing-label'>{{ copy.watermarkSpacing }}</span>
              <div class='settings-number-pair'>
                <label class='settings-pair-field'>
                  <span>{{ copy.settingsHorizontal }}</span>
                  <input class='demo-field' v-model.number='settings.watermarkGapX' type='number' min='24' max='320' step='8' required />
                </label>
                <label class='settings-pair-field'>
                  <span>{{ copy.settingsVertical }}</span>
                  <input class='demo-field' v-model.number='settings.watermarkGapY' type='number' min='24' max='320' step='8' required />
                </label>
              </div>
            </div>
            <label class='settings-control-row'>
              <span>{{ copy.watermarkFontSize }}</span>
              <input class='demo-field' v-model.number='settings.watermarkFontSize' type='number' min='10' max='48' step='1' required />
            </label>
            <label class='settings-control-row'>
              <span>{{ copy.watermarkColor }}</span>
              <span class='settings-unit-input'>
                <input v-model='settings.watermarkColor' class='settings-color-input demo-field' type='color' />
                <span class='settings-color-value' aria-hidden='true'>{{ settings.watermarkColor }}</span>
              </span>
            </label>
          </template>
        </section>
      </template>

      <template v-else-if='activeTab === "toolbar"'>
        <section class='settings-section'>
          <header><strong>{{ copy.externalToolbarSettings }}</strong></header>
          <button
            v-for='[key, label] in toolbarToggles'
            :key='key'
            type='button'
            class='settings-toggle-row demo-control'
            :disabled='key === "toolbarSearch" && !settings.searchEnabled'
            :aria-pressed='settings[key] && (key !== "toolbarSearch" || settings.searchEnabled)'
            @click='settings[key] = !settings[key]'
          >
            <span>{{ label }}</span>
            <span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
        </section>

        <section class='settings-section'>
          <header><strong>{{ copy.searchSettings }}</strong></header>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.searchEnabled' @click='settings.searchEnabled = !settings.searchEnabled'>
            <span>{{ copy.enableSearch }}</span>
            <span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
          <button type='button' class='settings-toggle-row demo-control' :disabled='!settings.searchEnabled' :aria-pressed='settings.searchEnabled && settings.searchCaseSensitive' @click='settings.searchCaseSensitive = !settings.searchCaseSensitive'>
            <span>{{ copy.caseSensitive }}</span>
            <span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
          <button type='button' class='settings-toggle-row demo-control' :disabled='!settings.searchEnabled' :aria-pressed='settings.searchEnabled && settings.searchWholeWord' @click='settings.searchWholeWord = !settings.searchWholeWord'>
            <span>{{ copy.wholeWord }}</span>
            <span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
          <label class='settings-control-row'>
            <span>{{ copy.maxMatches }}</span>
            <input class='demo-field' v-model.number='settings.searchMaxMatches' type='number' min='10' max='10000' step='10' required :disabled='!settings.searchEnabled' />
          </label>
        </section>
      </template>

      <template v-else>
        <section class='settings-section settings-section--format-selector'>
          <header class='settings-format-header'>
            <strong>{{ copy.formatSelector }}</strong>
            <span v-if='formatSection === "current"'>{{ previewType }}</span>
          </header>
          <label class='settings-control-row'>
            <span>{{ copy.formatSettings }}</span>
            <select class='demo-field' :value='formatSection' @change='selectFormatSection'>
              <option value='current'>{{ copy.currentFormat }}</option>
              <option value='pdf'>{{ copy.pdfFormat }}</option>
              <option value='word'>{{ copy.wordFormat }}</option>
              <option value='sheet'>{{ copy.sheetFormat }}</option>
              <option value='text'>{{ copy.textFormat }}</option>
              <option value='archive'>{{ copy.archiveFormat }}</option>
              <option value='cad'>{{ copy.cadFormat }}</option>
              <option value='geo'>{{ copy.geoFormat }}</option>
              <option value='model'>{{ copy.modelFormat }}</option>
              <option value='drawing'>{{ copy.drawingFormat }}</option>
            </select>
          </label>
        </section>

        <section v-if='activeFormatSection === "pdf"' class='settings-section'>
          <header><strong>{{ copy.pdfFormat }}</strong></header>
          <button v-for='[key, label, disabled] in pdfToggles' :key='key' type='button' class='settings-toggle-row demo-control' :disabled='disabled' :aria-pressed='!disabled && settings[key]' @click='settings[key] = !settings[key]'>
            <span>{{ label }}</span>
            <span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
          <label class='settings-control-row'>
            <span>{{ copy.pdfRotation }}</span>
            <select class='demo-field' v-model.number='settings.pdfRotation'>
              <option :value='0'>0°</option><option :value='90'>90°</option><option :value='180'>180°</option><option :value='270'>270°</option>
            </select>
          </label>
          <label class='settings-control-row'>
            <span>{{ copy.pdfStreaming }}</span>
            <select class='demo-field' v-model='settings.pdfStreaming'>
              <option :value='false'>OFF</option><option :value='true'>ON</option><option value='same-origin'>SAME ORIGIN</option>
            </select>
          </label>
        </section>

        <section v-else-if='activeFormatSection === "word"' class='settings-section'>
          <header><strong>{{ copy.wordFormat }}</strong></header>
          <label class='settings-control-row'>
            <span>{{ copy.reviewMode }}</span>
            <select class='demo-field' v-model='settings.docxReviewMode' data-testid='docx-review-mode'>
              <option value='all'>{{ copy.reviewAll }}</option>
              <option value='final'>{{ copy.reviewFinal }}</option>
              <option value='original'>{{ copy.reviewOriginal }}</option>
            </select>
          </label>
          <button v-for='item in [
            ["docxProgressive", copy.progressiveRendering],
            [wordPaginationKey(previewType), copy.visualPagination],
            ["docxStrictWordCompatibility", copy.strictWordCompatibility],
            ["docxAwaitLayout", copy.awaitLayout],
            ["docxHideWebHiddenContent", copy.hideWebHiddenContent],
            ["docxIgnoreLastRenderedPageBreak", copy.ignoreLastPageBreak]
          ]' :key='item[0]' type='button' class='settings-toggle-row demo-control' :aria-pressed='settings[item[0] as keyof DemoViewerSettings] as boolean' @click='(settings[item[0] as keyof DemoViewerSettings] as boolean) = !(settings[item[0] as keyof DemoViewerSettings] as boolean)'>
            <span>{{ item[1] }}</span>
            <span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
        </section>

        <section v-else-if='activeFormatSection === "sheet"' class='settings-section'>
          <header><strong>{{ copy.sheetFormat }}</strong></header>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.spreadsheetResizableColumns' @click='settings.spreadsheetResizableColumns = !settings.spreadsheetResizableColumns'>
            <span>{{ copy.resizableColumns }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.spreadsheetResizableRows' @click='settings.spreadsheetResizableRows = !settings.spreadsheetResizableRows'>
            <span>{{ copy.resizableRows }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span>
          </button>
          <label class='settings-control-row'><span>{{ copy.textEncoding }}</span><select class='demo-field' v-model='settings.spreadsheetTextEncoding'><option value='auto'>AUTO</option><option value='utf-8'>UTF-8</option><option value='gbk'>GBK</option><option value='gb18030'>GB18030</option></select></label>
          <label class='settings-control-row'><span>{{ copy.workerThreshold }}</span><span class='settings-unit-input'><input class='demo-field' v-model.number='settings.spreadsheetWorkerThresholdMb' type='number' min='0.25' max='64' step='0.25' required /><i>MB</i></span></label>
        </section>

        <section v-else-if='activeFormatSection === "text"' class='settings-section'>
          <header><strong>{{ copy.textFormat }}</strong></header>
          <label class='settings-control-row'>
            <span>{{ copy.htmlInitialView }}</span>
            <select class='demo-field' v-model='settings.textHtmlView' data-testid='html-initial-view'>
              <option value='preview'>{{ copy.htmlPreview }}</option>
              <option value='source'>{{ copy.htmlSource }}</option>
            </select>
          </label>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.textToolbar' @click='settings.textToolbar = !settings.textToolbar'><span>{{ copy.textToolbar }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.textLineNumbers' @click='settings.textLineNumbers = !settings.textLineNumbers'><span>{{ copy.lineNumbers }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
          <label class='settings-control-row'><span>{{ copy.virtualizeThreshold }}</span><span class='settings-unit-input'><input class='demo-field' v-model.number='settings.textVirtualizeAboveKb' type='number' min='64' max='8192' step='64' required /><i>KB</i></span></label>
          <label class='settings-control-row'><span>{{ copy.markdownVirtualizeThreshold }}</span><span class='settings-unit-input'><input class='demo-field' v-model.number='settings.textMarkdownVirtualizeAboveKb' type='number' min='0' max='65536' step='256' required /><i>KB</i></span></label>
          <label class='settings-control-row'><span>{{ copy.maxRenderedLine }}</span><span class='settings-unit-input'><input class='demo-field' v-model.number='settings.textMaxRenderedLineKb' type='number' min='1' max='256' step='1' required /><i>KB</i></span></label>
          <label class='settings-control-row'><span>{{ copy.overscanLines }}</span><input class='demo-field' v-model.number='settings.textVirtualOverscanLines' type='number' min='2' max='80' step='1' required /></label>
        </section>

        <section v-else-if='activeFormatSection === "archive"' class='settings-section'>
          <header><strong>{{ copy.archiveFormat }}</strong></header>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.archiveCache' @click='settings.archiveCache = !settings.archiveCache'><span>{{ copy.archiveCache }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.archiveEntryDownload' @click='settings.archiveEntryDownload = !settings.archiveEntryDownload'><span>{{ copy.archiveEntryDownload }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
          <label class='settings-control-row'><span>{{ copy.maxArchiveSize }}</span><span class='settings-unit-input'><input class='demo-field' v-model.number='settings.archiveMaxSizeMb' type='number' min='16' max='4096' step='16' required /><i>MB</i></span></label>
          <label class='settings-control-row'><span>{{ copy.maxEntryPreview }}</span><span class='settings-unit-input'><input class='demo-field' v-model.number='settings.archiveMaxEntryPreviewMb' type='number' min='1' max='1024' step='1' required /><i>MB</i></span></label>
        </section>

        <section v-else-if='activeFormatSection === "cad"' class='settings-section'>
          <header><strong>{{ copy.cadFormat }}</strong></header>
          <label class='settings-control-row'><span>{{ copy.cadRenderer }}</span><select class='demo-field' v-model='settings.cadRenderer'><option value='auto'>AUTO</option><option value='webgl'>WebGL</option><option value='canvas2d'>Canvas 2D</option></select></label>
          <label class='settings-control-row'><span>{{ copy.cadFitMode }}</span><select class='demo-field' v-model='settings.cadFitMode'><option value='best'>{{ copy.bestFit }}</option><option value='native'>{{ copy.nativeBounds }}</option></select></label>
          <label class='settings-control-row settings-control-row--range'><span>{{ copy.cadFitPadding }}</span><input class='demo-control' v-model.number='settings.cadFitPadding' type='range' min='0.5' max='1' step='0.01' :aria-valuetext='`${Math.round(settings.cadFitPadding * 100)}%`' /><output aria-hidden='true'>{{ Math.round(settings.cadFitPadding * 100) }}%</output></label>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.cadIncludePaperSpace' @click='settings.cadIncludePaperSpace = !settings.cadIncludePaperSpace'><span>{{ copy.includePaperSpace }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
          <label class='settings-control-row'><span>{{ copy.lineWeightMode }}</span><select class='demo-field' v-model='settings.cadDwfLineWeightMode'><option value='adaptive'>Adaptive</option><option value='physical'>Physical</option><option value='hairline'>Hairline</option></select></label>
        </section>

        <section v-else-if='activeFormatSection === "geo"' class='settings-section'>
          <header><strong>{{ copy.geoFormat }}</strong></header>
          <label class='settings-control-row'>
            <span>{{ copy.geoBasemap }}</span>
            <select class='demo-field' v-model='geoBasemapSelection' :disabled='!settings.geoPreferMapEngine'>
              <option value='offline'>Offline</option>
              <option value='openfreemap-liberty'>Liberty (online)</option>
              <option value='openfreemap-dark'>Dark (online)</option>
              <option value='osm-raster'>OSM raster (online)</option>
            </select>
          </label>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.geoInferProjection' @click='settings.geoInferProjection = !settings.geoInferProjection'><span>{{ copy.inferProjection }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.geoPreferMapEngine' @click='settings.geoPreferMapEngine = !settings.geoPreferMapEngine'><span>{{ copy.preferMapEngine }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
          <label class='settings-control-row settings-control-row--range'><span>{{ copy.geoFitPadding }}</span><input class='demo-control' v-model.number='settings.geoFitPadding' type='range' min='0' max='96' step='4' :aria-valuetext='`${settings.geoFitPadding}px`' /><output aria-hidden='true'>{{ settings.geoFitPadding }}px</output></label>
        </section>

        <section v-else-if='activeFormatSection === "model"' class='settings-section'>
          <header><strong>{{ copy.modelFormat }}</strong></header>
          <p class='settings-section-hint'>{{ copy.modelSettingsHint }}</p>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.modelUseWorker' @click='settings.modelUseWorker = !settings.modelUseWorker'><span>{{ copy.modelUseWorker }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
          <label class='settings-control-row'><span>{{ copy.modelWorkerTimeout }}</span><span class='settings-unit-input'><input class='demo-field' v-model.number='settings.modelWorkerTimeoutSeconds' type='number' min='10' max='600' step='10' required :disabled='!settings.modelUseWorker' /><i>s</i></span></label>
          <label class='settings-control-row'>
            <span>{{ copy.modelLinearUnit }}</span>
            <select class='demo-field' v-model='settings.modelLinearUnit'>
              <option value='millimeter'>{{ copy.modelUnitMillimeter }}</option>
              <option value='centimeter'>{{ copy.modelUnitCentimeter }}</option>
              <option value='meter'>{{ copy.modelUnitMeter }}</option>
              <option value='inch'>{{ copy.modelUnitInch }}</option>
              <option value='foot'>{{ copy.modelUnitFoot }}</option>
            </select>
          </label>
          <label class='settings-control-row'>
            <span>{{ copy.modelDeflectionType }}</span>
            <select class='demo-field' v-model='settings.modelLinearDeflectionType'>
              <option value='bounding_box_ratio'>{{ copy.modelDeflectionRatio }}</option>
              <option value='absolute_value'>{{ copy.modelDeflectionAbsolute }}</option>
            </select>
          </label>
          <label class='settings-control-row'><span>{{ copy.modelLinearDeflection }}</span><input class='demo-field' v-model.number='settings.modelLinearDeflection' type='number' min='0.000001' max='1000' step='any' required /></label>
          <label class='settings-control-row'><span>{{ copy.modelAngularDeflection }}</span><input class='demo-field' v-model.number='settings.modelAngularDeflection' type='number' min='0.01' max='3.14' step='0.01' required /></label>
        </section>

        <section v-else-if='activeFormatSection === "drawing"' class='settings-section'>
          <header><strong>{{ copy.drawingFormat }}</strong></header>
          <button type='button' class='settings-toggle-row demo-control' :aria-pressed='settings.drawingPreferOfficial' @click='settings.drawingPreferOfficial = !settings.drawingPreferOfficial'><span>{{ copy.preferOfficialDrawing }}</span><span class='settings-toggle-indicator' aria-hidden='true'><i /></span></button>
        </section>

        <p v-else class='settings-empty settings-empty--standalone'>{{ copy.noFormatSettings }}</p>
        <small v-if='activeFormatSection !== "none"' class='settings-reload-hint'>{{ copy.reloadHint }}</small>
      </template>
    </div>

    <p v-if='error' class='settings-error' role='alert'>{{ copy.settingsApplyFailed }}</p>

    <footer class='settings-panel-footer'>
      <span class='demo-visually-hidden' role='status'>{{ applying ? copy.settingsApplying : '' }}</span>
      <button type='button' class='settings-reset demo-button' :disabled='applying' @click='emit("reset")'>{{ copy.resetDefaults }}</button>
      <button type='button' class='settings-cancel demo-button' :disabled='applying' @click='emit("close")'>{{ copy.cancel }}</button>
      <button type='submit' class='settings-apply demo-button demo-button--primary' :disabled='applying'>
        {{ applying ? copy.settingsApplying : copy.applySettings }}
      </button>
    </footer>
  </form>
</template>

<style scoped src='../../assets/demo-settings-panel.css'></style>
