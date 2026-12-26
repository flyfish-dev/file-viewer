<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUpRight } from '@lucide/vue'
const props = defineProps<{ isZh: boolean }>()
const base = computed(() => props.isZh ? '/guides/' : '/en/guides/')
</script>

<template>
  <section class="guide-shelf" aria-labelledby="guide-shelf-title">
    <div class="guide-intro">
      <div>
        <small>File Viewer / {{ isZh ? '预览指南' : 'Preview guides' }}</small>
        <h2 id="guide-shelf-title">{{ isZh ? '预览时常见的问题' : 'Common preview questions' }}</h2>
      </div>
      <a :href="base">{{ isZh ? '全部指南' : 'Browse all guides' }} <ArrowUpRight :size="17" /></a>
    </div>
    <div class="guide-columns" v-if="isZh">
      <article>
        <h3>Word 合同怎么多了一页？</h3>
        <p>换台电脑打开合同，签字栏就跑到了下一页。替代字体稍宽一点，就可能把前面的一个字挤到下一行。把两份文档并排打开，从第一处换行不同的地方往回找。</p>
        <a :href="base+'docx/'">对照 Word 排版 →</a>
      </article>
      <article>
        <h3>Excel 列太多，怎么看清金额？</h3>
        <p>工作表缩到一屏能放下时，金额往往小得看不清。放大后沿着项目所在的行往右看，碰到合并的表头，再往上核对月份和单位。</p>
        <a :href="base+'xlsx/'">查看宽表 →</a>
      </article>
      <article>
        <h3>打开本地文件会上传吗？</h3>
        <p>选了本地文件，网络面板为什么还有动静？浏览器可能在下载字体或解析器。打开一张小表格，就能查清每条请求发了什么。</p>
        <a :href="base+'local-preview/'">检查网络请求 →</a>
      </article>
    </div>
    <div class="guide-columns" v-else>
      <article>
        <h3>Why did the signature move?</h3>
        <p>A missing font can push a word onto a new line and the signature block onto the next page. Open the preview beside Word’s Print Layout and find the first line that wraps differently.</p>
        <a :href="base+'docx/'">Check a Word layout →</a>
      </article>
      <article>
        <h3>Which column am I reading?</h3>
        <p>The whole sheet fits on screen, but the figures are tiny. Zoom in, follow the row across the sheet and check the month and units above the column.</p>
        <a :href="base+'xlsx/'">Read a wide spreadsheet →</a>
      </article>
      <article>
        <h3>What leaves the browser?</h3>
        <p>The browser may download fonts or a decoder when you open a local file. Try a small spreadsheet and use the Network panel to see which requests carry file data.</p>
        <a :href="base+'local-preview/'">Inspect network activity →</a>
      </article>
    </div>
  </section>
</template>

<style scoped>
.guide-shelf { padding: clamp(48px,7vw,102px) 0; border-block:1px solid var(--site-line); color:var(--site-ink); }
.guide-intro { display:flex; flex-wrap:wrap; align-items:end; justify-content:space-between; gap:18px; margin-bottom:36px; }
.guide-shelf small { font: 600 14px/1.4 var(--a-ui-font); color:var(--a-accent); }
.guide-shelf h2 { font: 650 clamp(32px,4vw,54px)/1.15 var(--a-ui-font); letter-spacing:-.04em; margin:10px 0 0; }
.guide-columns { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:clamp(24px,4vw,60px); }
.guide-columns article { display:flex; flex-direction:column; align-items:start; padding-top:22px; border-top:1px solid var(--site-line); }
.guide-columns h3 { font:620 20px/1.45 var(--a-ui-font); margin:0; }
.guide-columns p { font:400 16px/1.8 var(--a-ui-font); margin:12px 0 22px; color:var(--site-muted); }
.guide-shelf a { display:inline-flex; align-items:center; gap:6px; margin-top:auto; font:600 15px/1.6 var(--a-ui-font); color:var(--a-accent); }
.guide-shelf a:hover { text-decoration:underline; text-underline-offset:4px; }
@media(max-width:820px){.guide-columns{grid-template-columns:1fr}.guide-intro{margin-bottom:24px}}
</style>
