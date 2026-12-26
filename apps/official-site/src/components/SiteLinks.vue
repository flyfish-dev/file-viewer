<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ isZh: boolean; settings?: boolean }>()
const base = computed(() => props.isZh ? '/' : '/en/')
</script>

<template>
  <div class="site-links">
    <a :href="base + 'guides/'">{{ isZh ? '预览指南' : 'Guides' }}</a>
    <a :href="base + 'about/'">{{ isZh ? '关于我们' : 'About' }}</a>
    <a :href="base + 'contact/'">{{ isZh ? '联系我们' : 'Contact' }}</a>
    <a :href="base + 'privacy/'">{{ isZh ? '隐私政策' : 'Privacy' }}</a>
    <a :href="base + 'terms/'">{{ isZh ? '使用条款' : 'Terms' }}</a>
    <a v-if="settings" :href="base + 'privacy/#cookies'" data-cookie-settings>{{ isZh ? 'Cookie 设置' : 'Cookie settings' }}</a>
  </div>
</template>

<style scoped>
.site-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 20px;
  grid-column: 1 / -1;
  font: 500 14px/1.65 var(--a-ui-font, system-ui, sans-serif);
}
.site-links a { color: inherit; padding: 5px 0; text-decoration: none; }
.site-links a:hover, .site-links a:focus-visible { text-decoration: underline; text-underline-offset: 4px; }
.nav-explorer-panel .site-links { padding: 12px 8px 0; border-top: 1px solid var(--site-line); }
.subpage-links { width: min(1160px,90%); margin: 0 auto; padding: 16px 0 32px; justify-content: center; }
</style>
