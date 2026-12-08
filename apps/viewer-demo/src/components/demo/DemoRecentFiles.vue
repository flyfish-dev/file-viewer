<script setup lang='ts'>
import DemoLineIcon from '@/components/demo/DemoLineIcon.vue'
import type { DemoRecentFile } from '@/composables/useDemoRecentFiles'
import type { DemoFileIconMeta } from '@/composables/useDemoFileTypes'
import DemoFileTypeIcon from '@/components/demo/DemoFileTypeIcon.vue'

/**
 * Presentational recent-history card.
 *
 * Persistence, deduplication and local File lifetime stay in the composable/page
 * controller; this component only renders accessible open/dismiss actions.
 */
export type DemoRecentFileDisplayEntry = DemoRecentFile & DemoFileIconMeta & {
  timeLabel: string
  timeIso: string
}

export interface DemoRecentFilesCopy {
  title: string
  close: string
  open: string
  dismiss: string
}

defineProps<{
  entries: readonly DemoRecentFileDisplayEntry[]
  copy: DemoRecentFilesCopy
}>()

const emit = defineEmits<{
  open: [entry: DemoRecentFile]
  dismiss: [id: string]
  close: []
}>()

const labelWithName = (label: string, name: string): string => (
  label.includes('{name}')
    ? label.replace('{name}', name)
    : `${label}: ${name}`
)

const fileTypeLabel = (entry: DemoRecentFileDisplayEntry): string => {
  // MIME types are too wide for the compact badge. Prefer the visible filename
  // extension, then a short non-MIME type or icon label.
  const cleanTarget = entry.iconTarget.split(/[?#]/, 1)[0] || ''
  const fileName = cleanTarget.split('/').at(-1) || entry.name
  const extension = fileName.includes('.') ? fileName.split('.').at(-1) || '' : ''
  const type = entry.type.includes('/') ? '' : entry.type
  return (extension || type || entry.icon).toUpperCase().slice(0, 7)
}
</script>

<template>
  <aside class='demo-recent-files' :aria-label='copy.title'>
    <header class='demo-recent-files__header'>
      <span class='demo-recent-files__heading'>
        <DemoLineIcon name='history' :size='18' />
        <strong>{{ copy.title }}</strong>
      </span>
      <button
        type='button'
        class='demo-icon-button demo-recent-files__close'
        :aria-label='copy.close'
        @click='emit("close")'
      >
        <DemoLineIcon name='x' :size='16' />
      </button>
    </header>

    <ul class='demo-recent-files__list'>
      <li v-for='entry in entries' :key='entry.id' class='demo-recent-files__item'>
        <button
          type='button'
          class='demo-recent-files__open'
          :aria-label='labelWithName(copy.open, entry.name)'
          @click='emit("open", entry)'
        >
          <DemoFileTypeIcon :meta='entry' :size='30' />
          <span class='demo-recent-files__file-copy'>
            <strong :title='entry.name'>{{ entry.name }}</strong>
            <span class='demo-recent-files__meta'>
              <span>{{ fileTypeLabel(entry) }}</span>
              <time class='demo-recent-files__time' :datetime='entry.timeIso'>{{ entry.timeLabel }}</time>
            </span>
          </span>
        </button>
        <button
          type='button'
          class='demo-icon-button demo-recent-files__dismiss'
          :aria-label='labelWithName(copy.dismiss, entry.name)'
          @click.stop='emit("dismiss", entry.id)'
        >
          <DemoLineIcon name='x' :size='14' />
        </button>
      </li>
    </ul>
  </aside>
</template>

<style scoped>
.demo-recent-files {
  --demo-recent-action-size: var(--demo-control-height, 36px);
  position: fixed;
  z-index: 34;
  left: clamp(18px, 2.3vw, 34px);
  bottom: clamp(20px, 3.2vh, 34px);
  width: min(272px, calc(100vw - 36px));
  max-height: min(390px, calc(100vh - 40px));
  max-height: min(390px, calc(100dvh - 40px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--demo-ui-divider, var(--demo-border));
  border-radius: var(--demo-radius-panel, 18px);
  background: var(--demo-panel-surface, var(--demo-surface-strong));
  color: var(--demo-ui-text, var(--demo-text));
  box-shadow: var(--demo-panel-shadow, var(--demo-floating-shadow));
  animation: recent-files-enter var(--demo-motion-enter, 220ms) var(--demo-overlay-ease, ease-out) both;
}

.demo-recent-files__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--demo-space-2, 8px);
  padding: var(--demo-space-1, 4px) var(--demo-space-2, 8px) var(--demo-space-1, 4px) var(--demo-space-3, 12px);
  border-bottom: 1px solid var(--demo-ui-divider, var(--demo-border));
}

.demo-recent-files__heading {
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: var(--demo-space-2, 8px);
}

.demo-recent-files__heading svg { flex: 0 0 auto; color: var(--demo-ui-muted, var(--demo-muted)); }

.demo-recent-files__heading strong {
  font-size: var(--demo-label-font-size, 0.875rem);
  font-weight: 650;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.demo-recent-files__close,
.demo-recent-files__dismiss {
  flex: 0 0 auto;
  width: var(--demo-recent-action-size);
  height: var(--demo-recent-action-size);
}

.demo-recent-files__list {
  min-height: 0;
  margin: 0;
  padding: var(--demo-space-1, 4px) var(--demo-space-2, 8px);
  overflow-x: hidden;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
  scrollbar-color: var(--demo-scrollbar-thumb) transparent;
}

.demo-recent-files__item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--demo-recent-action-size);
  align-items: center;
  min-height: 48px;
  border: 1px solid transparent;
  border-radius: var(--demo-radius-control, 10px);
  transition: border-color var(--demo-motion-fast, 140ms), background-color var(--demo-motion-fast, 140ms);
}

.demo-recent-files__item:hover,
.demo-recent-files__item:focus-within {
  border-color: var(--demo-ui-divider, var(--demo-border));
  background: var(--demo-ui-field, var(--demo-surface-soft));
}

.demo-recent-files__open {
  appearance: none;
  min-width: 0;
  min-height: 46px;
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr);
  align-items: center;
  gap: var(--demo-space-2, 8px);
  padding: var(--demo-space-1, 4px) var(--demo-space-1, 4px) var(--demo-space-1, 4px) var(--demo-space-2, 8px);
  border: 0;
  border-radius: var(--demo-radius-control, 10px);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.demo-recent-files__open:focus-visible {
  outline: 2px solid var(--demo-ui-focus, var(--demo-accent-strong));
  outline-offset: -2px;
}

.demo-recent-files__file-copy {
  min-width: 0;
  display: grid;
  gap: 2px;
}

.demo-recent-files__file-copy strong {
  overflow: hidden;
  font-size: 0.8125rem;
  font-weight: 650;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.demo-recent-files__meta {
  display: flex;
  flex-wrap: wrap;
  column-gap: var(--demo-space-2, 8px);
  color: var(--demo-ui-muted, var(--demo-muted));
  font-size: var(--demo-meta-font-size, 0.75rem);
  line-height: 1.4;
}

.demo-recent-files__meta > span { font-weight: 650; }
.demo-recent-files__time {
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

@media (hover: hover) {
  .demo-recent-files__dismiss {
    opacity: 0;
  }

  .demo-recent-files__item:hover .demo-recent-files__dismiss,
  .demo-recent-files__item:focus-within .demo-recent-files__dismiss {
    opacity: 1;
  }
}

@media (max-width: 720px) {
  .demo-recent-files {
    left: 12px;
    right: 12px;
    bottom: calc(76px + env(safe-area-inset-bottom));
    width: auto;
    max-height: min(350px, calc(100vh - 112px));
    max-height: min(350px, calc(100dvh - 112px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .demo-recent-files {
    animation: none;
  }

  .demo-recent-files__item {
    transition: none;
  }
}

@keyframes recent-files-enter {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
