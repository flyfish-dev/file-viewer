<script setup lang='ts'>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import DemoLineIcon from '@/components/demo/DemoLineIcon.vue'
import type { FileViewerOperationAvailability } from '@file-viewer/core'
import type { DemoCopy } from '@/composables/useDemoCopy'

const props = defineProps<{
  open: boolean
  copy: DemoCopy
  showPrint: boolean
  showHtml: boolean
  showZoom: boolean
  availability: Pick<FileViewerOperationAvailability, 'print' | 'exportHtml' | 'zoomReset'>
  watermarkEnabled: boolean
}>()

const actions = computed(() => [
  { key: 'print-direct', icon: 'printer', label: props.copy.printDirect, visible: props.showPrint, disabled: !props.availability.print },
  { key: 'print-mask', icon: 'stamp', label: props.copy.printMask, visible: props.showPrint, disabled: !props.availability.print },
  { key: 'export-html', icon: 'square-code', label: props.copy.exportHtmlTitle, visible: props.showHtml, disabled: !props.availability.exportHtml },
  { key: 'watermark', icon: 'droplet', label: props.copy.watermark, visible: true, disabled: false },
  { key: 'reset-zoom', icon: 'rotate-ccw', label: props.copy.resetZoom, visible: props.showZoom, disabled: !props.availability.zoomReset },
  { key: 'integration', icon: 'code-2', label: props.copy.integration, visible: true, disabled: false },
  { key: 'settings', icon: 'settings-2', label: props.copy.settings, visible: true, disabled: false }
] as const)
const emit = defineEmits<{
  select: [action: typeof actions.value[number]['key']]
  dismiss: []
}>()
const visibleActions = computed(() => actions.value.filter(action => action.visible))

const menu = ref<HTMLElement | null>(null)
const anchor = ref<{
  x: number
  y: number
  buttonSize: number
  viewportHeight: number
  chromeBottom: number
  rail: DOMRect
  dock?: DOMRect
}>()

function measureAnchor() {
  const triggerGroup = menu.value?.parentElement
  const trigger = triggerGroup?.querySelector<HTMLButtonElement>('[data-viewer-action="more"]')
  const rail = triggerGroup?.closest('.immersive-right-toolbar')
  if (!props.open || !trigger?.getClientRects().length || !rail) return
  const bounds = trigger.getBoundingClientRect()
  const shell = rail.closest('.demo-shell')
  const dock = shell?.querySelector('.viewer-status-dock')
  const topChrome = Array.from(shell?.querySelectorAll('.rail-navigation, .viewer-file-identity') || [])
  anchor.value = {
    x: bounds.left + bounds.width / 2,
    y: bounds.top + bounds.height / 2,
    buttonSize: bounds.width,
    viewportHeight: window.innerHeight,
    chromeBottom: Math.max(0, ...topChrome.map(element => element.getBoundingClientRect().bottom)),
    rail: rail.getBoundingClientRect(),
    dock: dock?.getClientRects().length ? dock.getBoundingClientRect() : undefined
  }
}

const positionedActions = computed(() => {
  const count = visibleActions.value.length
  const step = Math.min(30, 150 / (count - 1))
  const radius = 84 + count * 8
  const endAngle = 96
  const arc = (rotation = 0) => visibleActions.value.map((_, index) => {
    const angle = (endAngle - (count - 1 - index) * step + rotation) * Math.PI / 180
    return { x: -Math.cos(angle) * radius, y: Math.sin(angle) * radius }
  })
  let points = arc()
  let sideways = false
  let verticalScale = 1
  let shiftY = 0
  let shiftX = 0
  if (anchor.value) {
    const { x, y, buttonSize, viewportHeight, chromeBottom, rail, dock } = anchor.value
    const clearance = buttonSize / 2 + 10
    const bottomAboveDock = (dock?.top ?? viewportHeight) - clearance
    let top = Math.min(...points.map(point => point.y))
    let bottom = Math.max(...points.map(point => point.y))
    const naturalTop = top + Math.min(y, bottomAboveDock - bottom)
    const topLimit = naturalTop < chromeBottom + clearance ? chromeBottom + clearance : clearance
    if (bottomAboveDock - topLimit < (bottom - top) * 0.86) {
      // Turn the arc sideways when the header and zoom dock leave little vertical room.
      sideways = true
      points = arc(90 - endAngle + (count - 1) * step / 2)
      top = Math.min(...points.map(point => point.y))
      bottom = Math.max(...points.map(point => point.y))
    }
    const span = bottom - top
    // Use the space beside the dock on the shortest windows to keep the circles apart.
    const limit = bottomAboveDock - topLimit >= span * 0.8
      ? bottomAboveDock
      : viewportHeight - clearance
    verticalScale = Math.min(1, Math.max(0, limit - topLimit) / span)
    shiftY = Math.max(topLimit - y - top * verticalScale, Math.min(0, limit - y - bottom * verticalScale))
    for (const point of points) {
      const centerY = y + point.y * verticalScale + shiftY
      for (const obstacle of [rail, dock]) {
        if (obstacle && centerY + clearance > obstacle.top && centerY - clearance < obstacle.bottom) {
          shiftX = Math.min(shiftX, obstacle.left - clearance - x - point.x)
        }
      }
    }
  }

  return visibleActions.value.map((action, index) => {
    const point = points[index]
    return {
      ...action,
      tooltipSide: !sideways && point.y > radius * 0.9 ? 'above' : 'left',
      style: {
        '--fan-x': `${point.x + shiftX}px`,
        '--fan-y': `${point.y * verticalScale + shiftY}px`,
        '--fan-enter-delay': `${index * 8}ms`,
        '--fan-leave-delay': `${(count - 1 - index) * 5}ms`
      }
    }
  })
})

const enabledButtons = () => Array.from(
  menu.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []
)
const focusFirst = () => enabledButtons()[0]?.focus({ preventScroll: true })
defineExpose({ focusFirst })

function handleKeydown(event: KeyboardEvent) {
  const buttons = enabledButtons()
  const current = buttons.indexOf(event.target as HTMLButtonElement)
  let next: number
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowLeft':
      next = (current + 1) % buttons.length
      break
    case 'ArrowUp':
    case 'ArrowRight':
      next = (current - 1 + buttons.length) % buttons.length
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = buttons.length - 1
      break
    case 'Escape':
      event.preventDefault()
      event.stopPropagation()
      emit('dismiss')
      return
    default:
      return
  }
  event.preventDefault()
  buttons[next]?.focus({ preventScroll: true })
}

watch(() => props.open, measureAnchor)
onMounted(() => window.addEventListener('resize', measureAnchor))
onBeforeUnmount(() => window.removeEventListener('resize', measureAnchor))
</script>

<template>
  <div
    id='demo-desktop-more'
    ref='menu'
    class='immersive-more-panel'
    :data-open='open'
    role='menu'
    :aria-label='copy.more'
    :inert='!open'
    @keydown='handleKeydown'
  >
    <button
      v-for='action in positionedActions'
      :key='action.key'
      class='desktop-more-action'
      :style='action.style'
      :data-viewer-action='action.key'
      :data-tooltip-side='action.tooltipSide'
      type='button'
      :role='action.key === "watermark" ? "menuitemcheckbox" : "menuitem"'
      :aria-checked='action.key === "watermark" ? watermarkEnabled : undefined'
      :aria-label='action.label'
      :disabled='action.disabled'
      @click='emit("select", action.key)'
    >
      <span class='desktop-more-action-face' aria-hidden='true'>
        <DemoLineIcon :name='action.icon' :size='19' />
      </span>
      <span class='desktop-more-tooltip' aria-hidden='true'>{{ action.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.immersive-more-panel {
  position: absolute;
  z-index: 1;
  inset-block-end: calc(var(--demo-more-button-size) / 2);
  inset-inline-start: 50%;
  width: 0;
  height: 0;
  overflow: visible;
  pointer-events: none;
}

.desktop-more-action {
  position: absolute;
  inset: 0 auto auto 0;
  box-sizing: border-box;
  width: var(--demo-more-button-size);
  height: var(--demo-more-button-size);
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--demo-ui-text);
  visibility: hidden;
  transform: translate(-50%, -50%) rotate(-14deg) translate(0px, 0px) rotate(14deg) scale(0);
  transition:
    transform var(--demo-motion-exit) cubic-bezier(0.45, 0, 0.75, 0.56) var(--fan-leave-delay),
    visibility 0s linear calc(var(--demo-motion-exit) + var(--fan-leave-delay));
  cursor: pointer;
  pointer-events: none;
}

.immersive-more-panel[data-open='true'] .desktop-more-action {
  visibility: visible;
  transform: translate(-50%, -50%) rotate(0deg) translate(var(--fan-x), var(--fan-y)) rotate(0deg) scale(1);
  transition:
    transform var(--demo-motion-enter) var(--demo-overlay-ease) var(--fan-enter-delay),
    visibility 0s;
  pointer-events: auto;
}

.desktop-more-action-face {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  border: 1px solid var(--demo-ui-divider);
  border-radius: inherit;
  background: var(--demo-panel-surface);
  box-shadow: var(--demo-chrome-shadow);
}

.desktop-more-action-face > svg {
  transition: transform var(--demo-motion-fast) var(--demo-overlay-ease);
}

.desktop-more-action:not(:disabled):is(:hover, :focus-visible) .desktop-more-action-face,
.desktop-more-action[aria-checked='true'] .desktop-more-action-face {
  border-color: var(--demo-ui-accent);
  background: var(--demo-ui-selected);
  color: var(--demo-ui-accent);
}

.desktop-more-action:not(:disabled):hover .desktop-more-action-face {
  box-shadow: var(--demo-panel-shadow);
}

.desktop-more-action:not(:disabled):hover:not(:active) .desktop-more-action-face > svg {
  transform: rotate(-8deg) scale(1.1);
}

.desktop-more-action:disabled {
  color: var(--demo-ui-muted);
  cursor: not-allowed;
}

.desktop-more-action:disabled .desktop-more-action-face > svg {
  opacity: 0.6;
}

.desktop-more-action:focus-visible {
  outline: 2px solid var(--demo-ui-focus);
  outline-offset: 2px;
}

.desktop-more-action:is(:hover, :focus-visible) {
  z-index: 1;
}

.desktop-more-tooltip {
  position: absolute;
  top: 50%;
  right: calc(100% + var(--demo-space-2));
  width: max-content;
  max-width: 13rem;
  padding: 5px var(--demo-space-2);
  border: 1px solid var(--demo-ui-divider);
  border-radius: 7px;
  background: var(--demo-ui-text);
  color: var(--demo-ui-field);
  font: 600 var(--demo-meta-font-size)/1.4 system-ui, sans-serif;
  text-align: center;
  visibility: hidden;
  transform: var(--tooltip-rest-transform, translate(4px, -50%));
  pointer-events: none;
  transition: transform var(--demo-motion-fast) var(--demo-overlay-ease);
}

.desktop-more-action[data-tooltip-side='above'] .desktop-more-tooltip {
  top: auto;
  right: auto;
  bottom: calc(100% + var(--demo-space-2));
  left: 50%;
  --tooltip-rest-transform: translate(-50%, 4px);
  --tooltip-open-transform: translate(-50%, 0);
}

.desktop-more-action:disabled .desktop-more-tooltip {
  transition: none;
}

.immersive-more-panel[data-open='true'] .desktop-more-action:is(:hover, :focus-visible) .desktop-more-tooltip {
  visibility: visible;
  transform: var(--tooltip-open-transform, translate(0, -50%));
}

@media (prefers-reduced-motion: reduce) {
  .desktop-more-action,
  .immersive-more-panel[data-open='true'] .desktop-more-action,
  .desktop-more-action-face,
  .desktop-more-action-face > svg,
  .desktop-more-tooltip {
    transition: none;
  }

  .desktop-more-action:not(:disabled):hover:not(:active) .desktop-more-action-face > svg {
    transform: none;
  }
}
</style>
