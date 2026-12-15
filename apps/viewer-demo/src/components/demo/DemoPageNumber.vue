<script setup lang="ts">
const props = defineProps<{ page: number; count: number; label: string }>()
const emit = defineEmits<{ navigate: [page: number] }>()

function commit(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const page = input.valueAsNumber
  input.value = String(props.page)
  if (Number.isInteger(page) && page > 0 && page <= props.count && page !== props.page) {
    emit('navigate', page)
  }
}

function cancel(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  input.value = String(props.page)
  input.blur()
}
</script>

<template>
  <label class="demo-page-number">
    <input
      type="number" min="1" :max="count" :value="page" inputmode="numeric" enterkeyhint="go"
      :aria-label="label" :title="label" :style="{ width: Math.max(2, String(count).length) + 'ch' }"
      @focus="($event.target as HTMLInputElement).select()"
      @change="commit"
      @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
      @keydown.esc.prevent.stop="cancel"
    />
    <span>/ {{ count }}</span>
  </label>
</template>

<style scoped>
.demo-page-number {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  white-space: nowrap;
}

.demo-page-number input {
  appearance: textfield;
  box-sizing: content-box;
  margin: 0;
  padding: 4px 7px;
  border: 1px solid var(--demo-border-strong);
  border-radius: 7px;
  font: inherit;
  text-align: center;
  color: inherit;
  background: transparent;
}

.demo-page-number input::-webkit-inner-spin-button,
.demo-page-number input::-webkit-outer-spin-button {
  appearance: none;
}

.demo-page-number input:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 1px;
}

@media (max-width: 720px) {
  .demo-page-number input { font-size: 16px; }
}
</style>
