<script setup lang="ts">
import { computed } from 'vue'
import { pageLanguage, type PageProps } from './page'
import { useSubpageTheme } from './useSubpageTheme'
import SiteLinks from './components/SiteLinks.vue'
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

const props = defineProps<PageProps>()
const isZh = pageLanguage(props.pathname) === 'zh'
const { theme, themeQuery, toggleTheme } = useSubpageTheme('#f4f8f6', '#06191d')
const themeLabel = computed(() =>
  theme.value === 'dark'
    ? (isZh ? '切换到浅色主题' : 'Switch to light theme')
    : (isZh ? '切换到深色主题' : 'Switch to dark theme')
)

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
      ? '重点还原 Word 的分页和页眉页脚、Excel 的合并单元格和图表，以及幻灯片里图片和文字的相对位置。'
      : 'The professional engine focuses on preserving the original Office layout, including Word pagination and headers, Excel merged cells and charts, and complex slide layouts.'
  },
  {
    id: 'performance',
    label: isZh ? '大文件性能' : 'Large files',
    free: isZh
      ? '按格式加载渲染器和所需资源，适合在网页和附件列表中预览。'
      : 'Loads renderers and assets on demand for web pages and attachment lists.',
    commercial: isZh
      ? '打开较长的 DOCX 时，可以先读第一页，其余部分继续排版。大工作簿和复杂演示稿也有相应优化。'
      : 'Optimized for long documents, large workbooks, and complex decks. Large DOCX files can show the first page while the rest is still being laid out.'
  },
  {
    id: 'integration',
    label: isZh ? '接入与部署' : 'Integration and deployment',
    free: isZh
      ? '可用现有组件和 preset 自行接入。预览在浏览器中完成，资源可自托管，也可部署到内网。'
      : 'Integrate with the viewer components and presets. Previews run in the browser, and assets can be self-hosted or deployed on a private network.',
    commercial: isZh
      ? '已接入 File Viewer 的项目可以沿用组件接口，只替换 Office 渲染器。其他格式照常使用原来的渲染器。私有部署和联调可另行约定。'
      : 'Add the professional Office renderer to your File Viewer integration and keep your component API and other renderers. Private delivery and integration assistance are available by agreement.'
  },
  {
    id: 'support',
    label: isZh ? '授权与服务' : 'Licensing and support',
    free: isZh
      ? 'File Viewer 自有源码和软件包采用 Apache-2.0，可用于商业项目。随附依赖适用各自的许可证，可通过文档自助接入并在 GitHub 提交问题。'
      : 'File Viewer’s own source and packages use Apache-2.0 and can be used commercially. Bundled dependencies retain their licenses. Use the docs to integrate and GitHub to report issues.',
    commercial: isZh
      ? '专业引擎需要商业授权。双方可以约定用哪些样例做回归测试、需要适配哪些文件，以及技术支持的优先级和响应时间。'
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
                ? '商业版保留免费版支持的全部格式。Word、Excel 和 PowerPoint 可以换用专业引擎，重点改善分页、表格和幻灯片布局。'
                : 'Keep every format in the free edition and use a dedicated Office engine for Word pagination, Excel tables and PowerPoint layouts.'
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
              ? '专业引擎用于上面六种格式。DOCM、XLSM、PPTM 和 Office 模板等仍用免费版的渲染器。建议在准备部署的环境中，拿常用文件试试排版和打开速度。'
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
                ? '可以先用自己的合同、报表或演示稿试用。需要内网部署、优先支持或针对特定文件做适配时，请联系我们确认授权和服务范围。'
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
    <SiteLinks class="subpage-links" :is-zh="isZh" settings />
  </div>
</template>
