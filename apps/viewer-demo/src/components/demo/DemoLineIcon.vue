<script setup lang='ts'>
import { DEMO_LINE_ICONS, type DemoLineIconName } from '@/data/demoLineIcons'

withDefaults(defineProps<{
  name: DemoLineIconName
  size?: number
}>(), { size: 20 })
</script>

<template>
  <svg
    xmlns='http://www.w3.org/2000/svg'
    viewBox='0 0 24 24'
    :width='size'
    :height='size'
    :data-demo-line-icon='name'
    fill='none'
    stroke='currentColor'
    stroke-width='1.8'
    stroke-linecap='round'
    stroke-linejoin='round'
    aria-hidden='true'
    focusable='false'
  >
    <path v-for='path in DEMO_LINE_ICONS[name]' :key='path' :d='path' />
  </svg>
</template>
