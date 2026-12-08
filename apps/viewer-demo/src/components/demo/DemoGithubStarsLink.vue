<script setup lang='ts'>
import { computed } from 'vue'
import githubMark from '@/assets/github-mark.svg'
import DemoLineIcon from './DemoLineIcon.vue'
import type { DemoLocale } from '@/composables/useDemoCopy'
import { githubRepositoryUrl, useDemoGithubStars } from '@/composables/useDemoGithubStars'

const props = defineProps<{ locale: DemoLocale; repositoryLabel: string }>()

const reading = useDemoGithubStars()
const sourceLabels = {
  'zh-CN': { github: 'GitHub 更新', snapshot: '离线快照' },
  'zh-HK': { github: 'GitHub 更新', snapshot: '離線快照' },
  'zh-TW': { github: 'GitHub 更新', snapshot: '離線快照' },
  'ja-JP': { github: 'GitHub から取得', snapshot: '保存済みスナップショット' },
  'de-DE': { github: 'Von GitHub abgerufen', snapshot: 'Offline-Stand' },
  'ru-RU': { github: 'Получено с GitHub', snapshot: 'Локальный снимок' },
  'en-US': { github: 'Fetched from GitHub', snapshot: 'Offline snapshot' }
}
const numberFormat = computed(() => new Intl.NumberFormat(props.locale))
const formattedCount = computed(() => reading.value ? numberFormat.value.format(reading.value.count) : '')
const starCount = computed(() => {
  const count = formattedCount.value
  if (!count) return ''

  switch (props.locale) {
    case 'zh-CN': return `${count} 个 Star`
    case 'zh-HK':
    case 'zh-TW': return `${count} 個 Star`
    case 'ja-JP': return `${count} スター`
    case 'de-DE': return `${count} Sterne`
    case 'ru-RU': return `Звёзды: ${count}`
    default: return `${count} stars`
  }
})
const accessibleLabel = computed(() => starCount.value
  ? `${props.repositoryLabel} · ${starCount.value}`
  : props.repositoryLabel)
const tooltip = computed(() => {
  if (!reading.value) return props.repositoryLabel

  const date = new Intl.DateTimeFormat(props.locale, { dateStyle: 'medium', timeStyle: 'short' })
    .format(new Date(reading.value.observedAt))
  return `${accessibleLabel.value} · ${sourceLabels[props.locale][reading.value.source]} · ${date}`
})
</script>

<template>
  <a
    class='viewer-github-link'
    :class='{ "viewer-github-link--with-stars": formattedCount }'
    :href='githubRepositoryUrl'
    :aria-label='accessibleLabel'
    :title='tooltip'
    target='_blank'
    rel='noopener noreferrer'
  >
    <img class='viewer-github-mark' :src='githubMark' alt='' width='20' height='20' />
    <span v-if='formattedCount' class='viewer-github-star-count' aria-hidden='true'>
      <DemoLineIcon name='star' :size='12' class='viewer-github-star-glyph' />
      {{ formattedCount }}
    </span>
  </a>
</template>

<style scoped>
.viewer-github-link.viewer-github-link--with-stars {
  width: auto;
  min-width: 44px;
  gap: 6px;
  padding-inline: 10px;
  border-radius: 999px;
}

.viewer-github-mark {
  display: block;
  flex: none;
  opacity: 0.82;
}

:global(.demo-shell[data-demo-theme='dark'] .viewer-github-mark) {
  filter: invert(1);
}

.viewer-github-star-count {
  display: inline-flex;
  align-items: center;
  gap: var(--demo-space-1);
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.viewer-github-star-glyph {
  flex: none;
  color: var(--demo-ui-muted);
}

@media (max-width: 760px) {
  .viewer-github-link.viewer-github-link--with-stars {
    gap: 4px;
    padding-inline: 7px;
  }

  .viewer-github-star-glyph {
    display: none;
  }
}
</style>
