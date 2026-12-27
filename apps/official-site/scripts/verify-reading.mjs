// Exercise the real Pages router, including 404s. The ad origin is intercepted even in live checks.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'

const env = process.env
const site = new URL(env.OFFICIAL_SITE_LAYOUT_BASE_URL || 'http://127.0.0.1:42625').origin
const docs = new URL(env.OFFICIAL_SITE_DOCS_BASE_URL || 'http://127.0.0.1:42626').origin
const publisher = 'ca-pub-4040295799247509'
const canonical = 'https://file-viewer.app'
const captures = env.OFFICIAL_SITE_READING_SCREENSHOTS
if (captures) await mkdir(captures, { recursive: true })
const errors = []
const screenshots = async (page, name) => {
  if (captures) await page.screenshot({ path: captures + '/' + name + '.png' })
}

async function read(url, status = 200) {
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) })
  assert.equal(response.status, status, url + ' returned ' + response.status)
  if (status === 200) assert.doesNotMatch(response.headers.get('x-robots-tag') ?? '', /noindex/i)
  return response.text()
}

const xml = await read(site + '/sitemap.xml')
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
assert.equal(new Set(urls).size, 37)
assert.deepEqual(urls, (await read(site + '/sitemap.txt')).trim().split(/\s+/))
for (const origin of [site, docs]) {
  assert.equal((await read(origin + '/ads.txt')).trim(), 'google.com, pub-4040295799247509, DIRECT, f08c47fec0942fa0')
}
for (const url of urls) {
  const path = new URL(url).pathname
  assert.equal(url, canonical + path)
  const html = await read(site + path)
  assert.ok(html.includes('rel="canonical" href="' + url + '"'), url)
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1, url)
  assert.doesNotMatch(html, /\bnoindex\b/i, url)
  for (const match of html.matchAll(/href="(\/[^"]*?)"/g)) {
    const link = new URL(match[1], canonical)
    if (link.pathname.endsWith('/')) assert.ok(urls.includes(link.origin + link.pathname), url + ' links to ' + link)
  }
}
for (const slug of ['privacy', 'terms', 'about', 'contact']) {
  for (const base of ['/', '/en/']) {
    const location = site + base + slug
    const response = await fetch(location, { redirect: 'manual', signal: AbortSignal.timeout(20000) })
    assert.ok([301, 308].includes(response.status), location + ' must point to its canonical URL')
    assert.equal(new URL(response.headers.get('location'), location).href, location + '/')
    await response.body?.cancel()
  }
}
const missingPaths = ['/blog', '/nonexistent-xyz', ...['/', '/en/', '/guides/', '/en/guides/']
  .map(prefix => prefix + randomUUID() + '/')]
for (const path of missingPaths) {
  const missing = await read(site + path, 404)
  assert.match(missing, /content="noindex, follow"/)
  assert.ok(missing.includes(path.startsWith('/en/') ? 'Page not found' : '找不到这个页面'))
  assert.doesNotMatch(missing, /google-adsense-account|rel="canonical"/)
}

// Exercise the published CMP's contract without recording consent or serving ads.
const consentFixture = fn => '(' + fn.toString() + ')()'
const outsideRegion = consentFixture(() => {
  window.__tcfapi = (name, version, notify) => notify({ gdprApplies: false, cmpStatus: 'loaded' }, true)
  for (const callback of window.googlefc.callbackQueue) callback.CONSENT_API_READY?.()
})

async function session(browser, locale, javaScriptEnabled = true, fixture = outsideRegion) {
  const context = await browser.newContext({
    javaScriptEnabled, locale, colorScheme: 'dark', reducedMotion: 'reduce',
    serviceWorkers: 'block', viewport: { width: 1280, height: 820 }
  })
  const ads = []
  const messages = []
  await context.route(url => ![site, docs].includes(url.origin), route => {
    const url = new URL(route.request().url())
    if (url.origin === 'https://fundingchoicesmessages.google.com') {
      messages.push(url.pathname)
      const body = typeof fixture === 'function' ? fixture(messages.length) : fixture
      if (!body) return route.abort()
      return route.fulfill({ contentType: 'application/javascript', body })
    }
    if (url.origin === 'https://pagead2.googlesyndication.com' && url.pathname === '/pagead/js/adsbygoogle.js') {
      ads.push(url.searchParams.get('client'))
      return route.fulfill({ contentType: 'application/javascript', body: '/* ad request intercepted */' })
    }
    return route.fulfill({ contentType: 'text/plain', body: '' })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(9500)
  page.on('pageerror', error => errors.push(page.url() + ': ' + error.message))
  page.on('console', message => {
    if (/hydration|hydrating|did not match|Minified React error #41[89]/i.test(message.text())) {
      errors.push(page.url() + ': ' + message.text().slice(0, 250))
    }
  })
  return { page, ads, messages, context }
}

async function checkLayout(page, path, width) {
  await page.setViewportSize({ width, height: 800 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 1, path + ' overflows at ' + width + ' by ' + overflow)
  if (width === 1121 || width === 1280) {
    assert.deepEqual(await page.locator('.flat-nav a:visible').evaluateAll(links => links
      .filter((a, i) => i && a.getBoundingClientRect().left < links[i-1].getBoundingClientRect().right - 1)
      .map(a => a.textContent)), [], path + ' navigation overlap')
  }
}

async function noScript(browser) {
  const { page, ads, context } = await session(browser, 'en-US', false)
  try {
    for (const url of urls) {
      const path = new URL(url).pathname
      await page.goto(site + path)
      assert.ok(await page.locator('h1').isVisible(), path)
      assert.ok((await page.locator('body').innerText()).trim().length >= 150, path)
      assert.equal(await page.locator('html').getAttribute('lang'), path.startsWith('/en/') ? 'en' : 'zh-CN')
      for (const width of [320, 800, 1280]) await checkLayout(page, path, width)
      for (const image of await page.locator('img[src^="/guides/"]').all()) {
        await image.scrollIntoViewIfNeeded()
        await image.evaluate(el => el.decode())
        assert.equal(await image.evaluate(el => el.naturalWidth), 1240)
      }
    }
    assert.deepEqual(ads, [])
  } finally {
    await context.close()
  }
}

async function checkLanguage(browser, zh, name) {
  const { context, page, ads } = await session(browser, zh ? 'en-US' : 'zh-CN')
  const base = zh ? '/' : '/en/'
  const target = zh ? '/en/' : '/'
  try {
    await context.addInitScript(locale => {
      localStorage.setItem('flyfish-site-locale-preference', locale)
      localStorage.setItem('fv-ad-choice-v1', 'no')
    }, zh ? 'en' : 'zh')
    await page.goto(site + base + '?lang=' + (zh ? 'en' : 'zh-CN') + '&from=guides')
    await page.locator('#fv-choices').waitFor({ state: 'attached' })
    assert.equal(await page.locator('html').getAttribute('lang'), zh ? 'zh-CN' : 'en')
    assert.equal(await page.locator('[rel=canonical]').getAttribute('href'), canonical + base)
    assert.match(await page.locator('h1').innerText(), zh ? /[\u4e00-\u9fff]/ : /[a-z]/i)
    for (const width of [1121, 1280]) await checkLayout(page, base, width)
    await page.locator('.language-toggle').click()
    await page.waitForURL(site + target + '?from=guides')
    assert.equal(await page.locator('[rel=canonical]').getAttribute('href'), canonical + target)
    assert.equal(await page.locator('html').getAttribute('lang'), zh ? 'en' : 'zh-CN')
    for (const path of ['cli/', 'commercial/', 'guides/', 'guides/docx/', 'privacy/']) {
      await page.goto(site + base + path)
      await checkLayout(page, path, 390)
      assert.equal(await page.locator('[rel=canonical]').getAttribute('href'), canonical + base + path)
      if (path === 'guides/docx/') {
        await screenshots(page, name + (zh ? '-zh' : '-en') + '-mobile')
        await page.locator('[data-theme-switch]').click()
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
        await checkLayout(page, path, 1280)
        await screenshots(page, name + (zh ? '-zh' : '-en') + '-desktop')
      }
    }
    assert.deepEqual(ads, [])
  } finally {
    await context.close()
  }
}

async function checkAdvertising(browser, url, zh) {
  const { context, page, ads, messages } = await session(browser, zh ? 'en-US' : 'zh-CN')
  // Let Next finish its same-origin sidebar prefetch before a deliberate document reload.
  const settled = async () => {
    if (url.startsWith(docs + '/')) await page.waitForLoadState('networkidle')
  }
  const ad = page.locator('script[src*="/pagead/js/adsbygoogle.js"]')
  const box = page.locator('#fv-choices')
  const settings = page.locator('[data-cookie-settings]:visible').last()
  try {
    await page.goto(url)
    await box.waitFor()
    assert.equal(await box.locator('a').getAttribute('href'),
      (url.startsWith(docs + '/') ? canonical : '') + (zh ? '/' : '/en/') + 'privacy/#cookies')
    assert.equal(await ad.count(), 0)
    await box.locator('[value=no]').click()
    await settled()
    await page.reload()
    await box.waitFor({ state: 'attached' })
    assert.ok(await box.isHidden())
    assert.deepEqual(ads, [], url)
    assert.deepEqual(messages, [], url)
    await settings.click()
    await box.locator('[value=yes]').click()
    await ad.waitFor({ state: 'attached' })
    await settings.click()
    await box.locator('[value=yes]').click()
    assert.equal(await ad.count(), 1, url)
    assert.deepEqual(ads, [publisher], url)
    assert.deepEqual(messages, ['/i/' + publisher.slice(3)], url)
    await settled()
    await page.reload()
    await ad.waitFor({ state: 'attached' })
    await settings.click()
    await settled()
    await Promise.all([page.waitForEvent('domcontentloaded'), box.locator('[value=no]').click()])
    await box.waitFor({ state: 'attached' })
    assert.deepEqual(ads, [publisher, publisher], url)
    assert.equal(messages.length, 2)
    assert.equal(await ad.count(), 0, url)
    await settled()
  } finally {
    await context.close()
  }
}

async function checkConsentFlow(browser, url) {
  const fixture = consentFixture(() => {
    window.__tcfapi = (name, version, notify) => {
      if (name !== 'addEventListener' || version !== 2) throw Error('Missing TCF listener')
      window.sendDecision = (storage, vendor) => notify({
        cmpStatus: 'loaded', gdprApplies: true, eventStatus: 'useractioncomplete',
        purpose: { consents: { 1: storage } }, vendor: { consents: { 755: vendor } }
      }, true)
      notify({ gdprApplies: false, cmpStatus: 'loading' }, true)
      notify({ gdprApplies: true, eventStatus: 'cmpuishown' }, true)
    }
    window.googlefc.showRevocationMessage = () => { window.reopened = true }
    for (const callback of window.googlefc.callbackQueue) callback.CONSENT_API_READY?.()
  })
  const { context, page, ads, messages } = await session(browser, 'en-US', true, fixture)
  const settings = page.locator('[data-cookie-settings]:visible').last()
  try {
    await page.goto(url)
    await page.locator('#fv-choices [value=yes]').click()
    await page.waitForFunction(() => !!window.sendDecision)
    assert.deepEqual(ads, [])
    await page.evaluate(() => { window.sendDecision(false, true); window.sendDecision(true, false) })
    assert.equal(await page.locator('script[src*="adsbygoogle.js"]').count(), 0)
    await settings.click()
    await page.locator('#fv-choices [value=manage]').click()
    assert.ok(await page.evaluate(() => window.reopened))
    await page.evaluate(() => { window.sendDecision(true, true); window.sendDecision(true, true) })
    await page.locator('script[src*="adsbygoogle.js"]').waitFor({ state: 'attached' })
    await page.waitForLoadState('networkidle')
    assert.deepEqual(ads, [publisher])
    assert.equal(messages.length, 1)
    await Promise.all([page.waitForEvent('domcontentloaded'), page.evaluate(() => window.sendDecision(false, false))])
    await page.waitForFunction(() => !!window.sendDecision)
    assert.equal(await page.locator('script[src*="adsbygoogle.js"]').count(), 0)
    assert.deepEqual(ads, [publisher])
  } finally {
    await context.close()
  }
}

async function checkUnavailable(browser, url, preview) {
  const { context, page, ads, messages } = await session(browser, 'en-US', true, preview ? outsideRegion : null)
  try {
    await page.goto(url + (preview ? '?fc=alwaysshow&fctype=gdpr&cmpdebug=1' : ''))
    const box = page.locator('#fv-choices')
    await box.locator('[value=yes]').click()
    await box.locator('[role=status]').filter({ hasText: preview ? 'preview' : 'try again' }).waitFor()
    assert.equal(await box.locator('[value=yes]').innerText(), 'Try again')
    if (preview) {
      assert.equal(await page.evaluate(() => localStorage.getItem('fv-ad-choice-v1')), null)
      assert.match(await box.locator('[role=status]').innerText(), /gdprApplies=false/)
    }
    if (captures) await box.screenshot({ path: captures + '/' + browser.browserType().name() + (preview ? '-preview' : '-unavailable') + '.png' })
    assert.equal(messages.length, 1)
    assert.deepEqual(ads, [])
    await box.locator('[value=no]').click()
    await page.waitForLoadState('networkidle')
    assert.deepEqual(ads, [])
  } finally {
    await context.close()
  }
}

async function checkMessageRetry(browser, url) {
  const { context, page, messages, ads } = await session(browser, 'en-US', true, n => n === 1 ? null : outsideRegion)
  const box = page.locator('#fv-choices')
  try {
    await page.goto(url)
    await box.locator('[value=yes]').click()
    await box.getByText('Try again', { exact: true }).waitFor()
    assert.deepEqual(ads, [])
    await page.evaluate(() => { window.originalArticle = document.body })
    await box.locator('[value=yes]').click()
    await page.locator('script[src*="adsbygoogle.js"]').waitFor({ state: 'attached' })
    assert.ok(await page.evaluate(() => window.originalArticle === document.body), 'Retry replaced the whole page')
    assert.equal(messages.length, 2)
    assert.deepEqual(ads, [publisher])
    assert.equal(await page.locator('script[src*="fundingchoicesmessages.google.com"]').count(), 1)
    assert.ok(await box.isHidden())
  } finally {
    await context.close()
  }
}

async function checkMessageTimeout(browser, url, preview) {
  // The SDK can finish loading without delivering a usable TCF event.
  const waiting = consentFixture(() => {
    window.__tcfapi = (name, version, send) => {
      if (name === 'ping') return send({ cmpStatus: 'loaded', displayStatus: 'disabled', gdprApplies: true })
      window.lateDecision = () => send({ cmpStatus: 'loaded', gdprApplies: false }, true)
    }
    for (const cb of window.googlefc.callbackQueue) cb.CONSENT_API_READY?.()
  })
  const { context, page, messages, ads } = await session(browser, 'en-US', true, waiting)
  const box = page.locator('#fv-choices')
  try {
    await page.goto(url + (preview ? '?fc=alwaysshow&fctype=gdpr&cmpdebug=1' : '?cmpdebug=1'))
    await box.waitFor()
    // A reload while Next is prefetching the sidebar aborts those requests in WebKit.
    await page.waitForLoadState('networkidle')
    await page.clock.install()
    await box.locator('[value=yes]').click()
    await page.waitForFunction(() => !!window.lateDecision)
    await page.clock.fastForward(11000)
    await box.getByText('Try again', { exact: true }).waitFor()
    await page.evaluate(() => window.lateDecision())
    assert.equal(await page.locator('script[src*="adsbygoogle.js"]').count(), 0)
    const note = await box.locator('[role=status]').innerText()
    if (preview) {
      assert.match(note, /timeout script=loaded api=ready messageTiming=unknown displayStatus=disabled gdprApplies=true/)
      assert.equal(await page.evaluate(() => localStorage.getItem('fv-ad-choice-v1')), null)
    } else {
      assert.doesNotMatch(note, /displayStatus|timeout/)
      await Promise.all([page.waitForEvent('domcontentloaded'), box.locator('[value=yes]').click()])
      await page.waitForFunction(() => !!window.lateDecision)
      await box.locator('[role=status]').filter({ hasText: 'Loading Google' }).waitFor()
      await page.waitForLoadState('networkidle')
      await page.clock.fastForward(11000)
      await box.getByText('Try again', { exact: true }).waitFor()
      assert.equal(messages.length, 2)
    }
    if (preview) await box.locator('[value=no]').click()
    else await Promise.all([page.waitForEvent('domcontentloaded'), box.locator('[value=no]').click()])
    await page.waitForLoadState('networkidle')
    assert.deepEqual(ads, [])
  } finally {
    await context.close()
  }
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({
    executablePath: engine === chromium ? env.OFFICIAL_SITE_CHROMIUM_PATH : env.OFFICIAL_SITE_WEBKIT_PATH
  })
  try {
    if (engine === chromium) await noScript(browser)
    await checkMessageRetry(browser, site + '/en/')
    for (const preview of [true, false]) await checkMessageTimeout(browser, docs + '/guide/usage', preview)
    for (const url of [site + '/en/', docs + '/guide/usage']) await checkConsentFlow(browser, url)
    for (const preview of [true, false]) await checkUnavailable(browser, site + '/en/', preview)
    for (const zh of [true, false]) {
      const base = zh ? '/' : '/en/'
      await checkLanguage(browser, zh, engine.name())
      for (const url of [site + base, site + base + 'cli/', docs + (zh ? '/zh' : '') + '/guide/usage?no_lang_redirect=1']) {
        await checkAdvertising(browser, url, zh)
      }
    }
    assert.deepEqual(errors, [])
    console.log('[reading] ' + engine.name() + ' language, layout, consent and single script passed')
  } finally {
    await browser.close()
  }
}
console.log('[reading] Verified ' + urls.length + ' canonical pages without JavaScript, eight redirects, six 404s and both ads.txt files')
