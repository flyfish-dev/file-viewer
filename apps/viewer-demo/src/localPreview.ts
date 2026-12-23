import { shallowRef } from 'vue'
import { mountViewer } from '@file-viewer/web'
import { extensionOf } from './composables/useDemoFileTypes'
import { useDemoViewerOptions } from './composables/useDemoViewerOptions'
import { createDefaultViewerSettings, resolveDemoFormatSettingsSection } from './composables/useDemoViewerSettings'

let active: ReturnType<typeof mountViewer> | undefined

export function closePreview() {
  active?.destroy()
  active = undefined
}

// Keep the same renderer registry, specialist assets and defaults as the
// product demo without booting its sample library, history, or URL handlers.
export async function openPreview(file: File) {
  const { viewerOptions } = useDemoViewerOptions({
    runtimeOptions: shallowRef({}),
    locale: shallowRef('zh-CN'),
    demoTheme: shallowRef('system'),
    demoDensity: shallowRef('compact'),
    immersiveMode: shallowRef(false),
    previewType: () => extensionOf(file),
    currentFormatSection: () => resolveDemoFormatSettingsSection(file),
    settings: shallowRef(createDefaultViewerSettings({ density: 'compact' })),
    fitMode: shallowRef('default'),
    watermarkEnabled: shallowRef(false)
  })
  const container = document.querySelector<HTMLElement>('#app')
  if (!container) throw Error('Preview container missing')
  closePreview()
  active = mountViewer(container, {
    options: { ...viewerOptions.value, toolbar: true }
  })
  await active.load({ file, filename: file.name, size: file.size })
}
