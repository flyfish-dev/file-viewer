import { guides, guidePath, topics, type GuideId } from './guides'
import { information, type InfoId } from './information'

export type Locale = keyof typeof guides
type PageId = GuideId | InfoId | 'guides' | '404'

const paths = new Map<PageId, string>([
  ['guides', 'guides/'],
  ['404', '404.html'],
  ...topics.map(t => [t.id, guidePath(t.id)] as const),
  ...Object.keys(information.zh).map(id => [id as InfoId, id + '/'] as const)
])
const labels = {
  zh: {
    guides: { title: '文件预览指南', lead: '选一种文件，跟着截图打开样例。遇到缺字、错行或加载失败时，可以对照自己的文件一步步排查。' },
    '404': { title: '找不到这个页面', lead: '请检查网址，或从预览指南里选择要查看的文件格式。' }
  },
  en: {
    guides: { title: 'File preview guides', lead: 'Choose a file type and follow the screenshots. Try the same steps with your file to track down missing text, layout changes or loading problems.' },
    '404': { title: 'Page not found', lead: 'Check the URL or browse the preview guides by file type.' }
  }
}

function describe(locale: Locale, id: PageId, path: string) {
  const base = locale === 'zh' ? '/' : '/en/'
  const topic = topics.find(t => t.id === id)
  const guide = topic && guides[locale][topic.id]
  const info = id in information[locale] ? information[locale][id as InfoId] : undefined
  const copy = id === 'guides' || id === '404' ? labels[locale][id] : guide ?? info
  if (!copy) throw new Error('Missing translation for ' + path)
  return { locale, id, base, path, topic, guide, info, title: copy.title, lead: copy.lead }
}
export type ReadingPage = ReturnType<typeof describe>
export const pages = new Map<string, ReadingPage>()
for (const locale of ['zh', 'en'] as const) {
  for (const [id, path] of paths) {
    pages.set((locale === 'zh' ? '/' : '/en/') + path, describe(locale, id, path))
  }
}

export function screenshot(locale: Locale, topic: typeof topics[number]) {
  const key = topic.id === 'local-preview' ? 'local' : topic.id === 'faq' ? 'faq' : topic.sample
  return '/guides/' + locale + '-' + key + '.webp'
}
