import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const readProjectFile = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const helloWorldSource = readProjectFile('apps/viewer-demo/src/components/HelloWorld.vue')
const viewerOperationsSource = readProjectFile('apps/viewer-demo/src/composables/useDemoViewerOperations.ts')
const immersiveShellCss = readProjectFile('apps/viewer-demo/src/assets/demo-shell-immersive.css')
const demoCopySource = readProjectFile('apps/viewer-demo/src/composables/useDemoCopy.ts')

const readTemplateSection = (start: string, end: string) => {
  const startIndex = helloWorldSource.indexOf(start)
  const endIndex = helloWorldSource.indexOf(end, startIndex)
  expect(startIndex, start).toBeGreaterThanOrEqual(0)
  expect(endIndex, end).toBeGreaterThan(startIndex)
  return helloWorldSource.slice(startIndex, endIndex)
}

describe('demo global zoom controls', () => {
  it('keeps one stable desktop zoom cluster with provider-backed disabled states', () => {
    const statusDock = readTemplateSection("<div class='viewer-status-dock'", "</section>")

    expect(statusDock).toContain("class='viewer-zoom-controls'")
    expect(statusDock).toContain("data-demo-zoom-action='out'")
    expect(statusDock).toContain("data-demo-zoom-action='reset'")
    expect(statusDock).toContain("data-demo-zoom-action='in'")
    expect(statusDock).toContain("data-demo-zoom-action='fit'")
    expect(statusDock).toContain("!viewerAvailability.zoomOut")
    expect(statusDock).toContain("!viewerAvailability.zoomReset")
    expect(statusDock).toContain("!viewerAvailability.zoomIn")
    expect(statusDock).toContain("!viewerAvailability.zoom")
    expect(statusDock).toContain("aria-live='polite'")
    expect(statusDock).toContain("{{ viewerZoomDisplayLabel }}")
  })

  it('removes the duplicate desktop fit action while retaining fit inside mobile More', () => {
    const rightToolbar = readTemplateSection("<nav class='immersive-right-toolbar'", "</nav>")
    const mobileActions = readTemplateSection("class='mobile-action-zoom-grid'", "</div>")

    expect(rightToolbar).not.toContain('fitCurrentDocument')
    expect(mobileActions).toContain("@click='fitCurrentDocument'")
    expect(immersiveShellCss).toContain("@media (max-width: 720px)")
    expect(immersiveShellCss).toContain(".viewer-status-dock {\n    display: none;")
  })

  it('clears stale zoom data on provider changes and ignores late async results', () => {
    expect(helloWorldSource.match(/@load-start='handleViewerLoadStart'/g)).toHaveLength(2)
    expect(viewerOperationsSource).toContain('providerEpoch += 1')
    expect(viewerOperationsSource).toContain('viewerAvailability.value = emptyAvailability()')
    expect(viewerOperationsSource).toContain('viewerZoomState.value = emptyZoomState()')
    expect(viewerOperationsSource).toContain('if (requestEpoch === providerEpoch && result?.applied)')
    expect(viewerOperationsSource).toContain('requestEpoch !== providerEpoch')
    expect(viewerOperationsSource).toContain('viewerZoomState.value.label')
    expect(viewerOperationsSource).toContain(": '—'")
  })

  it('provides localized zoom-group labels and stable accessible controls', () => {
    expect(demoCopySource).toContain("zoomControls: '缩放控制'")
    expect(demoCopySource).toContain("zoomControls: 'Zoom controls'")
    expect(immersiveShellCss).toContain('.viewer-zoom-button,')
    expect(immersiveShellCss).toContain('.viewer-zoom-meter {')
    expect(immersiveShellCss).toContain('.viewer-zoom-button:disabled,')
    expect(immersiveShellCss).toContain('.viewer-status-dock button:focus-visible')
  })
})
