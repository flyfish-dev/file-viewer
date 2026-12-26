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
        <small>File Viewer / {{ isZh ? '预览指南' : 'Field guides' }}</small>
        <h2 id="guide-shelf-title">{{ isZh ? '打开文件之后' : 'A closer look at your files' }}</h2>
      </div>
      <a :href="base">{{ isZh ? '全部指南' : 'Browse all guides' }} <ArrowUpRight :size="17" /></a>
    </div>
    <div class="guide-columns" v-if="isZh">
      <article>
        <h3>合同换了一台电脑，怎么多了一页？</h3>
        <p>同一段文字，换一种字体就可能多占一行。核对 Word 合同时，先找一个双方都能定位的条款，再对照签字栏和表格边界。需要固定页码时，可以把定稿导出为 PDF 一起核对。</p>
        <a :href="base+'docx/'">对照 Word 排版 →</a>
      </article>
      <article>
        <h3>一整张表缩在一屏里，怎么看？</h3>
        <p>打开列数很多的工作簿，先用底部标签找到目标工作表。看清表头后再放大数值，沿着同一行横向移动。碰到合并的表头，先确认年份和单位，别把相邻两列的金额看反了。</p>
        <a :href="base+'xlsx/'">查看宽表 →</a>
      </article>
      <article>
        <h3>选本地文件时，浏览器请求了什么？</h3>
        <p>文件留在设备上，浏览器仍可能需要下载解析器、字体和图标。以一张 DWG 图纸为例，可以在开发者工具里分辨加载解码模块的请求，以及通过链接读取图纸的请求。</p>
        <a :href="base+'local-preview/'">检查网络请求 →</a>
      </article>
    </div>
    <div class="guide-columns" v-else>
      <article>
        <h3>Why did the signature move?</h3>
        <p>A different font can push one word onto the next line, then move a signature onto another page. Compare a clause you can find in both copies of the contract. Check the last table and signature line against a PDF of the approved layout.</p>
        <a :href="base+'docx/'">Check a Word layout →</a>
      </article>
      <article>
        <h3>When a sheet barely fits</h3>
        <p>A wide workbook can open at a scale that makes every column visible but every number tiny. Choose the right sheet, find the year and unit in the heading, then zoom in and follow a single row across the table.</p>
        <a :href="base+'xlsx/'">Read a wide spreadsheet →</a>
      </article>
      <article>
        <h3>What leaves the browser?</h3>
        <p>Opening a local drawing may trigger requests for fonts and a CAD decoder. Use the Network panel to tell those requests apart from a download of the drawing itself, then repeat the check with a file from your own device.</p>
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
