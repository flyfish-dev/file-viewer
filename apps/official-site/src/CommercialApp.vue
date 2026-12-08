<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowUpRight,
  Check,
  FileText,
  Layers,
  Moon,
  Presentation,
  Sheet,
  Sun
} from '@lucide/vue'
import { FORMAT_CATALOG_SUMMARY } from './formatCatalog.generated'

type Theme = 'light' | 'dark'

const isZh = !window.location.pathname.startsWith('/en/')
const themePreferenceKey = 'flyfish-site-theme-preference'
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')
const requestedTheme = new URLSearchParams(window.location.search).get('theme')

function isTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark'
}

function readThemePreference() {
  try {
    const storedTheme = window.localStorage.getItem(themePreferenceKey)
    if (isTheme(storedTheme)) return storedTheme
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

const keepThemeInUrl = ref(isTheme(requestedTheme))
let preferredTheme = isTheme(requestedTheme) ? requestedTheme : readThemePreference()
const theme = ref<Theme>(preferredTheme ?? (systemTheme.matches ? 'dark' : 'light'))
const themeQuery = computed(() => (keepThemeInUrl.value ? `?theme=${theme.value}` : ''))
const themeLabel = computed(() =>
  theme.value === 'dark'
    ? (isZh ? '切换到浅色主题' : 'Switch to light theme')
    : (isZh ? '切换到深色主题' : 'Switch to dark theme')
)

watch(theme, (nextTheme) => {
  document.documentElement.dataset.theme = nextTheme
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    'content', nextTheme === 'dark' ? '#06191d' : '#f4f8f6'
  )
}, { immediate: true })

function onSystemThemeChange(event: MediaQueryListEvent) {
  if (!preferredTheme) theme.value = event.matches ? 'dark' : 'light'
}

onMounted(() => systemTheme.addEventListener('change', onSystemThemeChange))
onBeforeUnmount(() => systemTheme.removeEventListener('change', onSystemThemeChange))

function toggleTheme() {
  const nextTheme = theme.value === 'light' ? 'dark' : 'light'
  preferredTheme = nextTheme
  theme.value = nextTheme

  try {
    window.localStorage.setItem(themePreferenceKey, nextTheme)
  } catch {
    keepThemeInUrl.value = true
  }

  if (keepThemeInUrl.value) {
    const url = new URL(window.location.href)
    url.searchParams.set('theme', nextTheme)
    window.history.replaceState(window.history.state, '', url)
  }
}

const homeUrl = computed(() => (isZh ? '/' : '/en/') + themeQuery.value)
const switchLocaleUrl = computed(() => (isZh ? '/en/commercial/' : '/commercial/') + themeQuery.value)
const formatsUrl = `https://doc.file-viewer.app/${isZh ? 'zh/' : ''}guide/formats?no_lang_redirect=1`
const demoUrl = `https://demo.flyfish.group/?locale=${isZh ? 'zh-CN' : 'en-US'}`
const commercialProductUrl = isZh ? 'https://product.flyfish.group/' : 'https://product.flyfish.group/en-US/'
const commercialSupportUrl = 'https://dev.flyfish.group/shop'
const communityUrl = 'https://github.com/flyfish-dev/file-viewer/issues'
const freeLabel = isZh ? '免费开源版' : 'Free and open source'
const commercialLabel = isZh ? '商业版' : 'Commercial'
const navItems = [
  { id: 'editions', label: isZh ? '版本对比' : 'Compare editions' },
  { id: 'office', label: isZh ? '专业 Office 预览' : 'Office preview' },
  { id: 'delivery', label: isZh ? '授权与交付' : 'Licensing and delivery' }
]

const { registeredExtensionCount, stableExtensionCount, experimentalExtensionCount } = FORMAT_CATALOG_SUMMARY
const comparisonRows = [
  {
    id: 'formats',
    label: isZh ? '支持格式' : 'File formats',
    free: isZh
      ? `目录收录 ${registeredExtensionCount} 个扩展名（${stableExtensionCount} 个稳定、${experimentalExtensionCount} 个实验），包括 Office、PDF、OFD、CAD、压缩包、邮件、音视频、3D 等。部分格式需选装对应的渲染器。`
      : `The catalog lists ${registeredExtensionCount} extensions (${stableExtensionCount} stable and ${experimentalExtensionCount} experimental), including Office, PDF, OFD, CAD, archives, email, media, and 3D. Some formats require an optional renderer.`,
    commercial: isZh
      ? '包含免费版支持的全部格式，并为 DOC、DOCX、XLS、XLSX、PPT、PPTX 提供专业渲染。'
      : 'Includes every format supported by the free edition, with professional rendering for DOC, DOCX, XLS, XLSX, PPT, and PPTX.'
  },
  {
    id: 'fidelity',
    label: isZh ? '还原度' : 'Fidelity',
    free: isZh
      ? '面向日常附件预览。DOCX 主要按阅读窗口重排，Excel 和 PowerPoint 支持常见工作表和幻灯片。'
      : 'Built for everyday previews. DOCX generally reflows to fit the viewer. Excel and PowerPoint support common worksheet and slide layouts.',
    commercial: isZh
      ? '专业引擎侧重保留 Office 原件的分页与版式，包括 Word 页眉页脚、Excel 合并区域与图表，以及复杂幻灯片的图文布局。'
      : 'The professional engine focuses on preserving the original Office layout, including Word pagination and headers, Excel merged cells and charts, and complex slide layouts.'
  },
  {
    id: 'performance',
    label: isZh ? '大文件性能' : 'Large files',
    free: isZh
      ? '按格式加载渲染器和所需资源，适合在网页和附件列表中预览。'
      : 'Loads renderers and assets on demand for web pages and attachment lists.',
    commercial: isZh
      ? '针对长文档、大工作簿和复杂演示稿优化，例如大型 DOCX 可以先显示首页，再继续排版。'
      : 'Optimized for long documents, large workbooks, and complex decks. Large DOCX files can show the first page while the rest is still being laid out.'
  },
  {
    id: 'integration',
    label: isZh ? '接入与部署' : 'Integration and deployment',
    free: isZh
      ? '可用现有组件和 preset 自行接入。预览在浏览器中完成，资源可自托管，也可部署到内网。'
      : 'Integrate with the viewer components and presets. Previews run in the browser, and assets can be self-hosted or deployed on a private network.',
    commercial: isZh
      ? '在现有 File Viewer 集成中接入专业 Office 渲染器，沿用组件接口和其他格式的渲染器。可约定私有化交付和联调。'
      : 'Add the professional Office renderer to your File Viewer integration and keep your component API and other renderers. Private delivery and integration assistance are available by agreement.'
  },
  {
    id: 'support',
    label: isZh ? '授权与服务' : 'Licensing and support',
    free: isZh
      ? 'File Viewer 自有源码和软件包采用 Apache-2.0，可用于商业项目。随附依赖适用各自的许可证，可通过文档自助接入并在 GitHub 提交问题。'
      : 'File Viewer’s own source and packages use Apache-2.0 and can be used commercially. Bundled dependencies retain their licenses. Use the docs to integrate and GitHub to report issues.',
    commercial: isZh
      ? '专业引擎按商业条款授权。优先技术支持、样本回归、定制兼容和响应时间可按项目约定。'
      : 'The professional engine is commercially licensed. Priority support, sample-based regression testing, compatibility work, and response times can be agreed for your project.'
  }
]

const officeApps = [
  {
    id: 'word',
    name: 'Word',
    formats: ['DOC', 'DOCX'],
    icon: FileText,
    features: isZh
      ? '核对长文档的分页、页眉页脚、段落、表格和插图位置。适合合同、公文和报告。'
      : 'Check page breaks, headers, footers, paragraphs, tables, and image placement in contracts and reports.'
  },
  {
    id: 'excel',
    name: 'Excel',
    formats: ['XLS', 'XLSX'],
    icon: Sheet,
    features: isZh
      ? '切换工作表，查看单元格样式、合并区域、嵌入图片和图表。适合报表和业务台账。'
      : 'Switch worksheets and inspect cell styles, merged ranges, embedded images, and charts in reports and workbooks.'
  },
  {
    id: 'powerpoint',
    name: 'PowerPoint',
    formats: ['PPT', 'PPTX'],
    icon: Presentation,
    features: isZh
      ? '按页浏览幻灯片，核对文字、图形、图片和复杂页面的布局。适合汇报材料和课件。'
      : 'Browse slides and check the placement of text, shapes, and images in presentations and training decks.'
  }
]
</script>

<template>
  <div class="commercial-page">
    <header class="commercial-nav">
      <a class="commercial-brand" :href="homeUrl" :aria-label="isZh ? 'File Viewer 首页' : 'File Viewer home'">
        <img src="/brand-mark-96.png" alt="" width="32" height="32" />
        <span>File Viewer</span>
      </a>
      <nav class="commercial-nav-sections" :aria-label="isZh ? '商业版导航' : 'Commercial edition navigation'">
        <a v-for="item in navItems" :key="item.id" :href="`#${item.id}`">{{ item.label }}</a>
      </nav>
      <div class="commercial-nav-actions">
        <button class="commercial-theme" type="button" :aria-label="themeLabel" :title="themeLabel" @click="toggleTheme">
          <Sun v-if="theme === 'dark'" :size="17" aria-hidden="true" />
          <Moon v-else :size="17" aria-hidden="true" />
        </button>
        <a
          class="commercial-language"
          :href="switchLocaleUrl"
          :lang="isZh ? 'en' : 'zh-CN'"
          :hreflang="isZh ? 'en' : 'zh-CN'"
          :aria-label="isZh ? 'View in English' : '查看中文版'"
        >{{ isZh ? 'EN' : '中文' }}</a>
        <a class="commercial-nav-cta" :href="commercialSupportUrl" target="_blank" rel="noreferrer">
          {{ isZh ? '咨询授权' : 'Licensing' }}
          <ArrowUpRight :size="15" aria-hidden="true" />
        </a>
      </div>
    </header>

    <main>
      <section class="commercial-hero" aria-labelledby="commercial-title">
        <div class="commercial-hero-copy">
          <h1 id="commercial-title">{{ isZh ? 'File Viewer 商业版' : 'File Viewer Commercial' }}</h1>
          <p>
            {{
              isZh
                ? '商业版是免费版的超集，包含免费版支持的全部格式，并为 Word、Excel 和 PowerPoint 提供专业预览和更高的版式还原度。'
                : 'The commercial edition includes every format supported by the free edition and adds higher-fidelity previews for Word, Excel, and PowerPoint.'
            }}
          </p>
          <div class="commercial-actions">
            <a class="commercial-button is-primary" :href="demoUrl" target="_blank" rel="noreferrer">
              {{ isZh ? '试用 Office 演示' : 'Try the Office demo' }}
              <ArrowUpRight :size="17" aria-hidden="true" />
            </a>
            <a class="commercial-button" href="#editions">
              {{ isZh ? '查看版本对比' : 'Compare editions' }}
            </a>
          </div>
        </div>

        <div class="commercial-coverage">
          <div class="commercial-coverage-card">
            <h2><Layers :size="20" aria-hidden="true" />{{ isZh ? '商业版包含' : 'Included in Commercial' }}</h2>
            <ul>
              <li>
                <Check :size="18" aria-hidden="true" />
                <div>
                  <strong>{{ isZh ? '免费版全部格式' : 'All free-edition formats' }}</strong>
                  <p>{{ isZh ? 'Office、PDF、CAD、压缩包及更多' : 'Office, PDF, CAD, archives, and more' }}</p>
                </div>
              </li>
              <li>
                <Check :size="18" aria-hidden="true" />
                <div>
                  <strong>{{ isZh ? '专业 Office 渲染' : 'Professional Office rendering' }}</strong>
                  <p>Word · Excel · PowerPoint</p>
                </div>
              </li>
              <li>
                <Check :size="18" aria-hidden="true" />
                <div>
                  <strong>{{ isZh ? '商业授权与企业支持' : 'Commercial licensing and support' }}</strong>
                  <p>{{ isZh ? '可约定交付和支持范围' : 'Delivery and support terms for your project' }}</p>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section id="editions" class="commercial-section" aria-labelledby="editions-title">
        <div class="commercial-section-heading">
          <h2 id="editions-title">{{ isZh ? '免费版与商业版对比' : 'Compare the free and commercial editions' }}</h2>
          <a class="commercial-text-link" :href="formatsUrl">
            {{ isZh ? '完整格式与限制' : 'Full format list and limits' }}
            <ArrowUpRight :size="17" aria-hidden="true" />
          </a>
        </div>

        <div class="commercial-comparison">
          <table aria-labelledby="editions-title" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">{{ isZh ? '能力' : 'Capability' }}</th>
                <th scope="col" role="columnheader">{{ freeLabel }}</th>
                <th scope="col" role="columnheader">{{ commercialLabel }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr v-for="row in comparisonRows" :key="row.id" :data-capability="row.id" role="row">
                <th scope="row" role="rowheader">{{ row.label }}</th>
                <td role="cell">
                  <span class="commercial-mobile-label" aria-hidden="true">{{ freeLabel }}</span>
                  {{ row.free }}
                </td>
                <td role="cell">
                  <span class="commercial-mobile-label" aria-hidden="true">{{ commercialLabel }}</span>
                  {{ row.commercial }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="office" class="commercial-section" aria-labelledby="office-title">
        <div class="commercial-section-heading">
          <h2 id="office-title">{{ isZh ? '专业 Office 预览' : 'Professional Office preview' }}</h2>
          <a class="commercial-text-link" :href="commercialProductUrl" target="_blank" rel="noreferrer">
            {{ isZh ? 'Flyfish Office 产品说明' : 'About Flyfish Office' }}
            <ArrowUpRight :size="17" aria-hidden="true" />
          </a>
        </div>

        <div class="commercial-office-grid">
          <article v-for="app in officeApps" :key="app.id" class="commercial-office-card" :data-office="app.id">
            <header>
              <span class="commercial-office-icon"><component :is="app.icon" :size="24" aria-hidden="true" /></span>
              <h3>{{ app.name }}</h3>
            </header>
            <div class="commercial-office-formats">
              <code v-for="format in app.formats" :key="format">{{ format }}</code>
            </div>
            <p>{{ app.features }}</p>
          </article>
        </div>
        <p class="commercial-office-note">
          {{
            isZh
              ? '专业引擎覆盖以上六种格式。DOCM、XLSM、PPTM、Office 模板等仍按免费版格式矩阵预览。可在计划部署的环境里，用实际文件核对版式和打开速度。'
              : 'The professional engine covers these six formats. DOCM, XLSM, PPTM, and Office templates follow the free edition’s format matrix. Check layout and load times with your files in your deployment environment.'
          }}
        </p>
      </section>

      <section id="delivery" class="commercial-delivery" aria-labelledby="delivery-title">
        <div>
          <h2 id="delivery-title">{{ isZh ? '商业授权与交付' : 'Commercial licensing and delivery' }}</h2>
          <p>
            {{
              isZh
                ? '可以先试用业务中的合同、报表或演示稿。需要内网交付、优先支持或兼容性定制时，可联系团队确认授权和服务范围。'
                : 'Try the viewer with your contracts, reports, or decks. Contact the team to agree on licensing and service terms for private delivery, priority support, or compatibility work.'
            }}
          </p>
        </div>
        <a class="commercial-button is-primary" :href="commercialSupportUrl" target="_blank" rel="noreferrer">
          {{ isZh ? '咨询与购买' : 'Licensing and purchase' }}
          <ArrowUpRight :size="17" aria-hidden="true" />
        </a>
      </section>
    </main>

    <footer class="commercial-footer">
      <a class="commercial-brand" :href="homeUrl">
        <img src="/brand-mark-96.png" alt="" width="26" height="26" />
        <span>File Viewer</span>
      </a>
      <a :href="communityUrl">{{ isZh ? 'GitHub 社区支持' : 'GitHub community support' }}</a>
      <span>© 2026 Flyfish Dev</span>
    </footer>
  </div>
</template>
