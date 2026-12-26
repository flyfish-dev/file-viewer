import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import ReadingPage from './ReadingPage.vue'
import { pages, screenshot, type ReadingPage as Page } from './pages'

const site = 'https://file-viewer.app'
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function discovery(page: Page, lang: string) {
  if (page.id === '404') return '<meta name="robots" content="noindex, follow">'
  const href = site + page.base + page.path
  const image = site + (page.topic ? screenshot(page.locale, page.topic) : '/social-preview.png')
  const type = page.id === 'about' ? 'AboutPage' : page.id === 'contact' ? 'ContactPage'
    : page.id === 'guides' ? 'CollectionPage' : page.id === 'faq' ? 'FAQPage'
    : page.topic ? 'TechArticle' : 'WebPage'
  const structured = {
    '@context': 'https://schema.org', '@type': type, url: href, inLanguage: lang,
    name: page.title, description: page.lead, image,
    ...(type === 'TechArticle' && {
      headline: page.title, author: { '@type': 'Organization', name: 'Flyfish', url: site + page.base + 'about/' }
    }),
    ...(type === 'FAQPage' && {
      mainEntity: page.guide?.sections.map(([name, text]) => ({
        '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text }
      }))
    })
  }
  return `<link rel="canonical" href="${href}">
    <link rel="alternate" hreflang="zh-CN" href="${site}/${page.path}">
    <link rel="alternate" hreflang="en" href="${site}/en/${page.path}">
    <link rel="alternate" hreflang="x-default" href="${site}/en/${page.path}">
    <meta name="robots" content="index, follow, max-image-preview:large">
    <meta property="og:type" content="${type === 'TechArticle' ? 'article' : 'website'}">
    <meta property="og:url" content="${href}">
    <meta property="og:site_name" content="File Viewer">
    <meta property="og:title" content="${escape(page.title)}">
    <meta property="og:description" content="${escape(page.lead)}">
    <meta property="og:image" content="${image}">
    <meta name="twitter:card" content="summary_large_image">
    <script type="application/ld+json">${JSON.stringify(structured).replaceAll('<', '\\u003c')}</script>
    <script defer src="/site-choices.js"></script>`
}

export const readingRoutes = Array.from(pages.keys())

export async function renderReading(pathname: string) {
  const page = pages.get(pathname)
  if (!page) throw new Error('Missing route ' + pathname)
  const lang = page.locale === 'zh' ? 'zh-CN' : 'en'
  const body = await renderToString(createSSRApp(ReadingPage, { page }))
  return `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>${escape(page.title)} | File Viewer</title>
    <meta name="description" content="${escape(page.lead)}">
    ${discovery(page, lang)}
    <link rel="icon" href="/favicon.ico">
    <link rel="sitemap" type="application/xml" href="/sitemap.xml">
    <link rel="stylesheet" href="/reading.css">
    <script src="/reading.js"></script>
  </head>
  <body>${body}</body>
</html>\n`
}
