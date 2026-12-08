import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref, shallowRef } from 'vue'
import type { FileViewerPublicApi, FileViewerViewState } from '@file-viewer/core'
import { useDemoCopy } from '../apps/viewer-demo/src/composables/useDemoCopy'
import {
  createDefaultViewerSettings,
  createDemoModelOptions,
  rendererSettingsChanged,
  resolveDemoFormatSettingsSection,
  useDemoViewerSettings
} from '../apps/viewer-demo/src/composables/useDemoViewerSettings'

describe('demo model settings', () => {
  it('exposes revision and HTML view defaults and refreshes changed views', () => {
    const settings = createDefaultViewerSettings()
    expect(settings.docxReviewMode).toBe('all')
    expect(settings.textHtmlView).toBe('preview')
    expect(rendererSettingsChanged(settings, { ...settings, docxReviewMode: 'original' })).toBe(true)
    expect(rendererSettingsChanged(settings, { ...settings, textHtmlView: 'source' })).toBe(true)
    const panel = readFileSync(new URL('../apps/viewer-demo/src/components/demo/DemoViewerSettingsPanel.vue', import.meta.url), 'utf8')
    expect(panel).toContain('settings.docxReviewMode')
    expect(panel).toContain('settings.textHtmlView')
    const { getCopy } = useDemoCopy(ref('zh-CN'))
    for (const locale of ['zh-CN', 'en-US', 'ja-JP', 'de-DE'] as const) {
      for (const name of ['reviewMode', 'reviewAll', 'reviewFinal', 'reviewOriginal', 'htmlInitialView', 'htmlPreview', 'htmlSource']) {
        expect(getCopy(locale)[name], `${locale}/${name}`).toBeTruthy()
      }
    }
  })
  it('keeps Word print-layout TOC leaders and cached page numbers visible by default', () => {
    expect(createDefaultViewerSettings().docxHideWebHiddenContent).toBe(false)
  })

  it('keeps the settings panel and draft available after an apply error', async () => {
    const error = new Error('Fit failed')
    const shellTheme = ref('light')
    const settings = useDemoViewerSettings({
      initialTheme: ref('light' as const),
      initialDensity: ref('comfortable' as const),
      fileViewerRef: ref(null),
      applyTheme: value => { shellTheme.value = value },
      applyFit: () => { throw error },
      onApplyError: ({ previous }) => { shellTheme.value = previous.theme }
    })
    settings.openSettingsPanel()
    settings.settingsDraft.value.theme = 'dark'
    settings.settingsDraft.value.fitMode = 'width'

    expect(await settings.applySettings()).toBeNull()
    expect(settings.appliedViewerSettings.value.theme).toBe('light')
    expect(shellTheme.value).toBe('light')
    expect(settings.settingsDraft.value.theme).toBe('dark')
    expect(settings.settingsApplyError.value).toBe(error)
    expect(settings.settingsPanelOpen.value).toBe(true)
    expect(settings.settingsApplying.value).toBe(false)
  })

  it('routes OCCT and other model-family files to the model settings section', () => {
    for (const target of ['part.step', 'part.stp', 'part.iges', 'part.igs', 'part.brep', 'scene.glb']) {
      expect(resolveDemoFormatSettingsSection(target), target).toBe('model')
    }
    expect(resolveDemoFormatSettingsSection('map.geojson')).toBe('geo')
  })

  it('keeps self-hosted runtime URLs while applying professional OCCT defaults', () => {
    const settings = createDefaultViewerSettings()
    const options = createDemoModelOptions(settings, {
      workerUrl: '/private/viewer/occt-worker.js',
      runtimeUrl: '/private/viewer/occt-import-js.js',
      wasmUrl: '/private/viewer/occt-import-js.wasm',
      useWorker: false
    })

    expect(options).toEqual({
      workerUrl: '/private/viewer/occt-worker.js',
      runtimeUrl: '/private/viewer/occt-import-js.js',
      wasmUrl: '/private/viewer/occt-import-js.wasm',
      useWorker: true,
      workerTimeoutMs: 120_000,
      linearUnit: 'millimeter',
      linearDeflectionType: 'bounding_box_ratio',
      linearDeflection: 0.001,
      angularDeflection: 0.5
    })
  })

  it('refreshes the active renderer when any model parsing control changes', () => {
    const current = createDefaultViewerSettings()
    const changes = {
      modelUseWorker: false,
      modelWorkerTimeoutSeconds: 60,
      modelLinearUnit: 'meter' as const,
      modelLinearDeflectionType: 'absolute_value' as const,
      modelLinearDeflection: 0.01,
      modelAngularDeflection: 0.25
    }

    for (const [key, value] of Object.entries(changes)) {
      expect(rendererSettingsChanged(current, { ...current, [key]: value }), key).toBe(true)
    }
  })

  it('stores inactive format options without reloading or fitting the current preview', async () => {
    const viewer = mockViewer()
    const applyFit = vi.fn()
    const settings = useDemoViewerSettings({
      initialTheme: 'light',
      initialDensity: 'comfortable',
      fileViewerRef: shallowRef(viewer.api),
      initialSettings: { fitMode: 'width' },
      currentFormatSection: () => 'word',
      applyFit
    })

    const result = await settings.applySettings({ pdfRotation: 90 })
    expect(result).toMatchObject({ rendererRefreshed: false, fitSettingsChanged: false })
    expect(settings.appliedViewerSettings.value.pdfRotation).toBe(90)
    expect(settings.viewerRevision.value).toBe(0)
    expect(applyFit).not.toHaveBeenCalled()
    expect(viewer.getViewState).not.toHaveBeenCalled()
    expect(rendererSettingsChanged(result!.previous, { ...result!.previous, searchEnabled: false }, 'none')).toBe(true)
  })

  it('closes an unchanged draft and only applies the quick fit patch', async () => {
    const viewer = mockViewer()
    const applyFit = vi.fn()
    const settings = useDemoViewerSettings({
      initialTheme: 'light',
      initialDensity: 'comfortable',
      fileViewerRef: shallowRef(viewer.api),
      currentFormatSection: 'pdf',
      applyFit
    })
    settings.openSettingsPanel()
    await settings.applySettings()
    expect(settings.settingsPanelOpen.value).toBe(false)
    expect(settings.settingsNoticeVisible.value).toBe(false)
    expect(applyFit).not.toHaveBeenCalled()

    settings.settingsDraft.value.pdfRotation = 90
    await settings.applySettings({ fitMode: 'contain', fitPadding: 36 })
    expect(settings.appliedViewerSettings.value.pdfRotation).toBe(0)
    expect(applyFit).toHaveBeenCalledOnce()
    expect(applyFit).toHaveBeenCalledWith(
      expect.objectContaining({ fitMode: 'contain', fitPadding: 36 }),
      expect.objectContaining({ fitSettingsChanged: true, needsRendererRefresh: false })
    )
  })

  it('lets selected PDF rotation and navigation win over the old snapshot and refits last', async () => {
    const viewer = mockViewer({
      renderer: 'pdf',
      scale: 2,
      rotation: 0,
      page: 3,
      scroll: { top: 1500, topRatio: 0.4 },
      navigation: { visible: false, mode: 'outline' }
    })
    const newViewer = mockViewer()
    const viewerRef = shallowRef(viewer.api)
    const settings = useDemoViewerSettings({
      initialTheme: 'light',
      initialDensity: 'comfortable',
      currentFormatSection: 'pdf',
      fileViewerRef: viewerRef
    })
    const result = await settings.applySettings({
      pdfRotation: 90,
      pdfDefaultNavigationVisible: true,
      pdfThumbnails: false,
      fitMode: 'height',
      fitResize: 'always'
    })

    expect(result).toMatchObject({ rendererRefreshed: true, fitSettingsChanged: true })
    expect(settings.viewerRevision.value).toBe(1)
    expect(settings.pendingViewState.value).toEqual({
      renderer: 'pdf',
      page: 3,
      navigation: { mode: 'outline' },
      scroll: undefined
    })
    expect(settings.settingsNoticeVisible.value).toBe(false)
    expect(settings.settingsApplying.value).toBe(true)

    viewerRef.value = newViewer.api
    await settings.handleViewerLoadComplete()
    expect(newViewer.applyViewState).toHaveBeenCalledWith(expect.objectContaining({ page: 3 }), {
      action: 'restore',
      source: 'viewer'
    })
    expect(newViewer.fitToView).toHaveBeenCalledWith(expect.objectContaining({ mode: 'height', resize: 'always' }))
    expect(newViewer.applyViewState.mock.invocationCallOrder[0]).toBeLessThan(newViewer.fitToView.mock.invocationCallOrder[0])
    expect(settings.settingsNoticeVisible.value).toBe(true)
    expect(settings.settingsApplying.value).toBe(false)
    await settings.handleViewerLoadComplete()
    expect(newViewer.fitToView).toHaveBeenCalledOnce()
  })

  it('remounts for renderer default fit and restores location without an old zoom', async () => {
    const viewer = mockViewer({ scale: 2, scroll: { top: 320, topRatio: 0.3 } })
    const newViewer = mockViewer()
    const viewerRef = shallowRef(viewer.api)
    const settings = useDemoViewerSettings({
      initialTheme: 'light',
      initialDensity: 'comfortable',
      fileViewerRef: viewerRef,
      initialSettings: { fitMode: 'width' }
    })
    const result = await settings.applySettings({ fitMode: 'default' })
    expect(result).toMatchObject({ rendererRefreshed: true, fitSettingsChanged: true })
    expect(settings.pendingViewState.value).toEqual({ scroll: { topRatio: 0.3, leftRatio: undefined } })
    viewerRef.value = newViewer.api
    await settings.handleViewerLoadComplete()
    expect(viewer.fitToView).not.toHaveBeenCalled()
    expect(newViewer.fitToView).not.toHaveBeenCalled()
  })

  it('lets updated map fit padding choose its own center and zoom', async () => {
    const viewer = mockViewer({ renderer: 'geo', scale: 7, extra: { center: [1, 2] } })
    const settings = useDemoViewerSettings({
      initialTheme: 'light',
      initialDensity: 'comfortable',
      fileViewerRef: shallowRef(viewer.api),
      currentFormatSection: 'geo'
    })
    expect(await settings.applySettings({ geoFitPadding: 64 })).toMatchObject({ rendererRefreshed: true })
    await settings.handleViewerLoadComplete()
    expect(viewer.applyViewState).not.toHaveBeenCalled()
    expect(settings.settingsNoticeVisible.value).toBe(true)
  })

  it('waits for renderer readiness and suppresses failure or superseded success', async () => {
    const viewer = mockViewer()
    const settings = useDemoViewerSettings({
      initialTheme: 'light',
      initialDensity: 'comfortable',
      currentFormatSection: 'pdf',
      fileViewerRef: shallowRef(viewer.api)
    })
    await settings.applySettings({ pdfRotation: 90 })
    expect(settings.settingsNoticeVisible.value).toBe(false)
    settings.handleViewerLoadError('Unable to render')
    await settings.handleViewerLoadComplete()
    expect(settings.settingsApplyError.value).toBe('Unable to render')
    expect(settings.settingsNoticeVisible.value).toBe(false)
    expect(settings.settingsApplying.value).toBe(false)

    await settings.applySettings({ pdfNavigation: false })
    await settings.handleViewerLoadComplete()
    expect(settings.settingsNoticeVisible.value).toBe(true)

    await settings.applySettings({ pdfNavigation: true })
    const finish = settings.handleViewerLoadComplete()
    settings.clearPendingViewState()
    await nextTick()
    await finish
    expect(settings.settingsNoticeVisible.value).toBe(false)
    expect(settings.settingsApplying.value).toBe(false)
  })

  it('exposes each model option in the complete settings panel', () => {
    const panelSource = readFileSync(
      new URL('../apps/viewer-demo/src/components/demo/DemoViewerSettingsPanel.vue', import.meta.url),
      'utf8'
    )

    expect(panelSource).toContain("<option value='model'>")
    for (const field of [
      'modelUseWorker',
      'modelWorkerTimeoutSeconds',
      'modelLinearUnit',
      'modelLinearDeflectionType',
      'modelLinearDeflection',
      'modelAngularDeflection'
    ]) {
      expect(panelSource, field).toContain(`settings.${field}`)
    }

    const { getCopy } = useDemoCopy(ref('zh-CN'))
    expect(getCopy('zh-CN').modelUseWorker).toBe('在 Worker 中解析')
    expect(getCopy('en-US').modelUseWorker).toBe('Parse in a Worker')
  })
})

function mockViewer(state: FileViewerViewState | null = null) {
  const getViewState = vi.fn(() => state)
  const applyViewState = vi.fn(async (value: FileViewerViewState) => value)
  const fitToView = vi.fn(async (_options?: unknown) => ({ applied: true }))
  const api = { getViewState, applyViewState, fitToView } as unknown as FileViewerPublicApi
  return { api, getViewState, applyViewState, fitToView }
}
