<script setup lang='ts'>
import { nextTick, ref } from 'vue'
import DemoLineIcon from '@/components/demo/DemoLineIcon.vue'
import type { DemoCopy } from '@/composables/useDemoCopy'

defineProps<{
  copy: DemoCopy
  summary: string
  canNavigate: boolean
  standalone?: boolean
}>()
const query = defineModel<string>('query', { required: true })
const emit = defineEmits<{
  search: []
  previous: []
  next: []
  close: []
}>()

const input = ref<HTMLInputElement | null>(null)
function focus(select = false) {
  input.value?.focus()
  if (select) input.value?.select()
}

function clear() {
  query.value = ''
  void nextTick(() => focus())
}

defineExpose({ focus })
</script>

<template>
  <form
    class='viewer-search-popover'
    :class='{ "viewer-search-popover--standalone": standalone }'
    role='search'
    :aria-label='copy.searchDocument'
    @submit.prevent='emit("search")'
  >
    <div class='viewer-search-row'>
      <input
        ref='input'
        class='viewer-search-query demo-field'
        type='search'
        enterkeyhint='search'
        v-model='query'
        :placeholder='copy.searchPlaceholder'
        :aria-label='copy.searchDocument'
      />
      <button
        v-if='query'
        type='button'
        class='viewer-search-clear demo-icon-button'
        :title='copy.clearSearchQuery'
        :aria-label='copy.clearSearchQuery'
        @click='clear'
      >
        <DemoLineIcon name='x' class='viewer-search-icon' />
      </button>
    </div>
    <span class='viewer-search-summary' role='status'>{{ summary }}</span>
    <button
      type='button'
      class='viewer-search-previous demo-icon-button'
      :disabled='!canNavigate'
      :title='copy.previousResult'
      :aria-label='copy.previousResult'
      @click='emit("previous")'
    >
      <DemoLineIcon name='chevron-up' class='viewer-search-icon' />
    </button>
    <button
      type='button'
      class='viewer-search-next demo-icon-button'
      :disabled='!canNavigate'
      :title='copy.nextResult'
      :aria-label='copy.nextResult'
      @click='emit("next")'
    >
      <DemoLineIcon name='chevron-down' class='viewer-search-icon' />
    </button>
    <button
      type='button'
      class='viewer-search-close demo-icon-button'
      :title='copy.closeSearch'
      :aria-label='copy.closeSearch'
      @click='emit("close")'
    >
      <DemoLineIcon name='x' class='viewer-search-icon' />
    </button>
  </form>
</template>
