import { onBeforeUnmount, onMounted, shallowRef } from 'vue'

/** Keep mobile panels inside the visible area when an on-screen keyboard opens. */
export function useDemoVisualViewport() {
  const style = shallowRef<Record<string, string>>({})
  const viewport = window.visualViewport

  function update() {
    if (!viewport || window.innerWidth > 720 || viewport.scale !== 1 ||
      window.innerHeight - viewport.height < 80) {
      if (Object.keys(style.value).length) style.value = {}
      return
    }
    const top = Math.max(0, viewport.offsetTop)
    const bottom = Math.max(0, window.innerHeight - viewport.height - top)
    style.value = {
      '--demo-visual-viewport-height': `${Math.round(viewport.height)}px`,
      '--demo-visual-viewport-top': `${Math.round(top)}px`,
      '--demo-visual-viewport-bottom': `${Math.round(bottom)}px`
    }
  }

  onMounted(() => {
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    update()
  })
  onBeforeUnmount(() => {
    viewport?.removeEventListener('resize', update)
    viewport?.removeEventListener('scroll', update)
    window.removeEventListener('resize', update)
  })

  return style
}
