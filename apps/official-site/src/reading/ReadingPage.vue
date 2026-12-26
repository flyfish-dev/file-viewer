<script setup lang="ts">
import { ArrowUpRight, Moon, Sun } from '@lucide/vue'
import SiteLinks from '../components/SiteLinks.vue'
import { topics, guides, guidePath } from './guides'
import { screenshot, type ReadingPage } from './pages'

const { page } = defineProps<{ page: ReadingPage }>()
const { base, topic, guide, id, locale, info } = page
const zh = locale === 'zh'
const other = (zh ? '/en/' : '/') + (id === '404' ? '' : page.path)
const demo = 'https://demo.file-viewer.app/?lang=' + (zh ? 'zh-CN' : 'en-US')
const docs = 'https://doc.file-viewer.app/' + (zh ? 'zh/' : '') + 'guide/'
const read = (slug: string) => docs + slug + '?no_lang_redirect=1'
const cards = guides[locale]
const guideLabel = zh ? '预览指南' : 'Guides'
const nextTopic = topics[(topics.findIndex(t => t.id === id) + 1) % topics.length]!
</script>

<template>
  <header class="mast">
    <a class="brand" :href="base"><img src="/brand-mark-96.png" alt="" width="30" height="30" /> File Viewer</a>
    <nav :aria-label="zh ? '主导航' : 'Main'">
      <a :href="base + 'guides/'">{{ guideLabel }}</a>
      <a class="desktop" :href="read('usage')">{{ zh ? '文档' : 'Docs' }}</a>
      <a class="desktop" :href="demo">{{ zh ? '演示' : 'Demo' }} <ArrowUpRight :size="14" /></a>
      <a :href="other" :lang="zh ? 'en' : 'zh-CN'">{{ zh ? 'English' : '中文' }}</a>
      <button type="button" data-theme-switch hidden :aria-label="zh ? '切换明暗主题' : 'Switch theme'">
        <Moon :size="17" /><Sun :size="17" />
      </button>
    </nav>
  </header>
  <main :class="{ library: id === 'guides' }">
    <article>
      <header class="intro">
        <div class="crumb">
          <a :href="topic ? base+'guides/' : base">{{ topic ? guideLabel : 'File Viewer' }}</a>
          <span>/</span> {{ topic?.label ?? (id === '404' ? '404' : (id === 'guides' ? guideLabel : page.title)) }}
        </div>
        <h1>{{ page.title }}</h1>
        <p>{{ page.lead }}</p>
        <div v-if="topic" class="actions">
          <a class="try" :href="demo + '&sample=' + topic.sample">{{ zh ? '打开样例文件' : 'Open sample' }} <ArrowUpRight :size="17" /></a>
          <a :href="read(topic.doc)">{{ zh ? '查看接入文档' : 'Read the docs' }} <ArrowUpRight :size="16" /></a>
        </div>
      </header>

      <div v-if="id === 'guides'" class="cards">
        <a v-for="item in topics" :key="item.id" :href="base + guidePath(item.id)">
          <img :src="screenshot(locale, item)" width="1240" height="775" alt="" loading="lazy" />
          <span>{{ item.label }} <ArrowUpRight :size="18" /></span>
          <h2>{{ cards[item.id].title }}</h2>
          <p>{{ cards[item.id].lead }}</p>
        </a>
      </div>
      <template v-else-if="topic && guide">
        <figure>
          <a :href="screenshot(locale, topic)">
            <img :src="screenshot(locale, topic)" width="1240" height="775" :alt="guide.caption" />
          </a>
          <figcaption>{{ guide.caption }}</figcaption>
        </figure>
        <section v-if="guide.steps.length">
          <h2>{{ zh ? '用样例试一试' : 'Try it with the sample' }}</h2>
          <p v-if="id !== 'local-preview'" class="local-tip">
            {{ zh ? '想用自己的文件？点演示页顶部的「打开文件」，再选「从本机打开」。' :
              'To try your own document, select “Open file” in the demo toolbar, then “Open from this device”.' }}
            <a :href="base + guidePath('local-preview')">{{ zh ? '文件会上传吗？' : 'Is my file uploaded?' }}</a>
          </p>
          <ol><li v-for="step in guide.steps" :key="step">{{ step }}</li></ol>
        </section>
        <figure v-if="id === 'cad'">
          <img :src="'/guides/' + locale + '-dxf.webp'" width="1240" height="775" loading="lazy"
            :alt="zh ? 'DXF 平面图中的门扇开启弧线' : 'Door swing arcs on the DXF floor plan'" />
          <figcaption>
            <a :href="demo + '&sample=dxf'">{{ zh ? '打开 DXF 样例，看看门是往哪边开的' : 'Open the DXF sample and check the door arcs' }} ↗</a>
          </figcaption>
        </figure>
        <section v-for="[heading, paragraph] in guide.sections" :key="heading">
          <h2>{{ heading }}</h2>
          <p>{{ paragraph }}</p>
        </section>
        <aside>
          <a :href="base + guidePath(nextTopic.id)">{{ zh ? '接着读' : 'Read next' }} · {{ cards[nextTopic.id].title }} →</a>
          <a :href="base + (id === 'faq' ? 'contact/' : 'faq/')">{{ id === 'faq' ? (zh ? '联系我们' : 'Contact us') : 'FAQ' }} →</a>
        </aside>
      </template>
      <template v-else-if="info">
        <section v-for="block in info.sections" :id="block.id" :key="block.heading">
          <h2>{{ block.heading }}</h2>
          <p>{{ block.text }}</p>
          <div class="refs">
            <a v-if="block.id === 'cookies'" href="#cookies" data-cookie-settings>{{ zh ? 'Cookie 设置' : 'Cookie settings' }}</a>
            <a v-for="[text, href] in block.links" :key="href" :href="href">{{ text }}</a>
          </div>
        </section>
      </template>
      <div v-else class="actions">
        <a class="try" :href="base">{{ zh ? '回到首页' : 'Back home' }}</a>
        <a :href="base+'guides/'">{{ guideLabel }} →</a>
      </div>
    </article>
  </main>
  <footer>
    <SiteLinks :is-zh="zh" :settings="id !== '404'" />
    <a href="mailto:admin@flyfish.dev">admin@flyfish.dev</a>
  </footer>
</template>
