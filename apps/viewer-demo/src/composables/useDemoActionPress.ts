import { onBeforeUnmount, onMounted } from 'vue'

const shell = '.demo-shell, .snippet-dialog-backdrop'
const action = 'button, .rail-brand, .viewer-github-link, .office-demo-link, .desktop-upload-dropzone'
const blocked = '.viewport, .mobile-control-backdrop, [inert]'
const disabled = ':disabled, [aria-disabled="true"]'

// Native :active is inconsistent during held touch or keyboard activation.
// Keep the visual state separate from the native click, scroll and focus events.
export function useDemoActionPress() {
  let pressed: Element | null = null
  let pointerId: number | null = null
  let spacePressed = false

  function clearPress() {
    pressed?.removeAttribute('data-demo-pressed')
    pressed = null
    pointerId = null
    spacePressed = false
  }

  function findAction(target: EventTarget | null) {
    const element = target instanceof Element ? target.closest(action) : null
    if (!element?.closest(shell) || element.closest(blocked) || element.matches(disabled)) return null
    return element
  }

  function markPress(target: Element) {
    clearPress()
    pressed = target
    target.setAttribute('data-demo-pressed', '')
  }

  function startPress(event: PointerEvent) {
    if (event.pointerType !== 'touch' || !event.isPrimary) return
    const target = findAction(event.target)
    if (!target) return
    markPress(target)
    pointerId = event.pointerId
  }

  function endPress(event: PointerEvent) {
    if (event.pointerId === pointerId) clearPress()
  }

  function startSpacePress(event: KeyboardEvent) {
    if (event.key !== ' ' || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
    const target = findAction(event.target)
    if (!(target instanceof HTMLButtonElement)) return
    markPress(target)
    spacePressed = true
  }

  function endSpacePress(event: KeyboardEvent) {
    if (event.key === ' ' && spacePressed) clearPress()
  }

  onMounted(() => {
    const listenerOptions = { capture: true, passive: true }
    window.addEventListener('pointerdown', startPress, listenerOptions)
    window.addEventListener('pointerup', endPress, listenerOptions)
    window.addEventListener('pointercancel', endPress, listenerOptions)
    window.addEventListener('keydown', startSpacePress, listenerOptions)
    window.addEventListener('keyup', endSpacePress, listenerOptions)
    window.addEventListener('blur', clearPress)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('pointerdown', startPress, true)
    window.removeEventListener('pointerup', endPress, true)
    window.removeEventListener('pointercancel', endPress, true)
    window.removeEventListener('keydown', startSpacePress, true)
    window.removeEventListener('keyup', endSpacePress, true)
    window.removeEventListener('blur', clearPress)
    clearPress()
  })
}
