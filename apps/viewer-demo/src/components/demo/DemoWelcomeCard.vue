<script setup lang='ts'>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import DemoLineIcon from '@/components/demo/DemoLineIcon.vue'
import type { DemoFileIconMeta } from '@/composables/useDemoFileTypes'
import type { DemoWelcomeCopy, DemoWelcomeExampleKind } from '@/composables/useDemoWelcome'
import DemoFileTypeIcon from '@/components/demo/DemoFileTypeIcon.vue'

export type DemoWelcomeSample = DemoFileIconMeta & {
  url: string
  name: string
  filename: string
  kind: DemoWelcomeExampleKind
  preview?: string
  bytes?: number
  attribution?: string
}

defineProps<{ copy: DemoWelcomeCopy; samples: readonly DemoWelcomeSample[] }>()
const emit = defineEmits<{ close: []; sample: [url: string]; file: [file: File] }>()
const dragging = ref(false)
const failedPreviews = ref<Record<string, boolean>>({})
const cardRef = ref<HTMLElement>()
let previousFocus: HTMLElement | null = null

onMounted(() => {
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  cardRef.value?.focus({ preventScroll: true })
})

onBeforeUnmount(() => {
  if (!cardRef.value?.contains(document.activeElement)) return
  const target = previousFocus?.isConnected && previousFocus !== document.body
    ? previousFocus : document.querySelector<HTMLElement>('.rail-brand')
  target?.focus({ preventScroll: true })
})

const sampleFormat = (url: string) => (url.split(/[?#]/)[0]?.split('.').pop() || '').toUpperCase()
const fileSize = (bytes: number) => bytes >= 1024 * 1024
  ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

function handleDrop(event: DragEvent) {
  dragging.value = false
  const file = event.dataTransfer?.files?.item(0)
  if (file) emit('file', file)
}
</script>

<template>
  <section
    ref='cardRef'
    class='demo-welcome'
    :class='{ "demo-welcome--dragging": dragging }'
    role='dialog'
    aria-modal='false'
    aria-labelledby='demo-welcome-title'
    aria-describedby='demo-welcome-description'
    tabindex='-1'
    @keydown.esc.stop='emit("close")'
    @dragover.prevent='dragging = true'
    @dragleave='dragging = false'
    @drop.prevent='handleDrop'
  >
    <header class='demo-welcome__header'>
      <div>
        <p class='demo-welcome__eyebrow'>{{ copy.eyebrow }}</p>
        <h2 id='demo-welcome-title'>{{ copy.title }}</h2>
        <p id='demo-welcome-description' class='demo-welcome__description'>{{ copy.description }}</p>
      </div>
      <button type='button' class='demo-icon-button demo-welcome__close' :aria-label='copy.close' @click='emit("close")'>
        <DemoLineIcon name='x' :size='18' />
      </button>
    </header>

    <ul class='demo-welcome__samples' :aria-label='copy.featured'>
      <li v-for='sample in samples' :key='sample.url'>
        <button
          type='button'
          class='demo-welcome__file'
          :title='sample.filename'
          :aria-label='`${copy.examples[sample.kind].title}: ${sample.filename}`'
          @click='emit("sample", sample.url)'
        >
          <span class='demo-welcome__preview' :class='`demo-welcome__preview--${sample.kind}`'>
            <img
              v-if='sample.preview && !failedPreviews[sample.url]'
              :src='sample.preview'
              alt=''
              decoding='async'
              @error='failedPreviews[sample.url] = true'
            />
            <span v-else class='demo-welcome__preview-fallback'>
              <DemoFileTypeIcon :meta='sample' :size='42' />
              <span>{{ copy.previewUnavailable }}</span>
            </span>
            <span class='demo-welcome__format'>{{ sampleFormat(sample.url) }}</span>
          </span>
          <span class='demo-welcome__file-body'>
            <span class='demo-welcome__file-title'>
              <strong>{{ copy.examples[sample.kind].title }}</strong>
              <DemoLineIcon name='arrow-up-right' :size='17' />
            </span>
            <span class='demo-welcome__file-description'>{{ copy.examples[sample.kind].description }}</span>
            <span class='demo-welcome__file-meta'>
              <span class='demo-welcome__filename'>{{ sample.filename }}</span>
              <span v-if='sample.bytes'>{{ fileSize(sample.bytes) }}</span>
            </span>
          </span>
        </button>
      </li>
    </ul>

    <footer class='demo-welcome__hint'>
      <span><DemoLineIcon name='upload' :size='15' />{{ copy.drop }}</span>
      <span><DemoLineIcon name='shield-check' :size='15' />{{ copy.privacy }}</span>
      <a v-for='sample in samples.filter(entry => entry.attribution)' :key='sample.url'
         :href='sample.attribution' target='_blank' rel='noopener noreferrer'>{{ copy.modelCredit }}</a>
    </footer>
  </section>
</template>

<style scoped>
.demo-welcome {
  position: fixed;
  z-index: 78;
  left: 50%;
  bottom: 96px;
  transform: translateX(-50%);
  width: min(960px, calc(100vw - 48px));
  max-height: calc(100dvh - 196px);
  overflow: auto;
  overscroll-behavior: contain;
  box-sizing: border-box;
  padding: var(--demo-panel-padding, 16px);
  border: 1px solid var(--demo-ui-divider, var(--demo-border));
  border-radius: var(--demo-radius-panel, 18px);
  background: var(--demo-panel-surface, var(--demo-surface-strong));
  color: var(--demo-ui-text, var(--demo-text));
  box-shadow: var(--demo-panel-shadow, var(--demo-floating-shadow));
}
.demo-welcome:focus { outline: none; }
.demo-welcome--dragging {
  border-color: var(--demo-ui-accent, var(--demo-accent-strong));
  outline: 2px dashed var(--demo-ui-accent, var(--demo-accent-strong));
  outline-offset: -6px;
}
.demo-welcome__file {
  appearance: none;
  font: inherit;
  cursor: pointer;
}
.demo-welcome__file:focus-visible,
.demo-welcome__hint a:focus-visible {
  outline: 2px solid var(--demo-ui-focus, var(--demo-accent-strong));
  outline-offset: 2px;
}
.demo-welcome__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--demo-space-3, 12px);
}
.demo-welcome__header > div { min-width: 0; }
.demo-welcome__eyebrow {
  margin: 0 0 var(--demo-space-1, 4px);
  color: var(--demo-ui-accent, var(--demo-accent-strong));
  font-size: var(--demo-meta-font-size, 0.75rem);
  font-weight: 650;
  line-height: 1.4;
}
.demo-welcome h2 {
  margin: 0;
  font-size: 1.375rem;
  line-height: 1.25;
  font-weight: 680;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}
.demo-welcome__description {
  margin: var(--demo-space-1, 4px) 0 0;
  color: var(--demo-ui-muted, var(--demo-muted));
  font-size: 0.8125rem;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.demo-welcome__close {
  flex: 0 0 auto;
  margin: -4px -4px 0 0;
}
.demo-welcome__samples {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
  gap: var(--demo-space-3, 12px);
  margin: var(--demo-space-4, 16px) 0 0;
  padding: 0;
  list-style: none;
}
.demo-welcome__samples li { display: flex; min-width: 0; }
.demo-welcome__file {
  min-width: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  text-align: left;
  border: 1px solid var(--demo-ui-divider, var(--demo-border));
  border-radius: var(--demo-radius-control, 10px);
  background: var(--demo-ui-field, var(--demo-surface-strong));
  color: inherit;
}
.demo-welcome__file:hover { border-color: var(--demo-ui-accent, var(--demo-accent-strong)); }
.demo-welcome__preview {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border-bottom: 1px solid var(--demo-ui-divider, var(--demo-border));
  background: #fff;
}
.demo-welcome__preview img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: contain; }
.demo-welcome__preview--drawing { background: #080c10; }
.demo-welcome__preview--drawing img { object-fit: cover; }
.demo-welcome__preview--document img { object-fit: cover; object-position: center top; }
.demo-welcome__preview-fallback {
  display: grid;
  justify-items: center;
  gap: var(--demo-space-2, 8px);
  padding: var(--demo-space-3, 12px);
  color: #506159;
  font-size: 0.75rem;
  line-height: 1.4;
}
.demo-welcome__preview--drawing .demo-welcome__preview-fallback { color: #d1ddd8; }
.demo-welcome__format {
  position: absolute;
  top: var(--demo-space-2, 8px);
  left: var(--demo-space-2, 8px);
  padding: 3px 6px;
  border: 1px solid var(--demo-ui-divider, var(--demo-border));
  border-radius: 6px;
  background: var(--demo-panel-surface, var(--demo-surface-strong));
  color: var(--demo-ui-text, var(--demo-text));
  font-size: 0.625rem;
  font-weight: 650;
  line-height: 1.2;
}
.demo-welcome__file-body { flex: 1; display: flex; flex-direction: column; gap: var(--demo-space-1, 4px); width: 100%; box-sizing: border-box; padding: var(--demo-space-3, 12px); }
.demo-welcome__file-title { display: flex; align-items: center; justify-content: space-between; gap: var(--demo-space-1, 4px); }
.demo-welcome__file-title strong { font-size: var(--demo-label-font-size, 0.875rem); font-weight: 650; line-height: 1.4; overflow-wrap: anywhere; }
.demo-welcome__file-title svg { flex-shrink: 0; color: var(--demo-ui-muted, var(--demo-muted)); }
.demo-welcome__file:hover .demo-welcome__file-title svg { color: var(--demo-ui-accent, var(--demo-accent-strong)); }
.demo-welcome__file-description { flex: 1; color: var(--demo-ui-muted, var(--demo-muted)); font-size: var(--demo-meta-font-size, 0.75rem); line-height: 1.4; overflow-wrap: anywhere; }
.demo-welcome__file-meta { display: flex; justify-content: space-between; gap: var(--demo-space-2, 8px); padding-top: var(--demo-space-1, 4px); color: var(--demo-ui-muted, var(--demo-muted)); font-size: 0.6875rem; line-height: 1.5; }
.demo-welcome__file-meta > span:last-child { flex-shrink: 0; }
.demo-welcome__filename { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.demo-welcome__hint { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--demo-space-2, 8px) var(--demo-space-4, 16px); margin: var(--demo-space-3, 12px) 0 0; color: var(--demo-ui-muted, var(--demo-muted)); font-size: var(--demo-meta-font-size, 0.75rem); line-height: 1.5; overflow-wrap: anywhere; }
.demo-welcome__hint > span { display: inline-flex; align-items: center; gap: var(--demo-space-1, 4px); }
.demo-welcome__hint svg { flex-shrink: 0; }
.demo-welcome__hint a { color: inherit; text-decoration: underline; text-underline-offset: 3px; }
.demo-welcome__hint a:hover { color: var(--demo-ui-accent, var(--demo-accent-strong)); }
@media (max-width: 720px) {
  .demo-welcome {
    bottom: calc(82px + env(safe-area-inset-bottom));
    width: calc(100vw - 24px);
    max-height: calc(100dvh - 164px);
    padding: var(--demo-space-3, 12px);
  }
  .demo-welcome h2 { font-size: 1.125rem; }
  .demo-welcome__samples { gap: var(--demo-space-2, 8px); margin-top: var(--demo-space-3, 12px); }
  .demo-welcome__file-body { padding: var(--demo-space-2, 8px); }
  .demo-welcome__file-title strong { font-size: 0.8125rem; }
  .demo-welcome__file-meta { flex-wrap: wrap; gap: 2px 8px; }
}
@media (prefers-reduced-motion: no-preference) {
  .demo-welcome { animation: demo-welcome-enter var(--demo-motion-enter, 220ms) var(--demo-overlay-ease, ease-out) both; }
}
@keyframes demo-welcome-enter {
  from { opacity: 0; translate: 0 6px; }
  to { opacity: 1; translate: 0 0; }
}
</style>
